import { giveToken, type Ctx } from "./context";
import { RESERVE_MIX } from "./manifest";
import type { AwardOutcome, LiveMatch, Standing } from "./state";
import { VICTORY_POINTS, type HouseFaction, type SeatId, type TokenId } from "./types";

export type AwardSeat = {
  seatId: SeatId;
  faction: HouseFaction;
  rank: number | null;
  alive: boolean;
  holdsMastermind: boolean;
};

// Negative when a beats b. Ascending living ranks; lower wins at the first
// difference and a missing rank loses to any rank.
export function compareRanks(a: readonly number[], b: readonly number[]): number {
  const x = [...a].sort((p, q) => p - q);
  const y = [...b].sort((p, q) => p - q);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (i >= x.length) return 1;
    if (i >= y.length) return -1;
    if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  }
  return 0;
}

export function decideAwards(seats: readonly AwardSeat[]): { outcome: AwardOutcome; recipients: SeatId[] } {
  const recipients = new Set<SeatId>();
  const livingRonin = seats.filter((seat) => seat.faction === "ronin" && seat.alive);
  const holder = seats.find((seat) => seat.holdsMastermind && seat.alive);
  let outcome: AwardOutcome;
  if (holder) {
    outcome = { kind: "override", house: holder.faction, holder: holder.seatId };
    if (holder.faction === "ronin") {
      recipients.add(holder.seatId);
    } else {
      for (const seat of seats) if (seat.faction === holder.faction) recipients.add(seat.seatId);
      for (const seat of livingRonin) recipients.add(seat.seatId);
    }
  } else {
    const living = (faction: HouseFaction) =>
      seats.filter((seat) => seat.faction === faction && seat.alive).map((seat) => seat.rank as number);
    const comparison = compareRanks(living("crane"), living("lotus"));
    if (comparison === 0) {
      outcome = { kind: "tie" };
      for (const seat of seats) if (seat.alive) recipients.add(seat.seatId);
    } else {
      const house = comparison < 0 ? "crane" : "lotus";
      outcome = { kind: "house", house };
      for (const seat of seats) if (seat.faction === house) recipients.add(seat.seatId);
      for (const seat of livingRonin) recipients.add(seat.seatId);
    }
  }
  return { outcome, recipients: seats.map((seat) => seat.seatId).filter((id) => recipients.has(id)) };
}

// V1 reserve policy: release the five spares once, shuffled, then mint
// uniquely identified batches with the same five-value mix. Never fails.
export function drawToken(ctx: Ctx, seat: SeatId): TokenId {
  const ledger = ctx.s.tokens;
  if (ledger.stack.length === 0) {
    if (!ledger.sparesReleased) {
      ledger.stack = ctx.rng.shuffle(ledger.spares);
      ledger.spares = [];
      ledger.sparesReleased = true;
      ctx.s.diagnostics.reserve.push({ round: ctx.s.round, kind: "spares", id: "spares" });
    } else {
      const batchId = `reserve-${ledger.nextBatchSerial}`;
      ledger.nextBatchSerial += 1;
      const ids = RESERVE_MIX.map((value, i) => {
        const id = `honor-${batchId}-${i + 1}`;
        ledger.values[id] = value;
        return id;
      });
      ledger.batches.push(batchId);
      ledger.stack = ctx.rng.shuffle(ids);
      ctx.s.diagnostics.reserve.push({ round: ctx.s.round, kind: "batch", id: batchId });
    }
  }
  const tokenId = ledger.stack.shift() as TokenId;
  giveToken(ctx, seat, tokenId);
  return tokenId;
}

export function seatPoints(s: LiveMatch, seat: SeatId): number {
  const owned = (s.tokens.owned[seat] ?? []).map((token) => token.tokenId);
  const frozen = s.tokens.frozen[seat] ?? [];
  return [...owned, ...frozen].reduce((sum, id) => sum + s.tokens.values[id], 0);
}

export function victors(s: LiveMatch): SeatId[] {
  const active = s.seats.filter((seat) => seat.active).map((seat) => seat.seatId);
  const max = Math.max(...active.map((seat) => seatPoints(s, seat)));
  if (max < VICTORY_POINTS) return [];
  return active.filter((seat) => seatPoints(s, seat) === max);
}

// Shared places (1,1,3) by points descending among active seats. Forfeits
// keep frozen points, cannot win and have a null place.
export function standings(s: LiveMatch): Standing[] {
  const winners = new Set(victors(s));
  const active = s.seats.filter((seat) => seat.active);
  const points = new Map(s.seats.map((seat) => [seat.seatId, seatPoints(s, seat.seatId)]));
  return s.seats.map((seat) => {
    const own = points.get(seat.seatId) as number;
    const stats = s.stats[seat.seatId];
    return {
      seatId: seat.seatId,
      points: own,
      place: seat.active ? 1 + active.filter((other) => (points.get(other.seatId) as number) > own).length : null,
      won: winners.has(seat.seatId),
      forfeited: !seat.active,
      rounds: stats.rounds,
      survived: stats.survived,
      eliminations: stats.eliminations,
    };
  });
}

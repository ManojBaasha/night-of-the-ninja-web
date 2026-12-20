import { describe, expect, it } from "vitest";
import { houseSpec, invariantViolations, viewFor, type AwardOutcome, type MatchState, type SeatId, type TokenValue } from "@/game";
import { MASTERMIND, RONIN, crane, lotus } from "./cards";
import { A, B, C, D, E, build, live, seatList } from "./fixtures";

// Independent oracle for House awards and victory. It mirrors docs/game.md
// directly and deliberately imports nothing from src/game/score.ts.

type Faction = "crane" | "lotus" | "ronin";
type OracleSeat = { seatId: SeatId; faction: Faction; rank: number | null; alive: boolean; mastermind: boolean };
type OracleAward = { outcome: AwardOutcome; recipients: SeatId[] };

const RANKS_PER_HOUSE: Record<number, number> = { 4: 2, 5: 2, 6: 3, 7: 3, 8: 4, 9: 4, 10: 5, 11: 5 };

function livingRanks(seats: OracleSeat[], faction: Faction): number[] {
  return seats
    .filter((seat) => seat.faction === faction && seat.alive)
    .map((seat) => seat.rank as number)
    .sort((a, b) => a - b);
}

// Pads the shorter list with +Infinity so a missing rank loses to any rank.
function rankWinner(craneRanks: number[], lotusRanks: number[]): "crane" | "lotus" | null {
  const length = Math.max(craneRanks.length, lotusRanks.length);
  for (let i = 0; i < length; i++) {
    const x = craneRanks[i] ?? Number.POSITIVE_INFINITY;
    const y = lotusRanks[i] ?? Number.POSITIVE_INFINITY;
    if (x < y) return "crane";
    if (y < x) return "lotus";
  }
  return null;
}

function oracleAwards(seats: OracleSeat[]): OracleAward {
  const winners = new Set<SeatId>();
  const survivingRonin = seats.filter((seat) => seat.faction === "ronin" && seat.alive).map((seat) => seat.seatId);
  const holder = seats.find((seat) => seat.mastermind && seat.alive);
  let outcome: AwardOutcome;
  if (holder && holder.faction === "ronin") {
    outcome = { kind: "override", house: "ronin", holder: holder.seatId };
    winners.add(holder.seatId);
  } else if (holder) {
    outcome = { kind: "override", house: holder.faction, holder: holder.seatId };
    seats.filter((seat) => seat.faction === holder.faction).forEach((seat) => winners.add(seat.seatId));
    survivingRonin.forEach((seat) => winners.add(seat));
  } else {
    const house = rankWinner(livingRanks(seats, "crane"), livingRanks(seats, "lotus"));
    if (house === null) {
      outcome = { kind: "tie" };
      seats.filter((seat) => seat.alive).forEach((seat) => winners.add(seat.seatId));
    } else {
      outcome = { kind: "house", house };
      seats.filter((seat) => seat.faction === house).forEach((seat) => winners.add(seat.seatId));
      survivingRonin.forEach((seat) => winners.add(seat));
    }
  }
  return { outcome, recipients: seats.map((seat) => seat.seatId).filter((seat) => winners.has(seat)) };
}

type OracleStanding = { seatId: SeatId; points: number; place: number; won: boolean };

function oracleStandings(points: Record<SeatId, number>): OracleStanding[] {
  const values = Object.values(points);
  const best = Math.max(...values);
  return Object.entries(points).map(([seatId, own]) => ({
    seatId,
    points: own,
    place: values.filter((other) => other > own).length + 1,
    won: best >= 10 && own === best,
  }));
}

// Small seeded PRNG (mulberry32) local to this suite.
function prng(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    below: (n: number) => Math.floor(next() * n),
    chance: (p: number) => next() < p,
    shuffle<T>(items: readonly T[]): T[] {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

type Trial = {
  count: number;
  houses: Record<SeatId, string>;
  dead: SeatId[];
  mastermind: SeatId | null;
  tokens: Record<SeatId, TokenValue[]>;
  stackTop: TokenValue[];
};

function randomTrial(count: number, seed: number): Trial {
  const rng = prng(seed * 7919 + count);
  const seats = seatList(count);
  const ranks = RANKS_PER_HOUSE[count];
  const pool: string[] = [];
  for (let rank = 1; rank <= ranks; rank++) pool.push(crane(rank), lotus(rank));
  if (count % 2 === 1) pool.push(RONIN);
  const dealt = rng.shuffle(pool);
  const houses = Object.fromEntries(seats.map((seat, i) => [seat, dealt[i]]));
  const deathRate = [0, 0.2, 0.5, 0.9][rng.below(4)];
  const dead = seats.filter(() => rng.chance(deathRate));
  const roninSeat = seats.find((seat) => houses[seat] === RONIN);
  const mastermind = roninSeat && rng.chance(0.1) ? roninSeat : rng.chance(0.4) ? seats[rng.below(count)] : null;
  const supply: Record<TokenValue, number> = { 2: 14, 3: 14, 4: 7 };
  const remaining = () => supply[2] + supply[3] + supply[4];
  const take = (): TokenValue => {
    const options = ([2, 3, 4] as const).filter((value) => supply[value] > 0);
    const value = options[rng.below(options.length)];
    supply[value] -= 1;
    return value;
  };
  // Reserve one draw per possible recipient before handing out holdings so
  // the active stack never runs short.
  const stackTop = Array.from({ length: count }, take);
  const tokens: Record<SeatId, TokenValue[]> = {};
  for (const seat of seats) {
    const held = Math.min(rng.below(4), remaining());
    tokens[seat] = Array.from({ length: held }, take);
  }
  return { count, houses, dead, mastermind, tokens, stackTop };
}

function oracleSeats(trial: Trial): OracleSeat[] {
  return seatList(trial.count).map((seatId) => {
    const id = trial.houses[seatId];
    const faction: Faction = id === RONIN ? "ronin" : id.startsWith("house-crane-") ? "crane" : "lotus";
    return {
      seatId,
      faction,
      rank: faction === "ronin" ? null : Number(id.split("-").at(-1)),
      alive: !trial.dead.includes(seatId),
      mastermind: trial.mastermind === seatId,
    };
  });
}

function run(trial: Trial): MatchState {
  return build({
    seats: trial.count,
    houses: trial.houses,
    dead: trial.dead,
    hands: trial.mastermind ? { [trial.mastermind]: [MASTERMIND] } : {},
    tokens: trial.tokens,
    stackTop: trial.stackTop,
    phase: "reveal",
  }).state;
}

function expectMatchesOracle(trial: Trial) {
  const seats = oracleSeats(trial);
  const award = oracleAwards(seats);
  const expectedPoints: Record<SeatId, number> = {};
  for (const seat of seats) expectedPoints[seat.seatId] = trial.tokens[seat.seatId].reduce((sum, v) => sum + v, 0);
  award.recipients.forEach((seat, i) => (expectedPoints[seat] += trial.stackTop[i]));
  const expectedStandings = oracleStandings(expectedPoints);
  const finished = expectedStandings.some((entry) => entry.won);

  const state = run(trial);
  expect(invariantViolations(state)).toEqual([]);
  const label = JSON.stringify(trial);
  if (finished) {
    expect(state.status, label).toBe("completed");
    if (state.status !== "completed") return;
    expect(state.finalRecap.outcome, label).toEqual(award.outcome);
    expect(state.finalRecap.recipients, label).toEqual(award.recipients);
    expect(
      state.standings.map(({ seatId, points, place, won }) => ({ seatId, points, place, won })),
      label,
    ).toEqual(expectedStandings);
    for (const seat of seats) {
      const view = viewFor(state, seat.seatId);
      expect(view.recap?.recipients).toEqual(award.recipients);
      expect(view.standings?.find((entry) => entry.seatId === seat.seatId)?.points).toBe(expectedPoints[seat.seatId]);
    }
    return;
  }
  const s = live(state);
  expect(s.phase.kind, label).toBe("recap");
  if (s.phase.kind !== "recap") return;
  expect(s.phase.recap.outcome, label).toEqual(award.outcome);
  expect(s.phase.recap.recipients, label).toEqual(award.recipients);
  expect(s.phase.recap.mastermind, label).toBe(
    trial.mastermind && !trial.dead.includes(trial.mastermind) ? trial.mastermind : null,
  );
  for (const seat of seats) {
    const owned = s.tokens.owned[seat.seatId];
    const total = owned.reduce((sum, token) => sum + s.tokens.values[token.tokenId], 0);
    expect(total, `${label} ${seat.seatId}`).toBe(expectedPoints[seat.seatId]);
    expect(owned).toHaveLength(trial.tokens[seat.seatId].length + (award.recipients.includes(seat.seatId) ? 1 : 0));
    const view = viewFor(state, seat.seatId);
    expect(view.self?.points).toBe(expectedPoints[seat.seatId]);
    const index = award.recipients.indexOf(seat.seatId);
    expect(view.self?.reward).toEqual(index >= 0 ? [trial.stackTop[index]] : []);
    expect(view.recap?.tokenCounts[seat.seatId]).toBe(owned.length);
  }
}

describe("independent House award oracle", () => {
  it("agrees with the documented examples", () => {
    const seat = (seatId: SeatId, house: string, alive = true, mastermind = false): OracleSeat => {
      const spec = houseSpec(house);
      return { seatId, faction: spec.faction, rank: spec.rank, alive, mastermind };
    };
    expect(rankWinner([1, 4], [1, 3])).toBe("lotus");
    expect(rankWinner([1], [1, 5])).toBe("lotus");
    expect(rankWinner([2], [2])).toBeNull();
    expect(rankWinner([], [])).toBeNull();
    expect(rankWinner([], [5])).toBe("lotus");
    expect(rankWinner([3], [])).toBe("crane");
    expect(
      oracleAwards([seat(A, crane(1)), seat(B, crane(2), false), seat(C, lotus(1), false), seat(D, lotus(2)), seat(E, RONIN)]),
    ).toEqual({ outcome: { kind: "house", house: "crane" }, recipients: [A, B, E] });
    expect(
      oracleAwards([seat(A, crane(1)), seat(B, crane(2)), seat(C, lotus(1), false), seat(D, lotus(2), true, true), seat(E, RONIN)]),
    ).toEqual({ outcome: { kind: "override", house: "lotus", holder: D }, recipients: [C, D, E] });
    expect(
      oracleAwards([seat(A, crane(1)), seat(B, crane(2)), seat(C, lotus(1)), seat(D, lotus(2)), seat(E, RONIN, true, true)]),
    ).toEqual({ outcome: { kind: "override", house: "ronin", holder: E }, recipients: [E] });
    expect(
      oracleAwards([seat(A, crane(1), false), seat(B, crane(2)), seat(C, lotus(1), false), seat(D, lotus(2)), seat(E, RONIN)]),
    ).toEqual({ outcome: { kind: "tie" }, recipients: [B, D, E] });
    expect(oracleStandings({ [A]: 11, [B]: 11, [C]: 9, [D]: 0 })).toEqual([
      { seatId: A, points: 11, place: 1, won: true },
      { seatId: B, points: 11, place: 1, won: true },
      { seatId: C, points: 9, place: 3, won: false },
      { seatId: D, points: 0, place: 4, won: false },
    ]);
    expect(oracleStandings({ [A]: 9, [B]: 2 }).some((entry) => entry.won)).toBe(false);
  });

  it.each([4, 5, 6, 7, 8, 9, 10, 11])("matches engine winners, recipients and totals at %i seats", (count) => {
    const outcomes = new Set<string>();
    let finished = 0;
    for (let seed = 0; seed < 80; seed++) {
      const trial = randomTrial(count, seed);
      expectMatchesOracle(trial);
      const award = oracleAwards(oracleSeats(trial));
      outcomes.add(award.outcome.kind === "house" || award.outcome.kind === "override" ? `${award.outcome.kind}:${award.outcome.house}` : "tie");
      if (run(trial).status === "completed") finished += 1;
    }
    // Coverage guard: the random trials reach every outcome family and both terminal branches.
    for (const kind of ["house:crane", "house:lotus", "override:crane", "override:lotus", "tie"]) expect(outcomes).toContain(kind);
    if (count % 2 === 1) expect(outcomes).toContain("override:ronin");
    expect(finished).toBeGreaterThan(0);
    expect(finished).toBeLessThan(80);
  });
});

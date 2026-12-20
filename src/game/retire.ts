import { emit, makeCtx, renewAllHandles } from "./context";
import type { Entropy } from "./entropy";
import { Rng } from "./entropy";
import { clone, run, startRound, type AdvanceOptions } from "./reduce";
import type { LiveMatch, MatchState, VoidMatch } from "./state";
import { GameRuleError, MIN_SEATS, type SeatId } from "./types";

// Permanent departure (docs/visibility.md, V1 extension). Before awards the
// in-progress round is voided: balances, token stack and counters return to
// the pre-deal checkpoint, departing balances freeze out of circulation and
// the remaining seats are redealt with fresh entropy. During recap committed
// awards stand and confirmations reset. Fewer than four remaining voids the
// match. After terminal scoring an exit only leaves results.
export function retire(
  state: MatchState,
  departingSeatIds: readonly SeatId[],
  entropy: Entropy,
  options: AdvanceOptions = {},
): MatchState {
  if (state.status !== "live") return state;
  const departing = [...new Set(departingSeatIds)];
  if (!departing.length || departing.length !== departingSeatIds.length) throw new GameRuleError("INVALID_SETUP");
  for (const seatId of departing) {
    const seat = state.seats.find((entry) => entry.seatId === seatId);
    if (!seat) throw new GameRuleError("UNKNOWN_SEAT");
    if (!seat.active) throw new GameRuleError("SEAT_UNAVAILABLE");
  }
  if (entropy.streamId === state.entropy.streamId || state.retiredStreams.includes(entropy.streamId)) {
    throw new GameRuleError("ENTROPY_REUSED");
  }

  const s: LiveMatch = clone(state);
  for (const seat of s.seats) if (departing.includes(seat.seatId)) seat.active = false;
  s.retiredStreams.push(s.entropy.streamId);
  s.entropy = { streamId: entropy.streamId, cursor: 0 };
  const remaining = s.seats.filter((seat) => seat.active).length;

  if (remaining < MIN_SEATS) {
    const rng = new Rng(entropy, { streamId: entropy.streamId, cursor: 0 });
    const voided: VoidMatch = {
      status: "void",
      rulesVersion: s.rulesVersion,
      seats: s.seats,
      step: { id: rng.hex(4) },
    };
    return voided;
  }

  const ctx = makeCtx(s, entropy);
  if (s.phase.kind === "recap") {
    for (const seat of departing) {
      s.tokens.frozen[seat] = (s.tokens.owned[seat] ?? []).map((token) => token.tokenId);
      delete s.tokens.owned[seat];
    }
    s.zones.ring = s.zones.ring.filter((seat) => !departing.includes(seat));
    s.phase.confirmed = Object.fromEntries(s.zones.ring.map((seat) => [seat, false]));
    renewAllHandles(ctx);
    emit(ctx, { kind: "seatsDeparted", seatIds: departing, roundVoided: false });
    s.step.open = false;
    return run(ctx, options);
  }

  const checkpoint = s.checkpoint;
  s.tokens.stack = [...checkpoint.stack];
  s.tokens.spares = [...checkpoint.spares];
  s.tokens.sparesReleased = checkpoint.sparesReleased;
  s.tokens.batches = [...checkpoint.batches];
  s.tokens.owned = {};
  for (const [seat, tokenIds] of Object.entries(checkpoint.owned)) {
    if (departing.includes(seat)) s.tokens.frozen[seat] = [...tokenIds];
    else s.tokens.owned[seat] = tokenIds.map((tokenId) => ({ tokenId, handle: "" }));
  }
  s.stats = clone(checkpoint.stats);
  startRound(ctx, checkpoint.round);
  emit(ctx, { kind: "seatsDeparted", seatIds: departing, roundVoided: true });
  return run(ctx, options);
}

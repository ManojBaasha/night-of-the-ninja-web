// Pure bridge between the reducer and the room service's MatchAdapter contract
// (src/server/rooms/departure.ts). Entropy seeds and step IDs are injected so
// this file stays free of server, database and transport imports. Step IDs come
// from a separate random source and are never derived from the game stream.

import { gameActionSchema, type GameErrorCode } from "./actions";
import { RULES_VERSION } from "./manifest";
import { viewFor, type PlayerView } from "./project";
import { applyAction, initMatch, retireSeats } from "./reduce";
import type { MatchState } from "./state";

export type Json = null | string | number | boolean | readonly Json[] | { readonly [key: string]: Json | undefined };

export type GameAdapterDeps = {
  /** Fresh server cryptographic randomness, e.g. base64 of 32 random bytes. */
  seed: () => string;
  /** Fresh opaque step ID, e.g. crypto.randomUUID(). */
  stepId: () => string;
};

export type MatchSnapshot = { state: Json; stepId: string };

export type MatchResultRow = {
  userId: string;
  seatNo: number;
  place: number | null;
  embers: number;
  winner: boolean;
  forfeit: boolean;
  rounds: number;
};

function toJson(state: MatchState): Json {
  return state satisfies Json;
}

export function parseMatchState(value: Json): MatchState {
  if (!value || typeof value !== "object" || Array.isArray(value) || (value as { version?: unknown }).version !== RULES_VERSION) {
    throw new Error("Stored match state does not match the current rules version");
  }
  return value as unknown as MatchState;
}

export function createGameAdapter(deps: GameAdapterDeps) {
  return {
    rulesVersion: RULES_VERSION,

    initialize(orderedUserIds: readonly string[]): MatchSnapshot {
      return { state: toJson(initMatch(orderedUserIds, deps.seed())), stepId: deps.stepId() };
    },

    retire(input: { state: Json; departingUserIds: readonly string[]; remainingUserIds: readonly string[] }): MatchSnapshot {
      const next = retireSeats(parseMatchState(input.state), input.departingUserIds, input.remainingUserIds, deps.seed());
      return { state: toJson(next), stepId: deps.stepId() };
    },

    apply(input: { state: Json; stepId: string; userId: string; action: unknown }):
      { ok: true; snapshot: MatchSnapshot } | { ok: false; error: GameErrorCode } {
      const action = gameActionSchema.safeParse(input.action);
      if (!action.success) return { ok: false, error: "INVALID_ACTION" };
      const current = parseMatchState(input.state);
      const result = applyAction(current, input.userId, action.data);
      if (!result.ok) return result;
      const stepId = result.state.barrier === current.barrier ? input.stepId : deps.stepId();
      return { ok: true, snapshot: { state: toJson(result.state), stepId } };
    },

    view(state: Json, userId: string): PlayerView | null {
      return viewFor(parseMatchState(state), userId);
    },

    /** Result rows in seat order once the match has ended, otherwise null. */
    results(state: Json): MatchResultRow[] | null {
      const match = parseMatchState(state);
      if (match.phase !== "ended" || !match.standings) return null;
      return match.players.map((player, seat) => {
        const standing = match.standings!.find((row) => row.seat === seat)!;
        return {
          userId: player.id,
          seatNo: seat + 1,
          place: standing.place,
          embers: standing.embers,
          winner: standing.winner,
          forfeit: player.retired,
          rounds: player.stats.rounds,
        };
      });
    },
  };
}

// Canonical match state. JSON-serializable: no undefined, Map, Set or class
// instances, so the room service can persist it as-is. Seats are referenced by
// their index in `players`, which is the server-shuffled ring order.

import type { CharmKind } from "./manifest";
import type { Rng } from "./random";

export type Allegiance = "lantern" | "moth";
export type Phase = "commit" | "mirror" | "vote" | "recap" | "ended";

export type Player = {
  id: string;
  embers: number;
  retired: boolean;
  stats: { rounds: number; mothRounds: number; accurateVotes: number; timesExiled: number };
};

/** A locked commitment. `card: null` is a pass. */
export type Commit = { card: string | null; target: number | null };
export type VoteRecord = { target: number | null };

export type PlayStatus = "pending" | "resolved" | "fizzled";
export type Play = {
  actor: number;
  card: string;
  kind: CharmKind;
  target: number | null;
  status: PlayStatus;
  fizzledBy: "veil" | "ink" | null;
};

export type Observation =
  | { seq: number; kind: "allies"; seats: number[] }
  | { seq: number; kind: "lantern"; watch: number; subject: number; appears: Allegiance }
  | { seq: number; kind: "mirror"; watch: number; subject: number; cards: { id: string; kind: CharmKind }[] }
  | {
    seq: number; kind: "trade"; watch: number; with: number;
    gave: { id: string; kind: CharmKind }; got: { id: string; kind: CharmKind };
  };

export type PublicEvent =
  | { type: "reveal"; watch: number; plays: { actor: number; kind: CharmKind | null; target: number | null }[] }
  | {
    type: "resolve"; watch: number; actor: number; kind: CharmKind; target: number | null;
    outcome: "ok" | "fizzled"; fizzledBy: "veil" | "ink" | null; bellSame: boolean | null; traded: boolean | null;
  }
  | {
    type: "council"; votes: { voter: number; target: number | null }[];
    exiled: number | null; exiledAllegiance: Allegiance | null;
  }
  | { type: "awards"; awards: { seat: number; amount: number }[] };

export type RoundState = {
  number: number;
  leader: number;
  /** Per player; null for retired seats. */
  allegiance: (Allegiance | null)[];
  masked: boolean[];
  hands: string[][];
  deck: string[];
  spent: string[];
  watch: number;
  commits: (Commit | null)[];
  queue: Play[];
  cursor: number;
  mirror: { play: number } | null;
  votes: (VoteRecord | null)[];
  exiled: number | null;
  awards: number[];
  confirmed: boolean[];
  checkpoint: number[];
  observations: Observation[][];
  events: PublicEvent[];
};

export type Standing = { seat: number; embers: number; place: number | null; winner: boolean };

export type MatchState = {
  version: string;
  rng: Rng;
  barrier: number;
  seq: number;
  phase: Phase;
  players: Player[];
  round: RoundState;
  standings: Standing[] | null;
};

export function activeSeats(state: MatchState): number[] {
  return state.players.flatMap((player, index) => (player.retired ? [] : [index]));
}

/** Active seats clockwise starting at `from` (which must be active). */
export function ringFrom(state: MatchState, from: number): number[] {
  const active = activeSeats(state);
  const start = active.indexOf(from);
  if (start < 0) throw new Error("Ring start must be an active seat");
  return [...active.slice(start), ...active.slice(0, start)];
}

export function seatOf(state: MatchState, userId: string): number {
  return state.players.findIndex((player) => player.id === userId);
}

export function isActive(state: MatchState, seat: number): boolean {
  return seat >= 0 && seat < state.players.length && !state.players[seat].retired;
}

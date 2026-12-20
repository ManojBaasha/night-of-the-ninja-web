// Test-only zoned state builders. Never imported by application code.
import { expect } from "vitest";
import {
  CHARMS, applyAction, initMatch, type Allegiance, type CharmKind, type GameAction, type MatchState,
} from "@/game";

export const ids = (count: number) => Array.from({ length: count }, (_, i) => `user-${i}`);

export type Build = {
  seats: number;
  seed?: string;
  allegiance?: Allegiance[];
  /** Seats left undefined receive filler cards from the remaining pool. */
  hands?: (CharmKind[] | undefined)[];
  leader?: number;
  embers?: number[];
};

/** Seeded match with explicit allegiances, hands, leader and embers. Card conservation holds. */
export function build({ seats, seed = "fixture", allegiance, hands, leader, embers }: Build): MatchState {
  const state = initMatch(ids(seats), seed);
  const round = state.round;
  if (hands) {
    const pool = CHARMS.map((card) => ({ ...card }));
    const take = (kind: CharmKind) => {
      const index = pool.findIndex((card) => card.kind === kind);
      if (index < 0) throw new Error(`No ${kind} left for fixture`);
      return pool.splice(index, 1)[0].id;
    };
    const chosen = state.players.map((_, seat) => hands[seat]?.map(take));
    // Filler comes from the end of the pool (Ember, Mirror) and is only ever passed.
    round.hands = chosen.map((picked) => picked ?? [0, 1, 2].map(() => pool.pop()!.id));
    round.deck = pool.map(({ id }) => id);
  }
  if (allegiance) {
    round.allegiance = [...allegiance];
    const moths = allegiance.flatMap((side, seat) => (side === "moth" ? [seat] : []));
    round.observations = allegiance.map(() => []);
    if (moths.length >= 2) {
      moths.forEach((seat, n) => {
        round.observations[seat].push({ seq: n + 1, kind: "allies", seats: moths.filter((m) => m !== seat) });
      });
    }
  }
  if (leader !== undefined) round.leader = leader;
  if (embers) {
    state.players.forEach((player, seat) => { player.embers = embers[seat]; });
    round.checkpoint = [...embers];
  }
  return state;
}

export function card(state: MatchState, seat: number, kind: CharmKind): string {
  const id = state.round.hands[seat].find((c) => CHARMS.find((x) => x.id === c)!.kind === kind);
  if (!id) throw new Error(`Seat ${seat} holds no ${kind}`);
  return id;
}

export function act(state: MatchState, seat: number, action: GameAction): MatchState {
  const result = applyAction(state, state.players[seat].id, action);
  if (!result.ok) throw new Error(`Seat ${seat} ${action.type} rejected: ${result.error}`);
  return result.state;
}

export const user = (seat: number) => `user-${seat}`;

/** Commits for every active seat: [kind, targetSeat?] or null for a pass. */
export function watch(state: MatchState, plays: Record<number, [CharmKind, number?] | null>): MatchState {
  let next = state;
  next.players.forEach((player, seat) => {
    if (player.retired) return;
    const play = plays[seat] ?? null;
    next = act(next, seat, play
      ? { type: "COMMIT", card: card(next, seat, play[0]), target: play[1] === undefined ? null : user(play[1]) }
      : { type: "COMMIT", card: null, target: null });
  });
  return next;
}

export function council(state: MatchState, votes: Record<number, number | null>): MatchState {
  let next = state;
  next.players.forEach((player, seat) => {
    if (player.retired) return;
    const target = votes[seat] ?? null;
    next = act(next, seat, { type: "VOTE", target: target === null ? null : user(target) });
  });
  return next;
}

export function confirmAll(state: MatchState): MatchState {
  let next = state;
  next.players.forEach((player, seat) => {
    if (!player.retired && next.phase === "recap") next = act(next, seat, { type: "CONTINUE" });
  });
  return next;
}

export function allCharmLocations(state: MatchState): string[] {
  const round = state.round;
  return [...round.deck, ...round.hands.flat(), ...round.spent, ...round.queue.map(({ card: id }) => id)];
}

export function expectConservation(state: MatchState) {
  const all = allCharmLocations(state);
  expect(all).toHaveLength(40);
  expect(new Set(all).size).toBe(40);
}

export function resolves(state: MatchState) {
  return state.round.events.flatMap((event) => (event.type === "resolve" ? [event] : []));
}

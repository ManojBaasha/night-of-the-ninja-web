// Per-viewer projection: the privacy boundary between canonical state and any
// client. Builds a fresh object from an allow-list; never spreads canonical state.

import type { CharmKind } from "./manifest";
import { RULES_VERSION, kindOf } from "./manifest";
import { legalActions, requiredSeats, type LegalAction } from "./reduce";
import type { Allegiance, MatchState, Observation, Phase, PlayStatus, PublicEvent, Standing } from "./state";
import { isActive, seatOf } from "./state";

export type PlayerView = {
  rulesVersion: string;
  phase: Phase;
  round: number;
  watch: number;
  leader: number;
  you: number;
  players: { id: string; embers: number; retired: boolean }[];
  /** Aggregate progress only; never which seats have locked. */
  progress: { locked: number; required: number } | null;
  waitingFor: number | null;
  allegiance: Allegiance;
  allies: number[] | null;
  hand: { id: string; kind: CharmKind }[];
  myCommit: { card: string | null; target: number | null } | null;
  myVote: { target: number | null } | null;
  confirmed: boolean;
  queue: { actor: number; kind: CharmKind; target: number | null; status: PlayStatus }[];
  events: PublicEvent[];
  observations: Observation[];
  legal: LegalAction | null;
  recap: { allegiances: { seat: number; allegiance: Allegiance }[]; awards: { seat: number; amount: number }[] } | null;
  standings: Standing[] | null;
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function viewFor(state: MatchState, userId: string): PlayerView | null {
  const you = seatOf(state, userId);
  if (!isActive(state, you)) return null;
  const round = state.round;
  const active = state.players.flatMap((player, seat) => (player.retired ? [] : [seat]));
  const barrier = state.phase === "commit" || state.phase === "vote" || state.phase === "recap";
  const waiting = requiredSeats(state);
  const allies = round.observations[you].find((item) => item.kind === "allies");
  const revealAll = state.phase === "recap" || state.phase === "ended";

  return {
    rulesVersion: RULES_VERSION,
    phase: state.phase,
    round: round.number,
    watch: round.watch,
    leader: round.leader,
    you,
    players: state.players.map(({ id, embers, retired }) => ({ id, embers, retired })),
    progress: barrier ? { locked: active.length - waiting.length, required: active.length } : null,
    waitingFor: state.phase === "mirror" ? waiting[0] : null,
    allegiance: round.allegiance[you]!,
    allies: allies && allies.kind === "allies" ? [...allies.seats] : null,
    hand: round.hands[you].map((id) => ({ id, kind: kindOf(id) })),
    myCommit: state.phase === "commit" && round.commits[you] ? { ...round.commits[you]! } : null,
    myVote: state.phase === "vote" && round.votes[you] ? { ...round.votes[you]! } : null,
    confirmed: round.confirmed[you],
    queue: round.queue.map(({ actor, kind, target, status }) => ({ actor, kind, target, status })),
    events: clone(round.events),
    observations: clone(round.observations[you]),
    legal: legalActions(state, userId),
    recap: revealAll
      ? {
        allegiances: active.map((seat) => ({ seat, allegiance: round.allegiance[seat]! })),
        awards: active.filter((seat) => round.awards[seat] > 0).map((seat) => ({ seat, amount: round.awards[seat] })),
      }
      : null,
    standings: state.standings ? clone(state.standings) : null,
  };
}

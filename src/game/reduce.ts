// Pure reducer: init, legal actions, apply and permanent departure. Every public
// function returns new state and leaves its input untouched. Automatic
// transitions run until the next input barrier or the end of the match.

import type { ApplyResult, GameAction, GameErrorCode } from "./actions";
import { completeMirror, observe, resolveQueue, revealWatch } from "./effects";
import {
  CHARM_RULES, CHARMS, HAND_SIZE, MAX_SEATS, MIN_SEATS, RULES_VERSION, WATCHES, kindOf, mothCount,
  type CharmKind,
} from "./manifest";
import { reseed, seedRng, shuffled } from "./random";
import { finalStandings, roundAwards, tallyExile } from "./score";
import { activeSeats, isActive, ringFrom, seatOf, type MatchState, type RoundState } from "./state";

export type LegalAction =
  | { type: "COMMIT"; options: { card: string; kind: CharmKind; targets: string[] | null }[] }
  | { type: "TRADE"; give: string[]; take: string[] }
  | { type: "VOTE"; targets: string[] }
  | { type: "CONTINUE" };

function assertSeatCount(count: number) {
  if (!Number.isInteger(count) || count < MIN_SEATS || count > MAX_SEATS) {
    throw new Error(`Lanterns & Moths needs ${MIN_SEATS}–${MAX_SEATS} active seats, got ${count}`);
  }
}

function openBarrier(state: MatchState, phase: MatchState["phase"]) {
  state.phase = phase;
  state.barrier += 1;
}

function startRound(state: MatchState, number: number) {
  const active = activeSeats(state);
  assertSeatCount(active.length);
  const seats = state.players.length;
  const leader = active[(number - 1) % active.length];
  const deck = shuffled(state.rng, CHARMS.map(({ id }) => id));
  const moths = new Set(shuffled(state.rng, active).slice(0, mothCount(active.length)));
  const round: RoundState = {
    number,
    leader,
    allegiance: state.players.map((player, seat) => (player.retired ? null : moths.has(seat) ? "moth" : "lantern")),
    masked: Array(seats).fill(false),
    hands: state.players.map(() => []),
    deck,
    spent: [],
    watch: 1,
    commits: Array(seats).fill(null),
    queue: [],
    cursor: 0,
    mirror: null,
    votes: Array(seats).fill(null),
    exiled: null,
    awards: Array(seats).fill(0),
    confirmed: Array(seats).fill(false),
    checkpoint: state.players.map(({ embers }) => embers),
    observations: state.players.map(() => []),
    events: [],
  };
  state.round = round;
  const order = ringFrom(state, leader);
  for (let card = 0; card < HAND_SIZE; card++) {
    for (const seat of order) round.hands[seat].push(deck.pop()!);
  }
  if (moths.size >= 2) {
    for (const seat of [...moths].sort((a, b) => a - b)) {
      observe(state, seat, { kind: "allies", seats: [...moths].filter((other) => other !== seat).sort((a, b) => a - b) });
    }
  }
  openBarrier(state, "commit");
}

export function initMatch(orderedUserIds: readonly string[], seed: string): MatchState {
  assertSeatCount(orderedUserIds.length);
  if (new Set(orderedUserIds).size !== orderedUserIds.length || orderedUserIds.some((id) => !id)) {
    throw new Error("Seat IDs must be unique and non-empty");
  }
  const state: MatchState = {
    version: RULES_VERSION,
    rng: seedRng(seed),
    barrier: 0,
    seq: 0,
    phase: "commit",
    players: orderedUserIds.map((id) => ({
      id, embers: 0, retired: false, stats: { rounds: 0, mothRounds: 0, accurateVotes: 0, timesExiled: 0 },
    })),
    round: undefined as unknown as RoundState,
    standings: null,
  };
  startRound(state, 1);
  return state;
}

/** Seats whose input the current barrier is waiting for. */
export function requiredSeats(state: MatchState): number[] {
  const round = state.round;
  switch (state.phase) {
    case "commit": return activeSeats(state).filter((seat) => round.commits[seat] === null);
    case "mirror": return [round.queue[round.mirror!.play].actor];
    case "vote": return activeSeats(state).filter((seat) => round.votes[seat] === null);
    case "recap": return activeSeats(state).filter((seat) => !round.confirmed[seat]);
    case "ended": return [];
  }
}

function otherActiveIds(state: MatchState, seat: number) {
  return activeSeats(state).filter((other) => other !== seat).map((other) => state.players[other].id);
}

export function legalActions(state: MatchState, userId: string): LegalAction | null {
  const seat = seatOf(state, userId);
  if (!isActive(state, seat) || !requiredSeats(state).includes(seat)) return null;
  const round = state.round;
  switch (state.phase) {
    case "commit":
      return {
        type: "COMMIT",
        options: round.hands[seat].map((card) => {
          const kind = kindOf(card);
          return { card, kind, targets: CHARM_RULES[kind].targeted ? otherActiveIds(state, seat) : null };
        }),
      };
    case "mirror": {
      const play = round.queue[round.mirror!.play];
      return { type: "TRADE", give: [...round.hands[seat]], take: [...round.hands[play.target!]] };
    }
    case "vote": return { type: "VOTE", targets: otherActiveIds(state, seat) };
    case "recap": return { type: "CONTINUE" };
    case "ended": return null;
  }
}

function continueResolution(state: MatchState) {
  const round = state.round;
  if (resolveQueue(state) === "paused") {
    openBarrier(state, "mirror");
    return;
  }
  round.spent.push(...round.queue.map(({ card }) => card));
  round.queue = [];
  round.cursor = 0;
  if (round.watch < WATCHES) {
    round.watch += 1;
    round.commits = round.commits.map(() => null);
    openBarrier(state, "commit");
  } else {
    openBarrier(state, "vote");
  }
}

function finishCouncil(state: MatchState) {
  const round = state.round;
  const order = ringFrom(state, round.leader);
  const votes = order.map((voter) => ({ voter, target: round.votes[voter]!.target }));
  const exiled = tallyExile(votes);
  round.exiled = exiled;
  round.awards = roundAwards(round.allegiance, round.votes, exiled);
  round.events.push({
    type: "council", votes, exiled, exiledAllegiance: exiled === null ? null : round.allegiance[exiled],
  });
  round.events.push({
    type: "awards",
    awards: order.filter((seat) => round.awards[seat] > 0).map((seat) => ({ seat, amount: round.awards[seat] })),
  });
  for (const seat of order) {
    const player = state.players[seat];
    player.embers += round.awards[seat];
    player.stats.rounds += 1;
    if (round.allegiance[seat] === "moth") player.stats.mothRounds += 1;
    if (exiled !== null && round.allegiance[exiled] === "moth" && round.votes[seat]?.target === exiled) {
      player.stats.accurateVotes += 1;
    }
    if (seat === exiled) player.stats.timesExiled += 1;
  }
  const standings = finalStandings(state.players);
  if (standings) {
    state.standings = standings;
    openBarrier(state, "ended");
  } else {
    openBarrier(state, "recap");
  }
}

function reject(error: GameErrorCode): ApplyResult<MatchState> {
  return { ok: false, error };
}

function targetSeat(state: MatchState, actor: number, userId: string | null): number | null | undefined {
  if (userId === null) return null;
  const seat = seatOf(state, userId);
  return isActive(state, seat) && seat !== actor ? seat : undefined;
}

export function applyAction(input: MatchState, userId: string, action: GameAction): ApplyResult<MatchState> {
  const seat = seatOf(input, userId);
  if (!isActive(input, seat)) return reject("NOT_PARTICIPANT");
  const expected = { commit: "COMMIT", mirror: "TRADE", vote: "VOTE", recap: "CONTINUE", ended: null }[input.phase];
  if (action.type !== expected) return reject("WRONG_PHASE");
  if (!requiredSeats(input).includes(seat)) return reject("NOT_REQUIRED");
  const state = structuredClone(input);
  const round = state.round;

  switch (action.type) {
    case "COMMIT": {
      if (action.card === null) {
        if (action.target !== null) return reject("INVALID_TARGET");
        round.commits[seat] = { card: null, target: null };
      } else {
        if (!round.hands[seat].includes(action.card)) return reject("CARD_NOT_HELD");
        const targeted = CHARM_RULES[kindOf(action.card)].targeted;
        const target = targetSeat(state, seat, action.target);
        if (target === undefined || targeted !== (target !== null)) return reject("INVALID_TARGET");
        round.commits[seat] = { card: action.card, target };
      }
      if (requiredSeats(state).length === 0) {
        revealWatch(state);
        continueResolution(state);
      }
      break;
    }
    case "TRADE": {
      const play = round.queue[round.mirror!.play];
      if ((action.give === null) !== (action.take === null)) return reject("INVALID_ACTION");
      if (action.give !== null && action.take !== null) {
        if (!round.hands[seat].includes(action.give)) return reject("CARD_NOT_HELD");
        if (!round.hands[play.target!].includes(action.take)) return reject("CARD_NOT_HELD");
      }
      completeMirror(state, action.give, action.take);
      continueResolution(state);
      break;
    }
    case "VOTE": {
      const target = targetSeat(state, seat, action.target);
      if (target === undefined) return reject("INVALID_TARGET");
      round.votes[seat] = { target };
      if (requiredSeats(state).length === 0) finishCouncil(state);
      break;
    }
    case "CONTINUE": {
      round.confirmed[seat] = true;
      if (requiredSeats(state).length === 0) startRound(state, round.number + 1);
      break;
    }
  }
  return { ok: true, state };
}

/**
 * Permanent departure. Before awards the round is voided and redealt with fresh
 * entropy; during recap awards stand; after the end seats are only marked.
 */
export function retireSeats(
  input: MatchState, departingUserIds: readonly string[], remainingUserIds: readonly string[], freshSeed: string,
): MatchState {
  const departing = departingUserIds.map((id) => seatOf(input, id));
  if (!departing.length || new Set(departing).size !== departing.length || departing.some((seat) => !isActive(input, seat))) {
    throw new Error("Departing seats must be distinct active participants");
  }
  const state = structuredClone(input);
  const before = state.barrier;
  state.rng = reseed(state.rng, freshSeed);
  const voidRound = state.phase === "commit" || state.phase === "mirror" || state.phase === "vote";
  if (voidRound) state.players.forEach((player, seat) => { player.embers = state.round.checkpoint[seat]; });
  for (const seat of departing) {
    state.players[seat].retired = true;
    // Leftover charms leave with the seat; a voided round redeals everything anyway.
    state.round.spent.push(...state.round.hands[seat]);
    state.round.hands[seat] = [];
  }

  const remaining = activeSeats(state).map((seat) => state.players[seat].id);
  if (remaining.length !== remainingUserIds.length || remaining.some((id) => !remainingUserIds.includes(id))) {
    throw new Error("Remaining seats disagree with the room roster");
  }
  if (state.phase !== "ended") {
    assertSeatCount(remaining.length);
    if (voidRound) startRound(state, state.round.number);
    else if (requiredSeats(state).length === 0) startRound(state, state.round.number + 1);
  }
  if (state.barrier === before) state.barrier += 1;
  return state;
}

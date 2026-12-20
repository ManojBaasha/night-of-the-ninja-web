// Charm resolution. Mutates the (already cloned) state handed in by reduce.ts.

import { CHARM_RULES, kindOf } from "./manifest";
import type { Allegiance, MatchState, Observation, Play } from "./state";
import { ringFrom } from "./state";

type WithoutSeq<T> = T extends unknown ? Omit<T, "seq"> : never;

export function observe(state: MatchState, seat: number, observation: WithoutSeq<Observation>) {
  state.seq += 1;
  state.round.observations[seat].push({ ...observation, seq: state.seq } as Observation);
}

export function apparent(state: MatchState, seat: number): Allegiance {
  const truth = state.round.allegiance[seat];
  if (!truth) throw new Error("Apparent allegiance requested for an inactive seat");
  if (!state.round.masked[seat]) return truth;
  return truth === "lantern" ? "moth" : "lantern";
}

/** Publishes every locked commitment together and builds the ordered queue. */
export function revealWatch(state: MatchState) {
  const round = state.round;
  const order = ringFrom(state, round.leader);
  const position = new Map(order.map((seat, index) => [seat, index]));
  const plays: Play[] = [];
  const published: { actor: number; kind: ReturnType<typeof kindOf> | null; target: number | null }[] = [];
  for (const seat of order) {
    const commit = round.commits[seat];
    if (!commit) throw new Error("Reveal before every active seat locked");
    if (commit.card === null) {
      published.push({ actor: seat, kind: null, target: null });
      continue;
    }
    const hand = round.hands[seat];
    hand.splice(hand.indexOf(commit.card), 1);
    const kind = kindOf(commit.card);
    plays.push({ actor: seat, card: commit.card, kind, target: commit.target, status: "pending", fizzledBy: null });
    published.push({ actor: seat, kind, target: commit.target });
  }
  plays.sort((a, b) =>
    CHARM_RULES[a.kind].speed - CHARM_RULES[b.kind].speed || position.get(a.actor)! - position.get(b.actor)!);
  round.queue = plays;
  round.cursor = 0;
  round.events.push({ type: "reveal", watch: round.watch, plays: published });
}

function pushResolve(state: MatchState, play: Play, extra: { bellSame?: boolean; traded?: boolean } = {}) {
  state.round.events.push({
    type: "resolve",
    watch: state.round.watch,
    actor: play.actor,
    kind: play.kind,
    target: play.target,
    outcome: play.status === "fizzled" ? "fizzled" : "ok",
    fizzledBy: play.fizzledBy,
    bellSame: extra.bellSame ?? null,
    traded: extra.traded ?? null,
  });
}

function fizzleLater(state: MatchState, predicate: (play: Play) => boolean, by: "veil" | "ink") {
  const round = state.round;
  for (let i = round.cursor + 1; i < round.queue.length; i++) {
    const play = round.queue[i];
    if (play.status === "pending" && predicate(play)) {
      play.status = "fizzled";
      play.fizzledBy = by;
    }
  }
}

/**
 * Resolves queued charms until the queue is exhausted ("done") or a Mirror
 * needs the actor's trade decision ("paused").
 */
export function resolveQueue(state: MatchState): "done" | "paused" {
  const round = state.round;
  while (round.cursor < round.queue.length) {
    const play = round.queue[round.cursor];
    if (play.status === "fizzled") {
      pushResolve(state, play);
      round.cursor += 1;
      continue;
    }
    if (play.status !== "pending") throw new Error("Queue cursor reached a resolved play");
    const { actor, target } = play;
    switch (play.kind) {
      case "veil":
        fizzleLater(state, (other) => other.target === actor && other.actor !== actor, "veil");
        break;
      case "mask":
        round.masked[actor] = true;
        break;
      case "ink":
        fizzleLater(state, (other) => other.actor === target, "ink");
        break;
      case "lantern":
        observe(state, actor, { kind: "lantern", watch: round.watch, subject: target!, appears: apparent(state, target!) });
        break;
      case "bell": {
        play.status = "resolved";
        pushResolve(state, play, { bellSame: apparent(state, actor) === apparent(state, target!) });
        round.cursor += 1;
        continue;
      }
      case "mirror": {
        const theirs = round.hands[target!];
        observe(state, actor, {
          kind: "mirror", watch: round.watch, subject: target!,
          cards: theirs.map((id) => ({ id, kind: kindOf(id) })),
        });
        if (theirs.length > 0 && round.hands[actor].length > 0) {
          round.mirror = { play: round.cursor };
          return "paused";
        }
        play.status = "resolved";
        pushResolve(state, play, { traded: false });
        round.cursor += 1;
        continue;
      }
      case "ember":
        state.players[actor].embers += 1;
        break;
    }
    play.status = "resolved";
    pushResolve(state, play);
    round.cursor += 1;
  }
  return "done";
}

/** Completes a paused Mirror. `give`/`take` both null declines. Validated by the caller. */
export function completeMirror(state: MatchState, give: string | null, take: string | null) {
  const round = state.round;
  if (!round.mirror) throw new Error("No Mirror is waiting");
  const play = round.queue[round.mirror.play];
  const actor = play.actor;
  const target = play.target!;
  const traded = give !== null && take !== null;
  if (traded) {
    const mine = round.hands[actor];
    const theirs = round.hands[target];
    mine[mine.indexOf(give)] = take;
    theirs[theirs.indexOf(take)] = give;
    const gave = { id: give, kind: kindOf(give) };
    const got = { id: take, kind: kindOf(take) };
    observe(state, actor, { kind: "trade", watch: round.watch, with: target, gave, got });
    observe(state, target, { kind: "trade", watch: round.watch, with: actor, gave: got, got: gave });
  }
  play.status = "resolved";
  pushResolve(state, play, { traded });
  round.mirror = null;
  round.cursor += 1;
}

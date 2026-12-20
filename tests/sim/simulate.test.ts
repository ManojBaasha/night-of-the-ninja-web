// Gameplay simulation campaign (docs/moonlit-game.md). Test driver only.
// Full run:   pnpm test:sim
// One match:  SIM_SEATS=7 SIM_SEED=42 pnpm test:sim
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AWARDS, RULES_VERSION, applyAction, initMatch, legalActions, requiredSeats, retireSeats, viewFor,
  type GameAction, type LegalAction, type MatchState, type PublicEvent,
} from "@/game";
import { below, seedRng, shuffled, type Rng } from "@/game/random";

const MAX_ROUNDS = 200;
const MAX_ACTIONS = 20_000;
const POLICIES = ["uniform", "aggressive", "passive", "bloc"] as const;
type Policy = (typeof POLICIES)[number];

const single = process.env.SIM_SEATS && process.env.SIM_SEED
  ? { seats: Number(process.env.SIM_SEATS), seed: Number(process.env.SIM_SEED) }
  : null;
const seedCount = Number(process.env.SIM_SEEDS ?? 1000);

type Outcome = {
  rounds: number;
  actions: number;
  final: MatchState;
  log: { userId: string; action: GameAction }[];
  coverage: Map<string, number>;
};

function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[below(rng, items.length)];
}

function choose(rng: Rng, policy: Policy, legal: LegalAction, blocTarget: string | null): GameAction {
  switch (legal.type) {
    case "COMMIT": {
      const passChance = policy === "passive" ? 0.6 : policy === "aggressive" ? 0.05 : 0.25;
      if (below(rng, 1000) < passChance * 1000 || legal.options.length === 0) return { type: "COMMIT", card: null, target: null };
      const preferred = policy === "aggressive"
        ? legal.options.filter(({ kind }) => kind === "ink" || kind === "mirror" || kind === "bell")
        : [];
      const option = pick(rng, preferred.length ? preferred : legal.options);
      return { type: "COMMIT", card: option.card, target: option.targets ? pick(rng, option.targets) : null };
    }
    case "TRADE":
      if (policy !== "aggressive" && below(rng, 2) === 0) return { type: "TRADE", give: null, take: null };
      return { type: "TRADE", give: pick(rng, legal.give), take: pick(rng, legal.take) };
    case "VOTE": {
      if (policy === "bloc" && blocTarget && legal.targets.includes(blocTarget)) return { type: "VOTE", target: blocTarget };
      if (below(rng, 6) === 0) return { type: "VOTE", target: null };
      return { type: "VOTE", target: pick(rng, legal.targets) };
    }
    case "CONTINUE":
      return { type: "CONTINUE" };
  }
}

/** Independent ember ledger from public events and true allegiances; does not use production scoring. */
function expectedRoundGain(events: readonly PublicEvent[], allegiance: readonly (string | null)[]) {
  const gain = allegiance.map(() => 0);
  for (const event of events) {
    if (event.type === "resolve" && event.kind === "ember" && event.outcome === "ok") gain[event.actor] += AWARDS.emberCharm;
    if (event.type !== "council") continue;
    const counts = new Map<number, number>();
    for (const vote of event.votes) if (vote.target !== null) counts.set(vote.target, (counts.get(vote.target) ?? 0) + 1);
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const exiled = ranked.length && ranked[0][1] >= 2 && (ranked.length === 1 || ranked[1][1] < ranked[0][1]) ? ranked[0][0] : null;
    expect(event.exiled).toBe(exiled);
    const side = exiled === null ? null : allegiance[exiled];
    allegiance.forEach((mine, seat) => {
      if (mine === null) return;
      if (side === "moth") {
        if (mine === "lantern") gain[seat] += 2;
        if (event.votes.some(({ voter, target }) => voter === seat && target === exiled)) gain[seat] += 1;
      } else if (side === "lantern") {
        if (mine === "moth") gain[seat] += 3;
      } else if (mine === "moth") gain[seat] += 2;
    });
  }
  return gain;
}

function checkInvariants(state: MatchState) {
  const round = state.round;
  const all = [...round.deck, ...round.hands.flat(), ...round.spent, ...round.queue.map(({ card }) => card)];
  expect(all.length).toBe(40);
  expect(new Set(all).size).toBe(40);
  const required = new Set(requiredSeats(state));
  state.players.forEach((player, seat) => {
    const legal = legalActions(state, player.id);
    if (required.has(seat)) expect(legal, `seat ${seat} required without a legal action`).not.toBeNull();
    else expect(legal).toBeNull();
    if (player.retired) expect(round.hands[seat]).toEqual([]);
  });
  if (state.phase === "ended") {
    const active = state.players.filter((p) => !p.retired).map((p) => p.embers);
    const top = Math.max(...active);
    expect(top).toBeGreaterThanOrEqual(10);
    expect(state.standings!.filter((s) => s.winner).every((s) => s.embers === top)).toBe(true);
  } else {
    expect(required.size).toBeGreaterThan(0);
  }
}

function play(seats: number, seed: number, options: { retireAt?: number } = {}): Outcome {
  const ids = Array.from({ length: seats }, (_, i) => `sim-${i}`);
  const decide = seedRng(`decide|${RULES_VERSION}|${seats}|${seed}`);
  const policy = POLICIES[seed % POLICIES.length];
  let state = initMatch(ids, `deal|${RULES_VERSION}|${seats}|${seed}`);
  const log: Outcome["log"] = [];
  const coverage = new Map<string, number>();
  const count = (key: string) => coverage.set(key, (coverage.get(key) ?? 0) + 1);
  let actions = 0;
  let lastRoundEmbers = state.players.map((p) => p.embers);
  let roundKey = `${state.round.number}:${state.barrier}`;
  let retired = false;
  let blocTarget: string | null = null;

  const closeRound = (s: MatchState) => {
    const gain = expectedRoundGain(s.round.events, s.round.allegiance);
    s.players.forEach((p, seat) => { if (!p.retired) expect(p.embers, `seat ${seat} ember ledger`).toBe(lastRoundEmbers[seat] + gain[seat]); });
    for (const event of s.round.events) {
      if (event.type === "resolve") count(`${event.kind}:${event.outcome}${event.fizzledBy ? `:${event.fizzledBy}` : ""}${event.traded ? ":trade" : ""}`);
      if (event.type === "council") count(event.exiled === null ? "exile:none" : `exile:${s.round.allegiance[event.exiled]}`);
    }
  };

  while (state.phase !== "ended") {
    if (state.round.number > MAX_ROUNDS || actions > MAX_ACTIONS) throw new Error(`Stalled: seats ${seats} seed ${seed}`);
    checkInvariants(state);
    if (state.phase === "vote" && `${state.round.number}:${state.barrier}` !== roundKey) {
      roundKey = `${state.round.number}:${state.barrier}`;
      const active = ids.filter((_, i) => !state.players[i].retired);
      blocTarget = pick(decide, active);
    }
    if (options.retireAt !== undefined && !retired && actions === options.retireAt) {
      const active = ids.filter((_, i) => !state.players[i].retired);
      const leaving = pick(decide, active);
      const before = state.barrier;
      state = retireSeats(state, [leaving], active.filter((id) => id !== leaving), `fresh|${seed}`);
      expect(state.barrier).toBeGreaterThan(before);
      retired = true;
      lastRoundEmbers = state.players.map((p) => p.embers);
      continue;
    }
    const required = shuffled(decide, requiredSeats(state));
    const seat = required[0];
    const userId = ids[seat];
    const legal = legalActions(state, userId)!;
    const action = choose(decide, policy, legal, blocTarget === userId ? null : blocTarget);

    // Duplicate or out-of-turn input must not change state or randomness.
    const bystander = state.players.findIndex((p, s) => !p.retired && !required.includes(s));
    if (bystander >= 0 && below(decide, 4) === 0) {
      const frozen = JSON.stringify(state);
      expect(applyAction(state, ids[bystander], action).ok).toBe(false);
      expect(JSON.stringify(state)).toBe(frozen);
    }

    const result = applyAction(state, userId, action);
    if (!result.ok) throw new Error(`Legal action rejected (${result.error}): seats ${seats} seed ${seed} action ${actions}`);
    const prev = state;
    state = result.state;
    log.push({ userId, action });
    actions += 1;
    const roundChanged = state.round !== prev.round && state.round.number !== prev.round.number;
    if (state.phase === "recap" && prev.phase === "vote") {
      closeRound(state);
      lastRoundEmbers = state.players.map((p) => p.embers);
    } else if (state.phase === "ended") {
      closeRound(state);
    } else if (roundChanged) {
      lastRoundEmbers = state.players.map((p) => p.embers);
    }
  }
  checkInvariants(state);
  return { rounds: state.round.number, actions, final: state, log, coverage };
}

function replay(seats: number, seed: number, log: Outcome["log"]) {
  let state = initMatch(Array.from({ length: seats }, (_, i) => `sim-${i}`), `deal|${RULES_VERSION}|${seats}|${seed}`);
  for (const { userId, action } of log) {
    const result = applyAction(state, userId, action);
    if (!result.ok) throw new Error("Replay diverged");
    state = result.state;
  }
  return state;
}

const counts = single ? [single.seats] : [4, 5, 6, 7, 8, 9, 10, 11];

describe("simulation campaign", () => {
  it(`completes ${single ? "one replayed match" : `${counts.length * seedCount} matches`} without stalls or invariant failures`, () => {
    const report: Record<string, string | number>[] = [];
    const coverage = new Map<string, number>();
    let longest = { rounds: 0, seats: 0, seed: 0 };
    for (const seats of counts) {
      let completed = 0;
      let totalRounds = 0;
      const seeds = single ? [single.seed] : Array.from({ length: seedCount }, (_, i) => i);
      for (const seed of seeds) {
        const outcome = play(seats, seed);
        completed += 1;
        totalRounds += outcome.rounds;
        if (outcome.rounds > longest.rounds) longest = { rounds: outcome.rounds, seats, seed };
        for (const [key, n] of outcome.coverage) coverage.set(key, (coverage.get(key) ?? 0) + n);
        if (seed % 100 === 0) {
          const again = replay(seats, seed, outcome.log);
          expect(again).toEqual(outcome.final);
          for (const p of outcome.final.players) expect(viewFor(again, p.id)).toEqual(viewFor(outcome.final, p.id));
        }
      }
      report.push({ seats, attempted: seeds.length, completed, stalled: 0, failed: 0, avgRounds: +(totalRounds / seeds.length).toFixed(2) });
      expect(completed).toBe(seeds.length);
    }
    const summary = { rulesVersion: RULES_VERSION, report, longest, coverage: Object.fromEntries([...coverage.entries()].sort()) };
    console.log(JSON.stringify(summary, null, 2));
    if (!single) {
      // Sanitized local evidence (ignored by Git).
      mkdirSync("test-results", { recursive: true });
      writeFileSync("test-results/sim-report.json", JSON.stringify(summary, null, 2));
    }
    if (!single) {
      for (const key of ["veil:ok", "mask:ok", "ink:ok", "lantern:ok", "bell:ok", "mirror:ok", "mirror:ok:trade", "ember:ok",
        "lantern:fizzled:veil", "lantern:fizzled:ink", "exile:moth", "exile:lantern", "exile:none"]) {
        expect(coverage.get(key) ?? 0, `coverage ${key}`).toBeGreaterThan(0);
      }
    }
  });
});

describe.skipIf(Boolean(single))("retirement simulations (counted separately)", () => {
  it("completes matches after a permanent exit at a random step", () => {
    const rows: Record<string, number>[] = [];
    for (let seats = 5; seats <= 11; seats++) {
      let completed = 0;
      for (let seed = 0; seed < 100; seed++) {
        const outcome = play(seats, 10_000 + seed, { retireAt: (seed * 7) % 60 });
        expect(outcome.final.players.filter((p) => p.retired)).toHaveLength(1);
        expect(outcome.final.standings!.find((s) => outcome.final.players[s.seat].retired)!.place).toBeNull();
        completed += 1;
      }
      rows.push({ seats, attempted: 100, completed });
    }
    console.log(JSON.stringify(rows));
    mkdirSync("test-results", { recursive: true });
    writeFileSync("test-results/sim-retire-report.json", JSON.stringify(rows, null, 2));
  });
});

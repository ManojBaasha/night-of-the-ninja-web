import {
  RULES_VERSION,
  apply,
  cardSpec,
  createHmacEntropy,
  houseSpec,
  init,
  invariantViolations,
  legalActions,
  retire,
  viewFor,
  type Action,
  type Choice,
  type Entropy,
  type LegalAction,
  type LiveMatch,
  type MatchState,
  type SeatId,
} from "@/game";

export const POLICIES = ["uniform", "aggressive", "passive", "nested"] as const;
export type Policy = (typeof POLICIES)[number];

export const LIMITS = { automatic: 1_000, rounds: 200, commands: 50_000 } as const;
const MIDPOINT = 60;

export class DecisionRng {
  private state: number;
  constructor(seed: string) {
    let h = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
    this.state = h >>> 0;
  }
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  below(n: number): number {
    return Math.floor(this.next() * n);
  }
  pick<T>(items: readonly T[]): T {
    return items[this.below(items.length)];
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.below(i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }
}

export function dealEntropy(count: number, seed: number, suffix = "deal"): Entropy {
  const id = `sim:${RULES_VERSION}:${count}:${seed}:${suffix}`;
  return createHmacEntropy(id, id);
}

export function seatIds(count: number): SeatId[] {
  return Array.from({ length: count }, (_, i) => `seat-${String.fromCharCode(97 + i)}`);
}

const ATTACK_KINDS = new Set(["blindAssassin", "shinobi", "judge", "mirrorMonk", "martyr"]);
const NESTED_KINDS = new Set(["graveDigger", "shapeshifter", "mastermind", "spiritMerchant", "thief"]);

function preferred(cardIds: string[], kinds: Set<string>, rng: DecisionRng): string {
  const liked = cardIds.filter((id) => kinds.has(cardSpec(id).kind));
  return liked.length && rng.chance(0.8) ? rng.pick(liked) : rng.pick(cardIds);
}

export function chooseFor(legal: LegalAction, actor: SeatId, policy: Policy, rng: DecisionRng): Choice {
  switch (legal.type) {
    case "PICK":
      if (policy === "aggressive") return { type: "PICK", cardId: preferred(legal.cardIds, ATTACK_KINDS, rng) };
      if (policy === "nested") return { type: "PICK", cardId: preferred(legal.cardIds, NESTED_KINDS, rng) };
      return { type: "PICK", cardId: rng.pick(legal.cardIds) };
    case "DECLARE": {
      if (policy === "passive" && rng.chance(0.6)) return { type: "DECLARE", cardIds: [] };
      if (policy === "aggressive" || policy === "nested") return { type: "DECLARE", cardIds: [...legal.cardIds] };
      return { type: "DECLARE", cardIds: legal.cardIds.filter(() => rng.chance(0.5)) };
    }
    case "TARGET": {
      const others = legal.seatIds.filter((seat) => seat !== actor);
      if (policy === "aggressive" && others.length && rng.chance(0.9)) return { type: "TARGET", seatId: rng.pick(others) };
      return { type: "TARGET", seatId: rng.pick(legal.seatIds) };
    }
    case "PAIR": {
      const [a, b] = rng.shuffle(legal.seatIds);
      return { type: "PAIR", seatIds: [a, b] };
    }
    case "SWAP":
      return { type: "SWAP", yes: rng.chance(policy === "passive" ? 0.3 : 0.5) };
    case "EXPOSE":
      return { type: "EXPOSE", yes: rng.chance(policy === "passive" ? 0.3 : 0.5) };
    case "STRIKE":
      return { type: "STRIKE", yes: rng.chance(policy === "aggressive" ? 0.95 : policy === "passive" ? 0.2 : 0.5) };
    case "RECOVER": {
      const option = rng.pick(legal.options);
      const mode =
        policy === "nested" && option.modes.includes("immediate") && rng.chance(0.85)
          ? "immediate"
          : rng.pick(option.modes);
      return { type: "RECOVER", cardId: option.cardId, mode };
    }
    case "INSPECT": {
      if (legal.tokens.length && rng.chance(0.5)) {
        const target = rng.pick(legal.tokens);
        return { type: "INSPECT", seatId: target.seatId, item: "token", tokenHandle: rng.pick(target.tokenHandles) };
      }
      return { type: "INSPECT", seatId: rng.pick(legal.houseSeatIds), item: "house" };
    }
    case "TRADE":
      if (legal.giveHandles.length && legal.takeHandles.length && rng.chance(policy === "passive" ? 0.2 : 0.6)) {
        return {
          type: "TRADE",
          exchange: "swap",
          giveHandle: rng.pick(legal.giveHandles),
          takeHandle: rng.pick(legal.takeHandles),
        };
      }
      return { type: "TRADE", exchange: "none" };
    case "STEAL":
      if (legal.targets.length && rng.chance(policy === "passive" ? 0.3 : 0.8)) {
        const target = rng.pick(legal.targets);
        return { type: "STEAL", steal: "take", seatId: target.seatId, tokenHandle: rng.pick(target.tokenHandles) };
      }
      return { type: "STEAL", steal: "none" };
    case "REACT":
      if (legal.cardIds.length && rng.chance(policy === "passive" ? 0.3 : policy === "aggressive" ? 0.95 : 0.6)) {
        return { type: "REACT", react: "card", cardId: rng.pick(legal.cardIds) };
      }
      return { type: "REACT", react: "pass" };
    case "CONTINUE":
      return { type: "CONTINUE" };
    default: {
      const unreachable: never = legal;
      throw new Error(`unknown legal action ${JSON.stringify(unreachable)}`);
    }
  }
}

// Independent of the engine's prompt helper: the actor set implied by the
// phase and the raw pending frame.
export function requiredActors(s: LiveMatch): SeatId[] {
  const phase = s.phase;
  switch (phase.kind) {
    case "draft":
      return s.zones.ring.filter((seat) => phase.picks[seat] == null);
    case "declare":
      return s.zones.ring.filter((seat) => s.zones.alive[seat] && phase.submissions[seat] == null);
    case "resolve": {
      const frame = s.zones.effects.at(-1);
      if (!frame) return [];
      if (frame.step === "lethal.react") return [frame.target];
      if (["graveDigger.sample", "thief.reveal", "judge.reveal", "awaitChild"].includes(frame.step)) return [];
      return [frame.actor];
    }
    case "reveal":
      return [];
    case "recap":
      return s.zones.ring.filter((seat) => !phase.confirmed[seat]);
    default: {
      const unreachable: never = phase;
      throw new Error(`unknown phase ${JSON.stringify(unreachable)}`);
    }
  }
}

export type RevealSnapshot = {
  ring: SeatId[];
  seats: { seatId: SeatId; faction: string; rank: number | null; alive: boolean; mastermind: boolean }[];
  counts: Record<SeatId, number>;
  points: Record<SeatId, number>;
  frozenPoints: Record<SeatId, number>;
  activeSeats: SeatId[];
};

function snapshotReveal(s: Readonly<LiveMatch>): RevealSnapshot {
  const points = (ids: string[]) => ids.reduce((sum, id) => sum + s.tokens.values[id], 0);
  return {
    ring: [...s.zones.ring],
    seats: s.zones.ring.map((seat) => {
      const house = houseSpec(s.zones.houses[seat]);
      return {
        seatId: seat,
        faction: house.faction,
        rank: house.rank,
        alive: s.zones.alive[seat],
        mastermind: s.zones.hands[seat].some((card) => cardSpec(card.cardId).kind === "mastermind"),
      };
    }),
    counts: Object.fromEntries(s.zones.ring.map((seat) => [seat, (s.tokens.owned[seat] ?? []).length])),
    points: Object.fromEntries(
      s.zones.ring.map((seat) => [seat, points((s.tokens.owned[seat] ?? []).map((token) => token.tokenId))]),
    ),
    frozenPoints: Object.fromEntries(Object.entries(s.tokens.frozen).map(([seat, ids]) => [seat, points(ids)])),
    activeSeats: s.seats.filter((seat) => seat.active).map((seat) => seat.seatId),
  };
}

// Written from the rules text without production scoring helpers.
export function expectedRecipients(snapshot: RevealSnapshot): SeatId[] {
  const seats = snapshot.seats;
  const alive = seats.filter((seat) => seat.alive);
  const holder = alive.find((seat) => seat.mastermind);
  const result = new Set<SeatId>();
  const addRonin = () => alive.filter((seat) => seat.faction === "ronin").forEach((seat) => result.add(seat.seatId));
  if (holder) {
    if (holder.faction === "ronin") result.add(holder.seatId);
    else {
      seats.filter((seat) => seat.faction === holder.faction).forEach((seat) => result.add(seat.seatId));
      addRonin();
    }
  } else {
    const ranks = (faction: string) =>
      alive.filter((seat) => seat.faction === faction).map((seat) => seat.rank as number).sort((a, b) => a - b);
    const crane = ranks("crane");
    const lotus = ranks("lotus");
    let winner: string | null = null;
    for (let i = 0; i < Math.max(crane.length, lotus.length) && !winner; i++) {
      if (crane[i] === undefined) winner = "lotus";
      else if (lotus[i] === undefined) winner = "crane";
      else if (crane[i] !== lotus[i]) winner = crane[i] < lotus[i] ? "crane" : "lotus";
    }
    if (!winner) alive.forEach((seat) => result.add(seat.seatId));
    else {
      seats.filter((seat) => seat.faction === winner).forEach((seat) => result.add(seat.seatId));
      addRonin();
    }
  }
  return snapshot.ring.filter((seat) => result.has(seat));
}

export type MatchReport = {
  count: number;
  seed: number;
  policy: Policy;
  outcome: "completed" | "void" | "stalled" | "failed";
  rounds: number;
  commands: number;
  probes: number;
  error?: string;
  accepted: { seat: SeatId; action: Action }[];
  coverage: Record<string, number>;
  finalState?: MatchState;
};

function bump(coverage: Record<string, number>, key: string) {
  coverage[key] = (coverage[key] ?? 0) + 1;
}

class SimFailure extends Error {
  constructor(message: string, readonly stalled = false) {
    super(message);
  }
}

function fail(message: string): never {
  throw new SimFailure(message);
}

type ProbeKind = "stale" | "duplicate" | "wrongSeat" | "illegal";

function probe(state: LiveMatch, entropy: Entropy, rng: DecisionRng, required: SeatId[], coverage: Record<string, number>) {
  const before = JSON.stringify(state);
  const cursor = state.entropy.cursor;
  const kinds: ProbeKind[] = ["stale", "wrongSeat", "illegal"];
  const ring = state.zones.ring;
  const submitted = ring.filter((seat) => !required.includes(seat));
  if (submitted.length && state.phase.kind !== "resolve") kinds.push("duplicate");
  const kind = rng.pick(kinds);
  const actor = required[0];
  const legal = legalActions(state, actor)[0];
  let seat = actor;
  let action: Action;
  switch (kind) {
    case "stale":
      action = { stepId: `stale-${state.step.id}`, choice: chooseFor(legal, actor, "uniform", rng) };
      break;
    case "duplicate":
      seat = rng.pick(submitted);
      action = { stepId: state.step.id, choice: chooseFor(legal, actor, "uniform", rng) };
      break;
    case "wrongSeat": {
      const others = ring.filter((s) => !required.includes(s));
      seat = others.length ? rng.pick(others) : "seat-unknown";
      action = { stepId: state.step.id, choice: chooseFor(legal, actor, "uniform", rng) };
      break;
    }
    case "illegal":
      action = { stepId: state.step.id, choice: illegalChoice(legal) };
      break;
  }
  let threw = false;
  try {
    apply(state, seat, action, entropy);
  } catch {
    threw = true;
  }
  if (!threw) fail(`probe ${kind} was accepted`);
  if (JSON.stringify(state) !== before || state.entropy.cursor !== cursor) fail(`probe ${kind} mutated state`);
  bump(coverage, `probe:${kind}`);
}

function illegalChoice(legal: LegalAction): Choice {
  switch (legal.type) {
    case "PICK":
      return { type: "PICK", cardId: "ninja-not-a-card" };
    case "DECLARE":
      return { type: "DECLARE", cardIds: ["ninja-mastermind", "ninja-mastermind"] };
    case "TARGET":
      return { type: "TARGET", seatId: "seat-nobody" };
    case "PAIR":
      return { type: "PAIR", seatIds: [legal.seatIds[0], legal.seatIds[0]] };
    case "RECOVER":
      return { type: "RECOVER", cardId: "ninja-not-sampled", mode: "keep" };
    case "INSPECT":
      return { type: "INSPECT", seatId: "seat-nobody", item: "house" };
    case "TRADE":
      return { type: "TRADE", exchange: "swap", giveHandle: "t-forged", takeHandle: "t-forged" };
    case "STEAL":
      return { type: "STEAL", steal: "take", seatId: "seat-nobody", tokenHandle: "t-forged" };
    case "REACT":
      return { type: "REACT", react: "card", cardId: "ninja-spy-1" };
    case "SWAP":
    case "EXPOSE":
    case "STRIKE":
    case "CONTINUE":
      return { type: "PICK", cardId: "ninja-spy-1" };
    default: {
      const unreachable: never = legal;
      throw new Error(String(unreachable));
    }
  }
}

function checkRoundEvents(s: { events: LiveMatch["events"] }, coverage: Record<string, number>) {
  const dead = new Set<SeatId>();
  let lastPriority = 0;
  for (const event of s.events) {
    switch (event.kind) {
      case "declarationsRevealed":
        lastPriority = 0;
        break;
      case "resolving": {
        if (dead.has(event.seatId)) fail(`dead actor ${event.seatId} resolved ${event.cardId}`);
        const spec = cardSpec(event.cardId);
        if (!event.nested) {
          if ((spec.priority ?? 0) < lastPriority) fail("priority order violated");
          lastPriority = spec.priority ?? 0;
        } else bump(coverage, `nested:${spec.kind}`);
        bump(coverage, `effect:${spec.kind}`);
        break;
      }
      case "died":
        if (dead.has(event.seatId)) fail(`double death ${event.seatId}`);
        dead.add(event.seatId);
        bump(coverage, event.by === event.seatId ? "death:self" : "death:other");
        break;
      case "reaction":
        bump(coverage, `reaction:${cardSpec(event.cardId).kind}`);
        break;
      case "recovered":
        bump(coverage, event.played ? "recover:immediate" : "recover:keep");
        break;
      case "nightEnded":
        if (event.early) bump(coverage, "night:endedEarly");
        break;
      case "awards":
        bump(coverage, `award:${event.outcome.kind}${event.outcome.kind === "override" ? `:${event.outcome.house}` : ""}`);
        break;
      case "houseCovered":
        bump(coverage, "shapeshifter:coveredExposed");
        break;
      case "tokensExchanged":
        bump(coverage, "trade:swap");
        break;
      case "tokenMoved":
        if (event.cause === "steal") bump(coverage, "thief:steal");
        break;
      default:
        break;
    }
  }
}

export type RunOptions = {
  count: number;
  seed: number;
  probeRate?: number;
  forfeitAt?: number;
  replay?: boolean;
};

export function runMatch(options: RunOptions): MatchReport {
  const { count, seed } = options;
  const policy = POLICIES[seed % POLICIES.length];
  const rng = new DecisionRng(`sim:${RULES_VERSION}:${count}:${seed}:decide`);
  let entropy = dealEntropy(count, seed);
  const seats = seatIds(count);
  const coverage: Record<string, number> = {};
  const accepted: MatchReport["accepted"] = [];
  const report: MatchReport = { count, seed, policy, outcome: "failed", rounds: 0, commands: 0, probes: 0, accepted, coverage };
  const stepIds = new Set<string>();
  let reveal: RevealSnapshot | null = null;
  let autoCount = 0;
  let fingerprints = new Set<string>();
  const onAutomaticStep = (s: Readonly<LiveMatch>) => {
    autoCount += 1;
    if (autoCount > LIMITS.automatic) throw new SimFailure("automatic transition limit", true);
    const print = `${s.entropy.cursor}|${s.eventSeq}|${s.round}|${JSON.stringify(s.phase)}|${JSON.stringify(s.zones.effects)}|${s.zones.queue.length}`;
    if (fingerprints.has(print)) throw new SimFailure("repeated automatic state", true);
    fingerprints.add(print);
    if (s.phase.kind === "reveal") reveal = snapshotReveal(s);
  };
  const resetAuto = () => {
    autoCount = 0;
    fingerprints = new Set();
  };
  let state: MatchState;
  let midpoint: { index: number; state: MatchState } | null = null;
  try {
    resetAuto();
    state = init(seats, entropy, { onAutomaticStep });
    while (state.status === "live") {
      const s: LiveMatch = state;
      if (report.commands > LIMITS.commands) throw new SimFailure("command limit", true);
      if (s.round > LIMITS.rounds) throw new SimFailure("round limit", true);
      const violations = invariantViolations(s);
      if (violations.length) fail(`invariants: ${violations.join("; ")}`);
      if (!s.step.open) fail("live state not at input");
      stepIds.add(s.step.id);
      const required = requiredActors(s);
      if (!required.length) fail("no required actor at input");
      for (const seat of s.seats) {
        const legal = legalActions(s, seat.seatId);
        if (required.includes(seat.seatId) && legal.length !== 1) fail(`required ${seat.seatId} lacks a permitted response`);
        if (!required.includes(seat.seatId) && legal.length) fail(`unrequired ${seat.seatId} offered actions`);
      }
      if (accepted.length === MIDPOINT && options.replay) midpoint = { index: MIDPOINT - 1, state: s };
      if (rng.chance(options.probeRate ?? 0.03)) {
        probe(s, entropy, rng, required, coverage);
        report.probes += 1;
      }
      if (options.forfeitAt !== undefined && report.commands === options.forfeitAt) {
        const departing = rng.pick(s.zones.ring);
        const fresh = dealEntropy(count, seed, `forfeit-${report.commands}`);
        bump(coverage, `forfeit:${s.phase.kind}`);
        resetAuto();
        state = retire(s, [departing], fresh, { onAutomaticStep });
        entropy = fresh;
        report.commands += 1;
        continue;
      }
      const actor = rng.pick(required);
      const legal = legalActions(s, actor)[0];
      bump(coverage, `input:${legal.type}`);
      const choice = chooseFor(legal, actor, policy, rng);
      const action: Action = { stepId: s.step.id, choice };
      const previousStep = s.step.id;
      reveal = null;
      resetAuto();
      const next = apply(s, actor, action, entropy, { onAutomaticStep });
      accepted.push({ seat: actor, action });
      report.commands += 1;
      if (next.status === "live" && next.step.id !== previousStep && stepIds.has(next.step.id)) {
        fail("step id reused");
      }
      if (next.status === "live" && next.step.id === previousStep && requiredActors(next).length >= required.length) {
        fail("accepted input did not progress");
      }
      if (reveal) verifyScoring(reveal, next, coverage);
      if (next.status === "live" && next.phase.kind === "recap" && s.phase.kind !== "recap") checkRoundEvents(next, coverage);
      if (next.status === "completed") checkRoundEvents(next, coverage);
      state = next;
    }
    report.outcome = state.status === "completed" ? "completed" : "void";
    report.rounds = state.status === "completed" ? state.round : report.rounds;
    report.finalState = state;
    if (options.replay) verifyReplay(report, seats, midpoint);
  } catch (error) {
    report.outcome = error instanceof SimFailure && error.stalled ? "stalled" : "failed";
    report.error = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  }
  return report;
}

function verifyScoring(snapshot: RevealSnapshot, after: MatchState, coverage: Record<string, number>) {
  const expected = expectedRecipients(snapshot);
  const recap = after.status === "completed" ? after.finalRecap : after.status === "live" && after.phase.kind === "recap" ? after.phase.recap : null;
  if (!recap) fail("reveal did not reach recap or terminal state");
  if (JSON.stringify(recap.recipients) !== JSON.stringify(expected)) {
    fail(`award recipients ${recap.recipients.join(",")} expected ${expected.join(",")}`);
  }
  for (const seat of snapshot.ring) {
    const delta = recap.tokenCounts[seat] - snapshot.counts[seat];
    if (delta !== (expected.includes(seat) ? 1 : 0)) fail(`award count delta for ${seat}`);
  }
  const pointsAfter: Record<SeatId, number> =
    after.status === "completed"
      ? Object.fromEntries(after.standings.map((standing) => [standing.seatId, standing.points]))
      : Object.fromEntries(
          snapshot.ring.map((seat) => [
            seat,
            (after as LiveMatch).tokens.owned[seat].reduce((sum, token) => sum + (after as LiveMatch).tokens.values[token.tokenId], 0),
          ]),
        );
  for (const seat of snapshot.ring) {
    const delta = pointsAfter[seat] - snapshot.points[seat];
    if (expected.includes(seat) ? ![2, 3, 4].includes(delta) : delta !== 0) fail(`award value delta ${delta} for ${seat}`);
  }
  const max = Math.max(...snapshot.activeSeats.map((seat) => pointsAfter[seat]));
  const winners = snapshot.activeSeats.filter((seat) => pointsAfter[seat] === max);
  if (max >= 10) {
    if (after.status !== "completed") fail("qualifying maximum did not end match");
    const won = after.standings.filter((standing) => standing.won).map((standing) => standing.seatId);
    if (JSON.stringify(won.sort()) !== JSON.stringify([...winners].sort())) fail("winner set mismatch");
    for (const standing of after.standings) {
      if (standing.forfeited) {
        if (standing.place !== null || standing.won) fail("forfeit placed");
        continue;
      }
      const place = 1 + snapshot.activeSeats.filter((seat) => pointsAfter[seat] > standing.points).length;
      if (standing.place !== place) fail("shared place mismatch");
    }
    bump(coverage, winners.length > 1 ? "victory:shared" : "victory:single");
  } else if (after.status !== "live") {
    fail("match ended below 10");
  }
}

function sameProjections(a: MatchState, b: MatchState, seats: SeatId[]) {
  return seats.every((seat) => JSON.stringify(viewFor(a, seat)) === JSON.stringify(viewFor(b, seat)));
}

// Replays the accepted inputs from the same seeds and compares the
// mid-match and final states and every viewer's projection.
function verifyReplay(report: MatchReport, seats: SeatId[], midpoint: { index: number; state: MatchState } | null) {
  const entropy = dealEntropy(report.count, report.seed);
  let state = init(seats, entropy);
  report.accepted.forEach(({ seat, action }, index) => {
    state = apply(state, seat, action, entropy);
    if (midpoint && index === midpoint.index) {
      if (JSON.stringify(state) !== JSON.stringify(midpoint.state)) fail("replay midpoint state differs");
      if (!sameProjections(state, midpoint.state, seats)) fail("replay midpoint projection differs");
    }
  });
  if (JSON.stringify(state) !== JSON.stringify(report.finalState)) fail("replay final state differs");
  if (!sameProjections(state, report.finalState as MatchState, seats)) fail("replay final projection differs");
}

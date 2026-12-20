import type { Action, Choice, LegalAction } from "./actions";
import {
  emit,
  handCards,
  isAlive,
  kindOf,
  livingSeats,
  makeCtx,
  observe,
  renewAllHandles,
  type Ctx,
} from "./context";
import { SUPPORTED_EFFECTS, advanceFrame, applyFrameChoice, frameNeedsInput, pushCardFrame } from "./effects";
import type { Entropy } from "./entropy";
import {
  ALL_HOUSE_IDS,
  ALL_NINJA_IDS,
  CORE_MANIFEST,
  assertValidManifest,
  cardSpec,
  houseSpec,
  preparedHouses,
} from "./manifest";
import { decideAwards, drawToken, standings, victors } from "./score";
import type { CompletedMatch, EffectFrame, LiveMatch, MatchState, Phase, RoundZones } from "./state";
import type { TokenValue } from "./types";
import {
  GameRuleError,
  MAX_SEATS,
  MIN_SEATS,
  NIGHT_PHASES,
  RULES_VERSION,
  assertNever,
  type CardId,
  type NightPhase,
  type SeatId,
} from "./types";

export type Prompt =
  | { kind: "draft" | "declare" | "recap"; required: SeatId[]; pending: SeatId[] }
  | { kind: "effect"; seat: SeatId; legal: LegalAction; frame: EffectFrame };

export type AdvanceOptions = {
  // Read-only instrumentation hook for test drivers, called after every
  // automatic transition.
  onAutomaticStep?: (state: Readonly<LiveMatch>) => void;
};

// Automatic transitions are bounded by the finite queue and phase sequence;
// exceeding this indicates an engine defect, never a player limit.
const AUTOMATIC_GUARD = 10_000;

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function requireLive(state: MatchState): LiveMatch {
  if (state.status !== "live") throw new GameRuleError("MATCH_NOT_LIVE");
  return state;
}

export function currentPrompt(s: LiveMatch): Prompt | null {
  const phase = s.phase;
  switch (phase.kind) {
    case "draft": {
      const required = [...s.zones.ring];
      const pending = required.filter((seat) => phase.picks[seat] == null);
      return pending.length ? { kind: "draft", required, pending } : null;
    }
    case "declare": {
      const required = livingSeats(s);
      const pending = required.filter((seat) => phase.submissions[seat] == null);
      return pending.length ? { kind: "declare", required, pending } : null;
    }
    case "resolve": {
      const frame = s.zones.effects.at(-1);
      if (!frame) return null;
      const input = frameNeedsInput(s, frame);
      return input ? { kind: "effect", seat: input.seat, legal: input.legal, frame } : null;
    }
    case "reveal":
      return null;
    case "recap": {
      const required = [...s.zones.ring];
      const pending = required.filter((seat) => !phase.confirmed[seat]);
      return pending.length ? { kind: "recap", required, pending } : null;
    }
    default:
      return assertNever(phase);
  }
}

function emptyZones(): RoundZones {
  return {
    ring: [],
    houses: {},
    houseBox: [],
    alive: {},
    locked: [],
    publicHouse: {},
    unused: [],
    packets: {},
    hands: {},
    discard: [],
    table: [],
    queue: [],
    effects: [],
    deaths: [],
    awards: {},
  };
}

export function takeCheckpoint(s: LiveMatch) {
  s.checkpoint = {
    round: s.round,
    stack: [...s.tokens.stack],
    spares: [...s.tokens.spares],
    owned: Object.fromEntries(
      Object.entries(s.tokens.owned).map(([seat, pile]) => [seat, pile.map((token) => token.tokenId)]),
    ),
    sparesReleased: s.tokens.sparesReleased,
    batches: [...s.tokens.batches],
    stats: clone(s.stats),
  };
}

// Reset life, locks, observations and cards, then redeal Houses and all 33
// Ninja to the active seats in fixed seat order.
export function startRound(ctx: Ctx, round: number) {
  const s = ctx.s;
  s.round = round;
  takeCheckpoint(s);
  const zones = emptyZones();
  zones.ring = s.seats.filter((seat) => seat.active).map((seat) => seat.seatId);
  const count = zones.ring.length;
  const prepared = preparedHouses(count);
  const houses = ctx.rng.shuffle(prepared);
  zones.houseBox = ALL_HOUSE_IDS.filter((id) => !prepared.includes(id));
  const deck = ctx.rng.shuffle(ALL_NINJA_IDS);
  zones.ring.forEach((seat, i) => {
    zones.houses[seat] = houses[i];
    zones.alive[seat] = true;
    zones.publicHouse[seat] = null;
    zones.packets[seat] = deck.slice(i * 3, i * 3 + 3);
    zones.hands[seat] = [];
  });
  zones.unused = deck.slice(count * 3);
  s.zones = zones;
  renewAllHandles(ctx);
  s.observations = [];
  s.events = [];
  for (const seat of zones.ring) observe(ctx, seat, "deal", { kind: "house", subject: seat, houseId: zones.houses[seat] });
  emit(ctx, { kind: "roundStarted", round, seats: count });
  s.phase = { kind: "draft", pick: 1, picks: Object.fromEntries(zones.ring.map((seat) => [seat, null])) };
  s.step.open = false;
}

export function init(seatUserIds: readonly string[], entropy: Entropy, options: AdvanceOptions = {}): MatchState {
  assertValidManifest(CORE_MANIFEST, SUPPORTED_EFFECTS);
  if (
    !Array.isArray(seatUserIds) ||
    seatUserIds.length < MIN_SEATS ||
    seatUserIds.length > MAX_SEATS ||
    seatUserIds.some((id) => typeof id !== "string" || !id) ||
    new Set(seatUserIds).size !== seatUserIds.length
  ) {
    throw new GameRuleError("INVALID_SETUP");
  }
  const values = Object.fromEntries(
    [...CORE_MANIFEST.honor, ...CORE_MANIFEST.spareHonor].map((token) => [token.id, token.value]),
  );
  const s: LiveMatch = {
    status: "live",
    rulesVersion: RULES_VERSION,
    seats: seatUserIds.map((seatId, i) => ({ seatId, seatNo: i + 1, active: true })),
    entropy: { streamId: entropy.streamId, cursor: 0 },
    retiredStreams: [],
    step: { id: "", open: false, seq: 0 },
    round: 0,
    tokens: {
      stack: [],
      spares: CORE_MANIFEST.spareHonor.map((token) => token.id),
      owned: Object.fromEntries(seatUserIds.map((seat) => [seat, []])),
      frozen: {},
      values,
      sparesReleased: false,
      batches: [],
      nextBatchSerial: 1,
    },
    stats: Object.fromEntries(seatUserIds.map((seat) => [seat, { rounds: 0, survived: 0, eliminations: 0 }])),
    checkpoint: { round: 0, stack: [], spares: [], owned: {}, sparesReleased: false, batches: [], stats: {} },
    zones: emptyZones(),
    phase: { kind: "reveal" },
    events: [],
    eventSeq: 0,
    observations: [],
    observationSeq: 0,
    diagnostics: { reserve: [] },
  };
  const ctx = makeCtx(s, entropy);
  s.tokens.stack = ctx.rng.shuffle(CORE_MANIFEST.honor.map((token) => token.id));
  startRound(ctx, 1);
  return run(ctx, options);
}

function resolveDraft(ctx: Ctx, phase: Extract<Phase, { kind: "draft" }>) {
  const zones = ctx.s.zones;
  const remaining: Record<SeatId, CardId[]> = {};
  for (const seat of zones.ring) {
    const pick = phase.picks[seat] as CardId;
    zones.hands[seat].push({ cardId: pick, status: "held", recovered: false });
    remaining[seat] = zones.packets[seat].filter((id) => id !== pick);
  }
  if (phase.pick === 1) {
    // Pass the two remaining cards together to the next seat modulo N.
    zones.ring.forEach((seat, i) => {
      zones.packets[zones.ring[(i + 1) % zones.ring.length]] = remaining[seat];
    });
    emit(ctx, { kind: "draftPassed" });
    ctx.s.phase = { kind: "draft", pick: 2, picks: Object.fromEntries(zones.ring.map((seat) => [seat, null])) };
  } else {
    for (const seat of zones.ring) {
      zones.discard.push(...remaining[seat]);
      zones.packets[seat] = [];
    }
    emit(ctx, { kind: "draftComplete" });
    openDeclare(ctx, "spy");
  }
}

function openDeclare(ctx: Ctx, night: NightPhase) {
  ctx.s.phase = {
    kind: "declare",
    night,
    submissions: Object.fromEntries(livingSeats(ctx.s).map((seat) => [seat, null])),
  };
}

function resolveDeclarations(ctx: Ctx, phase: Extract<Phase, { kind: "declare" }>) {
  const zones = ctx.s.zones;
  const played: { cardId: CardId; seatId: SeatId }[] = [];
  for (const seat of zones.ring) {
    const declared = new Set(phase.submissions[seat] ?? []);
    const keep = [];
    for (const card of zones.hands[seat]) {
      if (declared.has(card.cardId)) {
        played.push({ cardId: card.cardId, seatId: seat });
        continue;
      }
      if (card.status === "held" && cardSpec(card.cardId).phase === phase.night) card.status = "expired";
      keep.push(card);
    }
    zones.hands[seat] = keep;
  }
  played.sort((a, b) => (cardSpec(a.cardId).priority as number) - (cardSpec(b.cardId).priority as number));
  for (const entry of played) zones.table.push({ ...entry, status: "queued", via: "declared" });
  zones.queue = played.map((entry) => entry.cardId);
  const playedSeats = new Set(played.map((entry) => entry.seatId));
  const passed = zones.ring.filter((seat) => seat in phase.submissions && !playedSeats.has(seat));
  emit(ctx, { kind: "declarationsRevealed", night: phase.night, cards: played, passed });
  ctx.s.phase = { kind: "resolve", night: phase.night };
}

function endNight(ctx: Ctx, early: boolean) {
  for (const cardId of ctx.s.zones.queue) {
    const entry = ctx.s.zones.table.find((card) => card.cardId === cardId);
    if (entry) {
      entry.status = "cancelled";
      emit(ctx, { kind: "cancelled", cardId, seatId: entry.seatId });
    }
  }
  ctx.s.zones.queue = [];
  emit(ctx, { kind: "nightEnded", early });
  ctx.s.phase = { kind: "reveal" };
}

function stepResolve(ctx: Ctx, night: NightPhase) {
  const zones = ctx.s.zones;
  if (zones.effects.length) return advanceFrame(ctx);
  if (!livingSeats(ctx.s).length) return endNight(ctx, true);
  const next = zones.queue.shift();
  if (next) {
    const entry = zones.table.find((card) => card.cardId === next);
    if (!entry) throw new GameRuleError("INVARIANT", "queued card missing");
    if (!isAlive(ctx.s, entry.seatId)) {
      entry.status = "cancelled";
      emit(ctx, { kind: "cancelled", cardId: next, seatId: entry.seatId });
      return;
    }
    return pushCardFrame(ctx, next, entry.seatId, false);
  }
  const index = NIGHT_PHASES.indexOf(night);
  if (index === NIGHT_PHASES.length - 1) return endNight(ctx, false);
  return openDeclare(ctx, NIGHT_PHASES[index + 1]);
}

function completeMatch(ctx: Ctx, recap: CompletedMatch["finalRecap"]): CompletedMatch {
  const s = ctx.s;
  // Completed state keeps only public results; hidden cards, observations
  // and entropy are discarded.
  return {
    status: "completed",
    rulesVersion: s.rulesVersion,
    seats: clone(s.seats),
    round: s.round,
    step: { id: ctx.rng.hex(4) },
    standings: standings(s),
    finalRecap: recap,
    events: clone(s.events),
    diagnostics: clone(s.diagnostics),
  };
}

function reveal(ctx: Ctx): CompletedMatch | null {
  const s = ctx.s;
  const zones = s.zones;
  const revealed: Record<SeatId, string> = {};
  for (const seat of livingSeats(s)) {
    zones.publicHouse[seat] = zones.houses[seat];
    revealed[seat] = zones.houses[seat];
    emit(ctx, { kind: "houseRevealed", seatId: seat, houseId: zones.houses[seat], cause: "reveal" });
  }
  let mastermind: SeatId | null = null;
  for (const seat of livingSeats(s)) {
    const card = handCards(s, seat).find((entry) => kindOf(entry.cardId) === "mastermind");
    if (!card) continue;
    mastermind = seat;
    zones.hands[seat] = handCards(s, seat).filter((entry) => entry !== card);
    zones.table.push({ cardId: card.cardId, seatId: seat, status: "flipped", via: "reveal" });
    emit(ctx, { kind: "mastermindRevealed", seatId: seat, cardId: card.cardId });
  }
  const { outcome, recipients } = decideAwards(
    zones.ring.map((seat) => {
      const house = houseSpec(zones.houses[seat]);
      return {
        seatId: seat,
        faction: house.faction,
        rank: house.rank,
        alive: isAlive(s, seat),
        holdsMastermind: seat === mastermind,
      };
    }),
  );
  for (const seat of recipients) {
    const tokenId = drawToken(ctx, seat);
    (zones.awards[seat] ??= []).push(tokenId);
    emit(ctx, { kind: "tokenMoved", from: "supply", to: seat, cause: "award" });
  }
  emit(ctx, { kind: "awards", outcome, recipients });
  for (const seat of zones.ring) {
    s.stats[seat].rounds += 1;
    if (isAlive(s, seat)) s.stats[seat].survived += 1;
  }
  const awards: Record<string, TokenValue[]> = {};
  for (const seat of recipients) {
    awards[seat] = (zones.awards[seat] ?? []).map((tokenId) => s.tokens.values[tokenId]);
  }
  const summary = {
    outcome,
    recipients,
    revealed,
    mastermind,
    tokenCounts: Object.fromEntries(zones.ring.map((seat) => [seat, (s.tokens.owned[seat] ?? []).length])),
    awards,
  };
  if (victors(s).length) return completeMatch(ctx, summary);
  s.phase = { kind: "recap", recap: summary, confirmed: Object.fromEntries(zones.ring.map((seat) => [seat, false])) };
  return null;
}

// One automatic transition. Returns a completed match when scoring ends it.
function automaticStep(ctx: Ctx): CompletedMatch | null {
  const phase = ctx.s.phase;
  switch (phase.kind) {
    case "draft":
      resolveDraft(ctx, phase);
      return null;
    case "declare":
      if (!livingSeats(ctx.s).length) endNight(ctx, true);
      else resolveDeclarations(ctx, phase);
      return null;
    case "resolve":
      stepResolve(ctx, phase.night);
      return null;
    case "reveal":
      return reveal(ctx);
    case "recap":
      startRound(ctx, ctx.s.round + 1);
      return null;
    default:
      return assertNever(phase);
  }
}

export function run(ctx: Ctx, options: AdvanceOptions = {}): MatchState {
  for (let i = 0; i < AUTOMATIC_GUARD; i++) {
    const s = ctx.s;
    if (currentPrompt(s)) {
      if (!s.step.open) s.step = { id: ctx.rng.hex(4), open: true, seq: s.step.seq + 1 };
      return s;
    }
    s.step.open = false;
    const completed = automaticStep(ctx);
    if (completed) return completed;
    options.onAutomaticStep?.(ctx.s);
  }
  throw new GameRuleError("ENGINE_STALLED");
}

export function advanceUntilInput(state: MatchState, entropy: Entropy, options: AdvanceOptions = {}): MatchState {
  if (state.status !== "live") return state;
  if (state.step.open && currentPrompt(state)) return state;
  return run(makeCtx(clone(state), entropy), options);
}

export function legalActions(state: MatchState, actorSeatId: SeatId): LegalAction[] {
  if (state.status !== "live" || !state.step.open) return [];
  const prompt = currentPrompt(state);
  if (!prompt) return [];
  switch (prompt.kind) {
    case "draft":
      return prompt.pending.includes(actorSeatId)
        ? [{ type: "PICK", cardIds: [...state.zones.packets[actorSeatId]] }]
        : [];
    case "declare": {
      if (!prompt.pending.includes(actorSeatId) || state.phase.kind !== "declare") return [];
      const night = state.phase.night;
      const cardIds = handCards(state, actorSeatId)
        .filter((card) => card.status === "held" && cardSpec(card.cardId).phase === night)
        .map((card) => card.cardId);
      return [{ type: "DECLARE", cardIds }];
    }
    case "recap":
      return prompt.pending.includes(actorSeatId) ? [{ type: "CONTINUE" }] : [];
    case "effect":
      return prompt.seat === actorSeatId ? [clone(prompt.legal)] : [];
    default:
      return assertNever(prompt);
  }
}

function validateEnvelope(s: LiveMatch, actor: SeatId, action: Action): Prompt {
  if (!action || typeof action !== "object" || !action.choice || typeof action.choice !== "object") {
    throw new GameRuleError("WRONG_CHOICE");
  }
  const seat = s.seats.find((entry) => entry.seatId === actor);
  if (!seat) throw new GameRuleError("UNKNOWN_SEAT");
  if (!seat.active) throw new GameRuleError("SEAT_UNAVAILABLE");
  if (!s.step.open) throw new GameRuleError("NOT_AT_INPUT");
  if (action.stepId !== s.step.id) throw new GameRuleError("STALE_STEP");
  const prompt = currentPrompt(s);
  if (!prompt) throw new GameRuleError("NOT_AT_INPUT");
  if (prompt.kind === "effect") {
    if (prompt.seat !== actor) throw new GameRuleError("NOT_REQUIRED");
  } else {
    if (!prompt.required.includes(actor)) throw new GameRuleError("NOT_REQUIRED");
    if (!prompt.pending.includes(actor)) throw new GameRuleError("ALREADY_SUBMITTED");
  }
  return prompt;
}

function commitChoice(ctx: Ctx, actor: SeatId, choice: Choice, prompt: Prompt) {
  const s = ctx.s;
  const phase = s.phase;
  switch (prompt.kind) {
    case "draft": {
      if (choice.type !== "PICK" || phase.kind !== "draft") throw new GameRuleError("WRONG_CHOICE");
      if (typeof choice.cardId !== "string" || !s.zones.packets[actor].includes(choice.cardId)) {
        throw new GameRuleError("ILLEGAL_CHOICE", "pick");
      }
      phase.picks[actor] = choice.cardId;
      return;
    }
    case "declare": {
      if (choice.type !== "DECLARE" || phase.kind !== "declare") throw new GameRuleError("WRONG_CHOICE");
      const ids = choice.cardIds;
      if (!Array.isArray(ids) || new Set(ids).size !== ids.length) throw new GameRuleError("ILLEGAL_CHOICE", "declare");
      const eligible = handCards(s, actor)
        .filter((card) => card.status === "held" && cardSpec(card.cardId).phase === phase.night)
        .map((card) => card.cardId);
      if (!ids.every((id) => eligible.includes(id))) throw new GameRuleError("ILLEGAL_CHOICE", "declare");
      phase.submissions[actor] = [...ids].sort();
      return;
    }
    case "recap": {
      if (choice.type !== "CONTINUE" || phase.kind !== "recap") throw new GameRuleError("WRONG_CHOICE");
      phase.confirmed[actor] = true;
      return;
    }
    case "effect":
      applyFrameChoice(ctx, choice);
      s.step.open = false;
      return;
    default:
      return assertNever(prompt);
  }
}

// Validates a submission against the current barrier. Rejections throw a
// GameRuleError and leave the input state and its entropy cursor untouched.
export function apply(
  state: MatchState,
  actorSeatId: SeatId,
  action: Action,
  entropy: Entropy,
  options: AdvanceOptions = {},
): MatchState {
  const live = requireLive(state);
  if (entropy.streamId !== live.entropy.streamId) throw new GameRuleError("ENTROPY_MISMATCH");
  const prompt = validateEnvelope(live, actorSeatId, action);
  const ctx = makeCtx(clone(live), entropy);
  commitChoice(ctx, actorSeatId, action.choice, prompt);
  return run(ctx, options);
}

import type { Choice, LegalAction, RecoverMode } from "./actions";
import {
  emit,
  handCards,
  isAlive,
  kindOf,
  livingSeats,
  moveToken,
  observe,
  ownedTokens,
  type Ctx,
} from "./context";
import { cardSpec } from "./manifest";
import { drawToken } from "./score";
import type { EffectFrame, LiveMatch } from "./state";
import {
  CARD_KINDS,
  GameRuleError,
  NIGHT_PHASES,
  assertNever,
  type CardId,
  type CardKind,
  type NightPhase,
  type SeatId,
} from "./types";

// Every card kind must have a dispatch entry; the manifest validator rejects
// inventory referencing anything else.
const FIRST_STEP: Record<CardKind, EffectFrame["step"] | "trigger"> = {
  spy: "spy.target",
  mystic: "mystic.target",
  shapeshifter: "shapeshifter.pair",
  graveDigger: "graveDigger.sample",
  troublemaker: "troublemaker.target",
  spiritMerchant: "spiritMerchant.inspect",
  thief: "thief.reveal",
  judge: "judge.reveal",
  blindAssassin: "blindAssassin.target",
  shinobi: "shinobi.target",
  mirrorMonk: "trigger",
  martyr: "trigger",
  mastermind: "trigger",
};

export const SUPPORTED_EFFECTS: readonly CardKind[] = CARD_KINDS.filter((kind) => FIRST_STEP[kind]);

export type FrameInput = { seat: SeatId; legal: LegalAction };

function others(s: LiveMatch, actor: SeatId) {
  return s.zones.ring.filter((seat) => seat !== actor);
}

function reactionCards(s: LiveMatch, seat: SeatId): CardId[] {
  return handCards(s, seat)
    .filter((card) => card.status === "held")
    .map((card) => card.cardId)
    .filter((id) => {
      const kind = kindOf(id);
      return kind === "mirrorMonk" || kind === "martyr";
    });
}

function stealTargets(s: LiveMatch, actor: SeatId) {
  const own = ownedTokens(s, actor).length;
  return others(s, actor)
    .filter((seat) => ownedTokens(s, seat).length > own)
    .map((seat) => ({ seatId: seat, tokenHandles: ownedTokens(s, seat).map((t) => t.handle) }));
}

function recoverModes(cardId: CardId): RecoverMode[] {
  return cardSpec(cardId).phase === "special" ? ["keep"] : ["immediate", "keep"];
}

// The pending input for the top frame, or null when the frame advances
// automatically. Target lists may be empty only for automatic finishes.
export function frameInput(s: LiveMatch, frame: EffectFrame): FrameInput | null {
  switch (frame.step) {
    case "spy.target":
    case "mystic.target":
    case "troublemaker.target":
      return { seat: frame.actor, legal: { type: "TARGET", seatIds: others(s, frame.actor) } };
    case "shapeshifter.pair":
      return { seat: frame.actor, legal: { type: "PAIR", seatIds: [...s.zones.ring] } };
    case "shapeshifter.swap":
      return { seat: frame.actor, legal: { type: "SWAP" } };
    case "graveDigger.sample":
    case "thief.reveal":
    case "judge.reveal":
    case "awaitChild":
      return null;
    case "graveDigger.recover":
      return {
        seat: frame.actor,
        legal: { type: "RECOVER", options: frame.sample.map((cardId) => ({ cardId, modes: recoverModes(cardId) })) },
      };
    case "troublemaker.expose":
      return { seat: frame.actor, legal: { type: "EXPOSE" } };
    case "spiritMerchant.inspect": {
      const targets = others(s, frame.actor);
      return {
        seat: frame.actor,
        legal: {
          type: "INSPECT",
          houseSeatIds: targets,
          tokens: targets
            .filter((seat) => ownedTokens(s, seat).length > 0)
            .map((seat) => ({ seatId: seat, tokenHandles: ownedTokens(s, seat).map((t) => t.handle) })),
        },
      };
    }
    case "spiritMerchant.trade": {
      const give = ownedTokens(s, frame.actor).map((t) => t.handle);
      const take = ownedTokens(s, frame.target).map((t) => t.handle);
      const possible = give.length > 0 && take.length > 0;
      return {
        seat: frame.actor,
        legal: { type: "TRADE", giveHandles: possible ? give : [], takeHandles: possible ? take : [] },
      };
    }
    case "thief.steal":
      return { seat: frame.actor, legal: { type: "STEAL", targets: stealTargets(s, frame.actor) } };
    case "judge.target":
    case "blindAssassin.target":
    case "shinobi.target":
      return { seat: frame.actor, legal: { type: "TARGET", seatIds: livingSeats(s) } };
    case "shinobi.strike":
      return { seat: frame.actor, legal: { type: "STRIKE" } };
    case "lethal.react":
      return { seat: frame.target, legal: { type: "REACT", cardIds: reactionCards(s, frame.target) } };
    default:
      return assertNever(frame);
  }
}

export function frameNeedsInput(s: LiveMatch, frame: EffectFrame): FrameInput | null {
  const input = frameInput(s, frame);
  if (!input) return null;
  if ((input.legal.type === "TARGET" || input.legal.type === "PAIR") && input.legal.seatIds.length < (input.legal.type === "PAIR" ? 2 : 1)) {
    return null;
  }
  return input;
}

function top(ctx: Ctx): EffectFrame {
  const frame = ctx.s.zones.effects.at(-1);
  if (!frame) throw new GameRuleError("INVARIANT", "no pending effect");
  return frame;
}

function replaceTop(ctx: Ctx, frame: EffectFrame) {
  ctx.s.zones.effects[ctx.s.zones.effects.length - 1] = frame;
}

function tableCard(ctx: Ctx, cardId: CardId) {
  const card = ctx.s.zones.table.find((entry) => entry.cardId === cardId);
  if (!card) throw new GameRuleError("INVARIANT", "card not on table");
  return card;
}

function finishCardFrame(ctx: Ctx, cardId: CardId) {
  ctx.s.zones.effects.pop();
  tableCard(ctx, cardId).status = "resolved";
  emit(ctx, { kind: "effectEnded", cardId });
}

export function pushCardFrame(ctx: Ctx, cardId: CardId, actor: SeatId, nested: boolean) {
  const kind = kindOf(cardId);
  const step = FIRST_STEP[kind];
  if (step === "trigger") throw new GameRuleError("INVARIANT", "special cards are never queued");
  tableCard(ctx, cardId).status = "resolving";
  emit(ctx, { kind: "resolving", cardId, seatId: actor, nested });
  ctx.s.zones.effects.push({ step, cardId, actor } as EffectFrame);
}

export function kill(ctx: Ctx, victim: SeatId, killer: SeatId) {
  const zones = ctx.s.zones;
  if (!isAlive(ctx.s, victim)) throw new GameRuleError("INVARIANT", "double death");
  zones.alive[victim] = false;
  zones.deaths.push(victim);
  emit(ctx, { kind: "died", seatId: victim, by: killer });
  if (killer !== victim) ctx.s.stats[killer].eliminations += 1;
  // V1: unresolved queued cards of a dead actor are cancelled and stay public.
  const remaining: CardId[] = [];
  for (const cardId of zones.queue) {
    const entry = tableCard(ctx, cardId);
    if (entry.seatId === victim) {
      entry.status = "cancelled";
      emit(ctx, { kind: "cancelled", cardId, seatId: victim });
    } else {
      remaining.push(cardId);
    }
  }
  zones.queue = remaining;
}

function openLethal(ctx: Ctx, frame: EffectFrame & { cardId: CardId; actor: SeatId }, target: SeatId) {
  emit(ctx, { kind: "attempt", cardId: frame.cardId, attacker: frame.actor, target });
  replaceTop(ctx, { step: "awaitChild", cardId: frame.cardId, actor: frame.actor });
  ctx.s.zones.effects.push({ step: "lethal.react", cardId: frame.cardId, attacker: frame.actor, target });
}

function currentNight(s: LiveMatch): NightPhase {
  if (s.phase.kind !== "resolve") throw new GameRuleError("INVARIANT", "effects resolve only at night");
  return s.phase.night;
}

function revealOwnHouse(ctx: Ctx, seat: SeatId, cause: "thief" | "judge") {
  const houseId = ctx.s.zones.houses[seat];
  ctx.s.zones.publicHouse[seat] = houseId;
  emit(ctx, { kind: "houseRevealed", seatId: seat, houseId, cause });
}

// Runs one automatic transition of the top frame.
export function advanceFrame(ctx: Ctx) {
  const frame = top(ctx);
  const s = ctx.s;
  switch (frame.step) {
    case "graveDigger.sample": {
      const pool = [...s.zones.discard];
      const sample: CardId[] = [];
      while (sample.length < 2 && pool.length) sample.push(pool.splice(ctx.rng.below(pool.length), 1)[0]);
      if (!sample.length) return finishCardFrame(ctx, frame.cardId);
      replaceTop(ctx, { step: "graveDigger.recover", cardId: frame.cardId, actor: frame.actor, sample });
      return;
    }
    case "thief.reveal":
      revealOwnHouse(ctx, frame.actor, "thief");
      replaceTop(ctx, { step: "thief.steal", cardId: frame.cardId, actor: frame.actor });
      return;
    case "judge.reveal":
      revealOwnHouse(ctx, frame.actor, "judge");
      replaceTop(ctx, { step: "judge.target", cardId: frame.cardId, actor: frame.actor });
      return;
    case "awaitChild":
      return finishCardFrame(ctx, frame.cardId);
    case "spy.target":
    case "mystic.target":
    case "shapeshifter.pair":
    case "troublemaker.target":
    case "judge.target":
    case "blindAssassin.target":
    case "shinobi.target":
      // No legal candidate: finish without effect, mandatory flips already done.
      if (frameNeedsInput(s, frame)) throw new GameRuleError("INVARIANT", "frame awaits input");
      return finishCardFrame(ctx, frame.cardId);
    case "shapeshifter.swap":
    case "graveDigger.recover":
    case "troublemaker.expose":
    case "spiritMerchant.inspect":
    case "spiritMerchant.trade":
    case "thief.steal":
    case "shinobi.strike":
    case "lethal.react":
      throw new GameRuleError("INVARIANT", "frame awaits input");
    default:
      return assertNever(frame);
  }
}

function illegal(detail: string): never {
  throw new GameRuleError("ILLEGAL_CHOICE", detail);
}

function expectType<T extends Choice["type"]>(choice: Choice, type: T): Extract<Choice, { type: T }> {
  if (choice.type !== type) throw new GameRuleError("WRONG_CHOICE", `expected ${type}`);
  return choice as Extract<Choice, { type: T }>;
}

function expectTarget(choice: Choice, legal: LegalAction): SeatId {
  const target = expectType(choice, "TARGET");
  if (legal.type !== "TARGET" || typeof target.seatId !== "string" || !legal.seatIds.includes(target.seatId)) {
    illegal("target");
  }
  return target.seatId;
}

function expectYes(choice: Choice, type: "SWAP" | "EXPOSE" | "STRIKE"): boolean {
  const answer = expectType(choice, type);
  if (typeof answer.yes !== "boolean") illegal("yes/no");
  return answer.yes;
}

// Validates then applies one choice to the top frame.
export function applyFrameChoice(ctx: Ctx, choice: Choice) {
  const s = ctx.s;
  const frame = top(ctx);
  const input = frameNeedsInput(s, frame);
  if (!input) throw new GameRuleError("NOT_AT_INPUT");
  const legal = input.legal;
  switch (frame.step) {
    case "spy.target": {
      const target = expectTarget(choice, legal);
      emit(ctx, { kind: "targeted", cardId: frame.cardId, seatId: frame.actor, targets: [target] });
      observe(ctx, frame.actor, frame.cardId, { kind: "house", subject: target, houseId: s.zones.houses[target] });
      return finishCardFrame(ctx, frame.cardId);
    }
    case "mystic.target": {
      const target = expectTarget(choice, legal);
      emit(ctx, { kind: "targeted", cardId: frame.cardId, seatId: frame.actor, targets: [target] });
      const held = handCards(s, target);
      const cardId = held.length ? held[ctx.rng.below(held.length)].cardId : null;
      observe(ctx, frame.actor, frame.cardId, {
        kind: "mystic",
        subject: target,
        houseId: s.zones.houses[target],
        cardId,
      });
      return finishCardFrame(ctx, frame.cardId);
    }
    case "shapeshifter.pair": {
      const pair = expectType(choice, "PAIR");
      const ids = Array.isArray(pair.seatIds) ? pair.seatIds : [];
      if (legal.type !== "PAIR" || ids.length !== 2 || ids[0] === ids[1] || !ids.every((id) => legal.seatIds.includes(id))) {
        illegal("pair");
      }
      const subjects: [SeatId, SeatId] = [ids[0], ids[1]];
      emit(ctx, { kind: "targeted", cardId: frame.cardId, seatId: frame.actor, targets: [...subjects] });
      observe(ctx, frame.actor, frame.cardId, {
        kind: "pair",
        subjects,
        houseIds: [s.zones.houses[subjects[0]], s.zones.houses[subjects[1]]],
      });
      replaceTop(ctx, { step: "shapeshifter.swap", cardId: frame.cardId, actor: frame.actor, pair: subjects });
      return;
    }
    case "shapeshifter.swap": {
      const yes = expectYes(choice, "SWAP");
      const [a, b] = frame.pair;
      if (yes) [s.zones.houses[a], s.zones.houses[b]] = [s.zones.houses[b], s.zones.houses[a]];
      for (const seat of frame.pair) if (!s.zones.locked.includes(seat)) s.zones.locked.push(seat);
      const covered = frame.pair.filter((seat) => s.zones.publicHouse[seat] !== null);
      for (const seat of frame.pair) s.zones.publicHouse[seat] = null;
      if (covered.length) emit(ctx, { kind: "houseCovered", seatIds: covered });
      observe(ctx, frame.actor, frame.cardId, { kind: "swap", subjects: [a, b], swapped: yes });
      return finishCardFrame(ctx, frame.cardId);
    }
    case "graveDigger.recover": {
      const recover = expectType(choice, "RECOVER");
      const option = legal.type === "RECOVER" ? legal.options.find((o) => o.cardId === recover.cardId) : undefined;
      if (!option || !option.modes.includes(recover.mode)) illegal("recover");
      s.zones.discard = s.zones.discard.filter((id) => id !== recover.cardId);
      if (recover.mode === "keep") {
        const phase = cardSpec(recover.cardId).phase;
        const future = phase === "special" || NIGHT_PHASES.indexOf(phase) > NIGHT_PHASES.indexOf(currentNight(s));
        (s.zones.hands[frame.actor] ??= []).push({
          cardId: recover.cardId,
          status: future ? "held" : "expired",
          recovered: true,
        });
        emit(ctx, { kind: "recovered", cardId: frame.cardId, seatId: frame.actor, played: null });
        return finishCardFrame(ctx, frame.cardId);
      }
      s.zones.table.push({ cardId: recover.cardId, seatId: frame.actor, status: "queued", via: "recovered" });
      emit(ctx, { kind: "recovered", cardId: frame.cardId, seatId: frame.actor, played: recover.cardId });
      replaceTop(ctx, { step: "awaitChild", cardId: frame.cardId, actor: frame.actor });
      return pushCardFrame(ctx, recover.cardId, frame.actor, true);
    }
    case "troublemaker.target": {
      const target = expectTarget(choice, legal);
      emit(ctx, { kind: "targeted", cardId: frame.cardId, seatId: frame.actor, targets: [target] });
      observe(ctx, frame.actor, frame.cardId, { kind: "house", subject: target, houseId: s.zones.houses[target] });
      replaceTop(ctx, { step: "troublemaker.expose", cardId: frame.cardId, actor: frame.actor, target });
      return;
    }
    case "troublemaker.expose": {
      if (expectYes(choice, "EXPOSE")) {
        const houseId = s.zones.houses[frame.target];
        s.zones.publicHouse[frame.target] = houseId;
        emit(ctx, { kind: "houseRevealed", seatId: frame.target, houseId, cause: "troublemaker" });
      }
      return finishCardFrame(ctx, frame.cardId);
    }
    case "spiritMerchant.inspect": {
      const inspect = expectType(choice, "INSPECT");
      if (legal.type !== "INSPECT" || !legal.houseSeatIds.includes(inspect.seatId)) illegal("inspect target");
      if (inspect.item === "house") {
        observe(ctx, frame.actor, frame.cardId, {
          kind: "house",
          subject: inspect.seatId,
          houseId: s.zones.houses[inspect.seatId],
        });
      } else if (inspect.item === "token") {
        const token = ownedTokens(s, inspect.seatId).find((t) => t.handle === inspect.tokenHandle);
        if (!token) illegal("inspect token");
        observe(ctx, frame.actor, frame.cardId, {
          kind: "token",
          subject: inspect.seatId,
          handle: token.handle,
          value: s.tokens.values[token.tokenId],
        });
      } else {
        illegal("inspect item");
      }
      emit(ctx, { kind: "targeted", cardId: frame.cardId, seatId: frame.actor, targets: [inspect.seatId] });
      replaceTop(ctx, { step: "spiritMerchant.trade", cardId: frame.cardId, actor: frame.actor, target: inspect.seatId });
      return;
    }
    case "spiritMerchant.trade": {
      const trade = expectType(choice, "TRADE");
      if (trade.exchange === "swap") {
        if (legal.type !== "TRADE" || !legal.giveHandles.includes(trade.giveHandle) || !legal.takeHandles.includes(trade.takeHandle)) {
          illegal("trade");
        }
        moveToken(ctx, frame.actor, trade.giveHandle, frame.target);
        moveToken(ctx, frame.target, trade.takeHandle, frame.actor);
        emit(ctx, { kind: "tokensExchanged", seatIds: [frame.actor, frame.target] });
      } else if (trade.exchange !== "none") {
        illegal("trade");
      }
      return finishCardFrame(ctx, frame.cardId);
    }
    case "thief.steal": {
      const steal = expectType(choice, "STEAL");
      if (steal.steal === "take") {
        const target = legal.type === "STEAL" ? legal.targets.find((t) => t.seatId === steal.seatId) : undefined;
        if (!target || !target.tokenHandles.includes(steal.tokenHandle)) illegal("steal");
        moveToken(ctx, steal.seatId, steal.tokenHandle, frame.actor);
        emit(ctx, { kind: "tokenMoved", from: steal.seatId, to: frame.actor, cause: "steal" });
      } else if (steal.steal !== "none") {
        illegal("steal");
      }
      return finishCardFrame(ctx, frame.cardId);
    }
    case "judge.target": {
      const target = expectTarget(choice, legal);
      emit(ctx, { kind: "targeted", cardId: frame.cardId, seatId: frame.actor, targets: [target] });
      kill(ctx, target, frame.actor);
      return finishCardFrame(ctx, frame.cardId);
    }
    case "blindAssassin.target": {
      const target = expectTarget(choice, legal);
      return openLethal(ctx, frame, target);
    }
    case "shinobi.target": {
      const target = expectTarget(choice, legal);
      emit(ctx, { kind: "targeted", cardId: frame.cardId, seatId: frame.actor, targets: [target] });
      observe(ctx, frame.actor, frame.cardId, { kind: "house", subject: target, houseId: s.zones.houses[target] });
      replaceTop(ctx, { step: "shinobi.strike", cardId: frame.cardId, actor: frame.actor, target });
      return;
    }
    case "shinobi.strike": {
      if (!expectYes(choice, "STRIKE")) return finishCardFrame(ctx, frame.cardId);
      return openLethal(ctx, frame, frame.target);
    }
    case "lethal.react": {
      const react = expectType(choice, "REACT");
      if (react.react === "pass") {
        s.zones.effects.pop();
        return kill(ctx, frame.target, frame.attacker);
      }
      if (react.react !== "card" || legal.type !== "REACT" || !legal.cardIds.includes(react.cardId)) illegal("react");
      s.zones.hands[frame.target] = handCards(s, frame.target).filter((card) => card.cardId !== react.cardId);
      s.zones.table.push({ cardId: react.cardId, seatId: frame.target, status: "resolved", via: "reaction" });
      emit(ctx, { kind: "reaction", seatId: frame.target, cardId: react.cardId });
      s.zones.effects.pop();
      if (kindOf(react.cardId) === "mirrorMonk") return kill(ctx, frame.attacker, frame.target);
      drawToken(ctx, frame.target);
      emit(ctx, { kind: "tokenMoved", from: "supply", to: frame.target, cause: "martyr" });
      return kill(ctx, frame.target, frame.attacker);
    }
    case "graveDigger.sample":
    case "thief.reveal":
    case "judge.reveal":
    case "awaitChild":
      throw new GameRuleError("NOT_AT_INPUT");
    default:
      return assertNever(frame);
  }
}

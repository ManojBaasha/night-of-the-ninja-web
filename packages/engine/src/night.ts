import type { NightPhase, NinjaCard } from '@notn/shared';
import {
  addKnowledge,
  appendLog,
  bumpStepId,
  drawHonorToken,
  formatHouseCard,
  getLivingPlayers,
  getMatchingCardsForPhase,
  getPhaseLabel,
  getPlayer,
  getReactionCards,
  getValidTargetIds,
  isImmediatelyPlayableFromGraveDigger,
  isNightPhase,
  nextNightPhase,
  playerHonorTotal,
  playerStepDeadline,
  recordCardPlay,
} from './helpers.js';
import { nextInt, shuffle } from './rng.js';
import { enterHouseReveal } from './scoring.js';
import type { EngineResult, GameState } from './state.js';

export function startNightPhase(
  state: GameState,
  phase: NightPhase,
  nowMs: number,
): void {
  const round = state.round!;
  state.phase = phase;
  round.nightStep = 'ANNOUNCE';
  round.declaredCards = {};
  round.resolutionQueue = [];
  round.pendingAction = null;
  round.pendingReaction = null;
  state.deadline = nowMs + state.settings.phaseBeatMs;
  bumpStepId(state);

  appendLog(state, nowMs, `${getPhaseLabel(phase)} Phase begins.`);
}

export function enterDeclareStep(state: GameState, nowMs: number): void {
  const round = state.round!;
  round.nightStep = 'DECLARE';
  round.declaredCards = {};
  state.deadline = playerStepDeadline(state, nowMs, state.settings.declareMs);
  bumpStepId(state);

  // If zero living players remain, skip straight to PHASE_END beat (never instant skip)
  if (getLivingPlayers(state).length === 0) {
    enterPhaseEnd(state, nowMs);
  }
}

export function enterPhaseEnd(state: GameState, nowMs: number): void {
  const round = state.round!;
  round.nightStep = 'PHASE_END';
  round.pendingAction = null;
  round.pendingReaction = null;
  state.deadline = nowMs + state.settings.phaseBeatMs;
  bumpStepId(state);
}

export function handleDeclarePhaseCards(
  state: GameState,
  playerId: string,
  cardIds: string[],
  nowMs: number,
): EngineResult {
  if (!isNightPhase(state.phase) || !state.round || state.round.nightStep !== 'DECLARE') {
    return { ok: false, code: 'INVALID_PHASE', error: 'Not in Night DECLARE step.' };
  }

  const player = getPlayer(state, playerId);
  if (!player) {
    return { ok: false, code: 'UNKNOWN_PLAYER', error: 'Player not found.' };
  }
  if (!player.alive) {
    return { ok: false, code: 'PLAYER_DEAD', error: 'Dead players cannot declare cards.' };
  }
  if (state.round.declaredCards[playerId] !== undefined) {
    return { ok: false, code: 'ALREADY_DECLARED', error: 'Player already declared for this phase.' };
  }

  // Deduplicate check
  const uniqueIds = new Set(cardIds);
  if (uniqueIds.size !== cardIds.length) {
    return { ok: false, code: 'DUPLICATE_CARD', error: 'Duplicate card IDs in declaration.' };
  }

  const matchingCards = getMatchingCardsForPhase(player, state.phase);
  const matchingIds = new Set(matchingCards.map((c) => c.id));
  for (const id of cardIds) {
    if (!matchingIds.has(id)) {
      return {
        ok: false,
        code: 'INVALID_CARD',
        error: `Card ${id} is not in player hand or does not match phase ${state.phase}.`,
      };
    }
  }

  state.round.declaredCards[playerId] = [...cardIds];

  // Check if all living players have now declared
  const living = getLivingPlayers(state);
  const allDeclared = living.every((p) => state.round!.declaredCards[p.id] !== undefined);
  if (allDeclared) {
    finalizeDeclarations(state, nowMs);
  }

  return { ok: true, state };
}

export function finalizeDeclarations(state: GameState, nowMs: number): void {
  const round = state.round!;
  const phase = state.phase as NightPhase;

  // Auto-pass any living player who didn't respond before timeout
  for (const player of getLivingPlayers(state)) {
    if (round.declaredCards[player.id] === undefined) {
      round.declaredCards[player.id] = [];
    }
  }

  // Move all declared cards from hands to playedCards and enqueue in initiative order
  const queueItems: { playerId: string; seat: number; card: NinjaCard }[] = [];

  for (const player of state.players) {
    const ids = round.declaredCards[player.id] ?? [];
    for (const cardId of ids) {
      const idx = player.hand.findIndex((c) => c.id === cardId);
      if (idx === -1) continue;
      const [card] = player.hand.splice(idx, 1);
      if (!card) continue;
      round.playedCards.push({
        playerId: player.id,
        card,
        phase,
        resolved: false,
      });
      recordCardPlay(state, player.id, card.kind);
      queueItems.push({ playerId: player.id, seat: player.seat, card });
    }
  }

  // Sort strictly by initiative ascending (1 -> 6), deterministic seat fallback for custom decks
  queueItems.sort((a, b) => {
    const initA = a.card.initiative ?? 99;
    const initB = b.card.initiative ?? 99;
    if (initA !== initB) return initA - initB;
    return a.seat - b.seat;
  });

  round.resolutionQueue = queueItems.map(({ playerId, card }) => ({
    playerId,
    card,
  }));

  if (round.resolutionQueue.length === 0) {
    appendLog(state, nowMs, `No ${getPhaseLabel(phase)} cards were revealed.`);
    enterPhaseEnd(state, nowMs);
    return;
  }

  const summary = queueItems
    .map((q) => {
      const p = getPlayer(state, q.playerId)!;
      const num = q.card.initiative !== null ? ` #${q.card.initiative}` : '';
      return `${p.name} (${q.card.name}${num})`;
    })
    .join(', ');
  appendLog(state, nowMs, `Revealed in ${getPhaseLabel(phase)} Phase: ${summary}.`);

  round.nightStep = 'RESOLVE';
  advanceResolutionQueue(state, nowMs);
}

function markPlayedCardResolved(state: GameState, cardId: string, fizzled = false): void {
  const rec = state.round?.playedCards.find((r) => r.card.id === cardId && !r.resolved);
  if (rec) {
    rec.resolved = true;
    if (fizzled) rec.fizzled = true;
  }
}

export function advanceResolutionQueue(state: GameState, nowMs: number): void {
  const round = state.round!;
  round.pendingAction = null;
  round.pendingReaction = null;

  while (round.resolutionQueue.length > 0) {
    const next = round.resolutionQueue.shift()!;
    const actor = getPlayer(state, next.playerId);

    // Dead players cannot resolve queued cards
    if (!actor || !actor.alive) {
      markPlayedCardResolved(state, next.card.id, true);
      if (actor) {
        appendLog(
          state,
          nowMs,
          `${actor.name}'s ${next.card.name} could not resolve because they were killed.`,
        );
      }
      continue;
    }

    const card = next.card;
    round.nightStep = 'RESOLVE';

    switch (card.kind) {
      case 'SPY':
      case 'MYSTIC':
      case 'TROUBLEMAKER': {
        const targets = getValidTargetIds(state, actor.id, card.kind);
        if (targets.length === 0) {
          markPlayedCardResolved(state, card.id, true);
          continue;
        }
        round.pendingAction = {
          kind: 'PICK_TARGET',
          actorId: actor.id,
          card,
          cardKind: card.kind,
        };
        state.deadline = playerStepDeadline(state, nowMs, state.settings.resolveActionMs);
        bumpStepId(state);
        return;
      }

      case 'SHAPESHIFTER': {
        if (state.players.length < 2) {
          markPlayedCardResolved(state, card.id, true);
          continue;
        }
        round.pendingAction = {
          kind: 'PICK_TWO_TARGETS',
          actorId: actor.id,
          card,
        };
        state.deadline = playerStepDeadline(state, nowMs, state.settings.resolveActionMs);
        bumpStepId(state);
        return;
      }

      case 'GRAVE_DIGGER': {
        if (round.discard.length === 0) {
          markPlayedCardResolved(state, card.id, true);
          appendLog(
            state,
            nowMs,
            `${actor.name} played Grave Digger, but the discard pile was empty.`,
          );
          continue;
        }
        const shuffledDiscard = shuffle(round.discard, state.rngSeed);
        state.rngSeed = shuffledDiscard.nextSeed;
        const count = Math.min(2, shuffledDiscard.items.length);
        const offeredCards = shuffledDiscard.items.slice(0, count);
        round.discard = shuffledDiscard.items.slice(count);

        round.pendingAction = {
          kind: 'GRAVE_DIGGER_PICK',
          actorId: actor.id,
          card,
          offeredCards,
        };
        state.deadline = playerStepDeadline(state, nowMs, state.settings.resolveActionMs);
        bumpStepId(state);
        return;
      }

      case 'SPIRIT_MERCHANT': {
        const targets = getValidTargetIds(state, actor.id, 'SPIRIT_MERCHANT');
        if (targets.length === 0) {
          markPlayedCardResolved(state, card.id, true);
          continue;
        }
        round.pendingAction = {
          kind: 'SPIRIT_MERCHANT_PEEK',
          actorId: actor.id,
          card,
        };
        state.deadline = playerStepDeadline(state, nowMs, state.settings.resolveActionMs);
        bumpStepId(state);
        return;
      }

      case 'THIEF': {
        // Reveal actor's own House card immediately
        actor.houseRevealed = true;
        appendLog(
          state,
          nowMs,
          `${actor.name} (Thief) revealed their House: ${formatHouseCard(actor.houseCard!)}.`,
        );

        const targets = getValidTargetIds(state, actor.id, 'THIEF');
        if (targets.length === 0) {
          markPlayedCardResolved(state, card.id);
          appendLog(
            state,
            nowMs,
            `No player has more Honor tokens than ${actor.name}.`,
          );
          continue;
        }
        round.pendingAction = {
          kind: 'THIEF_STEAL',
          actorId: actor.id,
          card,
        };
        state.deadline = playerStepDeadline(state, nowMs, state.settings.resolveActionMs);
        bumpStepId(state);
        return;
      }

      case 'JUDGE': {
        // Reveal actor's own House card immediately
        actor.houseRevealed = true;
        appendLog(
          state,
          nowMs,
          `${actor.name} (Judge) revealed their House: ${formatHouseCard(actor.houseCard!)}.`,
        );
        const targets = getValidTargetIds(state, actor.id, 'JUDGE');
        if (targets.length === 0) {
          markPlayedCardResolved(state, card.id, true);
          appendLog(state, nowMs, `No living targets remain for ${actor.name}'s Judge.`);
          continue;
        }
        round.pendingAction = {
          kind: 'PICK_TARGET',
          actorId: actor.id,
          card,
          cardKind: 'JUDGE',
        };
        state.deadline = playerStepDeadline(state, nowMs, state.settings.resolveActionMs);
        bumpStepId(state);
        return;
      }

      case 'BLIND_ASSASSIN':
      case 'SHINOBI': {
        const targets = getValidTargetIds(state, actor.id, card.kind);
        if (targets.length === 0) {
          markPlayedCardResolved(state, card.id, true);
          appendLog(
            state,
            nowMs,
            `No living targets remain for ${actor.name}'s ${card.name}.`,
          );
          continue;
        }
        round.pendingAction = {
          kind: 'PICK_TARGET',
          actorId: actor.id,
          card,
          cardKind: card.kind,
        };
        state.deadline = playerStepDeadline(state, nowMs, state.settings.resolveActionMs);
        bumpStepId(state);
        return;
      }

      default: {
        markPlayedCardResolved(state, card.id, true);
        continue;
      }
    }
  }

  // Queue empty -> fixed PHASE_END beat
  enterPhaseEnd(state, nowMs);
}

function recordElimination(
  state: GameState,
  finalKillerId: string,
  victimId: string,
): void {
  // Exclude self-kills (including self-reflections and self-Martyr) from elimination stats
  if (finalKillerId === victimId) return;
  state.eliminations[finalKillerId] = (state.eliminations[finalKillerId] ?? 0) + 1;
}

function openReactionWindow(
  state: GameState,
  attackerId: string,
  targetId: string,
  sourceCard: NinjaCard,
  sourceCardKind: 'BLIND_ASSASSIN' | 'SHINOBI',
  nowMs: number,
): void {
  const round = state.round!;
  round.pendingAction = null;
  round.nightStep = 'REACT';
  round.pendingReaction = {
    attackerId,
    targetId,
    sourceCard,
    sourceCardKind,
  };
  state.deadline = playerStepDeadline(state, nowMs, state.settings.reactionMs);
  bumpStepId(state);

  const attacker = getPlayer(state, attackerId)!;
  const target = getPlayer(state, targetId)!;
  appendLog(
    state,
    nowMs,
    `${attacker.name} (${sourceCard.name}) targeted ${target.name} to KILL!`,
  );
}

export function handleSelectTarget(
  state: GameState,
  playerId: string,
  targetId: string,
  nowMs: number,
): EngineResult {
  const round = state.round;
  if (!round || round.nightStep !== 'RESOLVE' || round.pendingAction?.kind !== 'PICK_TARGET') {
    return { ok: false, code: 'INVALID_STEP', error: 'Not awaiting target selection.' };
  }
  const pending = round.pendingAction;
  if (pending.actorId !== playerId) {
    return { ok: false, code: 'NOT_ACTOR', error: 'It is not your turn to act.' };
  }

  const validTargets = getValidTargetIds(state, playerId, pending.cardKind);
  if (!validTargets.includes(targetId)) {
    return { ok: false, code: 'INVALID_TARGET', error: 'Invalid target selected.' };
  }

  const actor = getPlayer(state, playerId)!;
  const target = getPlayer(state, targetId)!;

  switch (pending.cardKind) {
    case 'SPY': {
      addKnowledge(state, actor, {
        kind: 'SPY_PEEK',
        targetId: target.id,
        houseCard: target.houseCard!,
      });
      appendLog(state, nowMs, `${actor.name} (Spy) inspected ${target.name}'s House.`);
      appendLog(
        state,
        nowMs,
        `Spy result: ${target.name} is ${formatHouseCard(target.houseCard!)}.`,
        { only: [actor.id] },
      );
      markPlayedCardResolved(state, pending.card.id);
      advanceResolutionQueue(state, nowMs);
      return { ok: true, state };
    }

    case 'MYSTIC': {
      let ninjaCard: NinjaCard | null = null;
      if (target.hand.length > 0) {
        const picked = nextInt(state.rngSeed, target.hand.length);
        state.rngSeed = picked.nextSeed;
        ninjaCard = target.hand[picked.value] ?? null;
      }
      addKnowledge(state, actor, {
        kind: 'MYSTIC_PEEK',
        targetId: target.id,
        houseCard: target.houseCard!,
        ninjaCard,
      });
      appendLog(
        state,
        nowMs,
        `${actor.name} (Mystic) inspected ${target.name}'s House and a Ninja card.`,
      );
      const cardMsg = ninjaCard
        ? `${ninjaCard.name}${ninjaCard.initiative !== null ? ` #${ninjaCard.initiative}` : ''}`
        : 'no unplayed Ninja cards';
      appendLog(
        state,
        nowMs,
        `Mystic result: ${target.name} is ${formatHouseCard(target.houseCard!)} and holds ${cardMsg}.`,
        { only: [actor.id] },
      );
      markPlayedCardResolved(state, pending.card.id);
      advanceResolutionQueue(state, nowMs);
      return { ok: true, state };
    }

    case 'TROUBLEMAKER': {
      addKnowledge(state, actor, {
        kind: 'TROUBLEMAKER_PEEK',
        targetId: target.id,
        houseCard: target.houseCard!,
        revealed: null,
      });
      round.pendingAction = {
        kind: 'DECIDE_REVEAL',
        actorId: actor.id,
        card: pending.card,
        targetId: target.id,
        houseCard: target.houseCard!,
      };
      state.deadline = playerStepDeadline(state, nowMs, state.settings.resolveActionMs);
      bumpStepId(state);
      appendLog(
        state,
        nowMs,
        `${actor.name} (Troublemaker) is inspecting ${target.name}'s House...`,
      );
      appendLog(
        state,
        nowMs,
        `Troublemaker peek: ${target.name} is ${formatHouseCard(target.houseCard!)}.`,
        { only: [actor.id] },
      );
      return { ok: true, state };
    }

    case 'JUDGE': {
      // Judge kills directly; Mirror Monks and Martyrs do NOT work on the Judge (even on self)
      target.alive = false;
      recordElimination(state, actor.id, target.id);
      appendLog(
        state,
        nowMs,
        actor.id === target.id
          ? `${actor.name} (Judge) killed themselves! (Reactions cannot stop the Judge.)`
          : `${actor.name} (Judge) killed ${target.name}! (Reactions cannot stop the Judge.)`,
      );
      markPlayedCardResolved(state, pending.card.id);
      advanceResolutionQueue(state, nowMs);
      return { ok: true, state };
    }

    case 'BLIND_ASSASSIN': {
      // Always open no-tell reaction window
      openReactionWindow(
        state,
        actor.id,
        target.id,
        pending.card,
        'BLIND_ASSASSIN',
        nowMs,
      );
      return { ok: true, state };
    }

    case 'SHINOBI': {
      addKnowledge(state, actor, {
        kind: 'SHINOBI_PEEK',
        targetId: target.id,
        houseCard: target.houseCard!,
        killed: null,
      });
      round.pendingAction = {
        kind: 'SHINOBI_DECIDE_KILL',
        actorId: actor.id,
        card: pending.card,
        targetId: target.id,
        houseCard: target.houseCard!,
      };
      state.deadline = playerStepDeadline(state, nowMs, state.settings.resolveActionMs);
      bumpStepId(state);
      appendLog(
        state,
        nowMs,
        `${actor.name} (Shinobi) is inspecting ${target.name}...`,
      );
      appendLog(
        state,
        nowMs,
        `Shinobi peek: ${target.name} is ${formatHouseCard(target.houseCard!)}.`,
        { only: [actor.id] },
      );
      return { ok: true, state };
    }
  }
}

export function handleSelectTwoTargets(
  state: GameState,
  playerId: string,
  targetAId: string,
  targetBId: string,
  nowMs: number,
): EngineResult {
  const round = state.round;
  if (
    !round ||
    round.nightStep !== 'RESOLVE' ||
    round.pendingAction?.kind !== 'PICK_TWO_TARGETS'
  ) {
    return { ok: false, code: 'INVALID_STEP', error: 'Not awaiting two-target selection.' };
  }
  const pending = round.pendingAction;
  if (pending.actorId !== playerId) {
    return { ok: false, code: 'NOT_ACTOR', error: 'It is not your turn to act.' };
  }
  if (targetAId === targetBId) {
    return { ok: false, code: 'SAME_TARGET', error: 'Must choose two distinct players.' };
  }

  const targetA = getPlayer(state, targetAId);
  const targetB = getPlayer(state, targetBId);
  if (!targetA || !targetB) {
    return { ok: false, code: 'INVALID_TARGET', error: 'Invalid target player.' };
  }

  const actor = getPlayer(state, playerId)!;
  addKnowledge(state, actor, {
    kind: 'SHAPESHIFTER_RESULT',
    targetAId,
    targetBId,
    houseA: targetA.houseCard!,
    houseB: targetB.houseCard!,
    swapped: null,
  });
  round.pendingAction = {
    kind: 'DECIDE_SWAP',
    actorId: playerId,
    card: pending.card,
    targetAId,
    targetBId,
    houseA: targetA.houseCard!,
    houseB: targetB.houseCard!,
  };
  state.deadline = playerStepDeadline(state, nowMs, state.settings.resolveActionMs);
  bumpStepId(state);

  appendLog(
    state,
    nowMs,
    `${actor.name} (Shapeshifter) selected ${targetA.name} and ${targetB.name}...`,
  );
  appendLog(
    state,
    nowMs,
    `Shapeshifter peek: ${targetA.name} is ${formatHouseCard(targetA.houseCard!)}, ${targetB.name} is ${formatHouseCard(targetB.houseCard!)}.`,
    { only: [playerId] },
  );

  return { ok: true, state };
}

export function handleShapeshifterDecide(
  state: GameState,
  playerId: string,
  swap: boolean,
  nowMs: number,
): EngineResult {
  const round = state.round;
  if (!round || round.nightStep !== 'RESOLVE' || round.pendingAction?.kind !== 'DECIDE_SWAP') {
    return { ok: false, code: 'INVALID_STEP', error: 'Not awaiting Shapeshifter decision.' };
  }
  const pending = round.pendingAction;
  if (pending.actorId !== playerId) {
    return { ok: false, code: 'NOT_ACTOR', error: 'It is not your turn to act.' };
  }

  const actor = getPlayer(state, playerId)!;
  const targetA = getPlayer(state, pending.targetAId)!;
  const targetB = getPlayer(state, pending.targetBId)!;

  if (swap) {
    const tmp = targetA.houseCard;
    targetA.houseCard = targetB.houseCard;
    targetB.houseCard = tmp;
  }

  // V1 lock: lock free inspection for BOTH selected seats even on no-swap to conceal the decision.
  // Also re-cover any previously exposed House (e.g. Grave Digger recovering Shapeshifter),
  // leaving prior public reveals in the log as history.
  targetA.houseInspectionLocked = true;
  targetB.houseInspectionLocked = true;
  targetA.houseRevealed = false;
  targetB.houseRevealed = false;

  round.shapeshifterActed = true;

  // Update the pending SHAPESHIFTER_RESULT entry recorded on target selection (or append if absent)
  let ssEntry = [...actor.knowledge]
    .reverse()
    .find(
      (k) =>
        k.kind === 'SHAPESHIFTER_RESULT' &&
        k.targetAId === targetA.id &&
        k.targetBId === targetB.id &&
        k.swapped === null,
    );
  if (ssEntry && ssEntry.kind === 'SHAPESHIFTER_RESULT') {
    ssEntry.swapped = swap;
  } else {
    ssEntry = addKnowledge(state, actor, {
      kind: 'SHAPESHIFTER_RESULT',
      targetAId: targetA.id,
      targetBId: targetB.id,
      houseA: pending.houseA,
      houseB: pending.houseB,
      swapped: swap,
    });
  }
  const ssSeq = Number.parseInt(ssEntry.id.replace('intel-', ''), 10) || state.nextSeq;
  round.shapeshifterTargetSeq[targetA.id] = ssSeq;
  round.shapeshifterTargetSeq[targetB.id] = ssSeq;

  // Public log intentionally hides whether they actually swapped
  appendLog(
    state,
    nowMs,
    `${actor.name} (Shapeshifter) inspected ${targetA.name} and ${targetB.name} and may have swapped their Houses.`,
  );
  appendLog(
    state,
    nowMs,
    swap
      ? `You swapped ${targetA.name}'s and ${targetB.name}'s Houses.`
      : `You chose not to swap ${targetA.name}'s and ${targetB.name}'s Houses.`,
    { only: [actor.id] },
  );

  markPlayedCardResolved(state, pending.card.id);
  advanceResolutionQueue(state, nowMs);
  return { ok: true, state };
}

export function handleGraveDiggerPick(
  state: GameState,
  playerId: string,
  cardId: string,
  playImmediately: boolean,
  nowMs: number,
): EngineResult {
  const round = state.round;
  if (
    !round ||
    round.nightStep !== 'RESOLVE' ||
    round.pendingAction?.kind !== 'GRAVE_DIGGER_PICK'
  ) {
    return { ok: false, code: 'INVALID_STEP', error: 'Not awaiting Grave Digger pick.' };
  }
  const pending = round.pendingAction;
  if (pending.actorId !== playerId) {
    return { ok: false, code: 'NOT_ACTOR', error: 'It is not your turn to act.' };
  }

  const pickedIdx = pending.offeredCards.findIndex((c) => c.id === cardId);
  if (pickedIdx === -1) {
    return { ok: false, code: 'INVALID_CARD', error: 'Selected card was not offered.' };
  }

  const pickedCard = pending.offeredCards[pickedIdx]!;
  if (playImmediately && !isImmediatelyPlayableFromGraveDigger(pickedCard)) {
    return {
      ok: false,
      code: 'CANNOT_PLAY_IMMEDIATELY',
      error: `${pickedCard.name} is a reaction/reveal card and must be kept in hand.`,
    };
  }

  const actor = getPlayer(state, playerId)!;

  // Return unpicked cards to discard pile
  for (const card of pending.offeredCards) {
    if (card.id !== pickedCard.id) {
      round.discard.push(card);
    }
  }

  addKnowledge(state, actor, {
    kind: 'GRAVE_DIGGER_PICK',
    pickedCard,
    playedImmediately: playImmediately,
  });

  markPlayedCardResolved(state, pending.card.id);

  if (playImmediately) {
    round.playedCards.push({
      playerId: actor.id,
      card: pickedCard,
      phase: state.phase,
      resolved: false,
    });
    recordCardPlay(state, actor.id, pickedCard.kind);
    // Push to front of resolution queue to resolve right now
    round.resolutionQueue.unshift({
      playerId: actor.id,
      card: pickedCard,
      fromGraveDigger: true,
    });
    appendLog(
      state,
      nowMs,
      `${actor.name} (Grave Digger) retrieved ${pickedCard.name} from the discard and plays it immediately!`,
    );
  } else {
    actor.hand.push(pickedCard);
    appendLog(
      state,
      nowMs,
      `${actor.name} (Grave Digger) kept a card from the discard pile for later.`,
    );
    appendLog(
      state,
      nowMs,
      `Grave Digger: you kept ${pickedCard.name} in your hand.`,
      { only: [actor.id] },
    );
  }

  advanceResolutionQueue(state, nowMs);
  return { ok: true, state };
}

export function handleTroublemakerDecide(
  state: GameState,
  playerId: string,
  reveal: boolean,
  nowMs: number,
): EngineResult {
  const round = state.round;
  if (!round || round.nightStep !== 'RESOLVE' || round.pendingAction?.kind !== 'DECIDE_REVEAL') {
    return { ok: false, code: 'INVALID_STEP', error: 'Not awaiting Troublemaker decision.' };
  }
  const pending = round.pendingAction;
  if (pending.actorId !== playerId) {
    return { ok: false, code: 'NOT_ACTOR', error: 'It is not your turn to act.' };
  }

  const actor = getPlayer(state, playerId)!;
  const target = getPlayer(state, pending.targetId)!;

  const tmEntry = [...actor.knowledge]
    .reverse()
    .find(
      (k) =>
        k.kind === 'TROUBLEMAKER_PEEK' &&
        k.targetId === target.id &&
        k.revealed === null,
    );
  if (tmEntry && tmEntry.kind === 'TROUBLEMAKER_PEEK') {
    tmEntry.revealed = reveal;
  } else {
    addKnowledge(state, actor, {
      kind: 'TROUBLEMAKER_PEEK',
      targetId: target.id,
      houseCard: pending.houseCard,
      revealed: reveal,
    });
  }

  if (reveal) {
    target.houseRevealed = true;
    appendLog(
      state,
      nowMs,
      `${actor.name} (Troublemaker) revealed ${target.name}'s House: ${formatHouseCard(target.houseCard!)}!`,
    );
  } else {
    appendLog(
      state,
      nowMs,
      `${actor.name} (Troublemaker) inspected ${target.name}'s House and kept it hidden.`,
    );
  }

  markPlayedCardResolved(state, pending.card.id);
  advanceResolutionQueue(state, nowMs);
  return { ok: true, state };
}

export function handleSpiritMerchantPeek(
  state: GameState,
  playerId: string,
  targetId: string,
  peekType: 'HOUSE' | 'TOKEN',
  tokenIndex: number | undefined,
  nowMs: number,
): EngineResult {
  const round = state.round;
  if (
    !round ||
    round.nightStep !== 'RESOLVE' ||
    round.pendingAction?.kind !== 'SPIRIT_MERCHANT_PEEK'
  ) {
    return { ok: false, code: 'INVALID_STEP', error: 'Not awaiting Spirit Merchant peek.' };
  }
  const pending = round.pendingAction;
  if (pending.actorId !== playerId) {
    return { ok: false, code: 'NOT_ACTOR', error: 'It is not your turn to act.' };
  }

  const validTargets = getValidTargetIds(state, playerId, 'SPIRIT_MERCHANT');
  if (!validTargets.includes(targetId)) {
    return { ok: false, code: 'INVALID_TARGET', error: 'Invalid target selected.' };
  }

  const actor = getPlayer(state, playerId)!;
  const target = getPlayer(state, targetId)!;

  let peekedHouse = null;
  let peekedTokenIndex: number | null = null;
  let peekedTokenValue = null;

  if (peekType === 'HOUSE') {
    peekedHouse = target.houseCard!;
    addKnowledge(state, actor, {
      kind: 'SPIRIT_MERCHANT_HOUSE',
      targetId: target.id,
      houseCard: peekedHouse,
    });
    appendLog(
      state,
      nowMs,
      `${actor.name} (Spirit Merchant) inspected ${target.name}'s House.`,
    );
    appendLog(
      state,
      nowMs,
      `Spirit Merchant peek: ${target.name} is ${formatHouseCard(peekedHouse)}.`,
      { only: [actor.id] },
    );
  } else {
    if (target.tokens.length === 0) {
      return {
        ok: false,
        code: 'NO_TOKENS',
        error: 'Target has no Honor tokens to peek at.',
      };
    }
    const idx = tokenIndex ?? 0;
    if (idx < 0 || idx >= target.tokens.length) {
      return { ok: false, code: 'INVALID_TOKEN_INDEX', error: 'Invalid token index.' };
    }
    const tok = target.tokens[idx]!;
    peekedTokenIndex = idx;
    peekedTokenValue = tok.value;
    addKnowledge(state, actor, {
      kind: 'SPIRIT_MERCHANT_TOKEN',
      targetId: target.id,
      tokenIndex: idx,
      tokenValue: tok.value,
    });
    appendLog(
      state,
      nowMs,
      `${actor.name} (Spirit Merchant) inspected one of ${target.name}'s Honor tokens.`,
    );
    appendLog(
      state,
      nowMs,
      `Spirit Merchant peek: ${target.name}'s token #${idx + 1} is worth ${tok.value} Honor.`,
      { only: [actor.id] },
    );
  }

  // Only offer swap stage if BOTH players hold at least 1 Honor token
  if (actor.tokens.length > 0 && target.tokens.length > 0) {
    round.pendingAction = {
      kind: 'SPIRIT_MERCHANT_SWAP',
      actorId: actor.id,
      card: pending.card,
      targetId: target.id,
      peekedHouse,
      peekedTokenIndex,
      peekedTokenValue,
    };
    state.deadline = playerStepDeadline(state, nowMs, state.settings.resolveActionMs);
    bumpStepId(state);
    return { ok: true, state };
  }

  markPlayedCardResolved(state, pending.card.id);
  advanceResolutionQueue(state, nowMs);
  return { ok: true, state };
}

export function handleSpiritMerchantSwap(
  state: GameState,
  playerId: string,
  swap: boolean,
  myTokenIndex: number | undefined,
  theirTokenIndex: number | undefined,
  nowMs: number,
): EngineResult {
  const round = state.round;
  if (
    !round ||
    round.nightStep !== 'RESOLVE' ||
    round.pendingAction?.kind !== 'SPIRIT_MERCHANT_SWAP'
  ) {
    return { ok: false, code: 'INVALID_STEP', error: 'Not awaiting Spirit Merchant swap.' };
  }
  const pending = round.pendingAction;
  if (pending.actorId !== playerId) {
    return { ok: false, code: 'NOT_ACTOR', error: 'It is not your turn to act.' };
  }

  const actor = getPlayer(state, playerId)!;
  const target = getPlayer(state, pending.targetId)!;

  if (swap) {
    const myIdx = myTokenIndex ?? 0;
    const theirIdx = theirTokenIndex ?? 0;
    if (
      myIdx < 0 ||
      myIdx >= actor.tokens.length ||
      theirIdx < 0 ||
      theirIdx >= target.tokens.length
    ) {
      return { ok: false, code: 'INVALID_TOKEN_INDEX', error: 'Invalid token index for swap.' };
    }

    const myTok = actor.tokens[myIdx]!;
    const theirTok = target.tokens[theirIdx]!;
    actor.tokens[myIdx] = theirTok;
    target.tokens[theirIdx] = myTok;

    appendLog(
      state,
      nowMs,
      `${actor.name} (Spirit Merchant) swapped an Honor token with ${target.name}.`,
    );
    appendLog(
      state,
      nowMs,
      `You gave a ${myTok.value}-point token and received a ${theirTok.value}-point token.`,
      { only: [actor.id] },
    );
    appendLog(
      state,
      nowMs,
      `${actor.name} swapped their ${myTok.value}-point token for your ${theirTok.value}-point token.`,
      { only: [target.id] },
    );
  } else {
    appendLog(
      state,
      nowMs,
      `${actor.name} (Spirit Merchant) chose not to swap Honor tokens with ${target.name}.`,
    );
  }

  markPlayedCardResolved(state, pending.card.id);
  advanceResolutionQueue(state, nowMs);
  return { ok: true, state };
}

export function handleThiefSteal(
  state: GameState,
  playerId: string,
  targetId: string | null,
  theirTokenIndex: number | undefined,
  nowMs: number,
): EngineResult {
  const round = state.round;
  if (!round || round.nightStep !== 'RESOLVE' || round.pendingAction?.kind !== 'THIEF_STEAL') {
    return { ok: false, code: 'INVALID_STEP', error: 'Not awaiting Thief steal.' };
  }
  const pending = round.pendingAction;
  if (pending.actorId !== playerId) {
    return { ok: false, code: 'NOT_ACTOR', error: 'It is not your turn to act.' };
  }

  const actor = getPlayer(state, playerId)!;

  if (targetId !== null) {
    const validTargets = getValidTargetIds(state, playerId, 'THIEF');
    if (!validTargets.includes(targetId)) {
      return { ok: false, code: 'INVALID_TARGET', error: 'Target does not have more tokens than you.' };
    }
    const target = getPlayer(state, targetId)!;
    const idx = theirTokenIndex ?? 0;
    if (idx < 0 || idx >= target.tokens.length) {
      return { ok: false, code: 'INVALID_TOKEN_INDEX', error: 'Invalid token index.' };
    }
    const [stolen] = target.tokens.splice(idx, 1);
    if (stolen) {
      actor.tokens.push(stolen);
      appendLog(
        state,
        nowMs,
        `${actor.name} (Thief) stole an Honor token from ${target.name}!`,
      );
      appendLog(
        state,
        nowMs,
        `You stole a ${stolen.value}-point Honor token from ${target.name}.`,
        { only: [actor.id] },
      );
      appendLog(
        state,
        nowMs,
        `${actor.name} stole your ${stolen.value}-point Honor token.`,
        { only: [target.id] },
      );
    }
  } else {
    appendLog(state, nowMs, `${actor.name} (Thief) chose not to steal an Honor token.`);
  }

  markPlayedCardResolved(state, pending.card.id);
  advanceResolutionQueue(state, nowMs);
  return { ok: true, state };
}

export function handleShinobiDecide(
  state: GameState,
  playerId: string,
  kill: boolean,
  nowMs: number,
): EngineResult {
  const round = state.round;
  if (
    !round ||
    round.nightStep !== 'RESOLVE' ||
    round.pendingAction?.kind !== 'SHINOBI_DECIDE_KILL'
  ) {
    return { ok: false, code: 'INVALID_STEP', error: 'Not awaiting Shinobi decision.' };
  }
  const pending = round.pendingAction;
  if (pending.actorId !== playerId) {
    return { ok: false, code: 'NOT_ACTOR', error: 'It is not your turn to act.' };
  }

  const actor = getPlayer(state, playerId)!;
  const target = getPlayer(state, pending.targetId)!;

  const shEntry = [...actor.knowledge]
    .reverse()
    .find(
      (k) =>
        k.kind === 'SHINOBI_PEEK' &&
        k.targetId === target.id &&
        k.killed === null,
    );
  if (shEntry && shEntry.kind === 'SHINOBI_PEEK') {
    shEntry.killed = kill;
  } else {
    addKnowledge(state, actor, {
      kind: 'SHINOBI_PEEK',
      targetId: target.id,
      houseCard: pending.houseCard,
      killed: kill,
    });
  }

  if (!kill) {
    appendLog(state, nowMs, `${actor.name} (Shinobi) chose to spare ${target.name}.`);
    markPlayedCardResolved(state, pending.card.id);
    advanceResolutionQueue(state, nowMs);
    return { ok: true, state };
  }

  // Always open no-tell reaction window on Shinobi kill
  openReactionWindow(state, actor.id, target.id, pending.card, 'SHINOBI', nowMs);
  return { ok: true, state };
}

export function handleReactToKill(
  state: GameState,
  playerId: string,
  cardId: string | null,
  nowMs: number,
): EngineResult {
  const round = state.round;
  if (!round || round.nightStep !== 'REACT' || !round.pendingReaction) {
    return { ok: false, code: 'INVALID_STEP', error: 'Not in reaction window.' };
  }
  const reaction = round.pendingReaction;
  if (reaction.targetId !== playerId) {
    return { ok: false, code: 'NOT_TARGET', error: 'Only the targeted player may react.' };
  }

  const attacker = getPlayer(state, reaction.attackerId)!;
  const target = getPlayer(state, reaction.targetId)!;

  if (cardId !== null) {
    const reactCards = getReactionCards(target);
    const chosen = reactCards.find((c) => c.id === cardId);
    if (!chosen) {
      return {
        ok: false,
        code: 'INVALID_REACTION',
        error: 'Selected card is not a valid reaction card in your hand.',
      };
    }

    // Remove reaction card from hand and place face-up
    const idx = target.hand.findIndex((c) => c.id === chosen.id);
    if (idx !== -1) {
      target.hand.splice(idx, 1);
    }
    round.playedCards.push({
      playerId: target.id,
      card: chosen,
      phase: state.phase,
      resolved: true,
    });
    recordCardPlay(state, target.id, chosen.kind);

    if (chosen.kind === 'MIRROR_MONK') {
      attacker.alive = false;
      // Reflector is the final killer (self-reflection kills once with no loop and is excluded from stats)
      recordElimination(state, target.id, attacker.id);
      appendLog(
        state,
        nowMs,
        target.id === attacker.id
          ? `${target.name} revealed Mirror Monk on their own attack and was KILLED!`
          : `${target.name} revealed Mirror Monk! ${attacker.name} was KILLED instead!`,
      );
    } else if (chosen.kind === 'MARTYR') {
      target.alive = false;
      recordElimination(state, attacker.id, target.id);
      const token = drawHonorToken(state);
      if (token) {
        target.tokens.push(token);
        appendLog(
          state,
          nowMs,
          `Martyr reward: you drew a ${token.value}-point Honor token (total: ${playerHonorTotal(target)}).`,
          { only: [target.id] },
        );
      }
      appendLog(
        state,
        nowMs,
        target.id === attacker.id
          ? `${target.name} revealed Martyr on their own attack, died, and gained an Honor token!`
          : `${target.name} revealed Martyr! They were killed by ${attacker.name}, but gained an Honor token!`,
      );
    }
  } else {
    target.alive = false;
    recordElimination(state, attacker.id, target.id);
    appendLog(
      state,
      nowMs,
      target.id === attacker.id
        ? `${target.name} killed themselves (${reaction.sourceCard.name}).`
        : `${target.name} was killed by ${attacker.name} (${reaction.sourceCard.name}).`,
    );
  }

  markPlayedCardResolved(state, reaction.sourceCard.id);
  round.pendingReaction = null;
  round.nightStep = 'RESOLVE';
  advanceResolutionQueue(state, nowMs);
  return { ok: true, state };
}

export function handleNightTimeout(state: GameState, nowMs: number): EngineResult {
  const round = state.round!;
  const phase = state.phase as NightPhase;

  switch (round.nightStep) {
    case 'ANNOUNCE': {
      enterDeclareStep(state, nowMs);
      return { ok: true, state };
    }

    case 'DECLARE': {
      finalizeDeclarations(state, nowMs);
      return { ok: true, state };
    }

    case 'RESOLVE': {
      const pending = round.pendingAction;
      if (!pending) {
        advanceResolutionQueue(state, nowMs);
        return { ok: true, state };
      }
      switch (pending.kind) {
        case 'PICK_TARGET': {
          const valid = getValidTargetIds(state, pending.actorId, pending.cardKind);
          if (valid.length === 0) {
            markPlayedCardResolved(state, pending.card.id, true);
            advanceResolutionQueue(state, nowMs);
            return { ok: true, state };
          }
          const roll = nextInt(state.rngSeed, valid.length);
          state.rngSeed = roll.nextSeed;
          return handleSelectTarget(state, pending.actorId, valid[roll.value]!, nowMs);
        }
        case 'PICK_TWO_TARGETS': {
          const valid = getValidTargetIds(state, pending.actorId, 'SHAPESHIFTER');
          if (valid.length < 2) {
            markPlayedCardResolved(state, pending.card.id, true);
            advanceResolutionQueue(state, nowMs);
            return { ok: true, state };
          }
          const shuffled = shuffle(valid, state.rngSeed);
          state.rngSeed = shuffled.nextSeed;
          return handleSelectTwoTargets(
            state,
            pending.actorId,
            shuffled.items[0]!,
            shuffled.items[1]!,
            nowMs,
          );
        }
        case 'DECIDE_SWAP':
          return handleShapeshifterDecide(state, pending.actorId, false, nowMs);
        case 'GRAVE_DIGGER_PICK': {
          const roll = nextInt(state.rngSeed, pending.offeredCards.length);
          state.rngSeed = roll.nextSeed;
          return handleGraveDiggerPick(
            state,
            pending.actorId,
            pending.offeredCards[roll.value]!.id,
            false,
            nowMs,
          );
        }
        case 'DECIDE_REVEAL':
          return handleTroublemakerDecide(state, pending.actorId, false, nowMs);
        case 'SPIRIT_MERCHANT_PEEK': {
          const valid = getValidTargetIds(state, pending.actorId, 'SPIRIT_MERCHANT');
          if (valid.length === 0) {
            markPlayedCardResolved(state, pending.card.id, true);
            advanceResolutionQueue(state, nowMs);
            return { ok: true, state };
          }
          const roll = nextInt(state.rngSeed, valid.length);
          state.rngSeed = roll.nextSeed;
          return handleSpiritMerchantPeek(
            state,
            pending.actorId,
            valid[roll.value]!,
            'HOUSE',
            undefined,
            nowMs,
          );
        }
        case 'SPIRIT_MERCHANT_SWAP':
          return handleSpiritMerchantSwap(
            state,
            pending.actorId,
            false,
            undefined,
            undefined,
            nowMs,
          );
        case 'THIEF_STEAL':
          return handleThiefSteal(state, pending.actorId, null, undefined, nowMs);
        case 'SHINOBI_DECIDE_KILL':
          return handleShinobiDecide(state, pending.actorId, false, nowMs);
      }
    }

    case 'REACT': {
      const reaction = round.pendingReaction;
      if (!reaction) {
        advanceResolutionQueue(state, nowMs);
        return { ok: true, state };
      }
      return handleReactToKill(state, reaction.targetId, null, nowMs);
    }

    case 'PHASE_END': {
      const next = nextNightPhase(phase);
      if (next) {
        startNightPhase(state, next, nowMs);
      } else {
        enterHouseReveal(state, nowMs);
      }
      return { ok: true, state };
    }

    default:
      return { ok: false, code: 'INVALID_STEP', error: 'Unexpected night step.' };
  }
}

import { GameActionSchema, type GameAction, type NinjaCard } from '@notn/shared';
import {
  createHouseDeck,
  createNinjaDeck,
  MAX_PLAYERS,
  MIN_PLAYERS,
} from './data/deck.js';
import {
  appendLog,
  bumpStepId,
  formatHouseCard,
  getPlayer,
  isNightPhase,
  playerStepDeadline,
} from './helpers.js';
import {
  handleDeclarePhaseCards,
  handleGraveDiggerPick,
  handleNightTimeout,
  handleReactToKill,
  handleSelectTarget,
  handleSelectTwoTargets,
  handleShapeshifterDecide,
  handleShinobiDecide,
  handleSpiritMerchantPeek,
  handleSpiritMerchantSwap,
  handleThiefSteal,
  handleTroublemakerDecide,
  startNightPhase,
} from './night.js';
import { shuffle } from './rng.js';
import { enterScoring, finishScoring } from './scoring.js';
import type { EngineResult, GameState } from './state.js';

function startNewRound(state: GameState, nowMs: number): void {
  const nextRoundNum = (state.round?.number ?? 0) + 1;
  const playerCount = state.players.length;

  const shuffledHouses = shuffle(createHouseDeck(playerCount), state.rngSeed);
  const shuffledNinjas = shuffle(createNinjaDeck(), shuffledHouses.nextSeed);
  state.rngSeed = shuffledNinjas.nextSeed;

  // Clear previous round's private log entries (public history stays intact)
  state.log = state.log.filter((e) => e.visibility === 'PUBLIC');

  const draftPacks: Record<string, NinjaCard[]> = {};
  for (let i = 0; i < playerCount; i++) {
    const player = state.players[i]!;
    const houseCard = shuffledHouses.items[i]!;
    player.alive = true;
    player.houseCard = houseCard;
    player.seenHouseCard = houseCard;
    player.houseInspectionLocked = false;
    player.houseRevealed = false;
    player.hand = [];
    player.knowledge = [];
    draftPacks[player.id] = shuffledNinjas.items.slice(i * 3, i * 3 + 3);
  }

  const setAside = shuffledNinjas.items.slice(playerCount * 3);

  state.phase = 'HOUSE_VIEW';
  state.deadline = playerStepDeadline(state, nowMs, state.settings.houseViewMs);
  bumpStepId(state);
  state.round = {
    number: nextRoundNum,
    nightStep: null,
    houseViewReadyIds: [],
    draftPacks,
    draftPicks: {},
    discard: [],
    setAside,
    declaredCards: {},
    resolutionQueue: [],
    pendingAction: null,
    pendingReaction: null,
    playedCards: [],
    shapeshifterActed: false,
    shapeshifterTargetSeq: {},
  };

  appendLog(state, nowMs, `Round ${nextRoundNum} begins. House cards dealt.`);
  for (const player of state.players) {
    appendLog(
      state,
      nowMs,
      `Your secret House card is ${formatHouseCard(player.houseCard!)}.`,
      { only: [player.id] },
    );
  }
}

function enterDraftPick1(state: GameState, nowMs: number): void {
  state.phase = 'DRAFT_PICK_1';
  state.round!.draftPicks = {};
  state.deadline = playerStepDeadline(state, nowMs, state.settings.draftPickMs);
  bumpStepId(state);
  appendLog(state, nowMs, 'Ninja Draft (Pick 1 of 3) started.');
}

function completeDraftPick1(state: GameState, nowMs: number): void {
  const round = state.round!;
  const n = state.players.length;
  const nextPacks: Record<string, NinjaCard[]> = {};

  for (let i = 0; i < n; i++) {
    const player = state.players[i]!;
    const pack = round.draftPacks[player.id] ?? [];
    const chosenId = round.draftPicks[player.id] ?? pack[0]?.id;
    const chosenIdx = pack.findIndex((c) => c.id === chosenId);
    const chosen = chosenIdx !== -1 ? pack[chosenIdx]! : pack[0]!;
    player.hand.push(chosen);

    const remaining = pack.filter((c) => c.id !== chosen.id);
    // Pass remaining 2 cards to the player on the left (seat (i + 1) % n)
    const leftNeighbor = state.players[(i + 1) % n]!;
    nextPacks[leftNeighbor.id] = remaining;
  }

  round.draftPacks = nextPacks;
  round.draftPicks = {};
  state.phase = 'DRAFT_PICK_2';
  state.deadline = playerStepDeadline(state, nowMs, state.settings.draftPickMs);
  bumpStepId(state);
  appendLog(state, nowMs, 'Cards passed left. Ninja Draft (Pick 2 of 2) started.');
}

function completeDraftPick2(state: GameState, nowMs: number): void {
  const round = state.round!;
  const n = state.players.length;

  for (let i = 0; i < n; i++) {
    const player = state.players[i]!;
    const pack = round.draftPacks[player.id] ?? [];
    const chosenId = round.draftPicks[player.id] ?? pack[0]?.id;
    const chosenIdx = pack.findIndex((c) => c.id === chosenId);
    const chosen = chosenIdx !== -1 ? pack[chosenIdx]! : pack[0]!;
    player.hand.push(chosen);

    const discarded = pack.filter((c) => c.id !== chosen.id);
    round.discard.push(...discarded);
  }

  round.draftPacks = {};
  round.draftPicks = {};
  appendLog(state, nowMs, 'Ninja Draft complete. Night falls...');
  startNightPhase(state, 'NIGHT_SPY', nowMs);
}

function cloneGameState(prev: GameState): GameState {
  const round = prev.round
    ? {
        ...prev.round,
        houseViewReadyIds: [...prev.round.houseViewReadyIds],
        draftPacks: Object.fromEntries(
          Object.entries(prev.round.draftPacks).map(([k, v]) => [k, [...v]]),
        ),
        draftPicks: { ...prev.round.draftPicks },
        discard: [...prev.round.discard],
        setAside: [...prev.round.setAside],
        declaredCards: Object.fromEntries(
          Object.entries(prev.round.declaredCards).map(([k, v]) => [k, [...v]]),
        ),
        resolutionQueue: prev.round.resolutionQueue.map((item) => ({ ...item })),
        pendingAction: prev.round.pendingAction
          ? { ...prev.round.pendingAction }
          : null,
        pendingReaction: prev.round.pendingReaction
          ? { ...prev.round.pendingReaction }
          : null,
        playedCards: prev.round.playedCards.map((rec) => ({ ...rec })),
        shapeshifterTargetSeq: { ...prev.round.shapeshifterTargetSeq },
      }
    : null;

  return {
    ...prev,
    settings: { ...prev.settings },
    players: prev.players.map((p) => ({
      ...p,
      hand: [...p.hand],
      tokens: [...p.tokens],
      knowledge: p.knowledge.map((k) => ({ ...k })),
    })),
    round,
    tokenBag: [...prev.tokenBag],
    reserveTokenBag: [...prev.reserveTokenBag],
    winnerIds: [...prev.winnerIds],
    finalStandings: prev.finalStandings
      ? prev.finalStandings.map((s) => ({ ...s, tokens: [...s.tokens] }))
      : null,
    eliminations: { ...prev.eliminations },
    matchStats: Object.fromEntries(
      Object.entries(prev.matchStats ?? {}).map(([pid, s]) => [
        pid,
        { ...s, cardsPlayed: { ...s.cardsPlayed } },
      ]),
    ),
    log: [...prev.log],
  };
}

/**
 * Pure, deterministic state transition function.
 * Never mutates the input state; always validates input with Zod.
 */
export function applyAction(
  prevState: GameState,
  rawAction: GameAction,
  nowMs = Date.now(),
): EngineResult {
  const parsed = GameActionSchema.safeParse(rawAction);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'SCHEMA_ERROR',
      error: parsed.error.issues.map((i) => i.message).join('; '),
    };
  }
  const action = parsed.data;

  // Idempotency / stale-input barrier guard
  if ('stepId' in action && action.stepId !== undefined && action.stepId !== prevState.stepId) {
    return {
      ok: false,
      code: 'STALE_STEP',
      error: `Stale action stepId "${action.stepId}" (current is "${prevState.stepId}").`,
    };
  }

  const state: GameState = cloneGameState(prevState);

  // Pause / unpause works in any active phase (host only)
  if (action.type === 'TOGGLE_PAUSE') {
    if (state.hostId !== action.playerId) {
      return { ok: false, code: 'NOT_HOST', error: 'Only the host can pause or resume.' };
    }
    if (state.phase === 'LOBBY' || state.phase === 'GAME_OVER') {
      return { ok: false, code: 'INVALID_PHASE', error: 'Cannot pause in lobby or after game over.' };
    }
    if (!state.paused) {
      state.paused = true;
      state.pausedRemainingMs =
        state.deadline !== null ? Math.max(0, state.deadline - nowMs) : null;
      state.deadline = null;
      appendLog(state, nowMs, 'Game paused by host.');
    } else {
      state.paused = false;
      state.deadline =
        state.pausedRemainingMs !== null ? nowMs + state.pausedRemainingMs : null;
      state.pausedRemainingMs = null;
      appendLog(state, nowMs, 'Game resumed by host.');
    }
    return { ok: true, state };
  }

  if (action.type === 'SET_CONNECTION') {
    const p = getPlayer(state, action.playerId);
    if (!p) {
      return { ok: false, code: 'UNKNOWN_PLAYER', error: 'Player not found.' };
    }
    p.connected = action.connected;
    return { ok: true, state };
  }

  if (state.paused && action.type === 'ADVANCE_TIMEOUT') {
    return { ok: false, code: 'GAME_PAUSED', error: 'Timers are paused.' };
  }

  switch (action.type) {
    case 'JOIN_PLAYER': {
      if (state.phase !== 'LOBBY') {
        return { ok: false, code: 'GAME_ALREADY_STARTED', error: 'Cannot join after game starts.' };
      }
      if (state.players.some((p) => p.id === action.playerId)) {
        return { ok: false, code: 'ALREADY_JOINED', error: 'Player already in room.' };
      }
      if (state.players.length >= MAX_PLAYERS) {
        return { ok: false, code: 'ROOM_FULL', error: `Room is full (max ${MAX_PLAYERS} players).` };
      }
      const seat = state.players.length;
      state.players.push({
        id: action.playerId,
        name: action.name,
        seat,
        avatarStandee: action.avatarStandee ?? null,
        profileId: action.profileId ?? null,
        connected: true,
        alive: true,
        houseCard: null,
        seenHouseCard: null,
        houseInspectionLocked: false,
        houseRevealed: false,
        hand: [],
        tokens: [],
        knowledge: [],
      });
      if (!state.hostId) {
        state.hostId = action.playerId;
      }
      appendLog(state, nowMs, `${action.name} joined the room.`);
      return { ok: true, state };
    }

    case 'LEAVE_PLAYER': {
      if (state.phase !== 'LOBBY') {
        return {
          ok: false,
          code: 'GAME_ALREADY_STARTED',
          error: 'Cannot leave seat mid-game; mark disconnected instead.',
        };
      }
      const idx = state.players.findIndex((p) => p.id === action.playerId);
      if (idx === -1) {
        return { ok: false, code: 'UNKNOWN_PLAYER', error: 'Player not found.' };
      }
      const [removed] = state.players.splice(idx, 1);
      state.players.forEach((p, i) => {
        p.seat = i;
      });
      if (state.hostId === action.playerId) {
        state.hostId = state.players[0]?.id ?? null;
      }
      if (removed) {
        appendLog(state, nowMs, `${removed.name} left the room.`);
      }
      return { ok: true, state };
    }

    case 'KICK_PLAYER': {
      if (state.phase !== 'LOBBY') {
        return {
          ok: false,
          code: 'GAME_ALREADY_STARTED',
          error: 'Players can only be kicked in the lobby.',
        };
      }
      if (state.hostId !== action.playerId) {
        return { ok: false, code: 'NOT_HOST', error: 'Only the host can kick players.' };
      }
      if (action.targetPlayerId === action.playerId) {
        return { ok: false, code: 'CANNOT_KICK_SELF', error: 'Host cannot kick themselves.' };
      }
      const idx = state.players.findIndex((p) => p.id === action.targetPlayerId);
      if (idx === -1) {
        return { ok: false, code: 'UNKNOWN_PLAYER', error: 'Target player not found.' };
      }
      const [kicked] = state.players.splice(idx, 1);
      state.players.forEach((p, i) => {
        p.seat = i;
      });
      if (kicked) {
        appendLog(state, nowMs, `${kicked.name} was removed from the lobby by the host.`);
      }
      return { ok: true, state };
    }

    case 'UPDATE_SETTINGS': {
      if (state.phase !== 'LOBBY') {
        return { ok: false, code: 'INVALID_PHASE', error: 'Settings can only change in lobby.' };
      }
      if (state.hostId !== action.playerId) {
        return { ok: false, code: 'NOT_HOST', error: 'Only the host can update settings.' };
      }
      state.settings = { ...state.settings, ...action.settings };
      return { ok: true, state };
    }

    case 'START_GAME': {
      if (state.phase !== 'LOBBY') {
        return { ok: false, code: 'INVALID_PHASE', error: 'Game already started.' };
      }
      if (state.hostId !== action.playerId) {
        return { ok: false, code: 'NOT_HOST', error: 'Only the host can start the game.' };
      }
      if (state.players.length < MIN_PLAYERS || state.players.length > MAX_PLAYERS) {
        return {
          ok: false,
          code: 'INVALID_PLAYER_COUNT',
          error: `Need between ${MIN_PLAYERS} and ${MAX_PLAYERS} players to start.`,
        };
      }
      // Shuffle seat ring once at match start (keeping hostId independent of seat order)
      const shuffledSeats = shuffle(state.players, state.rngSeed);
      state.rngSeed = shuffledSeats.nextSeed;
      state.players = shuffledSeats.items;
      state.players.forEach((p, idx) => {
        p.seat = idx;
      });
      appendLog(
        state,
        nowMs,
        `Seats shuffled: ${state.players.map((p) => p.name).join(' → ')}.`,
      );
      startNewRound(state, nowMs);
      return { ok: true, state };
    }

    case 'READY_HOUSE_VIEW': {
      if (state.phase !== 'HOUSE_VIEW' || !state.round) {
        return { ok: false, code: 'INVALID_PHASE', error: 'Not in HOUSE_VIEW phase.' };
      }
      if (!getPlayer(state, action.playerId)) {
        return { ok: false, code: 'UNKNOWN_PLAYER', error: 'Player not found.' };
      }
      if (!state.round.houseViewReadyIds.includes(action.playerId)) {
        state.round.houseViewReadyIds.push(action.playerId);
      }
      if (state.round.houseViewReadyIds.length >= state.players.length) {
        enterDraftPick1(state, nowMs);
      }
      return { ok: true, state };
    }

    case 'DRAFT_PICK': {
      if (
        (state.phase !== 'DRAFT_PICK_1' && state.phase !== 'DRAFT_PICK_2') ||
        !state.round
      ) {
        return { ok: false, code: 'INVALID_PHASE', error: 'Not in draft phase.' };
      }
      const pack = state.round.draftPacks[action.playerId];
      if (!pack) {
        return { ok: false, code: 'UNKNOWN_PLAYER', error: 'Player has no draft pack.' };
      }
      if (state.round.draftPicks[action.playerId] !== undefined) {
        return { ok: false, code: 'ALREADY_PICKED', error: 'Player already picked this draft step.' };
      }
      if (!pack.some((c) => c.id === action.cardId)) {
        return { ok: false, code: 'INVALID_CARD', error: 'Card is not in your current draft pack.' };
      }
      state.round.draftPicks[action.playerId] = action.cardId;

      const allPicked = state.players.every(
        (p) => state.round!.draftPicks[p.id] !== undefined,
      );
      if (allPicked) {
        if (state.phase === 'DRAFT_PICK_1') {
          completeDraftPick1(state, nowMs);
        } else {
          completeDraftPick2(state, nowMs);
        }
      }
      return { ok: true, state };
    }

    case 'DECLARE_PHASE_CARDS':
      return handleDeclarePhaseCards(state, action.playerId, action.cardIds, nowMs);

    case 'SELECT_TARGET':
      return handleSelectTarget(state, action.playerId, action.targetId, nowMs);

    case 'SELECT_TWO_TARGETS':
      return handleSelectTwoTargets(
        state,
        action.playerId,
        action.targetAId,
        action.targetBId,
        nowMs,
      );

    case 'SHAPESHIFTER_DECIDE':
      return handleShapeshifterDecide(state, action.playerId, action.swap, nowMs);

    case 'GRAVE_DIGGER_PICK':
      return handleGraveDiggerPick(
        state,
        action.playerId,
        action.cardId,
        action.playImmediately,
        nowMs,
      );

    case 'TROUBLEMAKER_DECIDE':
      return handleTroublemakerDecide(state, action.playerId, action.reveal, nowMs);

    case 'SPIRIT_MERCHANT_PEEK':
      return handleSpiritMerchantPeek(
        state,
        action.playerId,
        action.targetId,
        action.peekType,
        action.tokenIndex,
        nowMs,
      );

    case 'SPIRIT_MERCHANT_SWAP':
      return handleSpiritMerchantSwap(
        state,
        action.playerId,
        action.swap,
        action.myTokenIndex,
        action.theirTokenIndex,
        nowMs,
      );

    case 'THIEF_STEAL':
      return handleThiefSteal(
        state,
        action.playerId,
        action.targetId,
        action.theirTokenIndex,
        nowMs,
      );

    case 'SHINOBI_DECIDE':
      return handleShinobiDecide(state, action.playerId, action.kill, nowMs);

    case 'REACT_TO_KILL':
      return handleReactToKill(state, action.playerId, action.cardId, nowMs);

    case 'ADVANCE_TIMEOUT': {
      if (state.phase === 'HOUSE_VIEW') {
        enterDraftPick1(state, nowMs);
        return { ok: true, state };
      }
      if (state.phase === 'DRAFT_PICK_1') {
        completeDraftPick1(state, nowMs);
        return { ok: true, state };
      }
      if (state.phase === 'DRAFT_PICK_2') {
        completeDraftPick2(state, nowMs);
        return { ok: true, state };
      }
      if (isNightPhase(state.phase)) {
        return handleNightTimeout(state, nowMs);
      }
      if (state.phase === 'HOUSE_REVEAL') {
        enterScoring(state, nowMs);
        return { ok: true, state };
      }
      if (state.phase === 'SCORING') {
        const outcome = finishScoring(state, nowMs);
        if (outcome === 'NEXT_ROUND') {
          startNewRound(state, nowMs);
        }
        return { ok: true, state };
      }
      return { ok: false, code: 'NO_ACTIVE_TIMER', error: `No timeout handler for phase ${state.phase}.` };
    }
  }
}

export function applyActionOrThrow(
  prevState: GameState,
  action: GameAction,
  nowMs = Date.now(),
): GameState {
  const res = applyAction(prevState, action, nowMs);
  if (!res.ok) {
    throw new Error(`[${res.code}] ${res.error}`);
  }
  return res.state;
}

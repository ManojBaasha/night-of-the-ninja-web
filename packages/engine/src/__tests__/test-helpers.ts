import type { GameAction, HouseCard, NightPhase, NinjaCard } from '@notn/shared';
import {
  applyActionOrThrow,
  createInitialGameState,
  createNinjaDeck,
  nextInt,
  projectStateForPlayer,
  type GameState,
} from '../index.js';

export function createStartedGame(playerCount: number, seed = 42): GameState {
  let state = createInitialGameState({ roomCode: 'TEST', seed });
  let t = 1_000;
  for (let i = 0; i < playerCount; i++) {
    state = applyActionOrThrow(
      state,
      { type: 'JOIN_PLAYER', playerId: `p${i + 1}`, name: `Player ${i + 1}` },
      t++,
    );
  }
  state = applyActionOrThrow(state, { type: 'START_GAME', playerId: 'p1' }, t++);
  return state;
}

export function getCardById(id: string): NinjaCard {
  const card = createNinjaDeck().find((c) => c.id === id);
  if (!card) throw new Error(`Unknown test card id: ${id}`);
  return card;
}

/**
 * Helper to create a clean Night state in DECLARE step with scripted Houses,
 * hands, tokens, and discard pile for deterministic unit tests of every card.
 */
export function createScriptedNightState(opts: {
  phase: NightPhase;
  players: {
    id: string;
    name?: string;
    house: HouseCard;
    hand: string[];
    alive?: boolean;
    tokenValues?: (2 | 3 | 4)[];
  }[];
  discardIds?: string[];
  seed?: number;
}): GameState {
  let state = createInitialGameState({
    roomCode: 'SCRP',
    seed: opts.seed ?? 99,
  });
  let t = 1_000;
  for (const p of opts.players) {
    state = applyActionOrThrow(
      state,
      { type: 'JOIN_PLAYER', playerId: p.id, name: p.name ?? p.id },
      t++,
    );
  }
  state = applyActionOrThrow(
    state,
    { type: 'START_GAME', playerId: opts.players[0]!.id },
    t++,
  );

  // Overwrite round/player state directly for surgical scenario setup
  let tokSeq = 900;
  for (let i = 0; i < opts.players.length; i++) {
    const spec = opts.players[i]!;
    const pl = state.players[i]!;
    pl.alive = spec.alive ?? true;
    pl.houseCard = { ...spec.house };
    pl.seenHouseCard = { ...spec.house };
    pl.houseRevealed = false;
    pl.hand = spec.hand.map(getCardById);
    pl.tokens = (spec.tokenValues ?? []).map((v) => ({
      id: `test-tok-${tokSeq++}`,
      value: v,
    }));
    pl.knowledge = [];
  }

  state.phase = opts.phase;
  state.deadline = 20_000;
  state.round = {
    number: 1,
    nightStep: 'DECLARE',
    houseViewReadyIds: state.players.map((p) => p.id),
    draftPacks: {},
    draftPicks: {},
    discard: (opts.discardIds ?? []).map(getCardById),
    setAside: [],
    declaredCards: {},
    resolutionQueue: [],
    pendingAction: null,
    pendingReaction: null,
    playedCards: [],
    shapeshifterActed: false,
  };

  return state;
}

/**
 * Picks a legal action purely by inspecting `projectStateForPlayer(state, pid)`.
 * This proves that every game state is playable strictly from client-visible views.
 */
export function pickRandomBotActionFromViews(
  state: GameState,
  botSeed: number,
  timeoutChance = 0.05,
): { action: GameAction; nextSeed: number } {
  let seed = botSeed;

  // Occasionally exercise timeout fallback paths
  const rollTimeout = nextInt(seed, 100);
  seed = rollTimeout.nextSeed;
  if (
    state.phase !== 'LOBBY' &&
    state.phase !== 'GAME_OVER' &&
    rollTimeout.value < Math.floor(timeoutChance * 100)
  ) {
    return { action: { type: 'ADVANCE_TIMEOUT' }, nextSeed: seed };
  }

  // Check spectator view first so we only project the player(s) who actually need to act
  const specView = projectStateForPlayer(state, null);
  const specPrompt = specView.prompt;
  if (!specPrompt || specPrompt.kind === 'PHASE_BEAT') {
    return { action: { type: 'ADVANCE_TIMEOUT' }, nextSeed: seed };
  }

  let candidateIds: string[] = [];
  if (specPrompt.kind === 'WAITING_FOR_ACTION') {
    candidateIds = [specPrompt.actorId];
  } else if (specPrompt.kind === 'WAITING_FOR_REACTION') {
    candidateIds = [specPrompt.targetId];
  } else if (specPrompt.kind === 'HOUSE_VIEW' || specPrompt.kind === 'DRAFT_PICK') {
    candidateIds = specView.players
      .filter((p) => !p.hasSubmitted)
      .map((p) => p.id);
  } else if (specPrompt.kind === 'DECLARE_PHASE') {
    candidateIds = specView.players
      .filter((p) => p.alive && !p.hasSubmitted)
      .map((p) => p.id);
  }

  if (candidateIds.length === 0) {
    return { action: { type: 'ADVANCE_TIMEOUT' }, nextSeed: seed };
  }

  const pickActor = nextInt(seed, candidateIds.length);
  seed = pickActor.nextSeed;
  const playerId = candidateIds[pickActor.value]!;
  const view = projectStateForPlayer(state, playerId);
  const prompt = view.prompt!;

  switch (prompt.kind) {
    case 'HOUSE_VIEW':
      return { action: { type: 'READY_HOUSE_VIEW', playerId }, nextSeed: seed };

    case 'DRAFT_PICK': {
      const pack = view.self!.draftPack!;
      const idx = nextInt(seed, pack.length);
      seed = idx.nextSeed;
      return {
        action: { type: 'DRAFT_PICK', playerId, cardId: pack[idx.value]!.id },
        nextSeed: seed,
      };
    }

    case 'DECLARE_PHASE': {
      const matching = prompt.matchingCardIds;
      const chosen: string[] = [];
      for (const id of matching) {
        // 75% chance to play each matching card so cards see heavy action
        const r = nextInt(seed, 4);
        seed = r.nextSeed;
        if (r.value > 0) chosen.push(id);
      }
      return {
        action: { type: 'DECLARE_PHASE_CARDS', playerId, cardIds: chosen },
        nextSeed: seed,
      };
    }

    case 'PICK_TARGET': {
      const idx = nextInt(seed, prompt.validTargetIds.length);
      seed = idx.nextSeed;
      return {
        action: {
          type: 'SELECT_TARGET',
          playerId,
          targetId: prompt.validTargetIds[idx.value]!,
        },
        nextSeed: seed,
      };
    }

    case 'PICK_TWO_TARGETS': {
      const pool = [...prompt.validTargetIds];
      const idxA = nextInt(seed, pool.length);
      seed = idxA.nextSeed;
      const [targetAId] = pool.splice(idxA.value, 1);
      const idxB = nextInt(seed, pool.length);
      seed = idxB.nextSeed;
      const targetBId = pool[idxB.value]!;
      return {
        action: {
          type: 'SELECT_TWO_TARGETS',
          playerId,
          targetAId: targetAId!,
          targetBId,
        },
        nextSeed: seed,
      };
    }

    case 'DECIDE_SWAP': {
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: { type: 'SHAPESHIFTER_DECIDE', playerId, swap: r.value === 1 },
        nextSeed: seed,
      };
    }

    case 'GRAVE_DIGGER_PICK': {
      const idx = nextInt(seed, prompt.offeredCards.length);
      seed = idx.nextSeed;
      const card = prompt.offeredCards[idx.value]!;
      const canPlayNow = prompt.immediatelyPlayableCardIds.includes(card.id);
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: {
          type: 'GRAVE_DIGGER_PICK',
          playerId,
          cardId: card.id,
          playImmediately: canPlayNow && r.value === 1,
        },
        nextSeed: seed,
      };
    }

    case 'DECIDE_REVEAL': {
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: { type: 'TROUBLEMAKER_DECIDE', playerId, reveal: r.value === 1 },
        nextSeed: seed,
      };
    }

    case 'SPIRIT_MERCHANT_PEEK': {
      const tIdx = nextInt(seed, prompt.validTargetIds.length);
      seed = tIdx.nextSeed;
      const targetId = prompt.validTargetIds[tIdx.value]!;
      const targetPub = view.players.find((p) => p.id === targetId)!;
      const canPeekToken = targetPub.tokenCount > 0;
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      if (canPeekToken && r.value === 1) {
        const tokIdx = nextInt(seed, targetPub.tokenCount);
        seed = tokIdx.nextSeed;
        return {
          action: {
            type: 'SPIRIT_MERCHANT_PEEK',
            playerId,
            targetId,
            peekType: 'TOKEN',
            tokenIndex: tokIdx.value,
          },
          nextSeed: seed,
        };
      }
      return {
        action: {
          type: 'SPIRIT_MERCHANT_PEEK',
          playerId,
          targetId,
          peekType: 'HOUSE',
        },
        nextSeed: seed,
      };
    }

    case 'SPIRIT_MERCHANT_SWAP': {
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      if (r.value === 1) {
        const myIdx = nextInt(seed, prompt.myTokenCount);
        seed = myIdx.nextSeed;
        const theirIdx = nextInt(seed, prompt.theirTokenCount);
        seed = theirIdx.nextSeed;
        return {
          action: {
            type: 'SPIRIT_MERCHANT_SWAP',
            playerId,
            swap: true,
            myTokenIndex: myIdx.value,
            theirTokenIndex: theirIdx.value,
          },
          nextSeed: seed,
        };
      }
      return {
        action: { type: 'SPIRIT_MERCHANT_SWAP', playerId, swap: false },
        nextSeed: seed,
      };
    }

    case 'THIEF_STEAL': {
      const r = nextInt(seed, 4);
      seed = r.nextSeed;
      if (r.value === 0) {
        return {
          action: { type: 'THIEF_STEAL', playerId, targetId: null },
          nextSeed: seed,
        };
      }
      const tIdx = nextInt(seed, prompt.validTargetIds.length);
      seed = tIdx.nextSeed;
      const targetId = prompt.validTargetIds[tIdx.value]!;
      const targetPub = view.players.find((p) => p.id === targetId)!;
      const tokIdx = nextInt(seed, targetPub.tokenCount);
      seed = tokIdx.nextSeed;
      return {
        action: {
          type: 'THIEF_STEAL',
          playerId,
          targetId,
          theirTokenIndex: tokIdx.value,
        },
        nextSeed: seed,
      };
    }

    case 'SHINOBI_DECIDE_KILL': {
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: { type: 'SHINOBI_DECIDE', playerId, kill: r.value === 1 },
        nextSeed: seed,
      };
    }

    case 'REACT_TO_KILL': {
      if (prompt.playableReactionCardIds.length === 0) {
        return {
          action: { type: 'REACT_TO_KILL', playerId, cardId: null },
          nextSeed: seed,
        };
      }
      // 80% chance to use a reaction card if held
      const r = nextInt(seed, 5);
      seed = r.nextSeed;
      if (r.value === 0) {
        return {
          action: { type: 'REACT_TO_KILL', playerId, cardId: null },
          nextSeed: seed,
        };
      }
      const cIdx = nextInt(seed, prompt.playableReactionCardIds.length);
      seed = cIdx.nextSeed;
      return {
        action: {
          type: 'REACT_TO_KILL',
          playerId,
          cardId: prompt.playableReactionCardIds[cIdx.value]!,
        },
        nextSeed: seed,
      };
    }

    default:
      return { action: { type: 'ADVANCE_TIMEOUT' }, nextSeed: seed };
  }
}

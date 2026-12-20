import {
  DEFAULT_ROOM_SETTINGS,
  type GameLogEntry,
  type GamePhase,
  type HonorToken,
  type HonorTokenValue,
  type HouseCard,
  type NightStep,
  type NinjaCard,
  type PlayedCardRecord,
  type PlayerKnowledgeEntry,
  type RoomSettings,
  type RoundSummary,
} from '@notn/shared';
import {
  createShuffledTokenBags,
  DEFAULT_EXTRA_HONOR_TOKEN_DISTRIBUTION,
  DEFAULT_HONOR_TOKEN_DISTRIBUTION,
  type HonorTokenDistribution,
} from './data/tokens.js';

export interface PlayerState {
  id: string;
  name: string;
  seat: number;
  connected: boolean;
  alive: boolean;
  /** True current House card (may change silently if Shapeshifter swaps it) */
  houseCard: HouseCard | null;
  /** The House card this player originally looked at (never silently updates on Shapeshifter swap) */
  seenHouseCard: HouseCard | null;
  /** Publicly revealed via Troublemaker, Thief, Judge, or House Reveal */
  houseRevealed: boolean;
  /** Unplayed Ninja cards currently in hand */
  hand: NinjaCard[];
  /** Honor tokens held (values private except to owner, Spirit Merchant peek, or GAME_OVER) */
  tokens: HonorToken[];
  /** Private intel accumulated by this player across rounds */
  knowledge: PlayerKnowledgeEntry[];
}

export interface ResolutionQueueItem {
  playerId: string;
  card: NinjaCard;
  /** True when played immediately via Grave Digger */
  fromGraveDigger?: boolean;
}

export type PendingAction =
  | {
      kind: 'PICK_TARGET';
      actorId: string;
      card: NinjaCard;
      cardKind: 'SPY' | 'MYSTIC' | 'TROUBLEMAKER' | 'JUDGE' | 'BLIND_ASSASSIN' | 'SHINOBI';
    }
  | {
      kind: 'PICK_TWO_TARGETS';
      actorId: string;
      card: NinjaCard;
    }
  | {
      kind: 'DECIDE_SWAP';
      actorId: string;
      card: NinjaCard;
      targetAId: string;
      targetBId: string;
      houseA: HouseCard;
      houseB: HouseCard;
    }
  | {
      kind: 'GRAVE_DIGGER_PICK';
      actorId: string;
      card: NinjaCard;
      offeredCards: NinjaCard[];
    }
  | {
      kind: 'DECIDE_REVEAL';
      actorId: string;
      card: NinjaCard;
      targetId: string;
      houseCard: HouseCard;
    }
  | {
      kind: 'SPIRIT_MERCHANT_PEEK';
      actorId: string;
      card: NinjaCard;
    }
  | {
      kind: 'SPIRIT_MERCHANT_SWAP';
      actorId: string;
      card: NinjaCard;
      targetId: string;
      peekedHouse: HouseCard | null;
      peekedTokenIndex: number | null;
      peekedTokenValue: HonorTokenValue | null;
    }
  | {
      kind: 'THIEF_STEAL';
      actorId: string;
      card: NinjaCard;
    }
  | {
      kind: 'SHINOBI_DECIDE_KILL';
      actorId: string;
      card: NinjaCard;
      targetId: string;
      houseCard: HouseCard;
    };

export interface PendingReaction {
  attackerId: string;
  targetId: string;
  sourceCard: NinjaCard;
  sourceCardKind: 'BLIND_ASSASSIN' | 'SHINOBI';
}

export interface RoundState {
  number: number;
  nightStep: NightStep | null;
  /** Players who have clicked ready during HOUSE_VIEW */
  houseViewReadyIds: string[];
  /** Current draft packs per player during DRAFT_PICK_1 / DRAFT_PICK_2 */
  draftPacks: Record<string, NinjaCard[]>;
  /** Cards kept during the current draft step before all players finish */
  draftPicks: Record<string, string>;
  /** Face-down discarded Ninja cards (from Draft Pass 2) */
  discard: NinjaCard[];
  /** Undealt Ninja cards set aside for the round */
  setAside: NinjaCard[];
  /** Player declarations for the current Night phase: playerId -> chosen cardIds (empty = pass) */
  declaredCards: Record<string, string[]>;
  /** Cards waiting to resolve in strict initiative order (1 -> 6) */
  resolutionQueue: ResolutionQueueItem[];
  /** Currently active card resolution awaiting player input */
  pendingAction: PendingAction | null;
  /** Currently active no-tell kill reaction window */
  pendingReaction: PendingReaction | null;
  /** All publicly played cards in this round */
  playedCards: PlayedCardRecord[];
  /** Tracks if Shapeshifter acted this round (for private intel staleness warning) */
  shapeshifterActed: boolean;
}

export interface GameState {
  roomCode: string;
  hostId: string | null;
  settings: RoomSettings;
  rngSeed: number;
  phase: GamePhase;
  deadline: number | null;
  paused: boolean;
  /** Remaining ms stored when host pauses */
  pausedRemainingMs: number | null;
  players: PlayerState[];
  round: RoundState | null;
  /** Primary 35-token Honor bag */
  tokenBag: HonorToken[];
  /** Spare 5-token reserve Honor bag */
  reserveTokenBag: HonorToken[];
  lastRoundSummary: RoundSummary | null;
  winnerIds: string[];
  log: GameLogEntry[];
  nextSeq: number;
}

export interface CreateGameOptions {
  roomCode: string;
  seed?: number;
  settings?: Partial<RoomSettings>;
  tokenDistribution?: HonorTokenDistribution;
  extraTokenDistribution?: HonorTokenDistribution;
}

export function createInitialGameState(options: CreateGameOptions): GameState {
  const initialSeed = options.seed ?? 1337;
  const bags = createShuffledTokenBags(
    initialSeed,
    options.tokenDistribution ?? DEFAULT_HONOR_TOKEN_DISTRIBUTION,
    options.extraTokenDistribution ?? DEFAULT_EXTRA_HONOR_TOKEN_DISTRIBUTION,
  );
  return {
    roomCode: options.roomCode,
    hostId: null,
    settings: { ...DEFAULT_ROOM_SETTINGS, ...options.settings },
    rngSeed: bags.nextSeed,
    phase: 'LOBBY',
    deadline: null,
    paused: false,
    pausedRemainingMs: null,
    players: [],
    round: null,
    tokenBag: bags.primaryBag,
    reserveTokenBag: bags.reserveBag,
    lastRoundSummary: null,
    winnerIds: [],
    log: [],
    nextSeq: 1,
  };
}

export type EngineResult =
  | { ok: true; state: GameState }
  | { ok: false; code: string; error: string };

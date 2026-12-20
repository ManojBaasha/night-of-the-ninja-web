import type {
  FinalStanding,
  GamePhase,
  HonorTokenValue,
  HouseCard,
  NightStep,
  NinjaCard,
  NinjaCardKind,
  PlayerKnowledgeEntry,
  RoomSettings,
  RoundSummary,
} from './types.js';

export interface PublicLogEntry {
  id: string;
  round: number;
  phase: GamePhase;
  timestamp: number;
  text: string;
  isPrivate: boolean;
}

export interface PublicPlayerView {
  id: string;
  name: string;
  seat: number;
  /** Optional chosen standee avatar (1..11) for logged-in accounts; null for default seat standee */
  avatarStandee?: number | null;
  /** Opaque public profile ID for logged-in accounts (never login username); null for guests */
  profileId?: string | null;
  connected: boolean;
  alive: boolean;
  tokenCount: number;
  /** Only populated when publicly revealed (Thief, Judge, Troublemaker, or House Reveal/Scoring/GameOver) */
  revealedHouse: HouseCard | null;
  /** Publicly played face-up Ninja cards in the current round */
  playedCards: NinjaCard[];
  /** Number of unplayed Ninja cards currently held (public tabletop info) */
  handCount: number;
  /** Populated ONLY at GAME_OVER */
  finalTokens: HonorTokenValue[] | null;
  /** Populated ONLY at GAME_OVER */
  finalScore: number | null;
}

export interface SelfPlayerView {
  id: string;
  /**
   * The House card this player can currently view.
   * Becomes `null` ("Covered") if locked by Shapeshifter (until a public flip overrides it).
   */
  seenHouseCard: HouseCard | null;
  /** True when Shapeshifter selected this player (even on no-swap), locking free inspection */
  houseInspectionLocked: boolean;
  hand: NinjaCard[];
  tokens: HonorTokenValue[];
  totalHonor: number;
  knowledge: PlayerKnowledgeEntry[];
  /** Only populated during DRAFT_PICK_1 / DRAFT_PICK_2 before this player has picked */
  draftPack: NinjaCard[] | null;
  /** Whether a Shapeshifter has acted this round (UI hint that earlier intel may be stale) */
  shapeshifterActedThisRound: boolean;
}

export type ActivePromptView =
  | {
      kind: 'HOUSE_VIEW';
      ready: boolean;
    }
  | {
      kind: 'DRAFT_PICK';
      pickNumber: 1 | 2;
      alreadyPicked: boolean;
    }
  | {
      kind: 'PHASE_BEAT';
      beat: 'ANNOUNCE' | 'PHASE_END' | 'HOUSE_REVEAL' | 'SCORING';
    }
  | {
      kind: 'DECLARE_PHASE';
      /** True for every living player (no-tell timing); matchingCardIds may be empty */
      canAct: boolean;
      alreadyDeclared: boolean;
      matchingCardIds: string[];
    }
  | {
      kind: 'PICK_TARGET';
      cardKind: 'SPY' | 'MYSTIC' | 'TROUBLEMAKER' | 'JUDGE' | 'BLIND_ASSASSIN' | 'SHINOBI';
      validTargetIds: string[];
    }
  | {
      kind: 'PICK_TWO_TARGETS';
      cardKind: 'SHAPESHIFTER';
      validTargetIds: string[];
    }
  | {
      kind: 'DECIDE_SWAP';
      cardKind: 'SHAPESHIFTER';
      targetAId: string;
      targetBId: string;
      houseA: HouseCard;
      houseB: HouseCard;
    }
  | {
      kind: 'GRAVE_DIGGER_PICK';
      cardKind: 'GRAVE_DIGGER';
      offeredCards: NinjaCard[];
      /** Subset of offeredCards IDs that can be played immediately (excludes Reaction/Reveal cards) */
      immediatelyPlayableCardIds: string[];
    }
  | {
      kind: 'DECIDE_REVEAL';
      cardKind: 'TROUBLEMAKER';
      targetId: string;
      houseCard: HouseCard;
    }
  | {
      kind: 'SPIRIT_MERCHANT_PEEK';
      cardKind: 'SPIRIT_MERCHANT';
      validTargetIds: string[];
    }
  | {
      kind: 'SPIRIT_MERCHANT_SWAP';
      cardKind: 'SPIRIT_MERCHANT';
      targetId: string;
      peekedHouse: HouseCard | null;
      peekedTokenIndex: number | null;
      peekedTokenValue: HonorTokenValue | null;
      myTokenCount: number;
      theirTokenCount: number;
    }
  | {
      kind: 'THIEF_STEAL';
      cardKind: 'THIEF';
      validTargetIds: string[];
    }
  | {
      kind: 'SHINOBI_DECIDE_KILL';
      cardKind: 'SHINOBI';
      targetId: string;
      houseCard: HouseCard;
    }
  | {
      kind: 'REACT_TO_KILL';
      attackerId: string;
      sourceCardKind: 'BLIND_ASSASSIN' | 'SHINOBI';
      /** Always shown to the kill target (no-tell timing); empty if target has no reaction card */
      playableReactionCardIds: string[];
    }
  | {
      kind: 'WAITING_FOR_ACTION';
      actorId: string;
      cardKind: NinjaCardKind;
      /** Named target(s) already chosen for multi-step resolution (public table info; never peeked values) */
      targetIds: string[];
    }
  | {
      kind: 'WAITING_FOR_REACTION';
      attackerId: string;
      targetId: string;
      sourceCardKind: 'BLIND_ASSASSIN' | 'SHINOBI';
    };

export interface SubmissionProgress {
  submitted: number;
  total: number;
  /**
   * Player IDs who have not locked in yet.
   * ONLY populated during HOUSE_VIEW, DRAFT_PICK_1, and DRAFT_PICK_2 (where every player must act).
   * STRICTLY omitted during Night DECLARE and all Night steps so timing never leaks roles.
   */
  waitingOnPlayerIds?: string[];
}

export interface PlayerGameView {
  roomCode: string;
  rulesVersion: string;
  /** Fresh opaque ID per distinct input barrier; pass back on actions to prevent stale double-taps */
  stepId: string;
  hostId: string | null;
  settings: RoomSettings;
  phase: GamePhase;
  nightStep: NightStep | null;
  roundNumber: number;
  deadline: number | null;
  paused: boolean;
  /** Aggregate locked-in count during simultaneous steps (never reveals WHICH player hasn't submitted) */
  submissionProgress: SubmissionProgress | null;
  players: PublicPlayerView[];
  /** Null for spectators */
  self: SelfPlayerView | null;
  prompt: ActivePromptView | null;
  /** Number of remaining Honor tokens in the bag */
  remainingTokensCount: number;
  /** Number of cards currently in the face-down discard pile */
  discardCount: number;
  lastRoundSummary: RoundSummary | null;
  winnerIds: string[];
  /** Populated ONLY at GAME_OVER with competition places (1, 1, 3) */
  finalStandings: FinalStanding[] | null;
  log: PublicLogEntry[];
}

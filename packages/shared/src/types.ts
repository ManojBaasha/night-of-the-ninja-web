export type House = 'LOTUS' | 'CRANE' | 'RONIN';

export interface HouseCard {
  id: string;
  house: House;
  /** 1 is highest rank; null for Ronin */
  rank: number | null;
}

export type NinjaCardCategory =
  | 'SPY'
  | 'MYSTIC'
  | 'TRICKSTER'
  | 'BLIND_ASSASSIN'
  | 'SHINOBI'
  | 'REACTION'
  | 'REVEAL';

export type NinjaCardKind =
  | 'SPY'
  | 'MYSTIC'
  | 'SHAPESHIFTER'
  | 'GRAVE_DIGGER'
  | 'TROUBLEMAKER'
  | 'SPIRIT_MERCHANT'
  | 'THIEF'
  | 'JUDGE'
  | 'BLIND_ASSASSIN'
  | 'SHINOBI'
  | 'MIRROR_MONK'
  | 'MARTYR'
  | 'MASTERMIND';

export interface NinjaCard {
  id: string;
  kind: NinjaCardKind;
  category: NinjaCardCategory;
  name: string;
  /** 1..6 resolution order within a Night phase; null for Reaction/Reveal cards */
  initiative: number | null;
  description: string;
}

export type HonorTokenValue = 2 | 3 | 4;

export interface HonorToken {
  id: string;
  value: HonorTokenValue;
}

export type NightPhase =
  | 'NIGHT_SPY'
  | 'NIGHT_MYSTIC'
  | 'NIGHT_TRICKSTER'
  | 'NIGHT_BLIND_ASSASSIN'
  | 'NIGHT_SHINOBI';

export type GamePhase =
  | 'LOBBY'
  | 'HOUSE_VIEW'
  | 'DRAFT_PICK_1'
  | 'DRAFT_PICK_2'
  | NightPhase
  | 'HOUSE_REVEAL'
  | 'SCORING'
  | 'GAME_OVER';

export type NightStep =
  | 'ANNOUNCE'
  | 'DECLARE'
  | 'RESOLVE'
  | 'REACT'
  | 'PHASE_END';

export interface RoomSettings {
  /** When false, player decision steps (House view, draft, play/pass, targeting, reactions) have no countdown; short automatic beats still advance. */
  timersEnabled: boolean;
  houseViewMs: number;
  draftPickMs: number;
  phaseBeatMs: number;
  declareMs: number;
  resolveActionMs: number;
  reactionMs: number;
  revealBeatMs: number;
  scoringBeatMs: number;
  winningHonorScore: number;
}

export type RoomSettingsPresetKey = 'RELAXED' | 'NORMAL' | 'FAST';

export const ROOM_SETTINGS_PRESETS: Record<
  RoomSettingsPresetKey,
  Omit<RoomSettings, 'winningHonorScore'>
> = {
  RELAXED: {
    timersEnabled: true,
    houseViewMs: 20_000,
    draftPickMs: 45_000,
    phaseBeatMs: 2_500,
    declareMs: 25_000,
    resolveActionMs: 45_000,
    reactionMs: 12_000,
    revealBeatMs: 10_000,
    scoringBeatMs: 7_000,
  },
  NORMAL: {
    timersEnabled: true,
    houseViewMs: 10_000,
    draftPickMs: 25_000,
    phaseBeatMs: 2_000,
    declareMs: 15_000,
    resolveActionMs: 30_000,
    reactionMs: 8_000,
    revealBeatMs: 6_000,
    scoringBeatMs: 5_000,
  },
  FAST: {
    timersEnabled: true,
    houseViewMs: 6_000,
    draftPickMs: 15_000,
    phaseBeatMs: 1_500,
    declareMs: 10_000,
    resolveActionMs: 15_000,
    reactionMs: 6_000,
    revealBeatMs: 4_000,
    scoringBeatMs: 4_000,
  },
};

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  ...ROOM_SETTINGS_PRESETS.NORMAL,
  winningHonorScore: 10,
};

export interface PlayedCardRecord {
  playerId: string;
  card: NinjaCard;
  phase: GamePhase;
  resolved: boolean;
  fizzled?: boolean;
}

export type PlayerKnowledgeEntry =
  | {
      id: string;
      round: number;
      kind: 'SPY_PEEK';
      targetId: string;
      houseCard: HouseCard;
      /** True if a Shapeshifter targeted this seat AFTER this House peek */
      seenBeforeSwap?: boolean;
    }
  | {
      id: string;
      round: number;
      kind: 'MYSTIC_PEEK';
      targetId: string;
      houseCard: HouseCard;
      ninjaCard: NinjaCard | null;
      seenBeforeSwap?: boolean;
    }
  | {
      id: string;
      round: number;
      kind: 'SHAPESHIFTER_RESULT';
      targetAId: string;
      targetBId: string;
      houseA: HouseCard;
      houseB: HouseCard;
      /** Null while actor is still deciding swap vs keep */
      swapped: boolean | null;
      seenBeforeSwapA?: boolean;
      seenBeforeSwapB?: boolean;
    }
  | {
      id: string;
      round: number;
      kind: 'GRAVE_DIGGER_PICK';
      pickedCard: NinjaCard;
      playedImmediately: boolean;
    }
  | {
      id: string;
      round: number;
      kind: 'TROUBLEMAKER_PEEK';
      targetId: string;
      houseCard: HouseCard;
      /** Null while actor is still deciding whether to expose publicly */
      revealed: boolean | null;
      seenBeforeSwap?: boolean;
    }
  | {
      id: string;
      round: number;
      kind: 'SPIRIT_MERCHANT_HOUSE';
      targetId: string;
      houseCard: HouseCard;
      seenBeforeSwap?: boolean;
    }
  | {
      id: string;
      round: number;
      kind: 'SPIRIT_MERCHANT_TOKEN';
      targetId: string;
      tokenIndex: number;
      tokenValue: HonorTokenValue;
    }
  | {
      id: string;
      round: number;
      kind: 'SHINOBI_PEEK';
      targetId: string;
      houseCard: HouseCard;
      /** Null while actor is still deciding Kill vs Spare */
      killed: boolean | null;
      seenBeforeSwap?: boolean;
    };

export type LogVisibility = 'PUBLIC' | { only: string[] };

export interface GameLogEntry {
  id: string;
  round: number;
  phase: GamePhase;
  timestamp: number;
  text: string;
  visibility: LogVisibility;
}

export interface RoundSummary {
  roundNumber: number;
  winningHouse: 'LOTUS' | 'CRANE' | null;
  isTotalTie: boolean;
  mastermindPlayerId: string | null;
  roninWinnerId: string | null;
  awardedPlayerIds: string[];
  /** Houses publicly revealed by the end of Reveal (survivors + prior public flips; never dead hidden Houses) */
  revealedHouses: Record<string, HouseCard>;
}

export interface FinalStanding {
  playerId: string;
  name: string;
  /** Standard competition ranking (1, 1, 3) by Honor descending, no survival tiebreak */
  place: number;
  score: number;
  tokens: HonorTokenValue[];
}

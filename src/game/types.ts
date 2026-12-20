export const RULES_VERSION = "notn-core-v1-provisional" as const;
export type RulesVersion = typeof RULES_VERSION;

export type SeatId = string;
export type CardId = string;
export type HouseId = string;
export type TokenId = string;
export type TokenHandle = string;

export const NIGHT_PHASES = ["spy", "mystic", "trickster", "blindAssassin", "shinobi"] as const;
export type NightPhase = (typeof NIGHT_PHASES)[number];

export const CARD_KINDS = [
  "spy",
  "mystic",
  "shapeshifter",
  "graveDigger",
  "troublemaker",
  "spiritMerchant",
  "thief",
  "judge",
  "blindAssassin",
  "shinobi",
  "mirrorMonk",
  "martyr",
  "mastermind",
] as const;
export type CardKind = (typeof CARD_KINDS)[number];
export type ReactionKind = Extract<CardKind, "mirrorMonk" | "martyr">;

export type HouseFaction = "crane" | "lotus" | "ronin";
export type TokenValue = 2 | 3 | 4;

export const MIN_SEATS = 4;
export const MAX_SEATS = 11;
export const VICTORY_POINTS = 10;

export type GameErrorCode =
  | "INVALID_SETUP"
  | "MATCH_NOT_LIVE"
  | "ENTROPY_MISMATCH"
  | "ENTROPY_REUSED"
  | "STALE_STEP"
  | "NOT_AT_INPUT"
  | "UNKNOWN_SEAT"
  | "SEAT_UNAVAILABLE"
  | "NOT_REQUIRED"
  | "ALREADY_SUBMITTED"
  | "WRONG_CHOICE"
  | "ILLEGAL_CHOICE"
  | "ENGINE_STALLED"
  | "INVARIANT";

export class GameRuleError extends Error {
  constructor(readonly code: GameErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "GameRuleError";
  }
}

export function assertNever(value: never): never {
  throw new GameRuleError("INVARIANT", `Unhandled variant ${JSON.stringify(value)}`);
}

import type { EntropyCursor } from "./entropy";
import type {
  CardId,
  HouseFaction,
  HouseId,
  NightPhase,
  RulesVersion,
  SeatId,
  TokenHandle,
  TokenId,
  TokenValue,
} from "./types";

export type SeatRecord = { readonly seatId: SeatId; readonly seatNo: number; active: boolean };

export type OwnedToken = { tokenId: TokenId; handle: TokenHandle };

export type TokenLedger = {
  // Draw from the front.
  stack: TokenId[];
  spares: TokenId[];
  owned: Record<SeatId, OwnedToken[]>;
  frozen: Record<SeatId, TokenId[]>;
  values: Record<TokenId, TokenValue>;
  sparesReleased: boolean;
  batches: string[];
  nextBatchSerial: number;
};

export type SeatStats = { rounds: number; survived: number; eliminations: number };

export type Checkpoint = {
  round: number;
  stack: TokenId[];
  spares: TokenId[];
  owned: Record<SeatId, TokenId[]>;
  sparesReleased: boolean;
  batches: string[];
  stats: Record<SeatId, SeatStats>;
};

export type HandCard = { cardId: CardId; status: "held" | "expired"; recovered: boolean };

export type TableCardStatus = "queued" | "resolving" | "resolved" | "cancelled" | "flipped";
export type TableCard = {
  cardId: CardId;
  seatId: SeatId;
  status: TableCardStatus;
  via: "declared" | "recovered" | "reaction" | "reveal";
};

export type EffectFrame =
  | { step: "spy.target"; cardId: CardId; actor: SeatId }
  | { step: "mystic.target"; cardId: CardId; actor: SeatId }
  | { step: "shapeshifter.pair"; cardId: CardId; actor: SeatId }
  | { step: "shapeshifter.swap"; cardId: CardId; actor: SeatId; pair: [SeatId, SeatId] }
  | { step: "graveDigger.sample"; cardId: CardId; actor: SeatId }
  | { step: "graveDigger.recover"; cardId: CardId; actor: SeatId; sample: CardId[] }
  | { step: "troublemaker.target"; cardId: CardId; actor: SeatId }
  | { step: "troublemaker.expose"; cardId: CardId; actor: SeatId; target: SeatId }
  | { step: "spiritMerchant.inspect"; cardId: CardId; actor: SeatId }
  | { step: "spiritMerchant.trade"; cardId: CardId; actor: SeatId; target: SeatId }
  | { step: "thief.reveal"; cardId: CardId; actor: SeatId }
  | { step: "thief.steal"; cardId: CardId; actor: SeatId }
  | { step: "judge.reveal"; cardId: CardId; actor: SeatId }
  | { step: "judge.target"; cardId: CardId; actor: SeatId }
  | { step: "blindAssassin.target"; cardId: CardId; actor: SeatId }
  | { step: "shinobi.target"; cardId: CardId; actor: SeatId }
  | { step: "shinobi.strike"; cardId: CardId; actor: SeatId; target: SeatId }
  | { step: "lethal.react"; cardId: CardId; attacker: SeatId; target: SeatId }
  | { step: "awaitChild"; cardId: CardId; actor: SeatId };

export type RoundZones = {
  ring: SeatId[];
  houses: Record<SeatId, HouseId>;
  houseBox: HouseId[];
  alive: Record<SeatId, boolean>;
  locked: SeatId[];
  publicHouse: Record<SeatId, HouseId | null>;
  unused: CardId[];
  packets: Record<SeatId, CardId[]>;
  hands: Record<SeatId, HandCard[]>;
  discard: CardId[];
  table: TableCard[];
  queue: CardId[];
  effects: EffectFrame[];
  deaths: SeatId[];
  awards: Record<SeatId, TokenId[]>;
};

export type AwardOutcome =
  | { kind: "house"; house: Exclude<HouseFaction, "ronin"> }
  | { kind: "override"; house: HouseFaction; holder: SeatId }
  | { kind: "tie" };

export type RecapSummary = {
  outcome: AwardOutcome;
  recipients: SeatId[];
  revealed: Record<SeatId, HouseId>;
  mastermind: SeatId | null;
  tokenCounts: Record<SeatId, number>;
  /** Honor values awarded this reveal, keyed by seat. Empty seats omitted. */
  awards: Record<SeatId, TokenValue[]>;
};

export type Phase =
  | { kind: "draft"; pick: 1 | 2; picks: Record<SeatId, CardId | null> }
  | { kind: "declare"; night: NightPhase; submissions: Record<SeatId, CardId[] | null> }
  | { kind: "resolve"; night: NightPhase }
  | { kind: "reveal" }
  | { kind: "recap"; recap: RecapSummary; confirmed: Record<SeatId, boolean> };

export type ObservedFact =
  | { kind: "house"; subject: SeatId; houseId: HouseId }
  | { kind: "pair"; subjects: [SeatId, SeatId]; houseIds: [HouseId, HouseId] }
  | { kind: "mystic"; subject: SeatId; houseId: HouseId; cardId: CardId | null }
  | { kind: "token"; subject: SeatId; handle: TokenHandle; value: TokenValue }
  | { kind: "swap"; subjects: [SeatId, SeatId]; swapped: boolean };

export type Observation = { seq: number; observer: SeatId; source: CardId | "deal" } & ObservedFact;

export type EventBody =
  | { kind: "roundStarted"; round: number; seats: number }
  | { kind: "draftPassed" }
  | { kind: "draftComplete" }
  | {
    kind: "declarationsRevealed";
    night: NightPhase;
    cards: { cardId: CardId; seatId: SeatId }[];
    passed: SeatId[];
  }
  | { kind: "resolving"; cardId: CardId; seatId: SeatId; nested: boolean }
  | { kind: "cancelled"; cardId: CardId; seatId: SeatId }
  | { kind: "targeted"; cardId: CardId; seatId: SeatId; targets: SeatId[] }
  | { kind: "houseRevealed"; seatId: SeatId; houseId: HouseId; cause: "troublemaker" | "thief" | "judge" | "reveal" }
  | { kind: "houseCovered"; seatIds: SeatId[] }
  | { kind: "mastermindRevealed"; seatId: SeatId; cardId: CardId }
  | { kind: "recovered"; cardId: CardId; seatId: SeatId; played: CardId | null }
  | { kind: "tokenMoved"; from: SeatId | "supply"; to: SeatId; cause: "steal" | "martyr" | "award" }
  | { kind: "tokensExchanged"; seatIds: [SeatId, SeatId] }
  | { kind: "attempt"; cardId: CardId; attacker: SeatId; target: SeatId }
  | { kind: "reaction"; seatId: SeatId; cardId: CardId }
  | { kind: "died"; seatId: SeatId; by: SeatId }
  | { kind: "effectEnded"; cardId: CardId }
  | { kind: "nightEnded"; early: boolean }
  | { kind: "awards"; outcome: AwardOutcome; recipients: SeatId[] }
  | { kind: "seatsDeparted"; seatIds: SeatId[]; roundVoided: boolean };

export type PublicEvent = { seq: number } & EventBody;

export type ReserveRecord = { round: number; kind: "spares" | "batch"; id: string };

export type LiveMatch = {
  status: "live";
  rulesVersion: RulesVersion;
  seats: SeatRecord[];
  entropy: EntropyCursor;
  retiredStreams: string[];
  step: { id: string; open: boolean; seq: number };
  round: number;
  tokens: TokenLedger;
  stats: Record<SeatId, SeatStats>;
  checkpoint: Checkpoint;
  zones: RoundZones;
  phase: Phase;
  events: PublicEvent[];
  eventSeq: number;
  observations: Observation[];
  observationSeq: number;
  diagnostics: { reserve: ReserveRecord[] };
};

export type Standing = {
  seatId: SeatId;
  points: number;
  place: number | null;
  won: boolean;
  forfeited: boolean;
  rounds: number;
  survived: number;
  eliminations: number;
};

export type CompletedMatch = {
  status: "completed";
  rulesVersion: RulesVersion;
  seats: SeatRecord[];
  round: number;
  step: { id: string };
  standings: Standing[];
  finalRecap: RecapSummary;
  events: PublicEvent[];
  diagnostics: { reserve: ReserveRecord[] };
};

export type VoidMatch = {
  status: "void";
  rulesVersion: RulesVersion;
  seats: SeatRecord[];
  step: { id: string };
};

export type MatchState = LiveMatch | CompletedMatch | VoidMatch;

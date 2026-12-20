import type { LegalAction } from "./actions";
import { handCards, isAlive, ownedTokens } from "./context";
import { currentPrompt, legalActions } from "./reduce";
import type {
  AwardOutcome,
  LiveMatch,
  MatchState,
  Observation,
  PublicEvent,
  RecapSummary,
  Standing,
  TableCardStatus,
} from "./state";
import {
  GameRuleError,
  assertNever,
  type CardId,
  type HouseId,
  type NightPhase,
  type RulesVersion,
  type SeatId,
  type TokenHandle,
  type TokenValue,
} from "./types";

export type PublicSeatView = {
  seatId: SeatId;
  seatNo: number;
  active: boolean;
  alive: boolean | null;
  house: HouseId | null;
  tokenCount: number;
  tokenHandles: TokenHandle[];
};

export type PublicPhaseView =
  | { kind: "draft"; pick: 1 | 2 }
  | { kind: "declare"; night: NightPhase }
  | { kind: "resolve"; night: NightPhase }
  | { kind: "recap" }
  | { kind: "completed" }
  | { kind: "void" };

export type PublicPromptView =
  | { kind: "barrier"; barrier: "draft" | "declare" | "recap"; submitted: number; required: number }
  | { kind: "waiting"; seatId: SeatId; cardId: CardId }
  | { kind: "reaction"; attacker: SeatId; target: SeatId; cardId: CardId };

export type TableCardView = { cardId: CardId; seatId: SeatId; status: TableCardStatus };

export type RecapView = {
  outcome: AwardOutcome;
  recipients: SeatId[];
  revealed: Record<SeatId, HouseId>;
  mastermind: SeatId | null;
  tokenCounts: Record<SeatId, number>;
  awards: Record<SeatId, TokenValue[]>;
};

export type ObservationView = Observation;

export type PrivateSelfView = {
  seatId: SeatId;
  alive: boolean;
  house: { covered: true } | { covered: false; houseId: HouseId };
  hand: { cardId: CardId; status: "held" | "expired" }[];
  draft: { incoming: CardId[]; selection: CardId | null } | null;
  declaration: CardId[] | null;
  confirmed: boolean | null;
  tokens: { handle: TokenHandle; value: TokenValue }[];
  points: number;
  observations: ObservationView[];
  recoverSample: CardId[] | null;
  reward: TokenValue[] | null;
  legalActions: LegalAction[];
};

export type PlayerView = {
  rulesVersion: RulesVersion;
  status: MatchState["status"];
  stepId: string;
  round: number | null;
  viewer: SeatId;
  seats: PublicSeatView[];
  phase: PublicPhaseView;
  prompt: PublicPromptView | null;
  table: TableCardView[];
  events: PublicEvent[];
  recap: RecapView | null;
  standings: Standing[] | null;
  self: PrivateSelfView | null;
};

function recapView(recap: RecapSummary): RecapView {
  return {
    outcome: structuredClone(recap.outcome),
    recipients: [...recap.recipients],
    revealed: { ...recap.revealed },
    mastermind: recap.mastermind,
    tokenCounts: { ...recap.tokenCounts },
    awards: Object.fromEntries(
      Object.entries(recap.awards).map(([seat, values]) => [seat, [...values]]),
    ),
  };
}

function phaseView(s: LiveMatch): PublicPhaseView {
  const phase = s.phase;
  switch (phase.kind) {
    case "draft":
      return { kind: "draft", pick: phase.pick };
    case "declare":
      return { kind: "declare", night: phase.night };
    case "resolve":
      return { kind: "resolve", night: phase.night };
    case "reveal":
      throw new GameRuleError("INVARIANT", "reveal is automatic");
    case "recap":
      return { kind: "recap" };
    default:
      return assertNever(phase);
  }
}

function promptView(s: LiveMatch): PublicPromptView | null {
  const prompt = currentPrompt(s);
  if (!prompt) return null;
  switch (prompt.kind) {
    case "draft":
    case "declare":
    case "recap":
      return {
        kind: "barrier",
        barrier: prompt.kind,
        submitted: prompt.required.length - prompt.pending.length,
        required: prompt.required.length,
      };
    case "effect":
      if (prompt.frame.step === "lethal.react") {
        return {
          kind: "reaction",
          attacker: prompt.frame.attacker,
          target: prompt.frame.target,
          cardId: prompt.frame.cardId,
        };
      }
      return { kind: "waiting", seatId: prompt.seat, cardId: prompt.frame.cardId };
    default:
      return assertNever(prompt);
  }
}

function ownHouse(s: LiveMatch, seat: SeatId): PrivateSelfView["house"] {
  const exposed = s.zones.publicHouse[seat];
  if (exposed) return { covered: false, houseId: exposed };
  if (s.zones.locked.includes(seat)) return { covered: true };
  return { covered: false, houseId: s.zones.houses[seat] };
}

function privateSelf(s: LiveMatch, seat: SeatId): PrivateSelfView {
  const phase = s.phase;
  const top = s.zones.effects.at(-1);
  const tokens = ownedTokens(s, seat).map((token) => ({ handle: token.handle, value: s.tokens.values[token.tokenId] }));
  return {
    seatId: seat,
    alive: isAlive(s, seat),
    house: ownHouse(s, seat),
    hand: handCards(s, seat).map((card) => ({ cardId: card.cardId, status: card.status })),
    draft:
      phase.kind === "draft"
        ? { incoming: [...s.zones.packets[seat]], selection: phase.picks[seat] ?? null }
        : null,
    declaration: phase.kind === "declare" ? (phase.submissions[seat] ? [...(phase.submissions[seat] ?? [])] : null) : null,
    confirmed: phase.kind === "recap" ? phase.confirmed[seat] === true : null,
    tokens,
    points: tokens.reduce((sum, token) => sum + token.value, 0),
    observations: s.observations.filter((entry) => entry.observer === seat).map((entry) => structuredClone(entry)),
    recoverSample: top?.step === "graveDigger.recover" && top.actor === seat ? [...top.sample] : null,
    reward:
      phase.kind === "recap" ? (s.zones.awards[seat] ?? []).map((tokenId) => s.tokens.values[tokenId]) : null,
    legalActions: legalActions(s, seat),
  };
}

// The only path from canonical state to a client. Every field is copied
// from an explicit allowlist for the requesting seat.
export function viewFor(state: MatchState, actorSeatId: SeatId): PlayerView {
  const seatRecord = state.seats.find((seat) => seat.seatId === actorSeatId);
  if (!seatRecord) throw new GameRuleError("UNKNOWN_SEAT");
  if (state.status === "void") {
    return {
      rulesVersion: state.rulesVersion,
      status: "void",
      stepId: state.step.id,
      round: null,
      viewer: actorSeatId,
      seats: state.seats.map((seat) => ({
        seatId: seat.seatId,
        seatNo: seat.seatNo,
        active: seat.active,
        alive: null,
        house: null,
        tokenCount: 0,
        tokenHandles: [],
      })),
      phase: { kind: "void" },
      prompt: null,
      table: [],
      events: [],
      recap: null,
      standings: null,
      self: null,
    };
  }
  if (state.status === "completed") {
    return {
      rulesVersion: state.rulesVersion,
      status: "completed",
      stepId: state.step.id,
      round: state.round,
      viewer: actorSeatId,
      seats: state.seats.map((seat) => ({
        seatId: seat.seatId,
        seatNo: seat.seatNo,
        active: seat.active,
        alive: null,
        house: seat.active ? (state.finalRecap.revealed[seat.seatId] ?? null) : null,
        tokenCount: state.finalRecap.tokenCounts[seat.seatId] ?? 0,
        tokenHandles: [],
      })),
      phase: { kind: "completed" },
      prompt: null,
      table: [],
      events: state.events.map((event) => structuredClone(event)),
      recap: recapView(state.finalRecap),
      standings: state.standings.map((standing) => ({ ...standing })),
      self: null,
    };
  }
  if (!seatRecord.active) throw new GameRuleError("SEAT_UNAVAILABLE");
  const s = state;
  return {
    rulesVersion: s.rulesVersion,
    status: "live",
    stepId: s.step.id,
    round: s.round,
    viewer: actorSeatId,
    seats: s.seats.map((seat) => ({
      seatId: seat.seatId,
      seatNo: seat.seatNo,
      active: seat.active,
      alive: seat.active ? isAlive(s, seat.seatId) : null,
      house: seat.active ? (s.zones.publicHouse[seat.seatId] ?? null) : null,
      tokenCount: seat.active ? ownedTokens(s, seat.seatId).length : 0,
      tokenHandles: seat.active ? ownedTokens(s, seat.seatId).map((token) => token.handle) : [],
    })),
    phase: phaseView(s),
    prompt: promptView(s),
    table: s.zones.table.map((card) => ({ cardId: card.cardId, seatId: card.seatId, status: card.status })),
    events: s.events.map((event) => structuredClone(event)),
    recap: s.phase.kind === "recap" ? recapView(s.phase.recap) : null,
    standings: null,
    self: privateSelf(s, actorSeatId),
  };
}

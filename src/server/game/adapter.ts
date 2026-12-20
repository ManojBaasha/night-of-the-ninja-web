import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import type { JSONValue } from "postgres";
import {
  GameRuleError, RULES_VERSION, apply, createHmacEntropy, init, retire, viewFor,
  type Choice, type LegalAction, type MatchState as GameState, type PlayerView,
} from "@/game";
import type { PlayChoiceOption } from "@/lib/play";
import { AuthResponseError } from "@/server/auth/http";
import type { MatchAdapter, MatchOutcome, MatchProjection, MatchState } from "@/server/rooms/match";

export type EntropySecret = { streamId: string; key: string };

function freshSecret(): EntropySecret {
  return { streamId: randomUUID(), key: randomBytes(32).toString("hex") };
}

// Engine step IDs are 128 random bits. Present them as RFC 4122 v4 UUIDs for
// the room contract; the room row stores this form for each input barrier.
export function stepUuid(engineStepId: string) {
  const hex = engineStepId.toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new Error("Unexpected engine step format");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`;
}

function rejectGameError(error: unknown): never {
  if (!(error instanceof GameRuleError)) throw error;
  switch (error.code) {
    case "STALE_STEP":
    case "NOT_AT_INPUT":
      throw new AuthResponseError(409, "STEP_CHANGED");
    case "MATCH_NOT_LIVE":
      throw new AuthResponseError(409, "ROOM_LOCKED");
    case "NOT_REQUIRED":
      throw new AuthResponseError(409, "NOT_YOUR_TURN");
    case "ALREADY_SUBMITTED":
      throw new AuthResponseError(409, "CHOICE_LOCKED");
    case "WRONG_CHOICE":
    case "ILLEGAL_CHOICE":
      throw new AuthResponseError(422, "CHOICE_INVALID");
    case "UNKNOWN_SEAT":
    case "SEAT_UNAVAILABLE":
      throw new AuthResponseError(403, "SEAT_UNAVAILABLE");
    case "INVALID_SETUP":
    case "ENTROPY_MISMATCH":
    case "ENTROPY_REUSED":
    case "ENGINE_STALLED":
    case "INVARIANT":
      // Never forward engine detail; it can name concealed cards.
      throw new Error("Match engine failure");
    default: {
      const unreachable: never = error.code;
      throw new Error(`Unhandled engine code ${String(unreachable)}`);
    }
  }
}

function outcomeOf(state: GameState): MatchOutcome {
  switch (state.status) {
    case "live":
      return { status: "live" };
    case "void":
      return { status: "void" };
    case "completed":
      return {
        status: "completed",
        results: state.standings.map((standing) => ({
          userId: standing.seatId,
          points: standing.points,
          place: standing.place,
          won: standing.won,
          forfeited: standing.forfeited,
          rounds: standing.rounds,
          survived: standing.survived,
          eliminations: standing.eliminations,
        })),
        finalRecap: {
          outcome: structuredClone(state.finalRecap.outcome),
          recipients: [...state.finalRecap.recipients],
          revealed: { ...state.finalRecap.revealed },
          mastermind: state.finalRecap.mastermind,
          tokenCounts: { ...state.finalRecap.tokenCounts },
          awards: Object.fromEntries(
            Object.entries(state.finalRecap.awards).map(([seat, values]) => [seat, [...values]]),
          ),
        },
      };
    default: {
      const unreachable: never = state;
      throw new Error(`Unhandled match status ${JSON.stringify(unreachable)}`);
    }
  }
}

function step(state: GameState, entropyKey?: string): MatchState {
  return {
    state: state as unknown as JSONValue,
    stepId: stepUuid(state.step.id),
    ...(entropyKey && { entropyKey }),
    outcome: outcomeOf(state),
  };
}

function choiceOption(action: Exclude<LegalAction, { type: "CONTINUE" }>): PlayChoiceOption {
  switch (action.type) {
    case "PICK":
    case "DECLARE":
      return { type: action.type, cardIds: [...action.cardIds] };
    case "TARGET":
    case "PAIR":
      return { type: action.type, seatIds: [...action.seatIds] };
    case "SWAP":
    case "EXPOSE":
    case "STRIKE":
      return { type: action.type };
    case "RECOVER":
      return { type: "RECOVER", options: action.options.map((option) => ({ cardId: option.cardId, modes: [...option.modes] })) };
    case "INSPECT":
      return {
        type: "INSPECT",
        houseSeatIds: [...action.houseSeatIds],
        tokens: action.tokens.map((entry) => ({ seatId: entry.seatId, tokenHandles: [...entry.tokenHandles] })),
      };
    case "TRADE":
      return { type: "TRADE", giveHandles: [...action.giveHandles], takeHandles: [...action.takeHandles] };
    case "STEAL":
      return {
        type: "STEAL",
        targets: action.targets.map((entry) => ({ seatId: entry.seatId, tokenHandles: [...entry.tokenHandles] })),
      };
    case "REACT":
      return { type: "REACT", cardIds: [...action.cardIds] };
    default: {
      const unreachable: never = action;
      throw new Error(`Unhandled legal action ${JSON.stringify(unreachable)}`);
    }
  }
}

function phaseView(phase: PlayerView["phase"]): MatchProjection["game"]["phase"] {
  switch (phase.kind) {
    case "draft":
      return { kind: "draft", pick: phase.pick };
    case "declare":
    case "resolve":
      return { kind: phase.kind, night: phase.night };
    case "recap":
      return { kind: "recap" };
    case "completed":
    case "void":
      throw new Error("Finished matches have no live phase");
    default: {
      const unreachable: never = phase;
      throw new Error(`Unhandled phase ${JSON.stringify(unreachable)}`);
    }
  }
}

// Copies the reducer's per-seat projection field by field. The room boundary
// then parses the result with strict schemas before it can leave the server.
function projection(view: PlayerView): MatchProjection | null {
  if (view.status !== "live" || !view.self) return null;
  const self = view.self;
  const legal = self.legalActions;
  return {
    game: {
      rulesVersion: view.rulesVersion,
      round: view.round ?? 0,
      seats: view.seats.map((seat) => ({
        seatId: seat.seatId,
        seatNo: seat.seatNo,
        active: seat.active,
        alive: seat.alive,
        house: seat.house,
        tokenCount: seat.tokenCount,
        tokenHandles: [...seat.tokenHandles],
      })),
      phase: phaseView(view.phase),
      prompt: view.prompt && structuredClone(view.prompt),
      table: view.table.map((card) => ({ cardId: card.cardId, seatId: card.seatId, status: card.status })),
      events: view.events.map((event) => structuredClone(event)),
      recap: view.recap && {
        outcome: structuredClone(view.recap.outcome),
        recipients: [...view.recap.recipients],
        revealed: { ...view.recap.revealed },
        mastermind: view.recap.mastermind,
        tokenCounts: { ...view.recap.tokenCounts },
        awards: Object.fromEntries(
          Object.entries(view.recap.awards).map(([seat, values]) => [seat, [...values]]),
        ),
      },
    },
    self: {
      seatId: self.seatId,
      alive: self.alive,
      house: self.house.covered ? { covered: true } : { covered: false, houseId: self.house.houseId },
      hand: self.hand.map((card) => ({ cardId: card.cardId, status: card.status })),
      draft: self.draft && { incoming: [...self.draft.incoming], selection: self.draft.selection },
      declaration: self.declaration && [...self.declaration],
      confirmed: self.confirmed,
      tokens: self.tokens.map((token) => ({ handle: token.handle, value: token.value })),
      points: self.points,
      observations: self.observations.map((entry) => structuredClone(entry)),
      recoverSample: self.recoverSample && [...self.recoverSample],
      reward: self.reward && [...self.reward],
      choices: legal.flatMap((action) => action.type === "CONTINUE" ? [] : [choiceOption(action)]),
    },
    actions: legal.map((action) => action.type === "CONTINUE" ? "CONTINUE" as const : "CHOOSE" as const),
  };
}

function entropyFor(state: GameState, key: string | null) {
  if (state.status !== "live" || !key) throw new Error("Live match entropy unavailable");
  return createHmacEntropy(state.entropy.streamId, Buffer.from(key, "hex"));
}

export function nightAdapter(options: { secret?: () => EntropySecret } = {}): MatchAdapter {
  const nextSecret = options.secret ?? freshSecret;
  return {
    rulesVersion: RULES_VERSION,
    initialize(orderedUserIds) {
      const secret = nextSecret();
      try {
        return step(init(orderedUserIds, createHmacEntropy(secret.streamId, Buffer.from(secret.key, "hex"))), secret.key);
      } catch (error) {
        rejectGameError(error);
      }
    },
    retire({ state, departingUserIds }) {
      const secret = nextSecret();
      const entropy = createHmacEntropy(secret.streamId, Buffer.from(secret.key, "hex"));
      try {
        return step(retire(state as unknown as GameState, departingUserIds, entropy), secret.key);
      } catch (error) {
        rejectGameError(error);
      }
    },
    apply({ state, entropyKey, actor, input }) {
      const current = state as unknown as GameState;
      if (current.status !== "live") throw new AuthResponseError(409, "ROOM_LOCKED");
      try {
        const next = apply(current, actor, { stepId: current.step.id, choice: input as Choice }, entropyFor(current, entropyKey));
        return step(next);
      } catch (error) {
        rejectGameError(error);
      }
    },
    project(state, actor) {
      try {
        return projection(viewFor(state as unknown as GameState, actor));
      } catch (error) {
        rejectGameError(error);
      }
    },
  };
}

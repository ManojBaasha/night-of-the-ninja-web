import type { CardId, SeatId, TokenHandle } from "./types";

export type RecoverMode = "immediate" | "keep";

export type Choice =
  | { type: "PICK"; cardId: CardId }
  | { type: "DECLARE"; cardIds: CardId[] }
  | { type: "TARGET"; seatId: SeatId }
  | { type: "PAIR"; seatIds: [SeatId, SeatId] }
  | { type: "SWAP"; yes: boolean }
  | { type: "EXPOSE"; yes: boolean }
  | { type: "STRIKE"; yes: boolean }
  | { type: "RECOVER"; cardId: CardId; mode: RecoverMode }
  | { type: "INSPECT"; seatId: SeatId; item: "house" }
  | { type: "INSPECT"; seatId: SeatId; item: "token"; tokenHandle: TokenHandle }
  | { type: "TRADE"; exchange: "none" }
  | { type: "TRADE"; exchange: "swap"; giveHandle: TokenHandle; takeHandle: TokenHandle }
  | { type: "STEAL"; steal: "none" }
  | { type: "STEAL"; steal: "take"; seatId: SeatId; tokenHandle: TokenHandle }
  | { type: "REACT"; react: "pass" }
  | { type: "REACT"; react: "card"; cardId: CardId }
  | { type: "CONTINUE" };

export type ChoiceType = Choice["type"];

// Every submission names the barrier it answers so stale or replayed inputs
// cannot land on a later step.
export type Action = { stepId: string; choice: Choice };

export type TokenOptions = { seatId: SeatId; tokenHandles: TokenHandle[] };

// Descriptors of the current permitted response. Yes/no prompts permit both,
// DECLARE permits any subset including empty, TRADE/STEAL always permit none
// and REACT always permits pass.
export type LegalAction =
  | { type: "PICK"; cardIds: CardId[] }
  | { type: "DECLARE"; cardIds: CardId[] }
  | { type: "TARGET"; seatIds: SeatId[] }
  | { type: "PAIR"; seatIds: SeatId[] }
  | { type: "SWAP" }
  | { type: "EXPOSE" }
  | { type: "STRIKE" }
  | { type: "RECOVER"; options: { cardId: CardId; modes: RecoverMode[] }[] }
  | { type: "INSPECT"; houseSeatIds: SeatId[]; tokens: TokenOptions[] }
  | { type: "TRADE"; giveHandles: TokenHandle[]; takeHandles: TokenHandle[] }
  | { type: "STEAL"; targets: TokenOptions[] }
  | { type: "REACT"; cardIds: CardId[] }
  | { type: "CONTINUE" };

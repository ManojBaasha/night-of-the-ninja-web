import { z } from "zod";

const charmId = z.string().regex(/^c\d{2}$/);
const userId = z.string().min(1).max(64);

/** Boundary schema for player input. The actor comes from the session, never the payload. */
export const gameActionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("COMMIT"), card: charmId.nullable(), target: userId.nullable() }),
  z.strictObject({ type: z.literal("TRADE"), give: charmId.nullable(), take: charmId.nullable() }),
  z.strictObject({ type: z.literal("VOTE"), target: userId.nullable() }),
  z.strictObject({ type: z.literal("CONTINUE") }),
]);

export type GameAction = z.infer<typeof gameActionSchema>;

export type GameErrorCode =
  | "INVALID_ACTION"
  | "NOT_PARTICIPANT"
  | "NOT_REQUIRED"
  | "WRONG_PHASE"
  | "CARD_NOT_HELD"
  | "INVALID_TARGET";

export type ApplyResult<S> = { ok: true; state: S } | { ok: false; error: GameErrorCode };

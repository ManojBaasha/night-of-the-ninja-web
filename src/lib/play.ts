import { z } from "zod";
import { avatarSchema, usernameSchema } from "./identity";

// Client-facing boundary for Night of the Ninja. Every object is strict so a
// projection that grows a field fails here instead of reaching a browser.

const seat = z.uuid();
export const cardIdSchema = z.string().regex(/^ninja-[a-z]+(?:-[a-z]+)*(?:-[1-6])?$/).max(40);
export const houseIdSchema = z.string().regex(/^house-(?:(?:crane|lotus)-[1-5]|ronin)$/);
export const tokenHandleSchema = z.string().regex(/^t[0-9a-f]{16}$/);
const nightSchema = z.enum(["spy", "mystic", "trickster", "blindAssassin", "shinobi"]);
const factionSchema = z.enum(["crane", "lotus", "ronin"]);
const tokenValueSchema = z.union([z.literal(2), z.literal(3), z.literal(4)]);
const count = z.number().int().nonnegative();

// CONTINUE is a separate recap command rather than a CHOOSE payload.
export const choiceSchema = z.union([
  z.strictObject({ type: z.literal("PICK"), cardId: cardIdSchema }),
  z.strictObject({ type: z.literal("DECLARE"), cardIds: z.array(cardIdSchema).max(8) }),
  z.strictObject({ type: z.literal("TARGET"), seatId: seat }),
  z.strictObject({ type: z.literal("PAIR"), seatIds: z.tuple([seat, seat]) }),
  z.strictObject({ type: z.literal("SWAP"), yes: z.boolean() }),
  z.strictObject({ type: z.literal("EXPOSE"), yes: z.boolean() }),
  z.strictObject({ type: z.literal("STRIKE"), yes: z.boolean() }),
  z.strictObject({ type: z.literal("RECOVER"), cardId: cardIdSchema, mode: z.enum(["immediate", "keep"]) }),
  z.strictObject({ type: z.literal("INSPECT"), seatId: seat, item: z.literal("house") }),
  z.strictObject({ type: z.literal("INSPECT"), seatId: seat, item: z.literal("token"), tokenHandle: tokenHandleSchema }),
  z.strictObject({ type: z.literal("TRADE"), exchange: z.literal("none") }),
  z.strictObject({
    type: z.literal("TRADE"), exchange: z.literal("swap"), giveHandle: tokenHandleSchema, takeHandle: tokenHandleSchema,
  }),
  z.strictObject({ type: z.literal("STEAL"), steal: z.literal("none") }),
  z.strictObject({ type: z.literal("STEAL"), steal: z.literal("take"), seatId: seat, tokenHandle: tokenHandleSchema }),
  z.strictObject({ type: z.literal("REACT"), react: z.literal("pass") }),
  z.strictObject({ type: z.literal("REACT"), react: z.literal("card"), cardId: cardIdSchema }),
]);

const tokenOptions = z.strictObject({ seatId: seat, tokenHandles: z.array(tokenHandleSchema) });

export const playChoiceOptionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("PICK"), cardIds: z.array(cardIdSchema) }),
  z.strictObject({ type: z.literal("DECLARE"), cardIds: z.array(cardIdSchema) }),
  z.strictObject({ type: z.literal("TARGET"), seatIds: z.array(seat) }),
  z.strictObject({ type: z.literal("PAIR"), seatIds: z.array(seat) }),
  z.strictObject({ type: z.literal("SWAP") }),
  z.strictObject({ type: z.literal("EXPOSE") }),
  z.strictObject({ type: z.literal("STRIKE") }),
  z.strictObject({
    type: z.literal("RECOVER"),
    options: z.array(z.strictObject({ cardId: cardIdSchema, modes: z.array(z.enum(["immediate", "keep"])) })),
  }),
  z.strictObject({ type: z.literal("INSPECT"), houseSeatIds: z.array(seat), tokens: z.array(tokenOptions) }),
  z.strictObject({
    type: z.literal("TRADE"), giveHandles: z.array(tokenHandleSchema), takeHandles: z.array(tokenHandleSchema),
  }),
  z.strictObject({ type: z.literal("STEAL"), targets: z.array(tokenOptions) }),
  z.strictObject({ type: z.literal("REACT"), cardIds: z.array(cardIdSchema) }),
]);

const outcomeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("house"), house: z.enum(["crane", "lotus"]) }),
  z.strictObject({ kind: z.literal("override"), house: factionSchema, holder: seat }),
  z.strictObject({ kind: z.literal("tie") }),
]);

const placed = { seq: count };
const eventSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...placed, kind: z.literal("roundStarted"), round: count, seats: count }),
  z.strictObject({ ...placed, kind: z.literal("draftPassed") }),
  z.strictObject({ ...placed, kind: z.literal("draftComplete") }),
  z.strictObject({
    ...placed, kind: z.literal("declarationsRevealed"), night: nightSchema,
    cards: z.array(z.strictObject({ cardId: cardIdSchema, seatId: seat })),
    passed: z.array(seat),
  }),
  z.strictObject({ ...placed, kind: z.literal("resolving"), cardId: cardIdSchema, seatId: seat, nested: z.boolean() }),
  z.strictObject({ ...placed, kind: z.literal("cancelled"), cardId: cardIdSchema, seatId: seat }),
  z.strictObject({ ...placed, kind: z.literal("targeted"), cardId: cardIdSchema, seatId: seat, targets: z.array(seat) }),
  z.strictObject({
    ...placed, kind: z.literal("houseRevealed"), seatId: seat, houseId: houseIdSchema,
    cause: z.enum(["troublemaker", "thief", "judge", "reveal"]),
  }),
  z.strictObject({ ...placed, kind: z.literal("houseCovered"), seatIds: z.array(seat) }),
  z.strictObject({ ...placed, kind: z.literal("mastermindRevealed"), seatId: seat, cardId: cardIdSchema }),
  z.strictObject({
    ...placed, kind: z.literal("recovered"), cardId: cardIdSchema, seatId: seat, played: cardIdSchema.nullable(),
  }),
  z.strictObject({
    ...placed, kind: z.literal("tokenMoved"), from: z.union([seat, z.literal("supply")]), to: seat,
    cause: z.enum(["steal", "martyr", "award"]),
  }),
  z.strictObject({ ...placed, kind: z.literal("tokensExchanged"), seatIds: z.tuple([seat, seat]) }),
  z.strictObject({ ...placed, kind: z.literal("attempt"), cardId: cardIdSchema, attacker: seat, target: seat }),
  z.strictObject({ ...placed, kind: z.literal("reaction"), seatId: seat, cardId: cardIdSchema }),
  z.strictObject({ ...placed, kind: z.literal("died"), seatId: seat, by: seat }),
  z.strictObject({ ...placed, kind: z.literal("effectEnded"), cardId: cardIdSchema }),
  z.strictObject({ ...placed, kind: z.literal("nightEnded"), early: z.boolean() }),
  z.strictObject({ ...placed, kind: z.literal("awards"), outcome: outcomeSchema, recipients: z.array(seat) }),
  z.strictObject({ ...placed, kind: z.literal("seatsDeparted"), seatIds: z.array(seat), roundVoided: z.boolean() }),
]);

const observed = { seq: count, observer: seat, source: z.union([cardIdSchema, z.literal("deal")]) };
const observationSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...observed, kind: z.literal("house"), subject: seat, houseId: houseIdSchema }),
  z.strictObject({
    ...observed, kind: z.literal("pair"), subjects: z.tuple([seat, seat]), houseIds: z.tuple([houseIdSchema, houseIdSchema]),
  }),
  z.strictObject({
    ...observed, kind: z.literal("mystic"), subject: seat, houseId: houseIdSchema, cardId: cardIdSchema.nullable(),
  }),
  z.strictObject({
    ...observed, kind: z.literal("token"), subject: seat, handle: tokenHandleSchema, value: tokenValueSchema,
  }),
  z.strictObject({ ...observed, kind: z.literal("swap"), subjects: z.tuple([seat, seat]), swapped: z.boolean() }),
]);

export const publicGameSchema = z.strictObject({
  rulesVersion: z.string().max(64),
  round: count,
  seats: z.array(z.strictObject({
    seatId: seat,
    seatNo: z.number().int().min(1).max(11),
    active: z.boolean(),
    alive: z.boolean().nullable(),
    house: houseIdSchema.nullable(),
    tokenCount: count,
    tokenHandles: z.array(tokenHandleSchema),
  })),
  phase: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("draft"), pick: z.union([z.literal(1), z.literal(2)]) }),
    z.strictObject({ kind: z.literal("declare"), night: nightSchema }),
    z.strictObject({ kind: z.literal("resolve"), night: nightSchema }),
    z.strictObject({ kind: z.literal("recap") }),
  ]),
  prompt: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("barrier"), barrier: z.enum(["draft", "declare", "recap"]), submitted: count, required: count,
    }),
    z.strictObject({ kind: z.literal("waiting"), seatId: seat, cardId: cardIdSchema }),
    z.strictObject({ kind: z.literal("reaction"), attacker: seat, target: seat, cardId: cardIdSchema }),
  ]).nullable(),
  table: z.array(z.strictObject({
    cardId: cardIdSchema, seatId: seat, status: z.enum(["queued", "resolving", "resolved", "cancelled", "flipped"]),
  })),
  events: z.array(eventSchema),
  recap: z.strictObject({
    outcome: outcomeSchema,
    recipients: z.array(seat),
    revealed: z.record(seat, houseIdSchema),
    mastermind: seat.nullable(),
    tokenCounts: z.record(seat, count),
    awards: z.record(seat, z.array(tokenValueSchema)),
  }).nullable(),
});

export const privateSelfSchema = z.strictObject({
  seatId: seat,
  alive: z.boolean(),
  house: z.union([
    z.strictObject({ covered: z.literal(true) }),
    z.strictObject({ covered: z.literal(false), houseId: houseIdSchema }),
  ]),
  hand: z.array(z.strictObject({ cardId: cardIdSchema, status: z.enum(["held", "expired"]) })),
  draft: z.strictObject({ incoming: z.array(cardIdSchema), selection: cardIdSchema.nullable() }).nullable(),
  declaration: z.array(cardIdSchema).nullable(),
  confirmed: z.boolean().nullable(),
  tokens: z.array(z.strictObject({ handle: tokenHandleSchema, value: tokenValueSchema })),
  points: count,
  observations: z.array(observationSchema),
  recoverSample: z.array(cardIdSchema).nullable(),
  reward: z.array(tokenValueSchema).nullable(),
  choices: z.array(playChoiceOptionSchema),
});

export const resultRowSchema = z.strictObject({
  userId: seat,
  username: usernameSchema,
  avatarId: avatarSchema,
  seatNo: z.number().int().min(1).max(11),
  points: count,
  place: z.number().int().min(1).max(11).nullable(),
  won: z.boolean(),
  forfeited: z.boolean(),
  rounds: count,
  survived: count,
  eliminations: count,
});

export const finalRecapSchema = z.strictObject({
  outcome: outcomeSchema,
  recipients: z.array(seat),
  revealed: z.record(seat, houseIdSchema),
  mastermind: seat.nullable(),
  tokenCounts: z.record(seat, count),
  awards: z.record(seat, z.array(tokenValueSchema)),
});

export const statsDeltaSchema = z.strictObject({
  before: z.strictObject({
    games: count,
    wins: count,
    winRate: z.number().min(0).max(1),
  }),
  after: z.strictObject({
    games: count,
    wins: count,
    winRate: z.number().min(0).max(1),
  }),
  awardValues: z.array(tokenValueSchema),
});

export type PlayChoice = z.infer<typeof choiceSchema>;
export type PlayChoiceOption = z.infer<typeof playChoiceOptionSchema>;
export type PublicGame = z.infer<typeof publicGameSchema>;
export type PrivateSelf = z.infer<typeof privateSelfSchema>;
export type GameEvent = z.infer<typeof eventSchema>;
export type GameObservation = z.infer<typeof observationSchema>;
export type ResultRow = z.infer<typeof resultRowSchema>;
export type FinalRecap = z.infer<typeof finalRecapSchema>;
export type StatsDelta = z.infer<typeof statsDeltaSchema>;

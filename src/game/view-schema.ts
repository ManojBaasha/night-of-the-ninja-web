// Boundary schema for the per-viewer projection. Client-safe: zod and manifest
// data only. The room view parses this on the server before sending and on the
// client after receiving, so unexpected fields are rejected on both sides.

import { z } from "zod";
import { CHARM_KINDS } from "./manifest";

const seat = z.number().int().min(0).max(10);
const kind = z.enum(CHARM_KINDS);
const allegiance = z.enum(["lantern", "moth"]);
const charmId = z.string().regex(/^c\d{2}$/);
const charm = z.strictObject({ id: charmId, kind });
const userId = z.string().min(1).max(64);

const observation = z.discriminatedUnion("kind", [
  z.strictObject({ seq: z.number().int(), kind: z.literal("allies"), seats: z.array(seat) }),
  z.strictObject({ seq: z.number().int(), kind: z.literal("lantern"), watch: z.number().int(), subject: seat, appears: allegiance }),
  z.strictObject({ seq: z.number().int(), kind: z.literal("mirror"), watch: z.number().int(), subject: seat, cards: z.array(charm) }),
  z.strictObject({ seq: z.number().int(), kind: z.literal("trade"), watch: z.number().int(), with: seat, gave: charm, got: charm }),
]);

const publicEvent = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("reveal"), watch: z.number().int(),
    plays: z.array(z.strictObject({ actor: seat, kind: kind.nullable(), target: seat.nullable() })),
  }),
  z.strictObject({
    type: z.literal("resolve"), watch: z.number().int(), actor: seat, kind, target: seat.nullable(),
    outcome: z.enum(["ok", "fizzled"]), fizzledBy: z.enum(["veil", "ink"]).nullable(),
    bellSame: z.boolean().nullable(), traded: z.boolean().nullable(),
  }),
  z.strictObject({
    type: z.literal("council"), votes: z.array(z.strictObject({ voter: seat, target: seat.nullable() })),
    exiled: seat.nullable(), exiledAllegiance: allegiance.nullable(),
  }),
  z.strictObject({ type: z.literal("awards"), awards: z.array(z.strictObject({ seat, amount: z.number().int() })) }),
]);

const legal = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("COMMIT"),
    options: z.array(z.strictObject({ card: charmId, kind, targets: z.array(userId).nullable() })),
  }),
  z.strictObject({ type: z.literal("TRADE"), give: z.array(charmId), take: z.array(charmId) }),
  z.strictObject({ type: z.literal("VOTE"), targets: z.array(userId) }),
  z.strictObject({ type: z.literal("CONTINUE") }),
]);

export const playerViewSchema = z.strictObject({
  rulesVersion: z.string(),
  phase: z.enum(["commit", "mirror", "vote", "recap", "ended"]),
  round: z.number().int().positive(),
  watch: z.number().int().min(1).max(2),
  leader: seat,
  you: seat,
  players: z.array(z.strictObject({ id: userId, embers: z.number().int().nonnegative(), retired: z.boolean() })).min(4).max(11),
  progress: z.strictObject({ locked: z.number().int(), required: z.number().int() }).nullable(),
  waitingFor: seat.nullable(),
  allegiance,
  allies: z.array(seat).nullable(),
  hand: z.array(charm).max(3),
  myCommit: z.strictObject({ card: charmId.nullable(), target: seat.nullable() }).nullable(),
  myVote: z.strictObject({ target: seat.nullable() }).nullable(),
  confirmed: z.boolean(),
  queue: z.array(z.strictObject({ actor: seat, kind, target: seat.nullable(), status: z.enum(["pending", "resolved", "fizzled"]) })),
  events: z.array(publicEvent),
  observations: z.array(observation),
  legal: legal.nullable(),
  recap: z.strictObject({
    allegiances: z.array(z.strictObject({ seat, allegiance })),
    awards: z.array(z.strictObject({ seat, amount: z.number().int() })),
  }).nullable(),
  standings: z.array(z.strictObject({
    seat, embers: z.number().int(), place: z.number().int().positive().nullable(), winner: z.boolean(),
  })).nullable(),
});

export type PlayerViewData = z.infer<typeof playerViewSchema>;

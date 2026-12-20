import { z } from "zod";
import { avatarSchema, invitationPath, usernameSchema } from "./identity";
import {
  choiceSchema, finalRecapSchema, privateSelfSchema, publicGameSchema, resultRowSchema, statsDeltaSchema,
} from "./play";

export const inviteAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const inviteCodeSchema = z.string().trim().regex(/^[A-HJ-NP-Z2-9]{6}$/i)
  .transform((code) => code.toUpperCase());

export function parseInvitation(input: string, origin: string) {
  const code = inviteCodeSchema.safeParse(input);
  if (code.success) return `/join/${code.data}`;

  try {
    const url = new URL(input.trim());
    if (url.origin === origin && !url.username && !url.password && !url.search && !url.hash) {
      return invitationPath(url.pathname);
    }
  } catch {
    // Neither a room code nor a valid absolute URL.
  }
}

export const roomIdSchema = z.uuid();
const revision = z.number().int().nonnegative();
const emptyPayload = z.strictObject({});

export const createRoomSchema = z.strictObject({
  requestId: z.uuid(),
  issuedAt: z.iso.datetime(),
});
export const joinRoomSchema = createRoomSchema.extend({ code: inviteCodeSchema });

const commandEnvelope = createRoomSchema.extend({
  matchId: z.uuid().nullable(),
  stepId: z.uuid().nullable(),
  expectedRevision: revision,
  rosterEpoch: revision,
});

export const roomCommandSchema = z.discriminatedUnion("kind", [
  commandEnvelope.extend({ kind: z.literal("READY"), payload: z.strictObject({ ready: z.boolean() }) }),
  commandEnvelope.extend({ kind: z.literal("START"), payload: emptyPayload }),
  commandEnvelope.extend({ kind: z.literal("LEAVE"), payload: emptyPayload }),
  commandEnvelope.extend({ kind: z.literal("FORFEIT"), payload: emptyPayload }),
  commandEnvelope.extend({
    kind: z.literal("RETIRE_VOTE"), payload: z.strictObject({ targetId: z.uuid(), yes: z.boolean() }),
  }),
  commandEnvelope.extend({
    kind: z.literal("ABANDON_VOTE"), payload: z.strictObject({ yes: z.boolean() }),
  }),
  commandEnvelope.extend({ kind: z.literal("CHOOSE"), payload: z.strictObject({ choice: choiceSchema }) }),
  commandEnvelope.extend({ kind: z.literal("CONTINUE"), payload: emptyPayload }),
  commandEnvelope.extend({ kind: z.literal("REOPEN"), payload: emptyPayload }),
]);

export const roomStatusSchema = z.enum(["lobby", "playing", "results", "closed"]);
const actionSchema = z.enum([
  "READY", "START", "LEAVE", "FORFEIT", "RETIRE_VOTE", "ABANDON_VOTE", "CHOOSE", "CONTINUE", "REOPEN",
]);
const startBlockSchema = z.enum(["TOO_FEW", "OFFLINE", "UNREADY", "START_UNAVAILABLE"]);

export const roomViewSchema = z.strictObject({
  revision,
  rosterEpoch: revision,
  topic: z.uuid(),
  status: roomStatusSchema,
  roster: z.array(z.strictObject({
    userId: z.uuid(),
    username: usernameSchema,
    avatarId: avatarSchema,
    ready: z.boolean(),
    connected: z.boolean(),
    seatNo: z.number().int().min(1).max(11).nullable(),
  })),
  hostId: z.uuid().nullable(),
  selfId: z.uuid(),
  matchId: z.uuid().nullable(),
  stepId: z.uuid().nullable(),
  publicBoard: z.strictObject({
    code: inviteCodeSchema,
    startBlock: startBlockSchema.nullable(),
    departureVote: z.strictObject({
      kind: z.enum(["RETIRE_VOTE", "ABANDON_VOTE"]),
      targets: z.array(z.uuid()),
      votedFor: z.array(z.uuid()),
    }).nullable(),
    game: publicGameSchema.nullable(),
    results: z.array(resultRowSchema).nullable(),
    finalRecap: finalRecapSchema.nullable(),
    statsDelta: statsDeltaSchema.nullable(),
  }),
  privateSelf: privateSelfSchema.nullable(),
  legalActions: z.array(actionSchema),
});

export const roomAckSchema = z.strictObject({
  roomId: z.uuid(),
  appliedRevision: revision,
  view: roomViewSchema.optional(),
});

export const activeRoomSchema = z.strictObject({ selfId: z.uuid(), roomId: z.uuid().nullable() });

export type RoomView = z.infer<typeof roomViewSchema>;
export type RoomAck = z.infer<typeof roomAckSchema>;
export type RoomCommand = z.infer<typeof roomCommandSchema>;
export type CreateRoom = z.infer<typeof createRoomSchema>;
export type JoinRoom = z.infer<typeof joinRoomSchema>;

export const roomHeartbeatInterval = 15_000;
export const roomSignalEvent = "revision";
export const roomSignalSchema = z.strictObject({ revision });
export const roomTopic = (topic: string) => `room:${topic}`;

export const roomHeartbeatSchema = roomSignalSchema.extend({
  rosterEpoch: revision,
  topic: z.uuid(),
  connected: z.boolean(),
  selfId: z.uuid(),
  sessionId: z.uuid(),
});

export const roomRealtimeSchema = z.strictObject({
  selfId: z.uuid(),
  sessionId: z.uuid(),
  topic: z.uuid(),
  url: z.url(),
  publishableKey: z.string().min(1),
  accessToken: z.string().min(1),
  validForMs: z.number().int().positive(),
});

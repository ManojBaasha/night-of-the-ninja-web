import { z } from 'zod';

export const RoomSettingsPatchSchema = z.object({
  timersEnabled: z.boolean().optional(),
  houseViewMs: z.number().int().min(1_000).max(120_000).optional(),
  draftPickMs: z.number().int().min(2_000).max(180_000).optional(),
  phaseBeatMs: z.number().int().min(500).max(15_000).optional(),
  declareMs: z.number().int().min(3_000).max(120_000).optional(),
  resolveActionMs: z.number().int().min(5_000).max(180_000).optional(),
  reactionMs: z.number().int().min(2_000).max(60_000).optional(),
  revealBeatMs: z.number().int().min(1_000).max(60_000).optional(),
  scoringBeatMs: z.number().int().min(1_000).max(60_000).optional(),
  winningHonorScore: z.number().int().min(4).max(30).optional(),
});

const optionalStepId = {
  /** Optional barrier guard: if provided, must match current GameState.stepId */
  stepId: z.string().min(1).optional(),
};

export const GameActionSchema = z.discriminatedUnion('type', [
  // Lobby actions
  z.object({
    type: z.literal('JOIN_PLAYER'),
    playerId: z.string().min(1),
    name: z.string().trim().min(1).max(32),
    avatarStandee: z.number().int().min(1).max(11).nullable().optional(),
    profileId: z.string().min(1).max(64).nullable().optional(),
  }),
  z.object({
    type: z.literal('LEAVE_PLAYER'),
    playerId: z.string().min(1),
  }),
  z.object({
    type: z.literal('KICK_PLAYER'),
    playerId: z.string().min(1),
    targetPlayerId: z.string().min(1),
  }),
  z.object({
    type: z.literal('SET_CONNECTION'),
    playerId: z.string().min(1),
    connected: z.boolean(),
  }),
  z.object({
    type: z.literal('UPDATE_SETTINGS'),
    playerId: z.string().min(1),
    settings: RoomSettingsPatchSchema,
  }),
  z.object({
    type: z.literal('START_GAME'),
    playerId: z.string().min(1),
    ...optionalStepId,
  }),
  z.object({
    type: z.literal('TOGGLE_PAUSE'),
    playerId: z.string().min(1),
  }),

  // Start of round / Draft
  z.object({
    type: z.literal('READY_HOUSE_VIEW'),
    playerId: z.string().min(1),
    ...optionalStepId,
  }),
  z.object({
    type: z.literal('DRAFT_PICK'),
    playerId: z.string().min(1),
    cardId: z.string().min(1),
    ...optionalStepId,
  }),

  // Night Phase — Declare (every living player answers Play or Pass)
  z.object({
    type: z.literal('DECLARE_PHASE_CARDS'),
    playerId: z.string().min(1),
    cardIds: z.array(z.string().min(1)),
    ...optionalStepId,
  }),

  // Night Phase — Card Resolution
  z.object({
    type: z.literal('SELECT_TARGET'),
    playerId: z.string().min(1),
    targetId: z.string().min(1),
    ...optionalStepId,
  }),
  z.object({
    type: z.literal('SELECT_TWO_TARGETS'),
    playerId: z.string().min(1),
    targetAId: z.string().min(1),
    targetBId: z.string().min(1),
    ...optionalStepId,
  }),
  z.object({
    type: z.literal('SHAPESHIFTER_DECIDE'),
    playerId: z.string().min(1),
    swap: z.boolean(),
    ...optionalStepId,
  }),
  z.object({
    type: z.literal('GRAVE_DIGGER_PICK'),
    playerId: z.string().min(1),
    cardId: z.string().min(1),
    playImmediately: z.boolean(),
    ...optionalStepId,
  }),
  z.object({
    type: z.literal('TROUBLEMAKER_DECIDE'),
    playerId: z.string().min(1),
    reveal: z.boolean(),
    ...optionalStepId,
  }),
  z.object({
    type: z.literal('SPIRIT_MERCHANT_PEEK'),
    playerId: z.string().min(1),
    targetId: z.string().min(1),
    peekType: z.enum(['HOUSE', 'TOKEN']),
    tokenIndex: z.number().int().min(0).optional(),
    ...optionalStepId,
  }),
  z.object({
    type: z.literal('SPIRIT_MERCHANT_SWAP'),
    playerId: z.string().min(1),
    swap: z.boolean(),
    myTokenIndex: z.number().int().min(0).optional(),
    theirTokenIndex: z.number().int().min(0).optional(),
    ...optionalStepId,
  }),
  z.object({
    type: z.literal('THIEF_STEAL'),
    playerId: z.string().min(1),
    targetId: z.string().min(1).nullable(),
    theirTokenIndex: z.number().int().min(0).optional(),
    ...optionalStepId,
  }),
  z.object({
    type: z.literal('SHINOBI_DECIDE'),
    playerId: z.string().min(1),
    kill: z.boolean(),
    ...optionalStepId,
  }),

  // Night Phase — Reaction Window (Blind Assassin / Shinobi kill)
  z.object({
    type: z.literal('REACT_TO_KILL'),
    playerId: z.string().min(1),
    /** Null = no reaction / accept fate */
    cardId: z.string().min(1).nullable(),
    ...optionalStepId,
  }),

  // Server-driven timer / fixed beat advancement
  z.object({
    type: z.literal('ADVANCE_TIMEOUT'),
    ...optionalStepId,
  }),
]);

export type GameAction = z.infer<typeof GameActionSchema>;
export type RoomSettingsPatch = z.infer<typeof RoomSettingsPatchSchema>;

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('HELLO'),
    sessionToken: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(32).optional(),
    /** Optional 6-char private rejoin code to take over an existing seat on a new device */
    rejoinCode: z.string().trim().min(1).max(16).optional(),
  }),
  z.object({
    type: z.literal('ACTION'),
    action: GameActionSchema,
  }),
  z.object({
    type: z.literal('REASSIGN_SEAT'),
    targetPlayerId: z.string().min(1),
    targetConnectionId: z.string().min(1),
  }),
  z.object({
    type: z.literal('PING'),
  }),
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export interface WaitingGuestInfo {
  connectionId: string;
  name: string;
}

export interface ServerWelcomeMessage {
  type: 'WELCOME';
  playerId: string | null;
  sessionToken: string;
  roomCode: string;
  /** Private rejoin code for THIS seat only (null for spectators; never broadcast to others) */
  rejoinCode: string | null;
}

export interface ServerStateMessage {
  type: 'STATE';
  view: import('./view.js').PlayerGameView;
}

export interface ServerHostRosterMessage {
  type: 'HOST_ROSTER';
  waitingGuests: WaitingGuestInfo[];
}

export interface ServerErrorMessage {
  type: 'ERROR';
  code: string;
  message: string;
}

export interface ServerKickedMessage {
  type: 'KICKED';
  reason: string;
}

export interface ServerReplacedMessage {
  type: 'REPLACED';
  reason: string;
}

export interface ServerPongMessage {
  type: 'PONG';
  serverTime: number;
}

export type ServerMessage =
  | ServerWelcomeMessage
  | ServerStateMessage
  | ServerHostRosterMessage
  | ServerErrorMessage
  | ServerKickedMessage
  | ServerReplacedMessage
  | ServerPongMessage;

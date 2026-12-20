import {
  applyAction,
  createInitialGameState,
  projectStateForPlayer,
  type GameState,
} from '@notn/engine';
import {
  ClientMessageSchema,
  type RoomSettings,
  type ServerMessage,
} from '@notn/shared';

export interface RoomStorageAdapter {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  setAlarm(timestampMs: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export interface ConnectionMeta {
  playerId: string | null;
  sessionToken: string | null;
}

export interface RoomConnection {
  id: string;
  send(payload: string): void;
  close(code?: number, reason?: string): void;
  getMeta(): ConnectionMeta | null;
  setMeta(meta: ConnectionMeta): void;
}

export interface RoomHostOptions {
  roomCode: string;
  storage: RoomStorageAdapter;
  getConnections: () => Iterable<RoomConnection>;
  now?: () => number;
  seed?: number;
  settings?: Partial<RoomSettings>;
}

const STORAGE_KEY_STATE = 'gameState';
const STORAGE_KEY_SESSIONS = 'sessions';

const SERVER_ONLY_ACTION_TYPES = new Set([
  'JOIN_PLAYER',
  'SET_CONNECTION',
  'ADVANCE_TIMEOUT',
]);

function randomSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0]! || 1337;
}

function sendMsg(conn: RoomConnection, msg: ServerMessage): void {
  conn.send(JSON.stringify(msg));
}

/**
 * Authoritative room controller shared between the Cloudflare Durable Object
 * (`GameRoom`) and deterministic in-memory server tests.
 *
 * Security & persistence guarantees:
 * - Every client message is validated with Zod (`ClientMessageSchema` / `GameActionSchema`).
 * - Every action's `playerId` must match the socket's authenticated seat binding.
 * - Every socket receives ONLY `projectStateForPlayer(state, itsPlayerId)`.
 * - Full state + session map are persisted to Durable Object storage on every transition.
 * - Phase/beat/reaction timers run via Durable Object alarms (`setAlarm` / `onAlarm`).
 */
export class RoomHost {
  private readonly roomCode: string;
  private readonly storage: RoomStorageAdapter;
  private readonly getConnections: () => Iterable<RoomConnection>;
  private readonly now: () => number;
  private readonly initialSeed?: number;
  private readonly initialSettings?: Partial<RoomSettings>;

  private loaded = false;
  private state!: GameState;
  private tokenToPlayerId: Record<string, string> = {};

  constructor(options: RoomHostOptions) {
    this.roomCode = options.roomCode.toUpperCase();
    this.storage = options.storage;
    this.getConnections = options.getConnections;
    this.now = options.now ?? (() => Date.now());
    this.initialSeed = options.seed;
    this.initialSettings = options.settings;
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const savedState = await this.storage.get<GameState>(STORAGE_KEY_STATE);
    const savedSessions = await this.storage.get<Record<string, string>>(STORAGE_KEY_SESSIONS);

    if (savedState) {
      this.state = savedState;
      this.tokenToPlayerId = savedSessions ?? {};
    } else {
      this.state = createInitialGameState({
        roomCode: this.roomCode,
        seed: this.initialSeed ?? randomSeed(),
        settings: this.initialSettings,
      });
      this.tokenToPlayerId = {};
      await this.persist();
    }
    this.loaded = true;
  }

  /** Exposed strictly for server-side diagnostics / unit tests (never sent to clients). */
  getAuthoritativeState(): GameState {
    return this.state;
  }

  private async persist(): Promise<void> {
    await this.storage.put(STORAGE_KEY_STATE, this.state);
    await this.storage.put(STORAGE_KEY_SESSIONS, this.tokenToPlayerId);
  }

  private async syncAlarm(): Promise<void> {
    if (!this.state.paused && this.state.deadline !== null) {
      await this.storage.setAlarm(this.state.deadline);
    } else {
      await this.storage.deleteAlarm();
    }
  }

  private sendViewTo(conn: RoomConnection): void {
    const meta = conn.getMeta();
    const viewerId = meta ? meta.playerId : null;
    const view = projectStateForPlayer(this.state, viewerId);
    sendMsg(conn, { type: 'STATE', view });
  }

  private broadcastViews(): void {
    for (const conn of this.getConnections()) {
      // Only push views to sockets that have completed HELLO
      if (conn.getMeta() !== null) {
        this.sendViewTo(conn);
      }
    }
  }

  async onConnect(_conn: RoomConnection): Promise<void> {
    await this.ensureLoaded();
  }

  async onMessage(conn: RoomConnection, rawMessage: string): Promise<void> {
    await this.ensureLoaded();

    let json: unknown;
    try {
      json = JSON.parse(rawMessage);
    } catch {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'INVALID_JSON',
        message: 'Message must be valid JSON.',
      });
      return;
    }

    const parsed = ClientMessageSchema.safeParse(json);
    if (!parsed.success) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'BAD_MESSAGE',
        message: parsed.error.issues.map((i) => i.message).join('; '),
      });
      return;
    }

    const msg = parsed.data;
    const nowMs = this.now();

    if (msg.type === 'PING') {
      sendMsg(conn, { type: 'PONG', serverTime: nowMs });
      return;
    }

    if (msg.type === 'HELLO') {
      await this.handleHello(conn, msg.sessionToken, msg.name, nowMs);
      return;
    }

    if (msg.type === 'ACTION') {
      await this.handleClientAction(conn, msg.action, nowMs);
    }
  }

  private async handleHello(
    conn: RoomConnection,
    sessionToken: string,
    name: string | undefined,
    nowMs: number,
  ): Promise<void> {
    const existingPlayerId = this.tokenToPlayerId[sessionToken];
    const existingSeat = existingPlayerId
      ? this.state.players.find((p) => p.id === existingPlayerId)
      : undefined;

    if (existingSeat) {
      // Reconnect to exact same seat! Detach any stale socket bound to this seat.
      for (const other of this.getConnections()) {
        if (other.id !== conn.id && other.getMeta()?.playerId === existingSeat.id) {
          other.setMeta({ playerId: null, sessionToken: null });
          other.close(4001, 'Reconnected from another tab/device.');
        }
      }

      conn.setMeta({ playerId: existingSeat.id, sessionToken });
      const res = applyAction(
        this.state,
        { type: 'SET_CONNECTION', playerId: existingSeat.id, connected: true },
        nowMs,
      );
      if (res.ok) {
        this.state = res.state;
        await this.persist();
      }
      sendMsg(conn, {
        type: 'WELCOME',
        playerId: existingSeat.id,
        sessionToken,
        roomCode: this.roomCode,
      });
      this.broadcastViews();
      return;
    }

    // New player joining lobby
    if (name && this.state.phase === 'LOBBY') {
      const playerId = `p-${this.state.nextSeq}`;
      const res = applyAction(
        this.state,
        { type: 'JOIN_PLAYER', playerId, name },
        nowMs,
      );
      if (!res.ok) {
        sendMsg(conn, { type: 'ERROR', code: res.code, message: res.error });
        return;
      }
      this.state = res.state;
      this.tokenToPlayerId[sessionToken] = playerId;
      conn.setMeta({ playerId, sessionToken });
      await this.persist();
      sendMsg(conn, {
        type: 'WELCOME',
        playerId,
        sessionToken,
        roomCode: this.roomCode,
      });
      this.broadcastViews();
      return;
    }

    // Otherwise connect as read-only spectator (receives ONLY public view)
    conn.setMeta({ playerId: null, sessionToken });
    sendMsg(conn, {
      type: 'WELCOME',
      playerId: null,
      sessionToken,
      roomCode: this.roomCode,
    });
    this.sendViewTo(conn);
  }

  private async handleClientAction(
    conn: RoomConnection,
    action: import('@notn/shared').GameAction,
    nowMs: number,
  ): Promise<void> {
    const meta = conn.getMeta();
    if (!meta) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_AUTHENTICATED',
        message: 'Must send HELLO before sending actions.',
      });
      return;
    }
    if (!meta.playerId) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'SPECTATOR_READ_ONLY',
        message: 'Spectators cannot perform game actions.',
      });
      return;
    }
    if (SERVER_ONLY_ACTION_TYPES.has(action.type)) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'FORBIDDEN_ACTION',
        message: `Action ${action.type} is server-managed.`,
      });
      return;
    }
    if ('playerId' in action && action.playerId !== meta.playerId) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'SPOOFED_PLAYER',
        message: 'Action playerId does not match authenticated seat.',
      });
      return;
    }

    const res = applyAction(this.state, action, nowMs);
    if (!res.ok) {
      sendMsg(conn, { type: 'ERROR', code: res.code, message: res.error });
      return;
    }

    this.state = res.state;

    // If host kicked someone in lobby, revoke their session token and close their socket
    if (action.type === 'KICK_PLAYER') {
      const kickedId = action.targetPlayerId;
      for (const [tok, pid] of Object.entries(this.tokenToPlayerId)) {
        if (pid === kickedId) {
          delete this.tokenToPlayerId[tok];
        }
      }
      for (const other of this.getConnections()) {
        if (other.getMeta()?.playerId === kickedId) {
          sendMsg(other, {
            type: 'KICKED',
            reason: 'You were removed from the lobby by the host.',
          });
          other.setMeta({ playerId: null, sessionToken: null });
          other.close(4002, 'Kicked by host');
        }
      }
    }

    // If player voluntarily left lobby, revoke their session token
    if (action.type === 'LEAVE_PLAYER') {
      const leftId = action.playerId;
      for (const [tok, pid] of Object.entries(this.tokenToPlayerId)) {
        if (pid === leftId) {
          delete this.tokenToPlayerId[tok];
        }
      }
      conn.setMeta({ playerId: null, sessionToken: null });
    }

    await this.persist();
    await this.syncAlarm();
    this.broadcastViews();
  }

  async onClose(conn: RoomConnection): Promise<void> {
    await this.ensureLoaded();
    const meta = conn.getMeta();
    const playerId = meta?.playerId;
    if (!playerId) return;

    // Check if another active socket already took over this playerId
    let hasOtherSocket = false;
    for (const other of this.getConnections()) {
      if (other.id !== conn.id && other.getMeta()?.playerId === playerId) {
        hasOtherSocket = true;
        break;
      }
    }
    if (hasOtherSocket) return;

    const seat = this.state.players.find((p) => p.id === playerId);
    if (!seat) return;

    const res = applyAction(
      this.state,
      { type: 'SET_CONNECTION', playerId, connected: false },
      this.now(),
    );
    if (res.ok) {
      this.state = res.state;
      await this.persist();
      this.broadcastViews();
    }
  }

  async onAlarm(): Promise<void> {
    await this.ensureLoaded();
    if (this.state.paused || this.state.deadline === null) return;

    const res = applyAction(
      this.state,
      { type: 'ADVANCE_TIMEOUT', stepId: this.state.stepId },
      this.now(),
    );
    if (res.ok) {
      this.state = res.state;
      await this.persist();
      await this.syncAlarm();
      this.broadcastViews();
    }
  }
}

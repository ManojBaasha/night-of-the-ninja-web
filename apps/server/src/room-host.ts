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
  type WaitingGuestInfo,
} from '@notn/shared';
import type { MatchPlayerStatCommit } from './accounts-service.js';
import { generateRejoinCode, normalizeRejoinCode } from './room-code.js';

export interface RoomStorageAdapter {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  setAlarm(timestampMs: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export interface ConnectionMeta {
  playerId: string | null;
  sessionToken: string | null;
  guestName?: string | null;
  /** Verified logged-in account ID (from HttpOnly session cookie; never trusted from client payload) */
  accountId?: string | null;
  accountDisplayName?: string | null;
  accountAvatarStandee?: number | null;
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
  /** Called once when the match reaches GAME_OVER to persist logged-in players' stats */
  onGameOver?: (commits: MatchPlayerStatCommit[]) => Promise<void> | void;
}

const STORAGE_KEY_STATE = 'gameState';
const STORAGE_KEY_SESSIONS = 'sessions';
const STORAGE_KEY_REJOIN_CODES = 'rejoinCodes';
const STORAGE_KEY_ACCOUNT_SEATS = 'accountSeats';
const STORAGE_KEY_STATS_RECORDED = 'statsRecorded';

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
  private readonly onGameOver?: (commits: MatchPlayerStatCommit[]) => Promise<void> | void;

  private loaded = false;
  private state!: GameState;
  private tokenToPlayerId: Record<string, string> = {};
  private rejoinCodeToPlayerId: Record<string, string> = {};
  private accountIdToPlayerId: Record<string, string> = {};
  private statsRecorded = false;

  constructor(options: RoomHostOptions) {
    this.roomCode = options.roomCode.toUpperCase();
    this.storage = options.storage;
    this.getConnections = options.getConnections;
    this.now = options.now ?? (() => Date.now());
    this.initialSeed = options.seed;
    this.initialSettings = options.settings;
    this.onGameOver = options.onGameOver;
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const savedState = await this.storage.get<GameState>(STORAGE_KEY_STATE);
    const savedSessions = await this.storage.get<Record<string, string>>(STORAGE_KEY_SESSIONS);
    const savedRejoinCodes = await this.storage.get<Record<string, string>>(
      STORAGE_KEY_REJOIN_CODES,
    );
    const savedAccountSeats = await this.storage.get<Record<string, string>>(
      STORAGE_KEY_ACCOUNT_SEATS,
    );
    const savedStatsRecorded = await this.storage.get<boolean>(STORAGE_KEY_STATS_RECORDED);

    if (savedState) {
      this.state = savedState;
      this.tokenToPlayerId = savedSessions ?? {};
      this.rejoinCodeToPlayerId = savedRejoinCodes ?? {};
      this.accountIdToPlayerId = savedAccountSeats ?? {};
      this.statsRecorded = Boolean(savedStatsRecorded);
    } else {
      this.state = createInitialGameState({
        roomCode: this.roomCode,
        seed: this.initialSeed ?? randomSeed(),
        settings: this.initialSettings,
      });
      this.tokenToPlayerId = {};
      this.rejoinCodeToPlayerId = {};
      this.accountIdToPlayerId = {};
      this.statsRecorded = false;
      await this.persist();
    }
    this.loaded = true;
  }

  /** Exposed strictly for server-side diagnostics / unit tests (never sent to clients). */
  getAuthoritativeState(): GameState {
    return this.state;
  }

  /** Exposed strictly for server-side wire-leak tests (never broadcast). */
  getRejoinCodeMapForTest(): Readonly<Record<string, string>> {
    return { ...this.rejoinCodeToPlayerId };
  }

  private async persist(): Promise<void> {
    await this.storage.put(STORAGE_KEY_STATE, this.state);
    await this.storage.put(STORAGE_KEY_SESSIONS, this.tokenToPlayerId);
    await this.storage.put(STORAGE_KEY_REJOIN_CODES, this.rejoinCodeToPlayerId);
    await this.storage.put(STORAGE_KEY_ACCOUNT_SEATS, this.accountIdToPlayerId);
    await this.storage.put(STORAGE_KEY_STATS_RECORDED, this.statsRecorded);
  }

  private revokeAccountsForPlayer(playerId: string): void {
    for (const [accId, pid] of Object.entries(this.accountIdToPlayerId)) {
      if (pid === playerId) {
        delete this.accountIdToPlayerId[accId];
      }
    }
  }

  private async maybeRecordMatchStats(): Promise<void> {
    if (this.state.phase !== 'GAME_OVER' || this.statsRecorded || !this.onGameOver) {
      return;
    }

    const playerIdToAccountId = new Map<string, string>();
    for (const [accountId, playerId] of Object.entries(this.accountIdToPlayerId)) {
      playerIdToAccountId.set(playerId, accountId);
    }

    const commits: MatchPlayerStatCommit[] = [];
    for (const player of this.state.players) {
      const accountId = playerIdToAccountId.get(player.id);
      if (!accountId) continue; // Guests are not recorded
      const stats = this.state.matchStats[player.id] ?? {
        roundsPlayed: 0,
        roundsSurvived: 0,
        kills: this.state.eliminations[player.id] ?? 0,
        lotusRounds: 0,
        lotusWins: 0,
        craneRounds: 0,
        craneWins: 0,
        roninRounds: 0,
        roninWins: 0,
        cardsPlayed: {},
      };
      commits.push({
        accountId,
        won: this.state.winnerIds.includes(player.id),
        stats,
      });
    }

    try {
      await this.onGameOver(commits);
      this.statsRecorded = true;
      await this.storage.put(STORAGE_KEY_STATS_RECORDED, true);
    } catch {
      // Do not break room broadcast if stats persistence fails transiently
    }
  }

  private revokeTokensForPlayer(playerId: string): void {
    for (const [tok, pid] of Object.entries(this.tokenToPlayerId)) {
      if (pid === playerId) {
        delete this.tokenToPlayerId[tok];
      }
    }
  }

  private revokeRejoinCodesForPlayer(playerId: string): void {
    for (const [code, pid] of Object.entries(this.rejoinCodeToPlayerId)) {
      if (pid === playerId) {
        delete this.rejoinCodeToPlayerId[code];
      }
    }
  }

  private getRejoinCodeForPlayer(playerId: string): string {
    for (const [code, pid] of Object.entries(this.rejoinCodeToPlayerId)) {
      if (pid === playerId) return code;
    }
    return this.mintRejoinCodeForPlayer(playerId);
  }

  private mintRejoinCodeForPlayer(playerId: string): string {
    this.revokeRejoinCodesForPlayer(playerId);
    let code = generateRejoinCode();
    while (this.rejoinCodeToPlayerId[code] !== undefined) {
      code = generateRejoinCode();
    }
    this.rejoinCodeToPlayerId[code] = playerId;
    return code;
  }

  private sendHostRoster(): void {
    if (!this.state.hostId) return;
    let hostConn: RoomConnection | null = null;
    const waitingGuests: WaitingGuestInfo[] = [];

    for (const conn of this.getConnections()) {
      const meta = conn.getMeta();
      if (!meta) continue;
      if (meta.playerId === this.state.hostId) {
        hostConn = conn;
      } else if (meta.playerId === null && meta.sessionToken) {
        waitingGuests.push({
          connectionId: conn.id,
          name: meta.guestName?.trim() || `Guest (${conn.id.slice(-4)})`,
        });
      }
    }

    if (hostConn) {
      sendMsg(hostConn, { type: 'HOST_ROSTER', waitingGuests });
    }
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
      const meta = conn.getMeta();
      if (meta !== null && meta.sessionToken !== null) {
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
      await this.handleHello(conn, msg.sessionToken, msg.name, msg.rejoinCode, nowMs);
      return;
    }

    if (msg.type === 'REASSIGN_SEAT') {
      await this.handleReassignSeat(
        conn,
        msg.targetPlayerId,
        msg.targetConnectionId,
        nowMs,
      );
      return;
    }

    if (msg.type === 'ACTION') {
      await this.handleClientAction(conn, msg.action, nowMs);
    }
  }

  private dropExistingConnectionsForSeat(
    playerId: string,
    exceptConnId: string,
    reason: string,
  ): void {
    for (const other of this.getConnections()) {
      if (other.id !== exceptConnId && other.getMeta()?.playerId === playerId) {
        sendMsg(other, { type: 'REPLACED', reason });
        other.setMeta({ playerId: null, sessionToken: null, guestName: null });
        other.close(4001, reason);
      }
    }
  }

  private async handleHello(
    conn: RoomConnection,
    sessionToken: string,
    name: string | undefined,
    rejoinCode: string | undefined,
    nowMs: number,
  ): Promise<void> {
    const existingMeta = conn.getMeta();
    const authFields = {
      accountId: existingMeta?.accountId ?? null,
      accountDisplayName: existingMeta?.accountDisplayName ?? null,
      accountAvatarStandee: existingMeta?.accountAvatarStandee ?? null,
    };

    // 1. Rejoin via private rejoin code from another device (takes over seat & drops old connection)
    if (rejoinCode) {
      const normalized = normalizeRejoinCode(rejoinCode);
      const targetPlayerId = this.rejoinCodeToPlayerId[normalized];
      const targetSeat = targetPlayerId
        ? this.state.players.find((p) => p.id === targetPlayerId)
        : undefined;

      if (!targetSeat) {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'INVALID_REJOIN_CODE',
          message: 'Invalid rejoin code.',
        });
        return;
      }

      this.dropExistingConnectionsForSeat(
        targetSeat.id,
        conn.id,
        'Seat was taken over from another device.',
      );
      this.revokeTokensForPlayer(targetSeat.id);
      this.tokenToPlayerId[sessionToken] = targetSeat.id;
      const freshRejoinCode = this.mintRejoinCodeForPlayer(targetSeat.id);

      conn.setMeta({ ...authFields, playerId: targetSeat.id, sessionToken, guestName: null });
      const res = applyAction(
        this.state,
        { type: 'SET_CONNECTION', playerId: targetSeat.id, connected: true },
        nowMs,
      );
      if (res.ok) {
        this.state = res.state;
      }
      await this.persist();
      sendMsg(conn, {
        type: 'WELCOME',
        playerId: targetSeat.id,
        sessionToken,
        roomCode: this.roomCode,
        rejoinCode: freshRejoinCode,
      });
      this.broadcastViews();
      this.sendHostRoster();
      return;
    }

    // 2. Reconnect via verified logged-in account (even from a brand new device mid-game)
    if (authFields.accountId) {
      const accountSeatId = this.accountIdToPlayerId[authFields.accountId];
      const accountSeat = accountSeatId
        ? this.state.players.find((p) => p.id === accountSeatId)
        : undefined;

      if (accountSeat) {
        this.dropExistingConnectionsForSeat(
          accountSeat.id,
          conn.id,
          'Signed in to your seat from another device.',
        );
        this.revokeTokensForPlayer(accountSeat.id);
        this.tokenToPlayerId[sessionToken] = accountSeat.id;
        const freshRejoinCode = this.mintRejoinCodeForPlayer(accountSeat.id);

        conn.setMeta({ ...authFields, playerId: accountSeat.id, sessionToken, guestName: null });
        const res = applyAction(
          this.state,
          { type: 'SET_CONNECTION', playerId: accountSeat.id, connected: true },
          nowMs,
        );
        if (res.ok) {
          this.state = res.state;
        }
        await this.persist();
        sendMsg(conn, {
          type: 'WELCOME',
          playerId: accountSeat.id,
          sessionToken,
          roomCode: this.roomCode,
          rejoinCode: freshRejoinCode,
        });
        this.broadcastViews();
        this.sendHostRoster();
        return;
      }
    }

    // 3. Reconnect via existing sessionToken (same browser/device refresh or phone unlock)
    const existingPlayerId = this.tokenToPlayerId[sessionToken];
    const existingSeat = existingPlayerId
      ? this.state.players.find((p) => p.id === existingPlayerId)
      : undefined;

    if (existingSeat) {
      this.dropExistingConnectionsForSeat(
        existingSeat.id,
        conn.id,
        'Reconnected from another tab/device.',
      );

      conn.setMeta({ ...authFields, playerId: existingSeat.id, sessionToken, guestName: null });
      const res = applyAction(
        this.state,
        { type: 'SET_CONNECTION', playerId: existingSeat.id, connected: true },
        nowMs,
      );
      if (res.ok) {
        this.state = res.state;
      }
      const seatRejoinCode = this.getRejoinCodeForPlayer(existingSeat.id);
      await this.persist();
      sendMsg(conn, {
        type: 'WELCOME',
        playerId: existingSeat.id,
        sessionToken,
        roomCode: this.roomCode,
        rejoinCode: seatRejoinCode,
      });
      this.broadcastViews();
      this.sendHostRoster();
      return;
    }

    // 4. New player joining lobby (logged-in account uses account displayName + avatarStandee)
    const joinName = authFields.accountId
      ? (authFields.accountDisplayName || name)
      : name;
    if (joinName && this.state.phase === 'LOBBY') {
      const playerId = `p-${this.state.nextSeq}`;
      const res = applyAction(
        this.state,
        {
          type: 'JOIN_PLAYER',
          playerId,
          name: joinName,
          avatarStandee: authFields.accountId ? authFields.accountAvatarStandee : null,
          profileId: authFields.accountId ?? null,
        },
        nowMs,
      );
      if (!res.ok) {
        sendMsg(conn, { type: 'ERROR', code: res.code, message: res.error });
        return;
      }
      this.state = res.state;
      this.tokenToPlayerId[sessionToken] = playerId;
      if (authFields.accountId) {
        this.accountIdToPlayerId[authFields.accountId] = playerId;
      }
      const seatRejoinCode = this.mintRejoinCodeForPlayer(playerId);
      conn.setMeta({ ...authFields, playerId, sessionToken, guestName: null });
      await this.persist();
      sendMsg(conn, {
        type: 'WELCOME',
        playerId,
        sessionToken,
        roomCode: this.roomCode,
        rejoinCode: seatRejoinCode,
      });
      this.broadcastViews();
      this.sendHostRoster();
      return;
    }

    // 5. Read-only spectator / waiting guest (host can reassign a disconnected seat to them)
    conn.setMeta({
      ...authFields,
      playerId: null,
      sessionToken,
      guestName: authFields.accountDisplayName ?? name ?? null,
    });
    sendMsg(conn, {
      type: 'WELCOME',
      playerId: null,
      sessionToken,
      roomCode: this.roomCode,
      rejoinCode: null,
    });
    this.sendViewTo(conn);
    this.sendHostRoster();
  }

  private async handleReassignSeat(
    conn: RoomConnection,
    targetPlayerId: string,
    targetConnectionId: string,
    nowMs: number,
  ): Promise<void> {
    const meta = conn.getMeta();
    if (!meta || !meta.playerId || meta.playerId !== this.state.hostId) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_HOST',
        message: 'Only the host can reassign a disconnected seat.',
      });
      return;
    }

    const seat = this.state.players.find((p) => p.id === targetPlayerId);
    if (!seat) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'UNKNOWN_PLAYER',
        message: 'Target seat not found.',
      });
      return;
    }
    if (seat.connected) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'SEAT_STILL_CONNECTED',
        message: 'Can only reassign a disconnected seat.',
      });
      return;
    }

    let targetConn: RoomConnection | null = null;
    for (const c of this.getConnections()) {
      if (c.id === targetConnectionId) {
        targetConn = c;
        break;
      }
    }
    const targetMeta = targetConn?.getMeta();
    if (!targetConn || !targetMeta || targetMeta.playerId !== null || !targetMeta.sessionToken) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'INVALID_CONNECTION',
        message: 'Target connection is not an available unassigned guest.',
      });
      return;
    }

    // Rebind disconnected seat to the waiting connection's sessionToken + rotate rejoinCode
    this.revokeTokensForPlayer(seat.id);
    this.tokenToPlayerId[targetMeta.sessionToken] = seat.id;
    const freshRejoinCode = this.mintRejoinCodeForPlayer(seat.id);
    targetConn.setMeta({
      playerId: seat.id,
      sessionToken: targetMeta.sessionToken,
      guestName: null,
    });

    const res = applyAction(
      this.state,
      { type: 'SET_CONNECTION', playerId: seat.id, connected: true },
      nowMs,
    );
    if (res.ok) {
      this.state = res.state;
    }
    await this.persist();

    sendMsg(targetConn, {
      type: 'WELCOME',
      playerId: seat.id,
      sessionToken: targetMeta.sessionToken,
      roomCode: this.roomCode,
      rejoinCode: freshRejoinCode,
    });
    this.broadcastViews();
    this.sendHostRoster();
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

    // If host kicked someone in lobby, revoke their session token + rejoin code + account binding and close their socket
    if (action.type === 'KICK_PLAYER') {
      const kickedId = action.targetPlayerId;
      this.revokeTokensForPlayer(kickedId);
      this.revokeRejoinCodesForPlayer(kickedId);
      this.revokeAccountsForPlayer(kickedId);
      for (const other of this.getConnections()) {
        if (other.getMeta()?.playerId === kickedId) {
          sendMsg(other, {
            type: 'KICKED',
            reason: 'You were removed from the lobby by the host.',
          });
          other.setMeta({ playerId: null, sessionToken: null, guestName: null });
          other.close(4002, 'Kicked by host');
        }
      }
    }

    // If player voluntarily left lobby, revoke their session token + rejoin code + account binding
    if (action.type === 'LEAVE_PLAYER') {
      const leftId = action.playerId;
      this.revokeTokensForPlayer(leftId);
      this.revokeRejoinCodesForPlayer(leftId);
      this.revokeAccountsForPlayer(leftId);
      conn.setMeta({
        playerId: null,
        sessionToken: null,
        guestName: null,
        accountId: meta.accountId ?? null,
        accountDisplayName: meta.accountDisplayName ?? null,
        accountAvatarStandee: meta.accountAvatarStandee ?? null,
      });
    }

    await this.persist();
    await this.syncAlarm();
    this.broadcastViews();
    this.sendHostRoster();
    await this.maybeRecordMatchStats();
  }

  async onClose(conn: RoomConnection): Promise<void> {
    await this.ensureLoaded();
    const meta = conn.getMeta();
    const playerId = meta?.playerId;
    if (!playerId) {
      // Waiting guest disconnected -> refresh host's waiting list
      this.sendHostRoster();
      return;
    }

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
      await this.maybeRecordMatchStats();
    }
  }
}

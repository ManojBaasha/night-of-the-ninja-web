import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { nextInt } from '@notn/engine';
import type {
  AuthUser,
  GameAction,
  LeaderboardResponse,
  PlayerGameView,
  PublicProfile,
  ServerMessage,
} from '@notn/shared';
import {
  AccountsService,
  type D1LikeDatabase,
  type D1LikeStatement,
} from '../accounts-service.js';
import { handleApiRequest, type ApiEnv } from '../api.js';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from '../room-host.js';

const MIGRATION_SQL = readFileSync(
  resolve(import.meta.dirname, '../../migrations/0001_accounts_and_stats.sql'),
  'utf8',
);

/**
 * Real SQLite adapter matching Cloudflare D1Database interface so tests execute the
 * exact production migration and SQL statements.
 */
function createTestD1(): { db: D1LikeDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(MIGRATION_SQL);

  const makeStatement = (query: string, bound: unknown[] = []): D1LikeStatement => ({
    bind(...values: unknown[]) {
      return makeStatement(query, values);
    },
    async first<T = Record<string, unknown>>(): Promise<T | null> {
      const stmt = raw.prepare(query);
      const row = stmt.get(...(bound as SQLInputValue[]));
      return (row as T | undefined) ?? null;
    },
    async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
      const stmt = raw.prepare(query);
      const rows = stmt.all(...(bound as SQLInputValue[]));
      return { results: rows as T[] };
    },
    async run(): Promise<unknown> {
      const stmt = raw.prepare(query);
      return stmt.run(...(bound as SQLInputValue[]));
    },
  });

  return {
    raw,
    db: {
      prepare(query: string) {
        return makeStatement(query);
      },
    },
  };
}

function extractCookieValue(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}

async function apiJson<T>(
  env: ApiEnv,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    ip?: string;
    https?: boolean;
    now?: () => number;
  } = {},
): Promise<{ status: number; data: T; headers: Headers; cookie: string }> {
  const headers = new Headers();
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.cookie) {
    headers.set('Cookie', options.cookie);
  }
  if (options.ip) {
    headers.set('CF-Connecting-IP', options.ip);
  }
  const origin = options.https ? 'https://ninja.example.workers.dev' : 'http://127.0.0.1:8787';
  const request = new Request(`${origin}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const res = await handleApiRequest(request, env, options.now);
  if (!res) {
    throw new Error(`No API handler matched ${path}`);
  }
  const data = (await res.json()) as T;
  return {
    status: res.status,
    data,
    headers: res.headers,
    cookie: extractCookieValue(res.headers.get('Set-Cookie')),
  };
}

class InMemoryDurableStorage implements RoomStorageAdapter {
  private map = new Map<string, unknown>();
  public alarmAt: number | null = null;
  async get<T>(key: string): Promise<T | undefined> {
    const val = this.map.get(key);
    return val === undefined ? undefined : (JSON.parse(JSON.stringify(val)) as T);
  }
  async put<T>(key: string, value: T): Promise<void> {
    this.map.set(key, JSON.parse(JSON.stringify(value)));
  }
  async setAlarm(timestampMs: number): Promise<void> {
    this.alarmAt = timestampMs;
  }
  async deleteAlarm(): Promise<void> {
    this.alarmAt = null;
  }
}

class MockSocket implements RoomConnection {
  public meta: ConnectionMeta | null = null;
  public closed = false;
  public rawMessages: string[] = [];
  public parsedMessages: ServerMessage[] = [];
  public latestView: PlayerGameView | null = null;
  public playerId: string | null = null;

  constructor(public readonly id: string) {}

  send(payload: string): void {
    this.rawMessages.push(payload);
    const parsed = JSON.parse(payload) as ServerMessage;
    this.parsedMessages.push(parsed);
    if (parsed.type === 'WELCOME') {
      this.playerId = parsed.playerId;
    } else if (parsed.type === 'STATE') {
      this.latestView = parsed.view;
    }
  }

  close(): void {
    this.closed = true;
  }

  getMeta(): ConnectionMeta | null {
    return this.meta;
  }

  setMeta(meta: ConnectionMeta): void {
    this.meta = meta;
  }
}

function chooseBotAction(
  view: PlayerGameView,
  seed: number,
): { action: GameAction; nextSeed: number } | null {
  const self = view.self;
  const prompt = view.prompt;
  if (!self || !prompt) return null;
  const stepId = view.stepId;

  switch (prompt.kind) {
    case 'HOUSE_VIEW':
      if (!prompt.ready) {
        return { action: { type: 'READY_HOUSE_VIEW', playerId: self.id, stepId }, nextSeed: seed };
      }
      return null;
    case 'DRAFT_PICK': {
      if (prompt.alreadyPicked || !self.draftPack || self.draftPack.length === 0) return null;
      const pick = nextInt(seed, self.draftPack.length);
      return {
        action: {
          type: 'DRAFT_PICK',
          playerId: self.id,
          cardId: self.draftPack[pick.value]!.id,
          stepId,
        },
        nextSeed: pick.nextSeed,
      };
    }
    case 'DECLARE_PHASE': {
      if (!prompt.canAct || prompt.alreadyDeclared) return null;
      return {
        action: {
          type: 'DECLARE_PHASE_CARDS',
          playerId: self.id,
          cardIds: [...prompt.matchingCardIds],
          stepId,
        },
        nextSeed: seed,
      };
    }
    case 'PICK_TARGET': {
      const pick = nextInt(seed, prompt.validTargetIds.length);
      return {
        action: {
          type: 'SELECT_TARGET',
          playerId: self.id,
          targetId: prompt.validTargetIds[pick.value]!,
          stepId,
        },
        nextSeed: pick.nextSeed,
      };
    }
    case 'PICK_TWO_TARGETS': {
      const a = nextInt(seed, prompt.validTargetIds.length);
      const rest = prompt.validTargetIds.filter((_, idx) => idx !== a.value);
      const b = nextInt(a.nextSeed, rest.length);
      return {
        action: {
          type: 'SELECT_TWO_TARGETS',
          playerId: self.id,
          targetAId: prompt.validTargetIds[a.value]!,
          targetBId: rest[b.value]!,
          stepId,
        },
        nextSeed: b.nextSeed,
      };
    }
    case 'DECIDE_SWAP': {
      const coin = nextInt(seed, 2);
      return {
        action: { type: 'SHAPESHIFTER_DECIDE', playerId: self.id, swap: coin.value === 1, stepId },
        nextSeed: coin.nextSeed,
      };
    }
    case 'GRAVE_DIGGER_PICK': {
      const pick = nextInt(seed, prompt.offeredCards.length);
      const chosen = prompt.offeredCards[pick.value]!;
      const canPlayNow = prompt.immediatelyPlayableCardIds.includes(chosen.id);
      return {
        action: {
          type: 'GRAVE_DIGGER_PICK',
          playerId: self.id,
          cardId: chosen.id,
          playImmediately: canPlayNow,
          stepId,
        },
        nextSeed: pick.nextSeed,
      };
    }
    case 'DECIDE_REVEAL': {
      const coin = nextInt(seed, 2);
      return {
        action: { type: 'TROUBLEMAKER_DECIDE', playerId: self.id, reveal: coin.value === 1, stepId },
        nextSeed: coin.nextSeed,
      };
    }
    case 'SPIRIT_MERCHANT_PEEK': {
      const pick = nextInt(seed, prompt.validTargetIds.length);
      return {
        action: {
          type: 'SPIRIT_MERCHANT_PEEK',
          playerId: self.id,
          targetId: prompt.validTargetIds[pick.value]!,
          peekType: 'HOUSE',
          stepId,
        },
        nextSeed: pick.nextSeed,
      };
    }
    case 'SPIRIT_MERCHANT_SWAP':
      return {
        action: { type: 'SPIRIT_MERCHANT_SWAP', playerId: self.id, swap: false, stepId },
        nextSeed: seed,
      };
    case 'THIEF_STEAL': {
      if (prompt.validTargetIds.length === 0) {
        return {
          action: { type: 'THIEF_STEAL', playerId: self.id, targetId: null, stepId },
          nextSeed: seed,
        };
      }
      const pick = nextInt(seed, prompt.validTargetIds.length);
      return {
        action: {
          type: 'THIEF_STEAL',
          playerId: self.id,
          targetId: prompt.validTargetIds[pick.value]!,
          theirTokenIndex: 0,
          stepId,
        },
        nextSeed: pick.nextSeed,
      };
    }
    case 'SHINOBI_DECIDE_KILL': {
      const coin = nextInt(seed, 2);
      return {
        action: { type: 'SHINOBI_DECIDE', playerId: self.id, kill: coin.value === 1, stepId },
        nextSeed: coin.nextSeed,
      };
    }
    case 'REACT_TO_KILL': {
      const cardId = prompt.playableReactionCardIds[0] ?? null;
      return {
        action: { type: 'REACT_TO_KILL', playerId: self.id, cardId, stepId },
        nextSeed: seed,
      };
    }
    default:
      return null;
  }
}

describe('Accounts, Auth, Profiles, Leaderboard, and Match Stats', () => {
  it('supports signup with username+password only, hashes password with salted PBKDF2, and issues HttpOnly cookie', async () => {
    const { db, raw } = createTestD1();
    const env: ApiEnv = { DB: db, ADMIN_USERNAME: 'admin_boss' };

    const signup = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'kage_login', password: 'super-secret-password' },
      https: true,
    });

    expect(signup.status).toBe(201);
    expect(signup.data.user.id).toMatch(/^usr_/);
    expect(signup.data.user.isAdmin).toBe(false);
    // Default display name must NOT copy the login username
    expect(signup.data.user.displayName).not.toContain('kage_login');

    // Cookie flags: HttpOnly, SameSite=Lax, Secure on HTTPS
    const setCookie = signup.headers.get('Set-Cookie') ?? '';
    expect(setCookie).toContain('notn_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Secure');

    // Stored password in D1 must be salted PBKDF2-SHA256, never plain text
    const row = raw
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .get(signup.data.user.id) as { password_hash: string };
    expect(row.password_hash).toMatch(/^pbkdf2_sha256\$100000\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(row.password_hash).not.toContain('super-secret-password');

    // Duplicate username (case-insensitive) is rejected with 409
    const dup = await apiJson<{ code: string }>(env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'KAGE_LOGIN', password: 'another-password-123' },
    });
    expect(dup.status).toBe(409);
    expect(dup.data.code).toBe('USERNAME_TAKEN');

    // /api/auth/me works with cookie and returns null after logout
    const me = await apiJson<{ user: AuthUser | null }>(env, '/api/auth/me', {
      cookie: signup.cookie,
    });
    expect(me.status).toBe(200);
    expect(me.data.user?.id).toBe(signup.data.user.id);

    await apiJson<{ ok: boolean }>(env, '/api/auth/logout', {
      method: 'POST',
      cookie: signup.cookie,
    });
    const meAfterLogout = await apiJson<{ user: AuthUser | null }>(env, '/api/auth/me', {
      cookie: signup.cookie,
    });
    expect(meAfterLogout.data.user).toBeNull();
  });

  it('rejects wrong password and rate-limits repeated failed login attempts', async () => {
    const { db } = createTestD1();
    const env: ApiEnv = { DB: db };
    let nowMs = 1_000_000;

    await apiJson(env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'shinobi_test', password: 'correct-password-99' },
      now: () => nowMs,
    });

    // 5 consecutive wrong passwords -> 401
    for (let i = 0; i < 5; i++) {
      const bad = await apiJson<{ code: string }>(env, '/api/auth/login', {
        method: 'POST',
        body: { username: 'shinobi_test', password: 'wrong-password' },
        ip: '203.0.113.10',
        now: () => nowMs,
      });
      expect(bad.status).toBe(401);
      expect(bad.data.code).toBe('INVALID_CREDENTIALS');
    }

    // 6th attempt (even with the RIGHT password!) is blocked with 429 + Retry-After
    const locked = await apiJson<{ code: string; retryAfterSeconds?: number }>(
      env,
      '/api/auth/login',
      {
        method: 'POST',
        body: { username: 'shinobi_test', password: 'correct-password-99' },
        ip: '203.0.113.10',
        now: () => nowMs,
      },
    );
    expect(locked.status).toBe(429);
    expect(locked.data.code).toBe('RATE_LIMITED');
    expect(Number(locked.headers.get('Retry-After'))).toBeGreaterThan(0);

    // After the 15-minute lockout expires, valid login succeeds
    nowMs += 16 * 60 * 1000;
    const unlocked = await apiJson<{ user: AuthUser }>(env, '/api/auth/login', {
      method: 'POST',
      body: { username: 'shinobi_test', password: 'correct-password-99' },
      ip: '203.0.113.10',
      now: () => nowMs,
    });
    expect(unlocked.status).toBe(200);
    expect(unlocked.data.user.id).toMatch(/^usr_/);
  });

  it('enforces admin-only password reset and revokes target user sessions', async () => {
    const { db } = createTestD1();
    const env: ApiEnv = { DB: db, ADMIN_USERNAME: 'sensei_admin' };

    const admin = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'sensei_admin', password: 'admin-password-123' },
    });
    expect(admin.data.user.isAdmin).toBe(true);

    const player = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'forgetful_ninja', password: 'old-password-123' },
    });
    expect(player.data.user.isAdmin).toBe(false);

    // Non-admin cannot reset passwords -> 403
    const forbidden = await apiJson<{ code: string }>(env, '/api/admin/reset-password', {
      method: 'POST',
      cookie: player.cookie,
      body: { username: 'forgetful_ninja', newPassword: 'hacked-password-99' },
    });
    expect(forbidden.status).toBe(403);
    expect(forbidden.data.code).toBe('FORBIDDEN');

    // Admin resets forgetful_ninja's password -> 200
    const reset = await apiJson<{ ok: boolean }>(env, '/api/admin/reset-password', {
      method: 'POST',
      cookie: admin.cookie,
      body: { username: 'forgetful_ninja', newPassword: 'brand-new-password-456' },
    });
    expect(reset.status).toBe(200);
    expect(reset.data.ok).toBe(true);

    // Target's old session cookie is immediately invalidated
    const oldMe = await apiJson<{ user: AuthUser | null }>(env, '/api/auth/me', {
      cookie: player.cookie,
    });
    expect(oldMe.data.user).toBeNull();

    // Old password fails; new password succeeds
    const oldLogin = await apiJson(env, '/api/auth/login', {
      method: 'POST',
      body: { username: 'forgetful_ninja', password: 'old-password-123' },
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await apiJson<{ user: AuthUser }>(env, '/api/auth/login', {
      method: 'POST',
      body: { username: 'forgetful_ninja', password: 'brand-new-password-456' },
    });
    expect(newLogin.status).toBe(200);
    expect(newLogin.data.user.id).toBe(player.data.user.id);
  });

  it('public profile view requires login and strictly hides username, password hash, and session data', async () => {
    const { db } = createTestD1();
    const env: ApiEnv = { DB: db };

    const alice = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'alice_private_login_99', password: 'alice-secret-password' },
    });
    const bob = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'bob_private_login_88', password: 'bob-secret-password' },
    });

    // Alice customizes her public display name & standee avatar
    const updated = await apiJson<{ user: AuthUser }>(env, '/api/profile', {
      method: 'PATCH',
      cookie: alice.cookie,
      body: { displayName: 'Lady Lotus', avatarStandee: 7 },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.user.displayName).toBe('Lady Lotus');
    expect(updated.data.user.avatarStandee).toBe(7);

    // Unauthenticated guest cannot view profile -> 401
    const unauth = await apiJson(env, `/api/profiles/${alice.data.user.id}`);
    expect(unauth.status).toBe(401);

    // Logged-in Bob views Alice's public profile -> 200, zero login secrets exposed
    const viewRes = await apiJson<{ profile: PublicProfile }>(
      env,
      `/api/profiles/${alice.data.user.id}`,
      { cookie: bob.cookie },
    );
    expect(viewRes.status).toBe(200);
    expect(viewRes.data.profile.displayName).toBe('Lady Lotus');
    expect(viewRes.data.profile.avatarStandee).toBe(7);

    const rawJson = JSON.stringify(viewRes.data);
    expect(rawJson).not.toContain('alice_private_login_99');
    expect(rawJson).not.toContain('alice-secret-password');
    expect(rawJson).not.toContain('pbkdf2_sha256');
    expect(rawJson).not.toContain('passwordHash');
    expect(rawJson).not.toContain('password_hash');
    expect(rawJson).not.toContain('username');
    expect(rawJson).not.toContain('token_hash');
    expect(rawJson).not.toContain('session');
  });

  it('returns a logged-in player to their exact seat from a new device mid-game, updates stats ONLY at GAME_OVER, and leaks zero hidden info', async () => {
    const { db } = createTestD1();
    const env: ApiEnv = { DB: db };
    const accountsService = new AccountsService({ db });

    // Create 2 logged-in accounts (Alice & Bob); Carol & Dave will play as guests
    const aliceSignup = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'alice_secret_user', password: 'password-alice-123' },
    });
    await apiJson(env, '/api/profile', {
      method: 'PATCH',
      cookie: aliceSignup.cookie,
      body: { displayName: 'Alice', avatarStandee: 3 },
    });

    const bobSignup = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'bob_secret_user', password: 'password-bob-123' },
    });
    await apiJson(env, '/api/profile', {
      method: 'PATCH',
      cookie: bobSignup.cookie,
      body: { displayName: 'Bob', avatarStandee: 9 },
    });

    const storage = new InMemoryDurableStorage();
    const sockets = new Map<string, MockSocket>();
    let clock = 50_000;
    let sockSeq = 1;

    const host = new RoomHost({
      roomCode: 'ACNT',
      storage,
      getConnections: () => Array.from(sockets.values()).filter((s) => !s.closed),
      now: () => clock,
      seed: 2026,
      settings: { winningHonorScore: 6 },
      onGameOver: (commits) => accountsService.recordMatchStats(commits),
    });

    const connectClient = async (opts: {
      sessionToken: string;
      name?: string;
      account?: { id: string; displayName: string; avatarStandee: number };
    }): Promise<MockSocket> => {
      const sock = new MockSocket(`conn-${sockSeq++}`);
      sockets.set(sock.id, sock);
      if (opts.account) {
        sock.setMeta({
          playerId: null,
          sessionToken: null,
          guestName: null,
          accountId: opts.account.id,
          accountDisplayName: opts.account.displayName,
          accountAvatarStandee: opts.account.avatarStandee,
        });
      }
      await host.onConnect(sock);
      await host.onMessage(
        sock,
        JSON.stringify({
          type: 'HELLO',
          sessionToken: opts.sessionToken,
          ...(opts.name ? { name: opts.name } : {}),
        }),
      );
      return sock;
    };

    const aliceSock1 = await connectClient({
      sessionToken: 'device-1-alice',
      account: { id: aliceSignup.data.user.id, displayName: 'Alice', avatarStandee: 3 },
    });
    const bobSock = await connectClient({
      sessionToken: 'device-1-bob',
      account: { id: bobSignup.data.user.id, displayName: 'Bob', avatarStandee: 9 },
    });
    const carolSock = await connectClient({ sessionToken: 'guest-carol', name: 'Carol' });
    const daveSock = await connectClient({ sessionToken: 'guest-dave', name: 'Dave' });

    const playerSockets: MockSocket[] = [aliceSock1, bobSock, carolSock, daveSock];

    // Verify Alice & Bob's chosen standee avatars are reflected in the lobby view
    const lobbyAlice = aliceSock1.latestView!.players.find((p) => p.id === aliceSock1.playerId)!;
    expect(lobbyAlice.avatarStandee).toBe(3);
    expect(lobbyAlice.profileId).toBe(aliceSignup.data.user.id);

    // Start the game
    await host.onMessage(
      aliceSock1,
      JSON.stringify({
        type: 'ACTION',
        action: { type: 'START_GAME', playerId: aliceSock1.playerId! },
      }),
    );

    // Advance into NIGHT_SPY before testing cross-device login takeover
    let botSeed = 99;
    let testedNewDeviceTakeover = false;

    for (let step = 0; step < 600; step++) {
      const phase = host.getAuthoritativeState().phase;
      if (phase === 'GAME_OVER') break;

      // Mid-match leak & new-device takeover check once Night begins
      if (!testedNewDeviceTakeover && phase === 'NIGHT_SPY') {
        testedNewDeviceTakeover = true;

        // 1. Mid-match: profile stats MUST still be zero (never leak ongoing match cards/kills/houses!)
        const midMatchProfile = await apiJson<{ profile: PublicProfile }>(
          env,
          `/api/profiles/${aliceSignup.data.user.id}`,
          { cookie: bobSignup.cookie },
        );
        expect(midMatchProfile.data.profile.stats.gamesPlayed).toBe(0);
        expect(midMatchProfile.data.profile.stats.roundsPlayed).toBe(0);
        expect(midMatchProfile.data.profile.stats.kills).toBe(0);
        expect(midMatchProfile.data.profile.stats.mostPlayedCards).toEqual([]);

        // 2. Alice logs in from a brand-new device (different sessionToken, NO rejoin code)
        const originalSeatId = aliceSock1.playerId!;
        const originalHand = aliceSock1.latestView!.self!.hand;
        const originalSeenHouse = aliceSock1.latestView!.self!.seenHouseCard;

        const aliceSock2 = await connectClient({
          sessionToken: 'device-2-alice-fresh-phone',
          account: { id: aliceSignup.data.user.id, displayName: 'Alice', avatarStandee: 3 },
        });

        // Old device socket was replaced and closed
        expect(aliceSock1.closed).toBe(true);
        expect(aliceSock1.parsedMessages.some((m) => m.type === 'REPLACED')).toBe(true);

        // New device seamlessly owns Alice's exact seat & private view!
        expect(aliceSock2.playerId).toBe(originalSeatId);
        expect(aliceSock2.latestView?.self?.id).toBe(originalSeatId);
        expect(aliceSock2.latestView?.self?.hand).toEqual(originalHand);
        expect(aliceSock2.latestView?.self?.seenHouseCard).toEqual(originalSeenHouse);

        playerSockets[0] = aliceSock2;
      }

      // Check wire-level leak invariants on EVERY socket message:
      // No login username, password hash, or server-only matchStats may ever cross the wire
      for (const sock of playerSockets) {
        const lastRaw = sock.rawMessages[sock.rawMessages.length - 1];
        if (!lastRaw) continue;
        expect(lastRaw).not.toContain('alice_secret_user');
        expect(lastRaw).not.toContain('bob_secret_user');
        expect(lastRaw).not.toContain('pbkdf2_sha256');
        expect(lastRaw).not.toContain('"matchStats"');
        expect(lastRaw).not.toContain('"eliminations"');
      }

      let acted = false;
      for (const sock of playerSockets) {
        if (!sock.latestView) continue;
        const move = chooseBotAction(sock.latestView, botSeed);
        if (move) {
          botSeed = move.nextSeed;
          await host.onMessage(
            sock,
            JSON.stringify({ type: 'ACTION', action: move.action }),
          );
          acted = true;
          break;
        }
      }
      if (!acted) {
        clock = (storage.alarmAt ?? clock + 5_000) + 1;
        await host.onAlarm();
      }
    }

    expect(testedNewDeviceTakeover).toBe(true);
    expect(host.getAuthoritativeState().phase).toBe('GAME_OVER');

    // Verify stats were recorded into D1 for Alice and Bob, and NOT for guest Carol/Dave
    const aliceProfile = await apiJson<{ profile: PublicProfile }>(
      env,
      `/api/profiles/${aliceSignup.data.user.id}`,
      { cookie: bobSignup.cookie },
    );
    const bobProfile = await apiJson<{ profile: PublicProfile }>(
      env,
      `/api/profiles/${bobSignup.data.user.id}`,
      { cookie: aliceSignup.cookie },
    );

    const finalState = host.getAuthoritativeState();
    const aliceSeatId = playerSockets[0]!.playerId!;
    const bobSeatId = bobSock.playerId!;
    const totalRounds = finalState.lastRoundSummary!.roundNumber;

    for (const [profile, seatId] of [
      [aliceProfile.data.profile, aliceSeatId],
      [bobProfile.data.profile, bobSeatId],
    ] as const) {
      expect(profile.stats.gamesPlayed).toBe(1);
      expect(profile.stats.wins).toBe(finalState.winnerIds.includes(seatId) ? 1 : 0);
      expect(profile.stats.winRate).toBe(finalState.winnerIds.includes(seatId) ? 100 : 0);
      expect(profile.stats.roundsPlayed).toBe(totalRounds);
      expect(profile.stats.roundsSurvived).toBeGreaterThanOrEqual(0);
      expect(profile.stats.roundsSurvived).toBeLessThanOrEqual(totalRounds);
      expect(
        profile.stats.lotusRounds + profile.stats.craneRounds + profile.stats.roninRounds,
      ).toBe(totalRounds);
      expect(profile.stats.kills).toBe(finalState.eliminations[seatId] ?? 0);
    }

    // Only 2 rows in player_stats (Alice & Bob; guests Carol & Dave have zero rows)
    const countRow = await db
      .prepare('SELECT COUNT(*) as cnt FROM player_stats')
      .first<{ cnt: number }>();
    expect(countRow?.cnt).toBe(2);
  });

  it('ranks leaderboard by wins and enforces minimum 5 games for win rate', async () => {
    const { db } = createTestD1();
    const env: ApiEnv = { DB: db };
    const service = new AccountsService({ db });

    const createAcc = async (username: string, displayName: string) => {
      const res = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
        method: 'POST',
        body: { username, password: 'password-12345', displayName },
      });
      return res.data.user;
    };

    const p1 = await createAcc('login_one', 'Kenshin'); // 2 games, 2 wins (100%, < 5 games!)
    const p2 = await createAcc('login_two', 'Hattori'); // 6 games, 5 wins (83.3%, >= 5 games)
    const p3 = await createAcc('login_three', 'Fuma');  // 5 games, 3 wins (60.0%, >= 5 games)

    const recordMatches = async (accountId: string, games: number, wins: number) => {
      for (let i = 0; i < games; i++) {
        await service.recordMatchStats([
          {
            accountId,
            won: i < wins,
            stats: {
              roundsPlayed: 2,
              roundsSurvived: 1,
              kills: 1,
              lotusRounds: 1,
              lotusWins: i < wins ? 1 : 0,
              craneRounds: 1,
              craneWins: 0,
              roninRounds: 0,
              roninWins: 0,
              cardsPlayed: { SPY: 1 },
            },
          },
        ]);
      }
    };

    await recordMatches(p1.id, 2, 2);
    await recordMatches(p2.id, 6, 5);
    await recordMatches(p3.id, 5, 3);

    // Wins leaderboard: Hattori (5) -> Fuma (3) -> Kenshin (2)
    const byWins = await apiJson<LeaderboardResponse>(env, '/api/leaderboard?sort=wins');
    expect(byWins.status).toBe(200);
    expect(byWins.data.entries.map((e) => e.displayName)).toEqual([
      'Hattori',
      'Fuma',
      'Kenshin',
    ]);
    // Never leaks login usernames
    expect(JSON.stringify(byWins.data)).not.toContain('login_one');
    expect(JSON.stringify(byWins.data)).not.toContain('login_two');

    // Win rate leaderboard: minimum 5 games excludes Kenshin (2 games, 100%)
    const byRate = await apiJson<LeaderboardResponse>(env, '/api/leaderboard?sort=winRate');
    expect(byRate.status).toBe(200);
    expect(byRate.data.minGamesForWinRate).toBe(5);
    expect(byRate.data.entries.map((e) => e.displayName)).toEqual(['Hattori', 'Fuma']);
    expect(byRate.data.entries[0]!.winRate).toBe(83.3);
    expect(byRate.data.entries[1]!.winRate).toBe(60);
  });
});

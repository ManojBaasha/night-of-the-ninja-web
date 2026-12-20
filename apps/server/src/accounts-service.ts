import {
  AdminResetPasswordRequestSchema,
  LEADERBOARD_WIN_RATE_MIN_GAMES,
  LoginRequestSchema,
  SignupRequestSchema,
  UpdateProfileRequestSchema,
  type AuthUser,
  type CardPlayStat,
  type LeaderboardEntry,
  type LeaderboardResponse,
  type LeaderboardSort,
  type NinjaCardKind,
  type PlayerStats,
  type PublicProfile,
} from '@notn/shared';
import type { PlayerMatchStats } from '@notn/engine';
import { SESSION_TTL_SECONDS } from './cookies.js';
import {
  generateDefaultDisplayName,
  generateOpaqueToken,
  generateUserId,
  hashPassword,
  randomStandeeId,
  runDummyPasswordCheck,
  sha256Hex,
  verifyPassword,
} from './password.js';

/**
 * Minimal subset of Cloudflare D1Database used by AccountsService.
 * Matches `@cloudflare/workers-types` D1Database directly and can also be backed
 * by `node:sqlite` in automated unit tests.
 */
export interface D1LikeStatement {
  bind(...values: unknown[]): D1LikeStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface D1LikeDatabase {
  prepare(query: string): D1LikeStatement;
}

export interface AccountsServiceOptions {
  db: D1LikeDatabase;
  adminUsername?: string;
  now?: () => number;
  /** Max failed login attempts per username per window before lock (default: 5) */
  maxUserFailures?: number;
  /** Max failed login attempts per client IP per window before lock (default: 20) */
  maxIpFailures?: number;
  /** Rate-limit window / lock duration in ms (default: 15 minutes) */
  rateLimitWindowMs?: number;
}

export interface MatchPlayerStatCommit {
  accountId: string;
  won: boolean;
  stats: PlayerMatchStats;
}

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; error: string; retryAfterSeconds?: number };

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  display_name: string;
  avatar_standee: number;
  created_at: number;
}

interface PublicUserRow {
  id: string;
  display_name: string;
  avatar_standee: number;
  created_at: number;
}

interface StatsRow {
  games_played: number;
  wins: number;
  rounds_played: number;
  rounds_survived: number;
  kills: number;
  lotus_rounds: number;
  lotus_wins: number;
  crane_rounds: number;
  crane_wins: number;
  ronin_rounds: number;
  ronin_wins: number;
}

interface CardStatRow {
  card_kind: string;
  play_count: number;
}

interface RateLimitRow {
  rate_key: string;
  attempts: number;
  window_start: number;
  locked_until: number;
}

interface LeaderboardRow {
  id: string;
  display_name: string;
  avatar_standee: number;
  games_played: number;
  wins: number;
}

function computeWinRate(wins: number, gamesPlayed: number): number {
  if (gamesPlayed <= 0) return 0;
  return Math.round((wins / gamesPlayed) * 1000) / 10;
}

function emptyStats(): PlayerStats {
  return {
    gamesPlayed: 0,
    wins: 0,
    winRate: 0,
    roundsPlayed: 0,
    roundsSurvived: 0,
    kills: 0,
    lotusRounds: 0,
    lotusWins: 0,
    craneRounds: 0,
    craneWins: 0,
    roninRounds: 0,
    roninWins: 0,
    mostPlayedCards: [],
  };
}

export class AccountsService {
  private readonly db: D1LikeDatabase;
  private readonly adminUsernameNormalized: string | null;
  private readonly now: () => number;
  private readonly maxUserFailures: number;
  private readonly maxIpFailures: number;
  private readonly rateLimitWindowMs: number;

  constructor(options: AccountsServiceOptions) {
    this.db = options.db;
    const trimmedAdmin = options.adminUsername?.trim();
    this.adminUsernameNormalized = trimmedAdmin ? trimmedAdmin.toLowerCase() : null;
    this.now = options.now ?? (() => Date.now());
    this.maxUserFailures = options.maxUserFailures ?? 5;
    this.maxIpFailures = options.maxIpFailures ?? 20;
    this.rateLimitWindowMs = options.rateLimitWindowMs ?? 15 * 60 * 1000;
  }

  private isAdminUsername(username: string): boolean {
    if (!this.adminUsernameNormalized) return false;
    return username.trim().toLowerCase() === this.adminUsernameNormalized;
  }

  private toAuthUser(row: Pick<UserRow, 'id' | 'username' | 'display_name' | 'avatar_standee'>): AuthUser {
    return {
      id: row.id,
      displayName: row.display_name,
      avatarStandee: row.avatar_standee,
      isAdmin: this.isAdminUsername(row.username),
    };
  }

  private async createSession(userId: string): Promise<string> {
    const token = generateOpaqueToken(32);
    const tokenHash = await sha256Hex(token);
    const nowMs = this.now();
    const expiresAt = nowMs + SESSION_TTL_SECONDS * 1000;
    await this.db
      .prepare(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      )
      .bind(tokenHash, userId, nowMs, expiresAt)
      .run();
    return token;
  }

  private async checkRateLimit(rateKey: string, nowMs: number): Promise<number | null> {
    const row = await this.db
      .prepare(
        'SELECT rate_key, attempts, window_start, locked_until FROM login_rate_limits WHERE rate_key = ?',
      )
      .bind(rateKey)
      .first<RateLimitRow>();
    if (!row) return null;
    if (row.locked_until > nowMs) {
      return Math.max(1, Math.ceil((row.locked_until - nowMs) / 1000));
    }
    return null;
  }

  private async recordFailedLogin(
    rateKey: string,
    maxFailures: number,
    nowMs: number,
  ): Promise<void> {
    const row = await this.db
      .prepare(
        'SELECT rate_key, attempts, window_start, locked_until FROM login_rate_limits WHERE rate_key = ?',
      )
      .bind(rateKey)
      .first<RateLimitRow>();

    const windowExpired = !row || nowMs - row.window_start > this.rateLimitWindowMs;
    const nextAttempts = windowExpired ? 1 : row.attempts + 1;
    const nextWindowStart = windowExpired ? nowMs : row.window_start;
    const nextLockedUntil =
      nextAttempts >= maxFailures ? nowMs + this.rateLimitWindowMs : 0;

    await this.db
      .prepare(
        `INSERT INTO login_rate_limits (rate_key, attempts, window_start, locked_until)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(rate_key) DO UPDATE SET
           attempts = excluded.attempts,
           window_start = excluded.window_start,
           locked_until = excluded.locked_until`,
      )
      .bind(rateKey, nextAttempts, nextWindowStart, nextLockedUntil)
      .run();
  }

  private async clearRateLimit(rateKey: string): Promise<void> {
    await this.db
      .prepare('DELETE FROM login_rate_limits WHERE rate_key = ?')
      .bind(rateKey)
      .run();
  }

  async signup(
    rawInput: unknown,
  ): Promise<ServiceResult<{ user: AuthUser; sessionToken: string }>> {
    const parsed = SignupRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues.map((i) => i.message).join(' '),
      };
    }

    const { username, password, displayName } = parsed.data;
    const existing = await this.db
      .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE')
      .bind(username)
      .first<{ id: string }>();

    if (existing) {
      return {
        ok: false,
        status: 409,
        code: 'USERNAME_TAKEN',
        error: 'That username is already taken.',
      };
    }

    const userId = generateUserId();
    const passwordHash = await hashPassword(password);
    // Default display name never copies the login username so public profiles never expose login credentials
    const finalDisplayName = displayName?.trim() || generateDefaultDisplayName();
    const avatarStandee = randomStandeeId();
    const nowMs = this.now();

    try {
      await this.db
        .prepare(
          `INSERT INTO users (id, username, password_hash, display_name, avatar_standee, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(userId, username, passwordHash, finalDisplayName, avatarStandee, nowMs)
        .run();
    } catch {
      return {
        ok: false,
        status: 409,
        code: 'USERNAME_TAKEN',
        error: 'That username is already taken.',
      };
    }

    await this.db
      .prepare('INSERT INTO player_stats (user_id, updated_at) VALUES (?, ?)')
      .bind(userId, nowMs)
      .run();

    const sessionToken = await this.createSession(userId);
    const user = this.toAuthUser({
      id: userId,
      username,
      display_name: finalDisplayName,
      avatar_standee: avatarStandee,
    });

    return { ok: true, data: { user, sessionToken } };
  }

  async login(
    rawInput: unknown,
    clientIp: string,
  ): Promise<ServiceResult<{ user: AuthUser; sessionToken: string }>> {
    const parsed = LoginRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues.map((i) => i.message).join(' '),
      };
    }

    const { username, password } = parsed.data;
    const normalizedUser = username.toLowerCase();
    const userRateKey = `user:${normalizedUser}`;
    const ipRateKey = `ip:${clientIp || 'unknown'}`;
    const nowMs = this.now();

    const userRetry = await this.checkRateLimit(userRateKey, nowMs);
    const ipRetry = await this.checkRateLimit(ipRateKey, nowMs);
    const retryAfter = Math.max(userRetry ?? 0, ipRetry ?? 0);
    if (retryAfter > 0) {
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED',
        error: `Too many failed login attempts. Try again in ${Math.ceil(retryAfter / 60)} minute(s).`,
        retryAfterSeconds: retryAfter,
      };
    }

    const row = await this.db
      .prepare(
        `SELECT id, username, password_hash, display_name, avatar_standee, created_at
         FROM users WHERE username = ? COLLATE NOCASE`,
      )
      .bind(username)
      .first<UserRow>();

    let passwordValid = false;
    if (row) {
      passwordValid = await verifyPassword(password, row.password_hash);
    } else {
      await runDummyPasswordCheck(password);
    }

    if (!row || !passwordValid) {
      await this.recordFailedLogin(userRateKey, this.maxUserFailures, nowMs);
      await this.recordFailedLogin(ipRateKey, this.maxIpFailures, nowMs);
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid username or password.',
      };
    }

    await this.clearRateLimit(userRateKey);
    const sessionToken = await this.createSession(row.id);
    return {
      ok: true,
      data: {
        user: this.toAuthUser(row),
        sessionToken,
      },
    };
  }

  async logout(sessionToken: string | null): Promise<void> {
    if (!sessionToken) return;
    const tokenHash = await sha256Hex(sessionToken);
    await this.db
      .prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(tokenHash)
      .run();
  }

  async getSessionUser(sessionToken: string | null): Promise<AuthUser | null> {
    if (!sessionToken) return null;
    const tokenHash = await sha256Hex(sessionToken);
    const nowMs = this.now();

    const row = await this.db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.avatar_standee, s.expires_at
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .bind(tokenHash)
      .first<{
        id: string;
        username: string;
        display_name: string;
        avatar_standee: number;
        expires_at: number;
      }>();

    if (!row) return null;
    if (row.expires_at <= nowMs) {
      await this.db
        .prepare('DELETE FROM sessions WHERE token_hash = ?')
        .bind(tokenHash)
        .run();
      return null;
    }

    return this.toAuthUser(row);
  }

  async updateProfile(
    userId: string,
    rawInput: unknown,
  ): Promise<ServiceResult<AuthUser>> {
    const parsed = UpdateProfileRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues.map((i) => i.message).join(' '),
      };
    }

    const existing = await this.db
      .prepare(
        'SELECT id, username, display_name, avatar_standee FROM users WHERE id = ?',
      )
      .bind(userId)
      .first<Pick<UserRow, 'id' | 'username' | 'display_name' | 'avatar_standee'>>();

    if (!existing) {
      return {
        ok: false,
        status: 404,
        code: 'USER_NOT_FOUND',
        error: 'Account not found.',
      };
    }

    const nextDisplayName = parsed.data.displayName ?? existing.display_name;
    const nextAvatarStandee = parsed.data.avatarStandee ?? existing.avatar_standee;

    await this.db
      .prepare('UPDATE users SET display_name = ?, avatar_standee = ? WHERE id = ?')
      .bind(nextDisplayName, nextAvatarStandee, userId)
      .run();

    return {
      ok: true,
      data: this.toAuthUser({
        id: existing.id,
        username: existing.username,
        display_name: nextDisplayName,
        avatar_standee: nextAvatarStandee,
      }),
    };
  }

  /**
   * Public profile projection: strictly returns displayName, avatarStandee, createdAt, and stats.
   * NEVER selects or exposes login username, passwordHash, or session tokens.
   */
  async getPublicProfile(profileId: string): Promise<PublicProfile | null> {
    const userRow = await this.db
      .prepare(
        'SELECT id, display_name, avatar_standee, created_at FROM users WHERE id = ?',
      )
      .bind(profileId)
      .first<PublicUserRow>();

    if (!userRow) return null;

    const statsRow = await this.db
      .prepare(
        `SELECT games_played, wins, rounds_played, rounds_survived, kills,
                lotus_rounds, lotus_wins, crane_rounds, crane_wins, ronin_rounds, ronin_wins
         FROM player_stats WHERE user_id = ?`,
      )
      .bind(profileId)
      .first<StatsRow>();

    const cardsResult = await this.db
      .prepare(
        `SELECT card_kind, play_count
         FROM player_card_stats
         WHERE user_id = ? AND play_count > 0
         ORDER BY play_count DESC, card_kind ASC
         LIMIT 5`,
      )
      .bind(profileId)
      .all<CardStatRow>();

    const mostPlayedCards: CardPlayStat[] = (cardsResult.results ?? []).map((r) => ({
      kind: r.card_kind as NinjaCardKind,
      count: r.play_count,
    }));

    const stats: PlayerStats = statsRow
      ? {
          gamesPlayed: statsRow.games_played,
          wins: statsRow.wins,
          winRate: computeWinRate(statsRow.wins, statsRow.games_played),
          roundsPlayed: statsRow.rounds_played,
          roundsSurvived: statsRow.rounds_survived,
          kills: statsRow.kills,
          lotusRounds: statsRow.lotus_rounds,
          lotusWins: statsRow.lotus_wins,
          craneRounds: statsRow.crane_rounds,
          craneWins: statsRow.crane_wins,
          roninRounds: statsRow.ronin_rounds,
          roninWins: statsRow.ronin_wins,
          mostPlayedCards,
        }
      : emptyStats();

    return {
      id: userRow.id,
      displayName: userRow.display_name,
      avatarStandee: userRow.avatar_standee,
      createdAt: userRow.created_at,
      stats,
    };
  }

  async getLeaderboard(
    sort: LeaderboardSort = 'wins',
    limit = 50,
  ): Promise<LeaderboardResponse> {
    const clampedLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const minGames = sort === 'winRate' ? LEADERBOARD_WIN_RATE_MIN_GAMES : 1;

    const orderBy =
      sort === 'winRate'
        ? '(CAST(s.wins AS REAL) / s.games_played) DESC, s.wins DESC, s.games_played ASC'
        : 's.wins DESC, (CAST(s.wins AS REAL) / s.games_played) DESC, s.games_played ASC';

    const queryResult = await this.db
      .prepare(
        `SELECT u.id, u.display_name, u.avatar_standee, s.games_played, s.wins
         FROM player_stats s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.games_played >= ?
         ORDER BY ${orderBy}
         LIMIT ?`,
      )
      .bind(minGames, clampedLimit)
      .all<LeaderboardRow>();

    const entries: LeaderboardEntry[] = (queryResult.results ?? []).map((r) => ({
      profileId: r.id,
      displayName: r.display_name,
      avatarStandee: r.avatar_standee,
      gamesPlayed: r.games_played,
      wins: r.wins,
      winRate: computeWinRate(r.wins, r.games_played),
    }));

    return {
      sort,
      minGamesForWinRate: LEADERBOARD_WIN_RATE_MIN_GAMES,
      entries,
    };
  }

  async adminResetPassword(
    caller: AuthUser | null,
    rawInput: unknown,
  ): Promise<ServiceResult<{ resetUserId: string }>> {
    if (!caller || !caller.isAdmin) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN',
        error: 'Only the configured admin account can reset passwords.',
      };
    }

    const parsed = AdminResetPasswordRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues.map((i) => i.message).join(' '),
      };
    }

    const { username, newPassword } = parsed.data;
    const target = await this.db
      .prepare('SELECT id, username FROM users WHERE username = ? COLLATE NOCASE')
      .bind(username)
      .first<{ id: string; username: string }>();

    if (!target) {
      return {
        ok: false,
        status: 404,
        code: 'USER_NOT_FOUND',
        error: 'Target account not found.',
      };
    }

    const nextHash = await hashPassword(newPassword);
    await this.db
      .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .bind(nextHash, target.id)
      .run();

    // Immediately invalidate all active sessions for the reset account and clear any lockout
    await this.db
      .prepare('DELETE FROM sessions WHERE user_id = ?')
      .bind(target.id)
      .run();
    await this.clearRateLimit(`user:${target.username.toLowerCase()}`);

    return { ok: true, data: { resetUserId: target.id } };
  }

  /**
   * Persists completed match stats for logged-in players only.
   * Called strictly once when a match reaches GAME_OVER.
   */
  async recordMatchStats(commits: readonly MatchPlayerStatCommit[]): Promise<void> {
    if (commits.length === 0) return;
    const nowMs = this.now();

    for (const entry of commits) {
      const s = entry.stats;
      const winInc = entry.won ? 1 : 0;

      // Ensure user still exists before writing stats
      const exists = await this.db
        .prepare('SELECT id FROM users WHERE id = ?')
        .bind(entry.accountId)
        .first<{ id: string }>();
      if (!exists) continue;

      await this.db
        .prepare(
          `INSERT INTO player_stats (
             user_id, games_played, wins, rounds_played, rounds_survived, kills,
             lotus_rounds, lotus_wins, crane_rounds, crane_wins, ronin_rounds, ronin_wins, updated_at
           )
           VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             games_played = games_played + 1,
             wins = wins + excluded.wins,
             rounds_played = rounds_played + excluded.rounds_played,
             rounds_survived = rounds_survived + excluded.rounds_survived,
             kills = kills + excluded.kills,
             lotus_rounds = lotus_rounds + excluded.lotus_rounds,
             lotus_wins = lotus_wins + excluded.lotus_wins,
             crane_rounds = crane_rounds + excluded.crane_rounds,
             crane_wins = crane_wins + excluded.crane_wins,
             ronin_rounds = ronin_rounds + excluded.ronin_rounds,
             ronin_wins = ronin_wins + excluded.ronin_wins,
             updated_at = excluded.updated_at`,
        )
        .bind(
          entry.accountId,
          winInc,
          s.roundsPlayed,
          s.roundsSurvived,
          s.kills,
          s.lotusRounds,
          s.lotusWins,
          s.craneRounds,
          s.craneWins,
          s.roninRounds,
          s.roninWins,
          nowMs,
        )
        .run();

      for (const [cardKind, count] of Object.entries(s.cardsPlayed)) {
        if (!count || count <= 0) continue;
        await this.db
          .prepare(
            `INSERT INTO player_card_stats (user_id, card_kind, play_count)
             VALUES (?, ?, ?)
             ON CONFLICT(user_id, card_kind) DO UPDATE SET
               play_count = play_count + excluded.play_count`,
          )
          .bind(entry.accountId, cardKind, count)
          .run();
      }
    }
  }
}

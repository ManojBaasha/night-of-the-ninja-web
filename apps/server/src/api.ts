import type { LeaderboardSort } from '@notn/shared';
import { AccountsService, type D1LikeDatabase } from './accounts-service.js';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  getSessionTokenFromRequest,
} from './cookies.js';
import { generateRoomCode } from './room-code.js';

export interface ApiEnv {
  DB?: D1LikeDatabase;
  ADMIN_USERNAME?: string;
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp) return cfIp.trim();
  const forwarded = request.headers.get('X-Forwarded-For');
  if (forwarded) return forwarded.split(',')[0]?.trim() || 'unknown';
  return 'unknown';
}

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

async function parseJsonBody(request: Request): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const data = await request.json();
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}

export async function handleApiRequest(
  request: Request,
  env: ApiEnv,
  now?: () => number,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (!path.startsWith('/api/')) {
    return null;
  }

  if (path === '/api/health' && request.method === 'GET') {
    return jsonResponse({ ok: true });
  }

  if (path === '/api/rooms' && request.method === 'POST') {
    const roomCode = generateRoomCode();
    return jsonResponse({ roomCode }, 201);
  }

  if (!env.DB) {
    return jsonResponse(
      { code: 'DB_UNAVAILABLE', error: 'Accounts database is not configured.' },
      503,
    );
  }

  const accounts = new AccountsService({
    db: env.DB,
    adminUsername: env.ADMIN_USERNAME,
    now,
  });

  // POST /api/auth/signup
  if (path === '/api/auth/signup' && request.method === 'POST') {
    const body = await parseJsonBody(request);
    if (!body.ok) {
      return jsonResponse({ code: 'INVALID_JSON', error: 'Invalid JSON body.' }, 400);
    }
    const res = await accounts.signup(body.data);
    if (!res.ok) {
      return jsonResponse({ code: res.code, error: res.error }, res.status);
    }
    return jsonResponse(
      { user: res.data.user },
      201,
      { 'Set-Cookie': buildSessionCookie(res.data.sessionToken, request) },
    );
  }

  // POST /api/auth/login
  if (path === '/api/auth/login' && request.method === 'POST') {
    const body = await parseJsonBody(request);
    if (!body.ok) {
      return jsonResponse({ code: 'INVALID_JSON', error: 'Invalid JSON body.' }, 400);
    }
    const res = await accounts.login(body.data, getClientIp(request));
    if (!res.ok) {
      const headers: Record<string, string> = {};
      if (res.retryAfterSeconds !== undefined) {
        headers['Retry-After'] = String(res.retryAfterSeconds);
      }
      return jsonResponse(
        {
          code: res.code,
          error: res.error,
          ...(res.retryAfterSeconds !== undefined
            ? { retryAfterSeconds: res.retryAfterSeconds }
            : {}),
        },
        res.status,
        headers,
      );
    }
    return jsonResponse(
      { user: res.data.user },
      200,
      { 'Set-Cookie': buildSessionCookie(res.data.sessionToken, request) },
    );
  }

  // POST /api/auth/logout
  if (path === '/api/auth/logout' && request.method === 'POST') {
    const token = getSessionTokenFromRequest(request);
    await accounts.logout(token);
    return jsonResponse(
      { ok: true },
      200,
      { 'Set-Cookie': buildClearSessionCookie(request) },
    );
  }

  // GET /api/auth/me
  if (path === '/api/auth/me' && request.method === 'GET') {
    const token = getSessionTokenFromRequest(request);
    const user = await accounts.getSessionUser(token);
    return jsonResponse({ user });
  }

  // PATCH /api/profile
  if (path === '/api/profile' && request.method === 'PATCH') {
    const token = getSessionTokenFromRequest(request);
    const user = await accounts.getSessionUser(token);
    if (!user) {
      return jsonResponse(
        { code: 'UNAUTHORIZED', error: 'Sign in to update your profile.' },
        401,
      );
    }
    const body = await parseJsonBody(request);
    if (!body.ok) {
      return jsonResponse({ code: 'INVALID_JSON', error: 'Invalid JSON body.' }, 400);
    }
    const res = await accounts.updateProfile(user.id, body.data);
    if (!res.ok) {
      return jsonResponse({ code: res.code, error: res.error }, res.status);
    }
    return jsonResponse({ user: res.data });
  }

  // GET /api/profiles/:id (public to all logged-in players; never exposes login username/password/sessions)
  const profileMatch = /^\/api\/profiles\/([^/]+)$/.exec(path);
  if (profileMatch && request.method === 'GET') {
    const token = getSessionTokenFromRequest(request);
    const viewer = await accounts.getSessionUser(token);
    if (!viewer) {
      return jsonResponse(
        { code: 'UNAUTHORIZED', error: 'Sign in to view player profiles.' },
        401,
      );
    }
    const profileId = decodeURIComponent(profileMatch[1]!);
    const profile = await accounts.getPublicProfile(profileId);
    if (!profile) {
      return jsonResponse({ code: 'NOT_FOUND', error: 'Profile not found.' }, 404);
    }
    return jsonResponse({ profile });
  }

  // GET /api/leaderboard?sort=wins|winRate
  if (path === '/api/leaderboard' && request.method === 'GET') {
    const rawSort = url.searchParams.get('sort');
    const sort: LeaderboardSort = rawSort === 'winRate' ? 'winRate' : 'wins';
    const leaderboard = await accounts.getLeaderboard(sort);
    return jsonResponse(leaderboard);
  }

  // POST /api/admin/reset-password (admin-only, configured via ADMIN_USERNAME secret)
  if (path === '/api/admin/reset-password' && request.method === 'POST') {
    const token = getSessionTokenFromRequest(request);
    const caller = await accounts.getSessionUser(token);
    if (!caller) {
      return jsonResponse({ code: 'UNAUTHORIZED', error: 'Authentication required.' }, 401);
    }
    const body = await parseJsonBody(request);
    if (!body.ok) {
      return jsonResponse({ code: 'INVALID_JSON', error: 'Invalid JSON body.' }, 400);
    }
    const res = await accounts.adminResetPassword(caller, body.data);
    if (!res.ok) {
      return jsonResponse({ code: res.code, error: res.error }, res.status);
    }
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ code: 'NOT_FOUND', error: 'Not found.' }, 404);
}

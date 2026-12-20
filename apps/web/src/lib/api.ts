import type {
  AuthUser,
  LeaderboardResponse,
  LeaderboardSort,
  PublicProfile,
} from '@notn/shared';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errObj = (data && typeof data === 'object' ? data : {}) as {
      code?: string;
      error?: string;
      retryAfterSeconds?: number;
    };
    throw new ApiError(
      res.status,
      errObj.code ?? 'REQUEST_FAILED',
      errObj.error ?? `Request failed (${res.status})`,
      errObj.retryAfterSeconds,
    );
  }

  return data as T;
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  try {
    const data = await requestJson<{ user: AuthUser | null }>('/api/auth/me');
    return data.user;
  } catch {
    return null;
  }
}

export async function signupAccount(
  username: string,
  password: string,
): Promise<AuthUser> {
  const data = await requestJson<{ user: AuthUser }>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  return data.user;
}

export async function loginAccount(
  username: string,
  password: string,
): Promise<AuthUser> {
  const data = await requestJson<{ user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  await requestJson<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
  });
}

export async function updateMyProfile(patch: {
  displayName?: string;
  avatarStandee?: number;
}): Promise<AuthUser> {
  const data = await requestJson<{ user: AuthUser }>('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return data.user;
}

export async function fetchPublicProfile(profileId: string): Promise<PublicProfile> {
  const data = await requestJson<{ profile: PublicProfile }>(
    `/api/profiles/${encodeURIComponent(profileId)}`,
  );
  return data.profile;
}

export async function fetchLeaderboard(
  sort: LeaderboardSort,
): Promise<LeaderboardResponse> {
  return requestJson<LeaderboardResponse>(
    `/api/leaderboard?sort=${encodeURIComponent(sort)}`,
  );
}

export async function adminResetPassword(
  username: string,
  newPassword: string,
): Promise<void> {
  await requestJson<{ ok: boolean }>('/api/admin/reset-password', {
    method: 'POST',
    body: JSON.stringify({ username, newPassword }),
  });
}

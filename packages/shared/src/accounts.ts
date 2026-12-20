import { z } from 'zod';
import type { NinjaCardKind } from './types.js';

export const MIN_USERNAME_LENGTH = 3;
export const MAX_USERNAME_LENGTH = 24;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const MIN_STANDEE_ID = 1;
export const MAX_STANDEE_ID = 11;
export const LEADERBOARD_WIN_RATE_MIN_GAMES = 5;

export const UsernameSchema = z
  .string()
  .trim()
  .min(MIN_USERNAME_LENGTH, `Username must be at least ${MIN_USERNAME_LENGTH} characters.`)
  .max(MAX_USERNAME_LENGTH, `Username must be at most ${MAX_USERNAME_LENGTH} characters.`)
  .regex(
    /^[a-zA-Z0-9_-]+$/,
    'Username may only contain letters, numbers, underscores, and hyphens.',
  );

export const PasswordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
  .max(MAX_PASSWORD_LENGTH, `Password must be at most ${MAX_PASSWORD_LENGTH} characters.`);

export const DisplayNameSchema = z
  .string()
  .trim()
  .min(1, 'Display name cannot be empty.')
  .max(32, 'Display name must be at most 32 characters.');

export const AvatarStandeeSchema = z
  .number()
  .int()
  .min(MIN_STANDEE_ID)
  .max(MAX_STANDEE_ID);

export const SignupRequestSchema = z.object({
  username: UsernameSchema,
  password: PasswordSchema,
  /** Optional public display name; if omitted, server assigns a neutral default so login username is never exposed */
  displayName: DisplayNameSchema.optional(),
});

export const LoginRequestSchema = z.object({
  username: z.string().trim().min(1, 'Username is required.').max(MAX_USERNAME_LENGTH),
  password: z.string().min(1, 'Password is required.').max(MAX_PASSWORD_LENGTH),
});

export const UpdateProfileRequestSchema = z
  .object({
    displayName: DisplayNameSchema.optional(),
    avatarStandee: AvatarStandeeSchema.optional(),
  })
  .refine(
    (data) => data.displayName !== undefined || data.avatarStandee !== undefined,
    { message: 'Provide at least displayName or avatarStandee to update.' },
  );

export const AdminResetPasswordRequestSchema = z.object({
  username: z.string().trim().min(1, 'Target username is required.').max(MAX_USERNAME_LENGTH),
  newPassword: PasswordSchema,
});

export type SignupRequest = z.infer<typeof SignupRequestSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;
export type AdminResetPasswordRequest = z.infer<typeof AdminResetPasswordRequestSchema>;

export interface CardPlayStat {
  kind: NinjaCardKind;
  count: number;
}

export interface PlayerStats {
  gamesPlayed: number;
  wins: number;
  /** Percentage 0..100 rounded to 1 decimal place */
  winRate: number;
  roundsPlayed: number;
  roundsSurvived: number;
  kills: number;
  lotusRounds: number;
  lotusWins: number;
  craneRounds: number;
  craneWins: number;
  roninRounds: number;
  roninWins: number;
  mostPlayedCards: CardPlayStat[];
}

export interface AuthUser {
  id: string;
  displayName: string;
  avatarStandee: number;
  isAdmin: boolean;
}

export interface PublicProfile {
  id: string;
  displayName: string;
  avatarStandee: number;
  createdAt: number;
  stats: PlayerStats;
}

export interface LeaderboardEntry {
  profileId: string;
  displayName: string;
  avatarStandee: number;
  gamesPlayed: number;
  wins: number;
  /** Percentage 0..100 rounded to 1 decimal place */
  winRate: number;
}

export type LeaderboardSort = 'wins' | 'winRate';

export interface LeaderboardResponse {
  sort: LeaderboardSort;
  minGamesForWinRate: number;
  entries: LeaderboardEntry[];
}

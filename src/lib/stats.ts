import { z } from "zod";
import { avatarSchema, usernameSchema } from "./identity";

const count = z.number().int().nonnegative();

/** Nine aggregate stats derived from private.results. */
export const playerStatsSchema = z.strictObject({
  games: count,
  wins: count,
  /** Fraction in [0, 1]. Zero before the first completed match. */
  winRate: z.number().min(0).max(1),
  rounds: count,
  survived: count,
  eliminations: count,
  meanPoints: z.number().nonnegative(),
  currentWinStreak: count,
  bestWinStreak: count,
});

export const standingSummarySchema = z.strictObject({
  userId: z.uuid(),
  username: usernameSchema,
  avatarId: avatarSchema,
  points: count,
  place: z.number().int().min(1).max(11).nullable(),
  won: z.boolean(),
  forfeited: z.boolean(),
});

export const historyMatchSchema = z.strictObject({
  matchId: z.uuid(),
  finishedAt: z.string().datetime(),
  self: z.strictObject({
    points: count,
    place: z.number().int().min(1).max(11).nullable(),
    won: z.boolean(),
    forfeited: z.boolean(),
    rounds: count,
    survived: count,
    eliminations: count,
  }),
  standings: z.array(standingSummarySchema),
});

export const leaderboardEntrySchema = z.strictObject({
  userId: z.uuid(),
  username: usernameSchema,
  avatarId: avatarSchema,
  stats: playerStatsSchema,
});

export const meResponseSchema = z.strictObject({
  id: z.uuid(),
  username: usernameSchema,
  avatarId: avatarSchema,
  stats: playerStatsSchema,
});

export type PlayerStats = z.infer<typeof playerStatsSchema>;
export type HistoryMatch = z.infer<typeof historyMatchSchema>;
export type LeaderboardEntry = z.infer<typeof leaderboardEntrySchema>;
export type MeResponse = z.infer<typeof meResponseSchema>;

type StatSource = {
  won: boolean;
  forfeited: boolean;
  points: number;
  rounds: number;
  survived: number;
  eliminations: number;
};

function emptyStats(): PlayerStats {
  return playerStatsSchema.parse({
    games: 0,
    wins: 0,
    winRate: 0,
    rounds: 0,
    survived: 0,
    eliminations: 0,
    meanPoints: 0,
    currentWinStreak: 0,
    bestWinStreak: 0,
  });
}

/** Derive the nine profile stats from completed result rows for one player. */
export function deriveStats(rows: ReadonlyArray<StatSource>): PlayerStats {
  if (!rows.length) return emptyStats();

  let wins = 0;
  let rounds = 0;
  let survived = 0;
  let eliminations = 0;
  let points = 0;
  let current = 0;
  let best = 0;

  for (const row of rows) {
    wins += row.won ? 1 : 0;
    rounds += row.rounds;
    survived += row.survived;
    eliminations += row.eliminations;
    points += row.points;
    if (row.won && !row.forfeited) {
      current += 1;
      if (current > best) best = current;
    } else {
      current = 0;
    }
  }

  const games = rows.length;
  return playerStatsSchema.parse({
    games,
    wins,
    winRate: games === 0 ? 0 : wins / games,
    rounds,
    survived,
    eliminations,
    meanPoints: points / games,
    currentWinStreak: current,
    bestWinStreak: best,
  });
}

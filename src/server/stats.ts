import "server-only";
import { z } from "zod";
import {
  deriveStats,
  historyMatchSchema,
  leaderboardEntrySchema,
  type HistoryMatch,
  type LeaderboardEntry,
  type PlayerStats,
} from "@/lib/stats";
import { database } from "@/server/db";

type ResultRow = {
  matchId: string;
  finishedAt: Date;
  points: number;
  place: number | null;
  won: boolean;
  forfeited: boolean;
  rounds: number;
  survived: number;
  eliminations: number;
};

export async function statsFor(userId: string): Promise<PlayerStats> {
  const sql = database();
  const rows = await sql<ResultRow[]>`
    select match_id as "matchId", finished_at as "finishedAt", points, place, won, forfeited,
           rounds, survived, eliminations
    from private.results
    where user_id = ${userId}
    order by finished_at asc, match_id asc
  `;
  return deriveStats(rows);
}

export async function historyFor(userId: string, limit = 10): Promise<HistoryMatch[]> {
  const sql = database();
  const selfRows = await sql<ResultRow[]>`
    select match_id as "matchId", finished_at as "finishedAt", points, place, won, forfeited,
           rounds, survived, eliminations
    from private.results
    where user_id = ${userId}
    order by finished_at desc, match_id desc
    limit ${limit}
  `;
  if (!selfRows.length) return [];

  const matchIds = selfRows.map((row) => row.matchId);
  type StandingRow = {
    matchId: string;
    userId: string;
    username: string;
    avatarId: number;
    points: number;
    place: number | null;
    won: boolean;
    forfeited: boolean;
  };
  const standings = await sql<StandingRow[]>`
    select r.match_id as "matchId", r.user_id as "userId", p.username, p.avatar_id as "avatarId",
           r.points, r.place, r.won, r.forfeited
    from private.results r
    join private.profiles p on p.user_id = r.user_id
    where r.match_id = any(${matchIds}::uuid[])
    order by r.match_id, r.place nulls last, p.username
  `;

  const byMatch = new Map<string, StandingRow[]>();
  for (const row of standings) {
    const list = byMatch.get(row.matchId) ?? [];
    list.push(row);
    byMatch.set(row.matchId, list);
  }

  return selfRows.map((row) => historyMatchSchema.parse({
    matchId: row.matchId,
    finishedAt: new Date(row.finishedAt).toISOString(),
    self: {
      points: row.points,
      place: row.place,
      won: row.won,
      forfeited: row.forfeited,
      rounds: row.rounds,
      survived: row.survived,
      eliminations: row.eliminations,
    },
    standings: (byMatch.get(row.matchId) ?? []).map((entry) => ({
      userId: entry.userId,
      username: entry.username,
      avatarId: entry.avatarId,
      points: entry.points,
      place: entry.place,
      won: entry.won,
      forfeited: entry.forfeited,
    })),
  }));
}

export async function leaderboard(limit = 50): Promise<LeaderboardEntry[]> {
  const sql = database();
  const rows = await sql<{
    userId: string;
    username: string;
    avatarId: number;
    matchId: string;
    finishedAt: Date;
    points: number;
    place: number | null;
    won: boolean;
    forfeited: boolean;
    rounds: number;
    survived: number;
    eliminations: number;
  }[]>`
    select p.user_id as "userId", p.username, p.avatar_id as "avatarId",
           r.match_id as "matchId", r.finished_at as "finishedAt", r.points, r.place, r.won, r.forfeited,
           r.rounds, r.survived, r.eliminations
    from private.profiles p
    join private.results r on r.user_id = p.user_id
    order by p.user_id, r.finished_at asc, r.match_id asc
  `;

  const byUser = new Map<string, {
    username: string;
    avatarId: number;
    rows: ResultRow[];
  }>();

  for (const row of rows) {
    const entry = byUser.get(row.userId) ?? {
      username: row.username,
      avatarId: row.avatarId,
      rows: [],
    };
    entry.rows.push({
      matchId: row.matchId,
      finishedAt: row.finishedAt,
      points: row.points,
      place: row.place,
      won: row.won,
      forfeited: row.forfeited,
      rounds: row.rounds,
      survived: row.survived,
      eliminations: row.eliminations,
    });
    byUser.set(row.userId, entry);
  }

  const ranked = [...byUser.entries()].map(([userId, entry]) => {
    const stats = deriveStats(entry.rows);
    return leaderboardEntrySchema.parse({
      userId,
      username: entry.username,
      avatarId: entry.avatarId,
      stats,
    });
  });

  ranked.sort((a, b) => (
    b.stats.wins - a.stats.wins
    || b.stats.winRate - a.stats.winRate
    || b.stats.games - a.stats.games
    || a.username.localeCompare(b.username)
  ));

  return ranked.slice(0, z.number().int().positive().parse(limit));
}

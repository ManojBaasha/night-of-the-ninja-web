import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { historyFor, leaderboard, statsFor } from "@/server/stats";
import { actors, sql } from "./support";

vi.mock("server-only", () => ({}));

afterAll(() => sql.end());

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function inviteCode() {
  return Array.from(randomBytes(6), (byte) => alphabet[byte % alphabet.length]).join("");
}

type SeedRow = {
  userId: string;
  points: number;
  place: number | null;
  won: boolean;
  forfeited: boolean;
  rounds: number;
  survived: number;
  eliminations: number;
  finishedAt: Date;
};

async function seedCompletedMatch(rows: SeedRow[]) {
  const matchId = randomUUID();
  const roomId = randomUUID();
  const host = rows[0].userId;
  const endedAt = rows[0].finishedAt;
  await sql`
    insert into private.rooms (id, code, host_id, status, revision, roster_epoch, match_id, topic)
    values (${roomId}, ${inviteCode()}, ${host}, 'results', 1, 1, null, ${randomUUID()})
  `;
  await sql`
    insert into private.matches (id, room_id, status, rules_version, step_id, state, entropy_key, ended_at)
    values (${matchId}, ${roomId}, 'completed', 'stats-test', ${randomUUID()}, null, null, ${endedAt})
  `;
  await sql`update private.rooms set match_id = ${matchId} where id = ${roomId}`;

  for (const [index, row] of rows.entries()) {
    await sql`
      insert into private.seats (match_id, user_id, seat_no, retired)
      values (${matchId}, ${row.userId}, ${index + 1}, false)
    `;
    await sql`
      insert into private.results (
        match_id, user_id, points, place, won, forfeited, rounds, survived, eliminations, finished_at
      ) values (
        ${matchId}, ${row.userId}, ${row.points}, ${row.place}, ${row.won}, ${row.forfeited},
        ${row.rounds}, ${row.survived}, ${row.eliminations}, ${row.finishedAt}
      )
    `;
  }
  return matchId;
}

describe("Gate 6 stats, history and leaderboard", () => {
  it("derives win/loss/win/win, limits history to ten and orders the leaderboard", async () => {
    const [alpha, bravo, charlie] = await actors(3);
    const base = Date.UTC(2026, 11, 1, 12, 0, 0);

    await seedCompletedMatch([
      {
        userId: alpha, points: 11, place: 1, won: true, forfeited: false,
        rounds: 3, survived: 2, eliminations: 1, finishedAt: new Date(base),
      },
      {
        userId: bravo, points: 4, place: 2, won: false, forfeited: false,
        rounds: 3, survived: 1, eliminations: 0, finishedAt: new Date(base),
      },
    ]);
    await seedCompletedMatch([
      {
        userId: alpha, points: 4, place: 2, won: false, forfeited: false,
        rounds: 2, survived: 1, eliminations: 0, finishedAt: new Date(base + 60_000),
      },
      {
        userId: bravo, points: 11, place: 1, won: true, forfeited: false,
        rounds: 2, survived: 2, eliminations: 1, finishedAt: new Date(base + 60_000),
      },
    ]);
    await seedCompletedMatch([
      {
        userId: alpha, points: 12, place: 1, won: true, forfeited: false,
        rounds: 4, survived: 4, eliminations: 2, finishedAt: new Date(base + 120_000),
      },
      {
        userId: charlie, points: 12, place: 1, won: true, forfeited: false,
        rounds: 4, survived: 3, eliminations: 1, finishedAt: new Date(base + 120_000),
      },
    ]);
    await seedCompletedMatch([
      {
        userId: alpha, points: 10, place: 1, won: true, forfeited: false,
        rounds: 3, survived: 3, eliminations: 1, finishedAt: new Date(base + 180_000),
      },
      {
        userId: bravo, points: 6, place: 2, won: false, forfeited: false,
        rounds: 3, survived: 2, eliminations: 0, finishedAt: new Date(base + 180_000),
      },
    ]);

    expect(await statsFor(alpha)).toMatchObject({
      games: 4, wins: 3, winRate: 0.75, currentWinStreak: 2, bestWinStreak: 2,
    });

    for (let i = 0; i < 8; i += 1) {
      await seedCompletedMatch([
        {
          userId: alpha, points: 10, place: 1, won: true, forfeited: false,
          rounds: 1, survived: 1, eliminations: 0, finishedAt: new Date(base + 240_000 + i * 60_000),
        },
        {
          userId: bravo, points: 2, place: 2, won: false, forfeited: false,
          rounds: 1, survived: 0, eliminations: 0, finishedAt: new Date(base + 240_000 + i * 60_000),
        },
      ]);
    }

    const history = await historyFor(alpha);
    expect(history).toHaveLength(10);
    expect(history.every((match, index) => {
      if (index === 0) return true;
      return new Date(match.finishedAt).getTime() <= new Date(history[index - 1].finishedAt).getTime();
    })).toBe(true);
    expect(history[0].standings.some((row) => row.userId === alpha && row.won)).toBe(true);

    const board = await leaderboard(50);
    const ranked = board.filter((entry) => [alpha, bravo, charlie].includes(entry.userId));
    expect(ranked.map((entry) => entry.userId)).toEqual(
      ranked.slice().sort((a, b) => (
        b.stats.wins - a.stats.wins
        || b.stats.winRate - a.stats.winRate
        || b.stats.games - a.stats.games
        || a.username.localeCompare(b.username)
      )).map((entry) => entry.userId),
    );
    expect(ranked[0].userId).toBe(alpha);
  });
});

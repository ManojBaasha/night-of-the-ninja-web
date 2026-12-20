import { describe, expect, it } from "vitest";
import { deriveStats } from "@/lib/stats";

describe("deriveStats", () => {
  it("returns zeros before the first match", () => {
    expect(deriveStats([])).toEqual({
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
  });

  it("counts win/loss/win/win as 4 games, 3 wins, 75%, current 2, best 2", () => {
    const stats = deriveStats([
      { won: true, forfeited: false, points: 11, rounds: 3, survived: 2, eliminations: 1 },
      { won: false, forfeited: false, points: 4, rounds: 2, survived: 1, eliminations: 0 },
      { won: true, forfeited: false, points: 12, rounds: 4, survived: 4, eliminations: 2 },
      { won: true, forfeited: false, points: 10, rounds: 3, survived: 3, eliminations: 1 },
    ]);
    expect(stats.games).toBe(4);
    expect(stats.wins).toBe(3);
    expect(stats.winRate).toBe(0.75);
    expect(stats.rounds).toBe(12);
    expect(stats.survived).toBe(10);
    expect(stats.eliminations).toBe(4);
    expect(stats.meanPoints).toBe(9.25);
    expect(stats.currentWinStreak).toBe(2);
    expect(stats.bestWinStreak).toBe(2);
  });

  it("breaks the streak on a forfeit even if won is true", () => {
    const stats = deriveStats([
      { won: true, forfeited: false, points: 11, rounds: 2, survived: 2, eliminations: 0 },
      { won: true, forfeited: true, points: 3, rounds: 1, survived: 0, eliminations: 0 },
      { won: true, forfeited: false, points: 10, rounds: 2, survived: 2, eliminations: 1 },
    ]);
    expect(stats.wins).toBe(3);
    expect(stats.currentWinStreak).toBe(1);
    expect(stats.bestWinStreak).toBe(1);
  });

  it("counts joint winners as wins", () => {
    const stats = deriveStats([
      { won: true, forfeited: false, points: 11, rounds: 3, survived: 3, eliminations: 0 },
      { won: true, forfeited: false, points: 11, rounds: 3, survived: 2, eliminations: 1 },
    ]);
    expect(stats.wins).toBe(2);
    expect(stats.winRate).toBe(1);
    expect(stats.bestWinStreak).toBe(2);
  });
});

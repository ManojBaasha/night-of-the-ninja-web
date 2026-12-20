import { describe, expect, it } from 'vitest';
import {
  applyActionOrThrow,
  playerHonorTotal,
  type GameState,
} from '../index.js';
import { createStartedGame, pickRandomBotActionFromViews } from './test-helpers.js';

function assertActiveInvariants(state: GameState): void {
  // Conservation of Honor tokens (35 primary + 5 initial spare + 5-token reserve batches as needed)
  const heldTokens = state.players.reduce((sum, p) => sum + p.tokens.length, 0);
  const totalTokens = state.tokenBag.length + state.reserveTokenBag.length + heldTokens;
  expect(totalTokens).toBeGreaterThanOrEqual(40);
  expect((totalTokens - 40) % 5).toBe(0);

  // Conservation of 33 Ninja cards during active round
  const round = state.round;
  if (round && state.phase !== 'LOBBY') {
    const inHands = state.players.reduce((s, p) => s + p.hand.length, 0);
    const inDraftPacks = Object.values(round.draftPacks).reduce((s, pk) => s + pk.length, 0);
    const inPlayed = round.playedCards.length;
    const inDiscard = round.discard.length;
    const inSetAside = round.setAside.length;
    const inOffered =
      round.pendingAction?.kind === 'GRAVE_DIGGER_PICK'
        ? round.pendingAction.offeredCards.length
        : 0;

    expect(inHands + inDraftPacks + inPlayed + inDiscard + inSetAside + inOffered).toBe(33);
  }
}

function assertTerminalScrubAndStandings(state: GameState): void {
  // Terminal scrub invariants
  expect(state.rngSeed).toBe(0);
  expect(state.round).toBeNull();
  expect(state.tokenBag).toHaveLength(0);
  expect(state.reserveTokenBag).toHaveLength(0);
  expect(state.log.every((e) => e.visibility === 'PUBLIC')).toBe(true);
  for (const p of state.players) {
    expect(p.hand).toHaveLength(0);
    expect(p.knowledge).toHaveLength(0);
    expect(p.seenHouseCard).toBeNull();
  }

  // Standings invariants: competition ranking (1, 1, 3) descending by score
  expect(state.finalStandings).not.toBeNull();
  const standings = state.finalStandings!;
  expect(standings).toHaveLength(state.players.length);
  for (let i = 0; i < standings.length; i++) {
    const cur = standings[i]!;
    if (i === 0) {
      expect(cur.place).toBe(1);
    } else {
      const prev = standings[i - 1]!;
      expect(cur.score).toBeLessThanOrEqual(prev.score);
      expect(cur.place).toBe(cur.score === prev.score ? prev.place : i + 1);
    }
  }
  const firstPlaceIds = standings.filter((s) => s.place === 1).map((s) => s.playerId);
  expect(new Set(firstPlaceIds)).toEqual(new Set(state.winnerIds));
}

describe('Random-Bot Game Simulator (1,000 Games)', () => {
  it('completes 1,000 full games across 4 to 11 players with zero deadlocks and intact invariants', () => {
    const TOTAL_GAMES = 1_000;
    const countsByPlayerCount = new Map<number, number>();
    let totalRounds = 0;

    for (let g = 0; g < TOTAL_GAMES; g++) {
      const playerCount = 4 + (g % 8); // 125 games per player count (4..11)
      let state = createStartedGame(playerCount, 700_000 + g);
      let botSeed = 900_000 + g * 31;
      let steps = 0;

        let lastRoundNumber = state.round?.number ?? 0;
        while (state.phase !== 'GAME_OVER') {
          if (steps >= 2_000) {
            throw new Error(
              `Deadlock detected in game #${g} (${playerCount}p) at phase=${state.phase} step=${state.round?.nightStep}`,
            );
          }

          const { action, nextSeed } = pickRandomBotActionFromViews(state, botSeed, 0.05);
          botSeed = nextSeed;
          state = applyActionOrThrow(state, action, 1_000 + steps * 50);
          steps++;

          if (state.round) lastRoundNumber = state.round.number;

          if (state.phase !== 'GAME_OVER' && steps % 25 === 0) {
            assertActiveInvariants(state);
          }
        }

        assertTerminalScrubAndStandings(state);
        expect(state.winnerIds.length).toBeGreaterThanOrEqual(1);

        const maxScore = Math.max(...state.players.map(playerHonorTotal));
        expect(maxScore).toBeGreaterThanOrEqual(state.settings.winningHonorScore);
        for (const wid of state.winnerIds) {
          const winner = state.players.find((p) => p.id === wid)!;
          expect(playerHonorTotal(winner)).toBe(maxScore);
        }

        totalRounds += lastRoundNumber;
      countsByPlayerCount.set(playerCount, (countsByPlayerCount.get(playerCount) ?? 0) + 1);
    }

    for (let n = 4; n <= 11; n++) {
      expect(countsByPlayerCount.get(n)).toBe(125);
    }
    expect(totalRounds).toBeGreaterThan(TOTAL_GAMES * 2);
  });

  it('is 100% deterministic: replaying the same seed produces byte-for-byte identical final state', () => {
    const runOnce = () => {
      let state = createStartedGame(7, 2026);
      let botSeed = 9999;
      let steps = 0;
      while (state.phase !== 'GAME_OVER') {
        const { action, nextSeed } = pickRandomBotActionFromViews(state, botSeed, 0.05);
        botSeed = nextSeed;
        state = applyActionOrThrow(state, action, 5_000 + steps * 100);
        steps++;
      }
      return state;
    };

    const runA = runOnce();
    const runB = runOnce();
    expect(runA).toEqual(runB);
  });

  it('11-player simulator at max winningHonorScore (30): replenishes reserve batches [2,2,3,3,4] and never runs dry', () => {
    let sawReserveReplenish = false;

    for (let g = 0; g < 10; g++) {
      let state = createStartedGame(11, 420_000 + g, { winningHonorScore: 30 });
      let botSeed = 880_000 + g * 13;
      let steps = 0;

      while (state.phase !== 'GAME_OVER') {
        if (steps >= 10_000) {
          throw new Error(`Deadlock in 11p 30-Honor game #${g} at phase=${state.phase}`);
        }
        const { action, nextSeed } = pickRandomBotActionFromViews(state, botSeed, 0.05);
        botSeed = nextSeed;
        state = applyActionOrThrow(state, action, 1_000 + steps * 50);
        steps++;

        if (state.phase !== 'GAME_OVER' && steps % 50 === 0) {
          assertActiveInvariants(state);
          const held = state.players.reduce((s, p) => s + p.tokens.length, 0);
          if (held > 40) sawReserveReplenish = true;
        }
      }

      assertTerminalScrubAndStandings(state);
      const maxScore = Math.max(...state.players.map(playerHonorTotal));
      expect(maxScore).toBeGreaterThanOrEqual(30);
      const totalHeld = state.players.reduce((s, p) => s + p.tokens.length, 0);
      if (totalHeld > 40) sawReserveReplenish = true;
    }

    expect(sawReserveReplenish).toBe(true);
  });
});

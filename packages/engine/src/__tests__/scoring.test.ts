import { describe, expect, it } from 'vitest';
import { applyActionOrThrow, compareSurvivingHouseRanks, projectStateForPlayer } from '../index.js';
import { createScriptedNightState } from './test-helpers.js';

const L1 = { id: 'lotus-1', house: 'LOTUS' as const, rank: 1 };
const L2 = { id: 'lotus-2', house: 'LOTUS' as const, rank: 2 };
const L3 = { id: 'lotus-3', house: 'LOTUS' as const, rank: 3 };
const C1 = { id: 'crane-1', house: 'CRANE' as const, rank: 1 };
const C2 = { id: 'crane-2', house: 'CRANE' as const, rank: 2 };
const C3 = { id: 'crane-3', house: 'CRANE' as const, rank: 3 };
const RONIN = { id: 'ronin', house: 'RONIN' as const, rank: null };

describe('House Reveal, Tiebreaks, Ronin, and End-of-Round Win Check', () => {
  it('compares surviving House ranks correctly (Rulebook Page 4 examples)', () => {
    expect(compareSurvivingHouseRanks([1], [2, 3, 4])).toBe('LOTUS');
    expect(compareSurvivingHouseRanks([2, 4], [2, 3])).toBe('CRANE');
    expect(compareSurvivingHouseRanks([2, 4], [2])).toBe('LOTUS');
    expect(compareSurvivingHouseRanks([2], [2])).toBeNull();
    expect(compareSurvivingHouseRanks([], [])).toBeNull();
  });

  it('awards all winning House members (dead or alive) plus surviving Ronin, flipping ONLY surviving Houses at Reveal', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_SHINOBI',
      players: [
        { id: 'p1', house: L1, hand: [], alive: true },
        { id: 'p2', house: L2, hand: [], alive: false },
        { id: 'p3', house: C1, hand: [], alive: false },
        { id: 'p4', house: C2, hand: [], alive: true },
        { id: 'p5', house: RONIN, hand: [], alive: true },
      ],
    });

    for (const pid of ['p1', 'p4', 'p5']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // PHASE_END -> HOUSE_REVEAL
    expect(state.lastRoundSummary!.winningHouse).toBe('LOTUS');
    expect(state.lastRoundSummary!.awardedPlayerIds).toEqual(['p1', 'p2', 'p5']);

    // Only surviving Houses (p1, p4, p5) are revealed; dead p2 & p3 remain hidden!
    expect(Object.keys(state.lastRoundSummary!.revealedHouses).sort()).toEqual(['p1', 'p4', 'p5']);
    const p4View = projectStateForPlayer(state, 'p4');
    expect(p4View.players.find((p) => p.id === 'p1')!.revealedHouse).toEqual(L1);
    expect(p4View.players.find((p) => p.id === 'p2')!.revealedHouse).toBeNull();
    expect(p4View.players.find((p) => p.id === 'p3')!.revealedHouse).toBeNull();
    expect(p4View.players.find((p) => p.id === 'p5')!.revealedHouse).toEqual(RONIN);

    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // HOUSE_REVEAL -> SCORING
    expect(state.players.find((p) => p.id === 'p1')!.tokens).toHaveLength(1);
    expect(state.players.find((p) => p.id === 'p2')!.tokens).toHaveLength(1);
    expect(state.players.find((p) => p.id === 'p3')!.tokens).toHaveLength(0);
    expect(state.players.find((p) => p.id === 'p4')!.tokens).toHaveLength(0);
    expect(state.players.find((p) => p.id === 'p5')!.tokens).toHaveLength(1);
  });

  it('on a full tie, awards exactly 1 Honor token to each surviving player (including Ronin, no double-dip)', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_SHINOBI',
      players: [
        { id: 'p1', house: L1, hand: [], alive: false },
        { id: 'p2', house: L2, hand: [], alive: true },
        { id: 'p3', house: C1, hand: [], alive: false },
        { id: 'p4', house: C2, hand: [], alive: true },
        { id: 'p5', house: RONIN, hand: [], alive: true },
      ],
    });

    for (const pid of ['p2', 'p4', 'p5']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> HOUSE_REVEAL
    expect(state.lastRoundSummary!.winningHouse).toBeNull();
    expect(state.lastRoundSummary!.isTotalTie).toBe(true);
    expect(state.lastRoundSummary!.awardedPlayerIds).toEqual(['p2', 'p4', 'p5']);

    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> SCORING
    expect(state.players.find((p) => p.id === 'p5')!.tokens).toHaveLength(1);
  });

  it('picks the highest total when multiple players reach 10+ Honor, and shares victory on exact ties', () => {
    // Highest score wins (12 beats 10)
    let state = createScriptedNightState({
      phase: 'NIGHT_SHINOBI',
      players: [
        { id: 'p1', house: L1, hand: [], tokenValues: [4, 4] }, // + token from bag
        { id: 'p2', house: L2, hand: [], tokenValues: [4, 4, 2] }, // 10 + token
        { id: 'p3', house: C1, hand: [], alive: false },
        { id: 'p4', house: C2, hand: [], alive: true },
      ],
    });
    // Force round number 4 so we also verify GAME_OVER preserves the final round number (not R0!)
    state.round!.number = 4;
    // Force top two tokens to be 2 and 2 so p1 gets 10 and p2 gets 12
    state.tokenBag = [
      { id: 'forced-1', value: 2 },
      { id: 'forced-2', value: 2 },
    ];
    for (const pid of ['p1', 'p2', 'p4']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> HOUSE_REVEAL
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> SCORING
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> GAME_OVER
    expect(state.phase).toBe('GAME_OVER');
    expect(state.winnerIds).toEqual(['p2']);
    expect(projectStateForPlayer(state, 'p1').roundNumber).toBe(4);
    expect(projectStateForPlayer(state, null).roundNumber).toBe(4);

    // Exact tie shares victory (both reach 11)
    let tieState = createScriptedNightState({
      phase: 'NIGHT_SHINOBI',
      players: [
        { id: 'p1', house: L1, hand: [], tokenValues: [4, 4] },
        { id: 'p2', house: L2, hand: [], tokenValues: [4, 4] },
        { id: 'p3', house: L3, hand: [], tokenValues: [2] },
        { id: 'p4', house: C1, hand: [], alive: false },
        { id: 'p5', house: C2, hand: [], alive: true },
        { id: 'p6', house: C3, hand: [], alive: true },
      ],
    });
    tieState.tokenBag = [
      { id: 'f1', value: 3 },
      { id: 'f2', value: 3 },
      { id: 'f3', value: 2 },
    ];
    for (const pid of ['p1', 'p2', 'p3', 'p5', 'p6']) {
      tieState = applyActionOrThrow(tieState, {
        type: 'DECLARE_PHASE_CARDS',
        playerId: pid,
        cardIds: [],
      });
    }
    tieState = applyActionOrThrow(tieState, { type: 'ADVANCE_TIMEOUT' });
    tieState = applyActionOrThrow(tieState, { type: 'ADVANCE_TIMEOUT' });
    tieState = applyActionOrThrow(tieState, { type: 'ADVANCE_TIMEOUT' });
    expect(tieState.phase).toBe('GAME_OVER');
    expect(tieState.winnerIds).toEqual(['p1', 'p2']);

    // Verify shared competition ranking (1, 1, 3, 4, 4, 4) and GAME_OVER terminal scrub
    expect(tieState.finalStandings).toEqual([
      { playerId: 'p1', name: 'p1', place: 1, score: 11, tokens: [4, 4, 3] },
      { playerId: 'p2', name: 'p2', place: 1, score: 11, tokens: [4, 4, 3] },
      { playerId: 'p3', name: 'p3', place: 3, score: 4, tokens: [2, 2] },
      { playerId: 'p4', name: 'p4', place: 4, score: 0, tokens: [] },
      { playerId: 'p5', name: 'p5', place: 4, score: 0, tokens: [] },
      { playerId: 'p6', name: 'p6', place: 4, score: 0, tokens: [] },
    ]);

    // Terminal state scrub: no hidden cards, observations, entropy, or private logs left
    expect(tieState.rngSeed).toBe(0);
    expect(tieState.round).toBeNull();
    expect(tieState.tokenBag).toEqual([]);
    expect(tieState.reserveTokenBag).toEqual([]);
    expect(tieState.log.every((e) => e.visibility === 'PUBLIC')).toBe(true);
    for (const p of tieState.players) {
      expect(p.hand).toEqual([]);
      expect(p.knowledge).toEqual([]);
      expect(p.seenHouseCard).toBeNull();
    }
    // Dead unrevealed p4's houseCard was scrubbed to null
    expect(tieState.players.find((p) => p.id === 'p4')!.houseCard).toBeNull();
  });
});

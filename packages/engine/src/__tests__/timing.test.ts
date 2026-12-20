import { describe, expect, it } from 'vitest';
import {
  applyAction,
  applyActionOrThrow,
  projectStateForPlayer,
} from '../index.js';
import { createScriptedNightState, createStartedGame } from './test-helpers.js';

const L1 = { id: 'lotus-1', house: 'LOTUS' as const, rank: 1 };
const L2 = { id: 'lotus-2', house: 'LOTUS' as const, rank: 2 };
const C1 = { id: 'crane-1', house: 'CRANE' as const, rank: 1 };
const C2 = { id: 'crane-2', house: 'CRANE' as const, rank: 2 };

describe('No-Tell Timing and Fixed Phase Beats', () => {
  it('never skips a Night phase instantly even when nobody holds a matching card', () => {
    let state = createStartedGame(4, 10);
    // Fast-forward through HOUSE_VIEW and Draft via timeouts
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> DRAFT_PICK_1
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> DRAFT_PICK_2
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> NIGHT_SPY (ANNOUNCE)

    // Strip all Spy cards from everyone's hand
    for (const p of state.players) {
      p.hand = [];
    }

    // Must start on ANNOUNCE fixed beat
    expect(state.phase).toBe('NIGHT_SPY');
    expect(state.round!.nightStep).toBe('ANNOUNCE');
    expect(projectStateForPlayer(state, 'p1').prompt).toEqual({
      kind: 'PHASE_BEAT',
      beat: 'ANNOUNCE',
    });

    // Advance beat -> DECLARE (every living player prompted even with 0 Spies!)
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' });
    expect(state.round!.nightStep).toBe('DECLARE');
    for (const p of state.players) {
      const prompt = projectStateForPlayer(state, p.id).prompt;
      expect(prompt).toEqual({
        kind: 'DECLARE_PHASE',
        canAct: true,
        alreadyDeclared: false,
        matchingCardIds: [],
      });
    }

    // After 3 players pass, phase MUST STILL wait for player 4
    for (const pid of ['p1', 'p2', 'p3']) {
      state = applyActionOrThrow(state, {
        type: 'DECLARE_PHASE_CARDS',
        playerId: pid,
        cardIds: [],
      });
    }
    expect(state.round!.nightStep).toBe('DECLARE');

    // Player 4 passes -> enters PHASE_END fixed beat (NEVER skips straight to NIGHT_MYSTIC)
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p4',
      cardIds: [],
    });
    expect(state.phase).toBe('NIGHT_SPY');
    expect(state.round!.nightStep).toBe('PHASE_END');

    // Only after PHASE_END beat advances does NIGHT_MYSTIC begin on ANNOUNCE
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' });
    expect(state.phase).toBe('NIGHT_MYSTIC');
    expect(state.round!.nightStep).toBe('ANNOUNCE');
  });

  it('opens the exact same REACT window for a kill target WITHOUT Mirror Monk or Martyr', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_BLIND_ASSASSIN',
      players: [
        { id: 'p1', house: L1, hand: ['blind_assassin-1'] },
        { id: 'p2', house: C1, hand: ['spy-1'] }, // NO reaction card!
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });

    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['blind_assassin-1'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }

    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });

    // Reaction window MUST open even though p2 has NO reaction card
    expect(state.round!.nightStep).toBe('REACT');
    expect(state.players.find((p) => p.id === 'p2')!.alive).toBe(true);

    // Target sees REACT_TO_KILL with empty playableReactionCardIds
    expect(projectStateForPlayer(state, 'p2').prompt).toEqual({
      kind: 'REACT_TO_KILL',
      attackerId: 'p1',
      sourceCardKind: 'BLIND_ASSASSIN',
      playableReactionCardIds: [],
    });

    // Bystanders see identical WAITING_FOR_REACTION (no leak!)
    expect(projectStateForPlayer(state, 'p3').prompt).toEqual({
      kind: 'WAITING_FOR_REACTION',
      attackerId: 'p1',
      targetId: 'p2',
      sourceCardKind: 'BLIND_ASSASSIN',
    });

    // Timeout or passing null resolves the kill cleanly
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' });
    expect(state.players.find((p) => p.id === 'p2')!.alive).toBe(false);
    expect(state.round!.nightStep).toBe('PHASE_END');
  });

  it('supports host pause/resume and blocks timeout advancement while paused', () => {
    let state = createStartedGame(4, 12);
    // Non-host cannot pause
    expect(applyAction(state, { type: 'TOGGLE_PAUSE', playerId: 'p2' }).ok).toBe(false);

    state = applyActionOrThrow(state, { type: 'TOGGLE_PAUSE', playerId: 'p1' }, 5_000);
    expect(state.paused).toBe(true);
    expect(state.deadline).toBeNull();

    // Timeout rejected while paused
    expect(applyAction(state, { type: 'ADVANCE_TIMEOUT' }, 50_000).ok).toBe(false);

    // Resume restores remaining deadline
    state = applyActionOrThrow(state, { type: 'TOGGLE_PAUSE', playerId: 'p1' }, 50_000);
    expect(state.paused).toBe(false);
    expect(state.deadline).not.toBeNull();
  });

  it('tracks aggregate locked-in count during DECLARE and enforces fresh stepId barriers across consecutive steps by the same actor', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_SHINOBI',
      players: [
        { id: 'p1', house: L1, hand: ['shinobi-1'] },
        { id: 'p2', house: C1, hand: [] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });

    const declareStepId = state.stepId;
    expect(projectStateForPlayer(state, 'p2').submissionProgress).toEqual({
      submitted: 0,
      total: 4,
    });

    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['shinobi-1'],
      stepId: declareStepId,
    });
    expect(projectStateForPlayer(state, 'p2').submissionProgress).toEqual({
      submitted: 1,
      total: 4,
    });

    for (const pid of ['p2', 'p3', 'p4']) {
      state = applyActionOrThrow(state, {
        type: 'DECLARE_PHASE_CARDS',
        playerId: pid,
        cardIds: [],
        stepId: declareStepId,
      });
    }

    // Entered RESOLVE (PICK_TARGET) with a fresh stepId
    const pickTargetStepId = state.stepId;
    expect(pickTargetStepId).not.toBe(declareStepId);

    // Submitting with stale stepId is rejected
    const stale = applyAction(state, {
      type: 'SELECT_TARGET',
      playerId: 'p1',
      targetId: 'p2',
      stepId: declareStepId,
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.code).toBe('STALE_STEP');

    // Valid target selection moves same actor p1 to SHINOBI_DECIDE_KILL with ANOTHER fresh stepId
    state = applyActionOrThrow(state, {
      type: 'SELECT_TARGET',
      playerId: 'p1',
      targetId: 'p2',
      stepId: pickTargetStepId,
    });
    const decideKillStepId = state.stepId;
    expect(decideKillStepId).not.toBe(pickTargetStepId);

    // Replaying previous stepId on the consecutive action fails
    const doubleTap = applyAction(state, {
      type: 'SHINOBI_DECIDE',
      playerId: 'p1',
      kill: true,
      stepId: pickTargetStepId,
    });
    expect(doubleTap.ok).toBe(false);
    if (!doubleTap.ok) expect(doubleTap.code).toBe('STALE_STEP');

    // Fresh stepId succeeds
    state = applyActionOrThrow(state, {
      type: 'SHINOBI_DECIDE',
      playerId: 'p1',
      kill: false,
      stepId: decideKillStepId,
    });
    expect(state.round!.nightStep).toBe('PHASE_END');
  });

  it('picks a random legal target (not always seat 0) when a mandatory target timer expires, deterministically by seed', () => {
    const runJudgeTimeout = (seed: number): string => {
      let state = createScriptedNightState({
        phase: 'NIGHT_TRICKSTER',
        seed,
        players: [
          { id: 'p1', house: L1, hand: ['judge-6'] },
          { id: 'p2', house: C1, hand: [] },
          { id: 'p3', house: L2, hand: [] },
          { id: 'p4', house: C2, hand: [] },
        ],
      });
      state = applyActionOrThrow(state, {
        type: 'DECLARE_PHASE_CARDS',
        playerId: 'p1',
        cardIds: ['judge-6'],
      });
      for (const pid of ['p2', 'p3', 'p4']) {
        state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
      }
      // Timer expires on Judge's mandatory target choice
      state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' });
      const killed = state.players.find((p) => !p.alive);
      expect(killed).toBeDefined();
      return killed!.id;
    };

    // Deterministic for the same seed
    expect(runJudgeTimeout(42)).toBe(runJudgeTimeout(42));

    // Across 25 different seeds, multiple distinct seats are picked (not always p1!)
    const victims = new Set<string>();
    for (let s = 1; s <= 25; s++) {
      victims.add(runJudgeTimeout(s * 97));
    }
    expect(victims.size).toBeGreaterThanOrEqual(3);
  });

  it('supports host-only lobby settings (presets, custom timers, winning score, timers off) and locks them on game start', () => {
    let state = createStartedGame(4, 88);
    // Already started -> UPDATE_SETTINGS is locked and rejected even for the host
    const locked = applyAction(state, {
      type: 'UPDATE_SETTINGS',
      playerId: state.hostId!,
      settings: { winningHonorScore: 15 },
    });
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.code).toBe('INVALID_PHASE');

    // Create a fresh lobby game with timersEnabled: false and custom winningHonorScore: 6
    let lobby = createStartedGame(4, 99, {
      timersEnabled: false,
      winningHonorScore: 6,
      revealBeatMs: 3_000,
    });
    expect(lobby.settings.timersEnabled).toBe(false);
    expect(lobby.settings.winningHonorScore).toBe(6);

    // HOUSE_VIEW has no deadline when timers are off
    expect(lobby.phase).toBe('HOUSE_VIEW');
    expect(lobby.deadline).toBeNull();

    // Everyone readies -> DRAFT_PICK_1 also has no deadline
    for (const p of lobby.players) {
      lobby = applyActionOrThrow(lobby, { type: 'READY_HOUSE_VIEW', playerId: p.id });
    }
    expect(lobby.phase).toBe('DRAFT_PICK_1');
    expect(lobby.deadline).toBeNull();

    // Complete Draft 1 & 2 manually -> NIGHT_SPY ANNOUNCE beat STILL has a deadline (auto-advances)
    for (const p of lobby.players) {
      const pack = projectStateForPlayer(lobby, p.id).self!.draftPack!;
      lobby = applyActionOrThrow(lobby, { type: 'DRAFT_PICK', playerId: p.id, cardId: pack[0]!.id });
    }
    expect(lobby.phase).toBe('DRAFT_PICK_2');
    expect(lobby.deadline).toBeNull();

    for (const p of lobby.players) {
      const pack = projectStateForPlayer(lobby, p.id).self!.draftPack!;
      lobby = applyActionOrThrow(lobby, { type: 'DRAFT_PICK', playerId: p.id, cardId: pack[0]!.id });
    }
    expect(lobby.phase).toBe('NIGHT_SPY');
    expect(lobby.round!.nightStep).toBe('ANNOUNCE');
    expect(lobby.deadline).not.toBeNull();

    // Advance ANNOUNCE beat -> DECLARE has deadline === null when timers are off
    lobby = applyActionOrThrow(lobby, { type: 'ADVANCE_TIMEOUT' });
    expect(lobby.round!.nightStep).toBe('DECLARE');
    expect(lobby.deadline).toBeNull();
  });

  it('emits empty-phase log entries at the exact same declaration barrier as played-card phases (no-tell timing)', () => {
    let emptyState = createScriptedNightState({
      phase: 'NIGHT_SPY',
      players: [
        { id: 'p1', house: L1, hand: [] },
        { id: 'p2', house: C1, hand: [] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });
    // Before last player locks in, NO empty-phase entry exists
    for (const pid of ['p1', 'p2', 'p3']) {
      emptyState = applyActionOrThrow(emptyState, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
      expect(emptyState.log.some((e) => e.text.includes('No Spy cards'))).toBe(false);
    }
    // Only when ALL living players have locked in does the entry appear
    emptyState = applyActionOrThrow(emptyState, { type: 'DECLARE_PHASE_CARDS', playerId: 'p4', cardIds: [] });
    expect(emptyState.log.some((e) => e.text === 'No Spy cards were revealed.')).toBe(true);
    expect(emptyState.round!.nightStep).toBe('PHASE_END');
  });
});

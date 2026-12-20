import { describe, expect, it } from 'vitest';
import {
  applyAction,
  applyActionOrThrow,
  getValidTargetIds,
  projectStateForPlayer,
} from '../index.js';
import { createScriptedNightState } from './test-helpers.js';

const L1 = { id: 'lotus-1', house: 'LOTUS' as const, rank: 1 };
const L2 = { id: 'lotus-2', house: 'LOTUS' as const, rank: 2 };
const C1 = { id: 'crane-1', house: 'CRANE' as const, rank: 1 };
const C2 = { id: 'crane-2', house: 'CRANE' as const, rank: 2 };
const RONIN = { id: 'ronin', house: 'RONIN' as const, rank: null };

describe('All 13 Ninja Cards and Special Interactions', () => {
  it('Spy resolves in strict numerical order (1->6) and supports playing BOTH drafted Spies in one phase', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_SPY',
      players: [
        { id: 'p1', house: L1, hand: ['spy-5', 'spy-1'] },
        { id: 'p2', house: C1, hand: ['spy-2', 'shinobi-1'] },
        { id: 'p3', house: L2, hand: ['mystic-1', 'mystic-2'] },
        { id: 'p4', house: C2, hand: ['blind_assassin-1', 'martyr-c1'] },
      ],
    });

    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['spy-5', 'spy-1'],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p2',
      cardIds: ['spy-2'],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p3',
      cardIds: [],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p4',
      cardIds: [],
    });

    // Order must be spy-1 (p1) -> spy-2 (p2) -> spy-5 (p1)
    expect(state.round!.pendingAction?.actorId).toBe('p1');
    expect(state.round!.pendingAction?.card.id).toBe('spy-1');
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });

    expect(state.round!.pendingAction?.actorId).toBe('p2');
    expect(state.round!.pendingAction?.card.id).toBe('spy-2');
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p2', targetId: 'p3' });

    expect(state.round!.pendingAction?.actorId).toBe('p1');
    expect(state.round!.pendingAction?.card.id).toBe('spy-5');
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p4' });

    expect(state.round!.nightStep).toBe('PHASE_END');

    const p1View = projectStateForPlayer(state, 'p1');
    expect(p1View.self!.knowledge).toHaveLength(2);
    expect(p1View.self!.knowledge[0]).toMatchObject({ kind: 'SPY_PEEK', targetId: 'p2', houseCard: C1 });
    expect(p1View.self!.knowledge[1]).toMatchObject({ kind: 'SPY_PEEK', targetId: 'p4', houseCard: C2 });
  });

  it('Mystic peeks at target House AND one random unplayed Ninja card (or null if hand is empty)', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_MYSTIC',
      players: [
        { id: 'p1', house: L1, hand: ['mystic-1', 'mystic-3'] },
        { id: 'p2', house: C1, hand: ['shinobi-4'] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: ['spy-1'] },
      ],
    });

    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['mystic-1', 'mystic-3'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }

    // mystic-1 targets p2 (has shinobi-4)
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
    // mystic-3 targets p3 (empty hand)
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p3' });

    const p1Knowledge = projectStateForPlayer(state, 'p1').self!.knowledge;
    expect(p1Knowledge[0]).toMatchObject({
      kind: 'MYSTIC_PEEK',
      targetId: 'p2',
      houseCard: C1,
      ninjaCard: { id: 'shinobi-4' },
    });
    expect(p1Knowledge[1]).toMatchObject({
      kind: 'MYSTIC_PEEK',
      targetId: 'p3',
      houseCard: L2,
      ninjaCard: null,
    });
  });

  it('Shapeshifter (Trickster #1) locks both targets to Covered on BOTH swap and no-swap, re-covers exposed Houses, and shows named targets while waiting', () => {
    // Case A: swap = true (plus re-covering an already-exposed House!)
    let state = createScriptedNightState({
      phase: 'NIGHT_TRICKSTER',
      players: [
        { id: 'p1', house: L1, hand: ['shapeshifter-1'] },
        { id: 'p2', house: C1, hand: [] },
        { id: 'p3', house: L2, hand: ['troublemaker-3'] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });
    // Simulate p2's House already exposed prior to an early/recovered Shapeshifter
    state.players.find((p) => p.id === 'p2')!.houseRevealed = true;

    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['shapeshifter-1'],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p2',
      cardIds: [],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p3',
      cardIds: ['troublemaker-3'],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p4',
      cardIds: [],
    });

    state = applyActionOrThrow(state, {
      type: 'SELECT_TWO_TARGETS',
      playerId: 'p1',
      targetAId: 'p2',
      targetBId: 'p3',
    });

    // Only p1 sees the peeked Houses; bystanders see named targets ['p2', 'p3'] while waiting
    expect(projectStateForPlayer(state, 'p1').prompt).toMatchObject({
      kind: 'DECIDE_SWAP',
      houseA: C1,
      houseB: L2,
    });
    expect(projectStateForPlayer(state, 'p4').prompt).toEqual({
      kind: 'WAITING_FOR_ACTION',
      actorId: 'p1',
      cardKind: 'SHAPESHIFTER',
      targetIds: ['p2', 'p3'],
    });

    state = applyActionOrThrow(state, {
      type: 'SHAPESHIFTER_DECIDE',
      playerId: 'p1',
      swap: true,
    });

    // Server truth swapped p2 <-> p3 and re-covered p2's previously exposed House
    expect(state.players.find((p) => p.id === 'p2')!.houseCard).toEqual(L2);
    expect(state.players.find((p) => p.id === 'p3')!.houseCard).toEqual(C1);
    expect(state.players.find((p) => p.id === 'p2')!.houseRevealed).toBe(false);

    // Both selected targets see Covered (seenHouseCard: null, houseInspectionLocked: true)
    expect(projectStateForPlayer(state, 'p2').self!.seenHouseCard).toBeNull();
    expect(projectStateForPlayer(state, 'p2').self!.houseInspectionLocked).toBe(true);
    expect(projectStateForPlayer(state, 'p3').self!.seenHouseCard).toBeNull();
    expect(projectStateForPlayer(state, 'p3').self!.houseInspectionLocked).toBe(true);
    // Unselected p4 still sees their own House normally
    expect(projectStateForPlayer(state, 'p4').self!.seenHouseCard).toEqual(C2);
    expect(projectStateForPlayer(state, 'p4').self!.houseInspectionLocked).toBe(false);

    // Later public flip (Troublemaker #3 revealing p2) overrides the lock!
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p3', targetId: 'p2' });
    expect(projectStateForPlayer(state, 'p4').prompt).toEqual({
      kind: 'WAITING_FOR_ACTION',
      actorId: 'p3',
      cardKind: 'TROUBLEMAKER',
      targetIds: ['p2'],
    });
    state = applyActionOrThrow(state, {
      type: 'TROUBLEMAKER_DECIDE',
      playerId: 'p3',
      reveal: true,
    });
    expect(projectStateForPlayer(state, 'p2').self!.seenHouseCard).toEqual(L2);
    expect(projectStateForPlayer(state, 'p4').players.find((p) => p.id === 'p2')!.revealedHouse).toEqual(L2);

    // Case B: swap = false STILL locks both selected seats to Covered to conceal the choice
    let stateNoSwap = createScriptedNightState({
      phase: 'NIGHT_TRICKSTER',
      players: [
        { id: 'p1', house: L1, hand: ['shapeshifter-1'] },
        { id: 'p2', house: C1, hand: [] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });
    stateNoSwap = applyActionOrThrow(stateNoSwap, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['shapeshifter-1'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      stateNoSwap = applyActionOrThrow(stateNoSwap, {
        type: 'DECLARE_PHASE_CARDS',
        playerId: pid,
        cardIds: [],
      });
    }
    stateNoSwap = applyActionOrThrow(stateNoSwap, {
      type: 'SELECT_TWO_TARGETS',
      playerId: 'p1',
      targetAId: 'p2',
      targetBId: 'p3',
    });
    stateNoSwap = applyActionOrThrow(stateNoSwap, {
      type: 'SHAPESHIFTER_DECIDE',
      playerId: 'p1',
      swap: false,
    });
    expect(projectStateForPlayer(stateNoSwap, 'p2').self!.seenHouseCard).toBeNull();
    expect(projectStateForPlayer(stateNoSwap, 'p2').self!.houseInspectionLocked).toBe(true);
    expect(projectStateForPlayer(stateNoSwap, 'p3').self!.seenHouseCard).toBeNull();
    expect(projectStateForPlayer(stateNoSwap, 'p3').self!.houseInspectionLocked).toBe(true);
  });

  it('Grave Digger (Trickster #2) can play a discarded card immediately (including kill + reaction) OR keep it for later, and rejects playing reactions immediately', () => {
    // Case A: Play Blind Assassin immediately -> opens REACT window!
    let state = createScriptedNightState({
      phase: 'NIGHT_TRICKSTER',
      players: [
        { id: 'p1', house: L1, hand: ['grave_digger-2'] },
        { id: 'p2', house: C1, hand: ['mirror_monk-c1'] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
      discardIds: ['blind_assassin-3', 'martyr-c1'],
    });

    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['grave_digger-2'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }

    // Cannot play Martyr immediately
    const badPlay = applyAction(state, {
      type: 'GRAVE_DIGGER_PICK',
      playerId: 'p1',
      cardId: 'martyr-c1',
      playImmediately: true,
    });
    expect(badPlay.ok).toBe(false);

    // Play Blind Assassin immediately!
    state = applyActionOrThrow(state, {
      type: 'GRAVE_DIGGER_PICK',
      playerId: 'p1',
      cardId: 'blind_assassin-3',
      playImmediately: true,
    });
    // Unpicked Martyr returned to discard
    expect(state.round!.discard.map((c) => c.id)).toEqual(['martyr-c1']);
    expect(state.round!.pendingAction).toMatchObject({
      kind: 'PICK_TARGET',
      actorId: 'p1',
      cardKind: 'BLIND_ASSASSIN',
    });

    // Target p2 -> opens REACT -> p2 plays Mirror Monk -> p1 dies!
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
    expect(state.round!.nightStep).toBe('REACT');
    state = applyActionOrThrow(state, {
      type: 'REACT_TO_KILL',
      playerId: 'p2',
      cardId: 'mirror_monk-c1',
    });
    expect(state.players.find((p) => p.id === 'p1')!.alive).toBe(false);
    expect(state.players.find((p) => p.id === 'p2')!.alive).toBe(true);

    // Case B: Keep Mastermind for later
    let state2 = createScriptedNightState({
      phase: 'NIGHT_TRICKSTER',
      players: [
        { id: 'p1', house: L1, hand: ['grave_digger-2'] },
        { id: 'p2', house: C1, hand: [] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
      discardIds: ['mastermind-c1', 'spy-1'],
    });
    state2 = applyActionOrThrow(state2, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['grave_digger-2'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      state2 = applyActionOrThrow(state2, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }
    state2 = applyActionOrThrow(state2, {
      type: 'GRAVE_DIGGER_PICK',
      playerId: 'p1',
      cardId: 'mastermind-c1',
      playImmediately: false,
    });
    expect(state2.players.find((p) => p.id === 'p1')!.hand.map((c) => c.id)).toContain(
      'mastermind-c1',
    );
    expect(state2.round!.discard.map((c) => c.id)).toEqual(['spy-1']);
  });

  it('Troublemaker (Trickster #3) peeks and optionally reveals target House publicly', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_TRICKSTER',
      players: [
        { id: 'p1', house: L1, hand: ['troublemaker-3'] },
        { id: 'p2', house: C1, hand: [] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['troublemaker-3'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
    state = applyActionOrThrow(state, { type: 'TROUBLEMAKER_DECIDE', playerId: 'p1', reveal: true });

    // Every player (even p4) now sees p2's revealed House
    const p4View = projectStateForPlayer(state, 'p4');
    expect(p4View.players.find((p) => p.id === 'p2')!.revealedHouse).toEqual(C1);
  });

  it('Spirit Merchant (Trickster #4) can peek a token and swap a DIFFERENT token per FAQ', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_TRICKSTER',
      players: [
        { id: 'p1', house: L1, hand: ['spirit_merchant-4'], tokenValues: [2] },
        { id: 'p2', house: C1, hand: [], tokenValues: [3, 4] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['spirit_merchant-4'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }

    // Peek p2's token index 0 (value 3)
    state = applyActionOrThrow(state, {
      type: 'SPIRIT_MERCHANT_PEEK',
      playerId: 'p1',
      targetId: 'p2',
      peekType: 'TOKEN',
      tokenIndex: 0,
    });
    expect(projectStateForPlayer(state, 'p1').prompt).toMatchObject({
      kind: 'SPIRIT_MERCHANT_SWAP',
      peekedTokenIndex: 0,
      peekedTokenValue: 3,
    });

    // Swap p1's token[0] (2) with p2's token[1] (4) - NOT the one peeked!
    state = applyActionOrThrow(state, {
      type: 'SPIRIT_MERCHANT_SWAP',
      playerId: 'p1',
      swap: true,
      myTokenIndex: 0,
      theirTokenIndex: 1,
    });
    expect(state.players.find((p) => p.id === 'p1')!.tokens.map((t) => t.value)).toEqual([4]);
    expect(state.players.find((p) => p.id === 'p2')!.tokens.map((t) => t.value)).toEqual([3, 2]);
  });

  it('Thief (Trickster #5) reveals own House and steals a token only from players with strictly more tokens', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_TRICKSTER',
      players: [
        { id: 'p1', house: L1, hand: ['thief-5'], tokenValues: [2] },
        { id: 'p2', house: C1, hand: [], tokenValues: [3] },
        { id: 'p3', house: L2, hand: [], tokenValues: [4, 2] },
        { id: 'p4', house: C2, hand: [], tokenValues: [] },
      ],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['thief-5'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }

    // p1's House is already publicly revealed; ONLY p3 has strictly more tokens than p1
    expect(state.players.find((p) => p.id === 'p1')!.houseRevealed).toBe(true);
    expect(projectStateForPlayer(state, 'p1').prompt).toEqual({
      kind: 'THIEF_STEAL',
      cardKind: 'THIEF',
      validTargetIds: ['p3'],
    });

    // Attempting to steal from p2 (equal token count) fails
    expect(
      applyAction(state, { type: 'THIEF_STEAL', playerId: 'p1', targetId: 'p2', theirTokenIndex: 0 })
        .ok,
    ).toBe(false);

    state = applyActionOrThrow(state, {
      type: 'THIEF_STEAL',
      playerId: 'p1',
      targetId: 'p3',
      theirTokenIndex: 0,
    });
    expect(state.players.find((p) => p.id === 'p1')!.tokens.map((t) => t.value)).toEqual([2, 4]);
    expect(state.players.find((p) => p.id === 'p3')!.tokens.map((t) => t.value)).toEqual([2]);
  });

  it('Judge (Trickster #6) reveals own House and kills directly, bypassing Mirror Monk and Martyr', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_TRICKSTER',
      players: [
        { id: 'p1', house: L1, hand: ['judge-6'] },
        { id: 'p2', house: C1, hand: ['mirror_monk-c1', 'martyr-c1'] },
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

    expect(state.players.find((p) => p.id === 'p1')!.houseRevealed).toBe(true);
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });

    // No REACT window! p2 dies immediately and keeps House hidden
    expect(state.round!.nightStep).toBe('PHASE_END');
    expect(state.players.find((p) => p.id === 'p2')!.alive).toBe(false);
    expect(state.players.find((p) => p.id === 'p2')!.houseRevealed).toBe(false);
  });

  it('Blind Assassin kills in numerical order; killed player fizzles their queued higher Blind Assassin', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_BLIND_ASSASSIN',
      players: [
        { id: 'p1', house: L1, hand: ['blind_assassin-1'] },
        { id: 'p2', house: C1, hand: ['blind_assassin-4'] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });

    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['blind_assassin-1'],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p2',
      cardIds: ['blind_assassin-4'],
    });
    state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: 'p3', cardIds: [] });
    state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: 'p4', cardIds: [] });

    // p1 (#1) kills p2 -> no-tell REACT -> p2 accepts
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
    state = applyActionOrThrow(state, { type: 'REACT_TO_KILL', playerId: 'p2', cardId: null });

    // p2's queued #4 fizzles automatically because p2 is dead -> PHASE_END
    expect(state.players.find((p) => p.id === 'p2')!.alive).toBe(false);
    expect(state.round!.nightStep).toBe('PHASE_END');
  });

  it('Shinobi can spare OR kill, and Martyr dies while gaining an Honor token without mid-round victory', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_SHINOBI',
      players: [
        { id: 'p1', house: L1, hand: ['shinobi-1', 'shinobi-2'] },
        { id: 'p2', house: C1, hand: ['martyr-c1'], tokenValues: [4, 4] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });

    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['shinobi-1', 'shinobi-2'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }

    // Shinobi #1 inspects p3 (ally L2) and spares them
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p3' });
    state = applyActionOrThrow(state, { type: 'SHINOBI_DECIDE', playerId: 'p1', kill: false });
    expect(state.players.find((p) => p.id === 'p3')!.alive).toBe(true);

    // Shinobi #2 inspects p2 (enemy C1) and kills them -> p2 reacts with Martyr!
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
    state = applyActionOrThrow(state, { type: 'SHINOBI_DECIDE', playerId: 'p1', kill: true });
    expect(state.round!.nightStep).toBe('REACT');

    state = applyActionOrThrow(state, {
      type: 'REACT_TO_KILL',
      playerId: 'p2',
      cardId: 'martyr-c1',
    });

    const p2 = state.players.find((p) => p.id === 'p2')!;
    expect(p2.alive).toBe(false);
    expect(p2.tokens).toHaveLength(3); // 8 + (2|3|4) >= 10!
    // Game does NOT end mid-round (per FAQ)!
    expect(state.phase).toBe('NIGHT_SHINOBI');
    expect(state.winnerIds).toEqual([]);
  });

  it('Mastermind lets a House win regardless of rank, and Ronin Mastermind blocks both Houses while still scoring', () => {
    // House Mastermind overrides Rank 1 enemy
    let state = createScriptedNightState({
      phase: 'NIGHT_SHINOBI',
      players: [
        { id: 'p1', house: L1, hand: [] },
        { id: 'p2', house: C2, hand: ['mastermind-c1'] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C1, hand: [], alive: false },
      ],
    });
    for (const pid of ['p1', 'p2', 'p3']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // PHASE_END -> HOUSE_REVEAL
    expect(state.phase).toBe('HOUSE_REVEAL');
    expect(state.lastRoundSummary!.mastermindPlayerId).toBe('p2');
    expect(state.lastRoundSummary!.winningHouse).toBe('CRANE');
    expect(state.lastRoundSummary!.awardedPlayerIds).toEqual(['p2', 'p4']);

    // Ronin Mastermind blocks both Houses, Ronin still draws 1 token
    let stateRonin = createScriptedNightState({
      phase: 'NIGHT_SHINOBI',
      players: [
        { id: 'p1', house: L1, hand: [] },
        { id: 'p2', house: C1, hand: [] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
        { id: 'p5', house: RONIN, hand: ['mastermind-c1'] },
      ],
    });
    for (const pid of ['p1', 'p2', 'p3', 'p4', 'p5']) {
      stateRonin = applyActionOrThrow(stateRonin, {
        type: 'DECLARE_PHASE_CARDS',
        playerId: pid,
        cardIds: [],
      });
    }
    stateRonin = applyActionOrThrow(stateRonin, { type: 'ADVANCE_TIMEOUT' }); // -> HOUSE_REVEAL
    expect(stateRonin.lastRoundSummary!.mastermindPlayerId).toBe('p5');
    expect(stateRonin.lastRoundSummary!.winningHouse).toBeNull();
    expect(stateRonin.lastRoundSummary!.isTotalTie).toBe(false);
    expect(stateRonin.lastRoundSummary!.awardedPlayerIds).toEqual(['p5']);
  });

  it('clears private knowledge and prior-round private log entries at the start of a new round', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_SHINOBI',
      players: [
        { id: 'p1', house: L1, hand: ['shinobi-1'] },
        { id: 'p2', house: C1, hand: [] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['shinobi-1'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
    // Bystanders see named Shinobi target while waiting
    expect(projectStateForPlayer(state, 'p3').prompt).toEqual({
      kind: 'WAITING_FOR_ACTION',
      actorId: 'p1',
      cardKind: 'SHINOBI',
      targetIds: ['p2'],
    });
    state = applyActionOrThrow(state, { type: 'SHINOBI_DECIDE', playerId: 'p1', kill: false });
    expect(projectStateForPlayer(state, 'p1').self!.knowledge).toHaveLength(1);

    // Advance PHASE_END -> HOUSE_REVEAL -> SCORING -> Round 2 HOUSE_VIEW
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' });
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' });
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' });
    expect(state.phase).toBe('HOUSE_VIEW');
    expect(state.round!.number).toBe(2);

    // Round 1 knowledge and private peek logs cleared; only Round 2 private House log exists
    const p1View = projectStateForPlayer(state, 'p1');
    expect(p1View.self!.knowledge).toEqual([]);
    const privateLogs = p1View.log.filter((e) => e.isPrivate);
    expect(privateLogs.every((e) => e.round === 2)).toBe(true);
  });

  it('enforces literal "another player" (no self) vs "a player" (self permitted) targeting', () => {
    const state = createScriptedNightState({
      phase: 'NIGHT_SPY',
      players: [
        { id: 'p1', house: L1, hand: ['spy-1'], tokenValues: [2] },
        { id: 'p2', house: C1, hand: [], tokenValues: [2, 3] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });

    // "another player" cards MUST exclude self
    for (const kind of ['SPY', 'MYSTIC', 'TROUBLEMAKER', 'SPIRIT_MERCHANT', 'THIEF'] as const) {
      expect(getValidTargetIds(state, 'p1', kind)).not.toContain('p1');
    }

    // "a player" / "two players" cards MUST permit self
    for (const kind of ['SHAPESHIFTER', 'JUDGE', 'BLIND_ASSASSIN', 'SHINOBI'] as const) {
      expect(getValidTargetIds(state, 'p1', kind)).toContain('p1');
    }

    // Spy rejecting self-target
    let spyState = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['spy-1'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      spyState = applyActionOrThrow(spyState, {
        type: 'DECLARE_PHASE_CARDS',
        playerId: pid,
        cardIds: [],
      });
    }
    expect(
      applyAction(spyState, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p1' }).ok,
    ).toBe(false);
  });

  it('self-targeting with Blind Assassin + Martyr kills self, awards 1 Honor token, and excludes self-kill from eliminations', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_BLIND_ASSASSIN',
      players: [
        { id: 'p1', house: L2, hand: ['blind_assassin-1', 'martyr-c1'] },
        { id: 'p2', house: C1, hand: [] },
        { id: 'p3', house: L1, hand: [] },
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

    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p1' });
    expect(state.round!.nightStep).toBe('REACT');
    expect(projectStateForPlayer(state, 'p1').prompt).toEqual({
      kind: 'REACT_TO_KILL',
      attackerId: 'p1',
      sourceCardKind: 'BLIND_ASSASSIN',
      playableReactionCardIds: ['martyr-c1'],
    });

    state = applyActionOrThrow(state, {
      type: 'REACT_TO_KILL',
      playerId: 'p1',
      cardId: 'martyr-c1',
    });

    const p1 = state.players.find((p) => p.id === 'p1')!;
    expect(p1.alive).toBe(false);
    expect(p1.tokens).toHaveLength(1);
    expect(state.eliminations['p1']).toBeUndefined();
    expect(state.round!.nightStep).toBe('PHASE_END');
  });

  it('self-targeting with Blind Assassin + Mirror Monk kills self once with no loop and excludes self-kill from eliminations', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_BLIND_ASSASSIN',
      players: [
        { id: 'p1', house: L2, hand: ['blind_assassin-1', 'mirror_monk-c1'] },
        { id: 'p2', house: C1, hand: [] },
        { id: 'p3', house: L1, hand: [] },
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

    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p1' });
    expect(state.round!.nightStep).toBe('REACT');

    state = applyActionOrThrow(state, {
      type: 'REACT_TO_KILL',
      playerId: 'p1',
      cardId: 'mirror_monk-c1',
    });

    // Dies once, Mirror Monk consumed, NO second reaction chain, excluded from elimination stats
    const p1 = state.players.find((p) => p.id === 'p1')!;
    expect(p1.alive).toBe(false);
    expect(p1.hand).toHaveLength(0);
    expect(state.round!.pendingReaction).toBeNull();
    expect(state.round!.nightStep).toBe('PHASE_END');
    expect(state.eliminations['p1']).toBeUndefined();
  });

  it('Judge on self still ignores Mirror Monk and Martyr and excludes self-kill from eliminations', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_TRICKSTER',
      players: [
        { id: 'p1', house: L2, hand: ['judge-6', 'mirror_monk-c1', 'martyr-c1'] },
        { id: 'p2', house: C1, hand: [] },
        { id: 'p3', house: L1, hand: [] },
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

    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p1' });

    const p1 = state.players.find((p) => p.id === 'p1')!;
    expect(p1.alive).toBe(false);
    expect(p1.houseRevealed).toBe(true);
    expect(p1.tokens).toHaveLength(0); // Martyr did NOT trigger
    expect(state.round!.nightStep).toBe('PHASE_END'); // No REACT window
    expect(state.eliminations['p1']).toBeUndefined();
  });

  it('Shinobi can target self (to inspect own House, spare, or self-strike) and credits non-self kills to final killer', () => {
    // Part A: Shinobi self-inspect (even while locked by Shapeshifter!) then self-strike with Martyr
    let state = createScriptedNightState({
      phase: 'NIGHT_SHINOBI',
      players: [
        { id: 'p1', house: L2, hand: ['shinobi-1', 'martyr-c1'] },
        { id: 'p2', house: C1, hand: ['shinobi-2'] },
        { id: 'p3', house: L1, hand: ['mirror_monk-c1'] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });
    state.players.find((p) => p.id === 'p1')!.houseInspectionLocked = true;

    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['shinobi-1'],
    });
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p2',
      cardIds: ['shinobi-2'],
    });
    for (const pid of ['p3', 'p4']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }

    // p1 inspects self -> sees actual current House in SHINOBI_DECIDE_KILL -> self-strikes -> Martyr!
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p1' });
    expect(projectStateForPlayer(state, 'p1').prompt).toEqual({
      kind: 'SHINOBI_DECIDE_KILL',
      cardKind: 'SHINOBI',
      targetId: 'p1',
      houseCard: L2,
    });
    state = applyActionOrThrow(state, { type: 'SHINOBI_DECIDE', playerId: 'p1', kill: true });
    state = applyActionOrThrow(state, {
      type: 'REACT_TO_KILL',
      playerId: 'p1',
      cardId: 'martyr-c1',
    });
    expect(state.players.find((p) => p.id === 'p1')!.alive).toBe(false);
    expect(state.players.find((p) => p.id === 'p1')!.tokens).toHaveLength(1);
    expect(state.eliminations['p1']).toBeUndefined();

    // Part B: p2 attacks p3 -> p3 reflects with Mirror Monk -> credits elimination to reflector p3 (not p2!)
    state = applyActionOrThrow(state, { type: 'SELECT_TARGET', playerId: 'p2', targetId: 'p3' });
    state = applyActionOrThrow(state, { type: 'SHINOBI_DECIDE', playerId: 'p2', kill: true });
    state = applyActionOrThrow(state, {
      type: 'REACT_TO_KILL',
      playerId: 'p3',
      cardId: 'mirror_monk-c1',
    });
    expect(state.players.find((p) => p.id === 'p2')!.alive).toBe(false);
    expect(state.eliminations['p3']).toBe(1);
    expect(state.eliminations['p2']).toBeUndefined();
  });

  it('allows Thief (and info/exchange cards) to target dead players while kills require living targets', () => {
    let state = createScriptedNightState({
      phase: 'NIGHT_TRICKSTER',
      players: [
        { id: 'p1', house: L1, hand: ['thief-5'], tokenValues: [2] },
        { id: 'p2', house: C1, hand: [], alive: false, tokenValues: [4, 3] }, // dead with more tokens!
        { id: 'p3', house: L2, hand: [], alive: true, tokenValues: [2] },
        { id: 'p4', house: C2, hand: [], alive: true, tokenValues: [] },
      ],
    });

    // Info & exchange cards all include dead p2; kill cards all exclude dead p2
    for (const kind of ['SPY', 'MYSTIC', 'SHAPESHIFTER', 'TROUBLEMAKER', 'SPIRIT_MERCHANT', 'THIEF'] as const) {
      expect(getValidTargetIds(state, 'p1', kind)).toContain('p2');
    }
    for (const kind of ['JUDGE', 'BLIND_ASSASSIN', 'SHINOBI'] as const) {
      expect(getValidTargetIds(state, 'p1', kind)).not.toContain('p2');
    }

    // Thief actually steals a token from dead p2
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['thief-5'],
    });
    for (const pid of ['p3', 'p4']) {
      state = applyActionOrThrow(state, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }
    state = applyActionOrThrow(state, {
      type: 'THIEF_STEAL',
      playerId: 'p1',
      targetId: 'p2',
      theirTokenIndex: 0,
    });
    expect(state.players.find((p) => p.id === 'p1')!.tokens.map((t) => t.value)).toEqual([2, 4]);
    expect(state.players.find((p) => p.id === 'p2')!.tokens.map((t) => t.value)).toEqual([3]);
  });

  it('allows only ONE reaction per attack (Mirror Monk OR Martyr, never both) and forbids reacting to a Mirror Monk reflection', () => {
    // Case A: Target holds BOTH Mirror Monk and Martyr; playing Martyr closes the window so Mirror Monk cannot also be played
    let stateA = createScriptedNightState({
      phase: 'NIGHT_BLIND_ASSASSIN',
      players: [
        { id: 'p1', house: L1, hand: ['blind_assassin-1'] },
        { id: 'p2', house: C1, hand: ['mirror_monk-c1', 'martyr-c1'] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });
    stateA = applyActionOrThrow(stateA, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['blind_assassin-1'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      stateA = applyActionOrThrow(stateA, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }
    stateA = applyActionOrThrow(stateA, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
    expect(projectStateForPlayer(stateA, 'p2').prompt).toEqual({
      kind: 'REACT_TO_KILL',
      attackerId: 'p1',
      sourceCardKind: 'BLIND_ASSASSIN',
      playableReactionCardIds: ['mirror_monk-c1', 'martyr-c1'],
    });

    // Play Martyr -> window closes immediately; trying to also play Mirror Monk fails
    stateA = applyActionOrThrow(stateA, {
      type: 'REACT_TO_KILL',
      playerId: 'p2',
      cardId: 'martyr-c1',
    });
    expect(stateA.players.find((p) => p.id === 'p2')!.alive).toBe(false);
    expect(stateA.players.find((p) => p.id === 'p2')!.tokens).toHaveLength(1);
    expect(stateA.players.find((p) => p.id === 'p2')!.hand.map((c) => c.id)).toEqual(['mirror_monk-c1']);
    expect(stateA.round!.nightStep).toBe('PHASE_END');
    expect(
      applyAction(stateA, { type: 'REACT_TO_KILL', playerId: 'p2', cardId: 'mirror_monk-c1' }).ok,
    ).toBe(false);

    // Case B: Attacker holds Martyr (and in Case C another Mirror Monk) -> target's Mirror Monk reflection kills attacker directly with NO second reaction window!
    let stateB = createScriptedNightState({
      phase: 'NIGHT_BLIND_ASSASSIN',
      players: [
        { id: 'p1', house: L1, hand: ['blind_assassin-1', 'martyr-c1'] },
        { id: 'p2', house: C1, hand: ['mirror_monk-c1'] },
        { id: 'p3', house: L2, hand: [] },
        { id: 'p4', house: C2, hand: [] },
      ],
    });
    stateB = applyActionOrThrow(stateB, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: ['blind_assassin-1'],
    });
    for (const pid of ['p2', 'p3', 'p4']) {
      stateB = applyActionOrThrow(stateB, { type: 'DECLARE_PHASE_CARDS', playerId: pid, cardIds: [] });
    }
    stateB = applyActionOrThrow(stateB, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
    stateB = applyActionOrThrow(stateB, {
      type: 'REACT_TO_KILL',
      playerId: 'p2',
      cardId: 'mirror_monk-c1',
    });

    // p1 dies immediately with NO reaction window and NO Martyr token!
    expect(stateB.players.find((p) => p.id === 'p1')!.alive).toBe(false);
    expect(stateB.players.find((p) => p.id === 'p1')!.tokens).toHaveLength(0);
    expect(stateB.players.find((p) => p.id === 'p2')!.alive).toBe(true);
    expect(stateB.round!.pendingReaction).toBeNull();
    expect(stateB.round!.nightStep).toBe('PHASE_END');
    expect(
      applyAction(stateB, { type: 'REACT_TO_KILL', playerId: 'p1', cardId: 'martyr-c1' }).ok,
    ).toBe(false);
  });

  it('records immediate round intel the exact moment every private peek card resolves (Spy, Mystic, Shinobi, Troublemaker, Shapeshifter, Spirit Merchant, Grave Digger)', () => {
    // 1. Spy — immediate on SELECT_TARGET
    {
      let s = createScriptedNightState({
        phase: 'NIGHT_SPY',
        players: [
          { id: 'p1', house: L1, hand: ['spy-1'] },
          { id: 'p2', house: C1, hand: ['thief-5'] },
          { id: 'p3', house: L2, hand: [] },
          { id: 'p4', house: C2, hand: [] },
        ],
      });
      s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: 'p1', cardIds: ['spy-1'] });
      for (const id of ['p2', 'p3', 'p4']) s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: id, cardIds: [] });
      s = applyActionOrThrow(s, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
      expect(projectStateForPlayer(s, 'p1').self!.knowledge).toEqual([
        expect.objectContaining({ kind: 'SPY_PEEK', targetId: 'p2', houseCard: C1 }),
      ]);
      expect(projectStateForPlayer(s, 'p2').self!.knowledge).toEqual([]);
    }

    // 2. Mystic — immediate on SELECT_TARGET (House + Ninja card)
    {
      let s = createScriptedNightState({
        phase: 'NIGHT_MYSTIC',
        players: [
          { id: 'p1', house: L1, hand: ['mystic-2'] },
          { id: 'p2', house: C1, hand: ['thief-5'] },
          { id: 'p3', house: L2, hand: [] },
          { id: 'p4', house: C2, hand: [] },
        ],
      });
      s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: 'p1', cardIds: ['mystic-2'] });
      for (const id of ['p2', 'p3', 'p4']) s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: id, cardIds: [] });
      s = applyActionOrThrow(s, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
      expect(projectStateForPlayer(s, 'p1').self!.knowledge).toEqual([
        expect.objectContaining({
          kind: 'MYSTIC_PEEK',
          targetId: 'p2',
          houseCard: C1,
          ninjaCard: expect.objectContaining({ id: 'thief-5' }),
        }),
      ]);
      expect(projectStateForPlayer(s, 'p3').self!.knowledge).toEqual([]);
    }

    // 3. Shinobi — immediate on SELECT_TARGET (BEFORE deciding Kill/Spare!) and updated after decide
    {
      let s = createScriptedNightState({
        phase: 'NIGHT_SHINOBI',
        players: [
          { id: 'p1', house: L1, hand: ['shinobi-1'] },
          { id: 'p2', house: C1, hand: [] },
          { id: 'p3', house: L2, hand: [] },
          { id: 'p4', house: C2, hand: [] },
        ],
      });
      s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: 'p1', cardIds: ['shinobi-1'] });
      for (const id of ['p2', 'p3', 'p4']) s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: id, cardIds: [] });
      s = applyActionOrThrow(s, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
      expect(projectStateForPlayer(s, 'p1').self!.knowledge).toEqual([
        expect.objectContaining({ kind: 'SHINOBI_PEEK', targetId: 'p2', houseCard: C1, killed: null }),
      ]);
      s = applyActionOrThrow(s, { type: 'SHINOBI_DECIDE', playerId: 'p1', kill: false });
      expect(projectStateForPlayer(s, 'p1').self!.knowledge).toEqual([
        expect.objectContaining({ kind: 'SHINOBI_PEEK', targetId: 'p2', houseCard: C1, killed: false }),
      ]);
      expect(projectStateForPlayer(s, 'p2').self!.knowledge).toEqual([]);
    }

    // 4. Troublemaker — immediate on SELECT_TARGET (BEFORE deciding Expose/Hide!) and updated after decide
    {
      let s = createScriptedNightState({
        phase: 'NIGHT_TRICKSTER',
        players: [
          { id: 'p1', house: L1, hand: ['troublemaker-3'] },
          { id: 'p2', house: C1, hand: [] },
          { id: 'p3', house: L2, hand: [] },
          { id: 'p4', house: C2, hand: [] },
        ],
      });
      s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: 'p1', cardIds: ['troublemaker-3'] });
      for (const id of ['p2', 'p3', 'p4']) s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: id, cardIds: [] });
      s = applyActionOrThrow(s, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p2' });
      expect(projectStateForPlayer(s, 'p1').self!.knowledge).toEqual([
        expect.objectContaining({ kind: 'TROUBLEMAKER_PEEK', targetId: 'p2', houseCard: C1, revealed: null }),
      ]);
      s = applyActionOrThrow(s, { type: 'TROUBLEMAKER_DECIDE', playerId: 'p1', reveal: false });
      expect(projectStateForPlayer(s, 'p1').self!.knowledge).toEqual([
        expect.objectContaining({ kind: 'TROUBLEMAKER_PEEK', targetId: 'p2', houseCard: C1, revealed: false }),
      ]);
    }

    // 5. Shapeshifter — immediate on SELECT_TWO_TARGETS (BEFORE Swap/Keep!) and updated after decide
    {
      let s = createScriptedNightState({
        phase: 'NIGHT_TRICKSTER',
        players: [
          { id: 'p1', house: L1, hand: ['shapeshifter-1'] },
          { id: 'p2', house: C1, hand: [] },
          { id: 'p3', house: L2, hand: [] },
          { id: 'p4', house: C2, hand: [] },
        ],
      });
      s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: 'p1', cardIds: ['shapeshifter-1'] });
      for (const id of ['p2', 'p3', 'p4']) s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: id, cardIds: [] });
      s = applyActionOrThrow(s, { type: 'SELECT_TWO_TARGETS', playerId: 'p1', targetAId: 'p2', targetBId: 'p3' });
      expect(projectStateForPlayer(s, 'p1').self!.knowledge).toEqual([
        expect.objectContaining({
          kind: 'SHAPESHIFTER_RESULT',
          targetAId: 'p2',
          targetBId: 'p3',
          houseA: C1,
          houseB: L2,
          swapped: null,
        }),
      ]);
      s = applyActionOrThrow(s, { type: 'SHAPESHIFTER_DECIDE', playerId: 'p1', swap: true });
      expect(projectStateForPlayer(s, 'p1').self!.knowledge).toEqual([
        expect.objectContaining({
          kind: 'SHAPESHIFTER_RESULT',
          targetAId: 'p2',
          targetBId: 'p3',
          swapped: true,
        }),
      ]);
      expect(projectStateForPlayer(s, 'p2').self!.knowledge).toEqual([]);
    }

    // 6. Spirit Merchant (House & Token) — immediate on SPIRIT_MERCHANT_PEEK (before swap decision)
    {
      let s = createScriptedNightState({
        phase: 'NIGHT_TRICKSTER',
        players: [
          { id: 'p1', house: L1, hand: ['spirit_merchant-4'], tokenValues: [2] },
          { id: 'p2', house: C1, hand: [], tokenValues: [4] },
          { id: 'p3', house: L2, hand: [] },
          { id: 'p4', house: C2, hand: [] },
        ],
      });
      s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: 'p1', cardIds: ['spirit_merchant-4'] });
      for (const id of ['p2', 'p3', 'p4']) s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: id, cardIds: [] });
      s = applyActionOrThrow(s, { type: 'SPIRIT_MERCHANT_PEEK', playerId: 'p1', targetId: 'p2', peekType: 'TOKEN', tokenIndex: 0 });
      expect(projectStateForPlayer(s, 'p1').self!.knowledge).toEqual([
        expect.objectContaining({ kind: 'SPIRIT_MERCHANT_TOKEN', targetId: 'p2', tokenIndex: 0, tokenValue: 4 }),
      ]);
      expect(projectStateForPlayer(s, 'p2').self!.knowledge).toEqual([]);
    }

    // 7. Grave Digger — immediate on GRAVE_DIGGER_PICK
    {
      let s = createScriptedNightState({
        phase: 'NIGHT_TRICKSTER',
        players: [
          { id: 'p1', house: L1, hand: ['grave_digger-2'] },
          { id: 'p2', house: C1, hand: [] },
          { id: 'p3', house: L2, hand: [] },
          { id: 'p4', house: C2, hand: [] },
        ],
        discardIds: ['spy-3', 'mystic-4'],
      });
      s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: 'p1', cardIds: ['grave_digger-2'] });
      for (const id of ['p2', 'p3', 'p4']) s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: id, cardIds: [] });
      const offered = projectStateForPlayer(s, 'p1').prompt;
      expect(offered?.kind).toBe('GRAVE_DIGGER_PICK');
      const cardId = offered?.kind === 'GRAVE_DIGGER_PICK' ? offered.offeredCards[0]!.id : '';
      s = applyActionOrThrow(s, { type: 'GRAVE_DIGGER_PICK', playerId: 'p1', cardId, playImmediately: false });
      expect(projectStateForPlayer(s, 'p1').self!.knowledge).toEqual([
        expect.objectContaining({
          kind: 'GRAVE_DIGGER_PICK',
          pickedCard: expect.objectContaining({ id: cardId }),
          playedImmediately: false,
        }),
      ]);
      expect(projectStateForPlayer(s, 'p2').self!.knowledge).toEqual([]);
    }
  });

  it('marks earlier House intel as seenBeforeSwap when Shapeshifter later targets that seat (identical whether swapped or kept, zero leak)', () => {
    for (const didSwap of [true, false]) {
      let s = createScriptedNightState({
        phase: 'NIGHT_SPY',
        players: [
          { id: 'p1', house: L1, hand: ['spy-1', 'spy-2'] },
          { id: 'p2', house: C1, hand: ['shapeshifter-1'] },
          { id: 'p3', house: L2, hand: [] },
          { id: 'p4', house: C2, hand: [] },
        ],
      });
      // p1 spies p3 and p4 in Spy phase
      s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: 'p1', cardIds: ['spy-1', 'spy-2'] });
      for (const id of ['p2', 'p3', 'p4']) s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: id, cardIds: [] });
      s = applyActionOrThrow(s, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p3' });
      s = applyActionOrThrow(s, { type: 'SELECT_TARGET', playerId: 'p1', targetId: 'p4' });

      // Neither peek is stale yet
      expect(projectStateForPlayer(s, 'p1').self!.knowledge.every((k) => !('seenBeforeSwap' in k && k.seenBeforeSwap))).toBe(true);

      // Advance to NIGHT_TRICKSTER DECLARE (skip Mystic)
      s = applyActionOrThrow(s, { type: 'ADVANCE_TIMEOUT' }); // SPY PHASE_END -> MYSTIC ANNOUNCE
      s = applyActionOrThrow(s, { type: 'ADVANCE_TIMEOUT' }); // -> MYSTIC DECLARE
      for (const id of ['p1', 'p2', 'p3', 'p4']) s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: id, cardIds: [] });
      s = applyActionOrThrow(s, { type: 'ADVANCE_TIMEOUT' }); // MYSTIC PHASE_END -> TRICKSTER ANNOUNCE
      s = applyActionOrThrow(s, { type: 'ADVANCE_TIMEOUT' }); // -> TRICKSTER DECLARE

      // p2 plays Shapeshifter on p3 and p2 (NOT p4)
      s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: 'p2', cardIds: ['shapeshifter-1'] });
      for (const id of ['p1', 'p3', 'p4']) s = applyActionOrThrow(s, { type: 'DECLARE_PHASE_CARDS', playerId: id, cardIds: [] });
      s = applyActionOrThrow(s, { type: 'SELECT_TWO_TARGETS', playerId: 'p2', targetAId: 'p3', targetBId: 'p2' });
      s = applyActionOrThrow(s, { type: 'SHAPESHIFTER_DECIDE', playerId: 'p2', swap: didSwap });

      const p1Intel = projectStateForPlayer(s, 'p1').self!.knowledge;
      const p3Peek = p1Intel.find((k) => k.kind === 'SPY_PEEK' && k.targetId === 'p3');
      const p4Peek = p1Intel.find((k) => k.kind === 'SPY_PEEK' && k.targetId === 'p4');
      // p3 was targeted by Shapeshifter -> marked seenBeforeSwap=true whether didSwap is true or false!
      expect(p3Peek && 'seenBeforeSwap' in p3Peek ? p3Peek.seenBeforeSwap : false).toBe(true);
      // p4 was NOT targeted -> still fresh!
      expect(p4Peek && 'seenBeforeSwap' in p4Peek ? p4Peek.seenBeforeSwap : false).toBeFalsy();
      // Shapeshifter p2's own entry is NOT marked stale
      const p2Intel = projectStateForPlayer(s, 'p2').self!.knowledge;
      expect(p2Intel).toHaveLength(1);
      expect(p2Intel[0]!.kind === 'SHAPESHIFTER_RESULT' ? p2Intel[0]!.seenBeforeSwapA : true).toBeFalsy();
    }
  });
});

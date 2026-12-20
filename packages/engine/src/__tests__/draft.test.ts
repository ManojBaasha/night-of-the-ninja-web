import { describe, expect, it } from 'vitest';
import { applyAction, applyActionOrThrow, deepClone, projectStateForPlayer } from '../index.js';
import { createStartedGame } from './test-helpers.js';

describe('Round Setup and Simultaneous Ninja Draft', () => {
  it.each([4, 7, 11])(
    'deals Houses, passes remaining 2 cards left, discards 1, and sets aside extras (%i players)',
    (count) => {
      let state = createStartedGame(count, 100 + count);
      expect(state.phase).toBe('HOUSE_VIEW');
      expect(state.round?.setAside).toHaveLength(33 - count * 3);

      // Every player marks ready
      for (const p of state.players) {
        expect(p.houseCard).not.toBeNull();
        expect(p.seenHouseCard).toEqual(p.houseCard);
        state = applyActionOrThrow(state, { type: 'READY_HOUSE_VIEW', playerId: p.id });
      }
      expect(state.phase).toBe('DRAFT_PICK_1');

      // Snapshot initial packs to verify passing to the left (seat (i + 1) % n)
      const initialPacks = deepClone(state.round!.draftPacks);
      const chosenPass1: Record<string, string> = {};

      for (const p of state.players) {
        const pack = initialPacks[p.id]!;
        expect(pack).toHaveLength(3);
        chosenPass1[p.id] = pack[0]!.id;
        state = applyActionOrThrow(state, {
          type: 'DRAFT_PICK',
          playerId: p.id,
          cardId: pack[0]!.id,
        });
      }

      expect(state.phase).toBe('DRAFT_PICK_2');

      // Verify each player received the 2 unpicked cards from their right neighbor
      for (let i = 0; i < count; i++) {
        const player = state.players[i]!;
        const rightNeighbor = state.players[(i - 1 + count) % count]!;
        const expectedPassedIds = initialPacks[rightNeighbor.id]!
          .slice(1)
          .map((c) => c.id);
        expect(state.round!.draftPacks[player.id]!.map((c) => c.id)).toEqual(
          expectedPassedIds,
        );
        expect(player.hand.map((c) => c.id)).toEqual([chosenPass1[player.id]]);
      }

      // Pick 2 of 2 -> discard final card -> enter NIGHT_SPY (ANNOUNCE beat)
      const expectedDiscards: string[] = [];
      for (const p of state.players) {
        const pack = state.round!.draftPacks[p.id]!;
        expect(pack).toHaveLength(2);
        expectedDiscards.push(pack[1]!.id);
        state = applyActionOrThrow(state, {
          type: 'DRAFT_PICK',
          playerId: p.id,
          cardId: pack[0]!.id,
        });
      }

      expect(state.phase).toBe('NIGHT_SPY');
      expect(state.round!.nightStep).toBe('ANNOUNCE');
      expect(state.round!.discard.map((c) => c.id)).toEqual(expectedDiscards);
      for (const p of state.players) {
        expect(p.hand).toHaveLength(2);
      }
    },
  );

  it('rejects picking a card not in your draft pack or double-picking', () => {
    let state = createStartedGame(4, 77);
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // HOUSE_VIEW -> DRAFT_PICK_1
    const p1Pack = state.round!.draftPacks['p1']!;
    const p2Pack = state.round!.draftPacks['p2']!;

    const bad = applyAction(state, {
      type: 'DRAFT_PICK',
      playerId: 'p1',
      cardId: p2Pack[0]!.id,
    });
    expect(bad.ok).toBe(false);

    state = applyActionOrThrow(state, {
      type: 'DRAFT_PICK',
      playerId: 'p1',
      cardId: p1Pack[0]!.id,
    });
    const dup = applyAction(state, {
      type: 'DRAFT_PICK',
      playerId: 'p1',
      cardId: p1Pack[1]!.id,
    });
    expect(dup.ok).toBe(false);
  });

  it('auto-picks cleanly on draft timeout without stalling', () => {
    let state = createStartedGame(5, 88);
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> DRAFT_PICK_1
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> DRAFT_PICK_2
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> NIGHT_SPY
    expect(state.phase).toBe('NIGHT_SPY');
    expect(state.round!.discard).toHaveLength(5);
    for (const p of state.players) {
      expect(p.hand).toHaveLength(2);
    }
  });

  it('shuffles seats once on START_GAME while keeping hostId unchanged', () => {
    // Across multiple seeds, seating order should differ from lobby join order at least once
    let sawShuffled = false;
    const joinOrder = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
    for (let seed = 1; seed <= 10; seed++) {
      const state = createStartedGame(8, seed);
      expect(state.hostId).toBe('p1');
      const seatOrder = state.players.map((p) => p.id);
      expect(state.players.map((p) => p.seat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
      if (seatOrder.join(',') !== joinOrder.join(',')) {
        sawShuffled = true;
      }
    }
    expect(sawShuffled).toBe(true);
  });

  it('exposes submissionProgress with waitingOnPlayerIds during Draft (and never hasSubmitted on PublicPlayerView)', () => {
    let state = createStartedGame(4, 33);
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> DRAFT_PICK_1
    const allSeatIds = state.players.map((p) => p.id);
    expect(projectStateForPlayer(state, 'p1').submissionProgress).toEqual({
      submitted: 0,
      total: 4,
      waitingOnPlayerIds: allSeatIds,
    });

    const p1Pack = state.round!.draftPacks['p1']!;
    state = applyActionOrThrow(state, {
      type: 'DRAFT_PICK',
      playerId: 'p1',
      cardId: p1Pack[0]!.id,
    });

    const p2View = projectStateForPlayer(state, 'p2');
    expect(p2View.submissionProgress).toEqual({
      submitted: 1,
      total: 4,
      waitingOnPlayerIds: allSeatIds.filter((id) => id !== 'p1'),
    });
    expect('hasSubmitted' in p2View.players[0]!).toBe(false);
  });

  it('allows only the host to kick players in the lobby and re-indexes seats', () => {
    let state = createStartedGame(4, 15);
    // Cannot kick once game started
    expect(
      applyAction(state, { type: 'KICK_PLAYER', playerId: 'p1', targetPlayerId: 'p2' }).ok,
    ).toBe(false);

    // Fresh lobby test
    let lobby = applyActionOrThrow(
      applyActionOrThrow(
        applyActionOrThrow(
          { ...state, phase: 'LOBBY', round: null, players: [], hostId: null },
          { type: 'JOIN_PLAYER', playerId: 'h1', name: 'Host' },
        ),
        { type: 'JOIN_PLAYER', playerId: 'g1', name: 'Guest 1' },
      ),
      { type: 'JOIN_PLAYER', playerId: 'g2', name: 'Guest 2' },
    );

    // Non-host cannot kick
    expect(
      applyAction(lobby, { type: 'KICK_PLAYER', playerId: 'g1', targetPlayerId: 'g2' }).ok,
    ).toBe(false);
    // Host cannot kick self
    expect(
      applyAction(lobby, { type: 'KICK_PLAYER', playerId: 'h1', targetPlayerId: 'h1' }).ok,
    ).toBe(false);
    // Host kicks g1 -> seats re-indexed
    lobby = applyActionOrThrow(lobby, {
      type: 'KICK_PLAYER',
      playerId: 'h1',
      targetPlayerId: 'g1',
    });
    expect(lobby.players.map((p) => ({ id: p.id, seat: p.seat }))).toEqual([
      { id: 'h1', seat: 0 },
      { id: 'g2', seat: 1 },
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  applyActionOrThrow,
  projectStateForPlayer,
  type GameState,
} from '../index.js';
import { createStartedGame, pickRandomBotActionFromViews } from './test-helpers.js';

function assertEq(actual: unknown, expected: unknown, msg: string): void {
  if (actual !== expected) {
    throw new Error(`${msg}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

function assertDeepEq(actual: unknown, expected: unknown, msg: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

/**
 * Exhaustively verifies that `projectStateForPlayer(state, viewerId)` NEVER leaks:
 * 1. Any other player's unrevealed House card
 * 2. Any other player's unplayed Ninja card (unless legitimately peeked via Mystic)
 * 3. Any opaque Honor token IDs or opponent Honor token values (before GAME_OVER)
 * 4. Any discard card (except active Grave Digger's offeredCards), setAside card, or other player's draftPack
 * 5. A player's own post-Shapeshifter houseCard via seenHouseCard
 * 6. Any private log entry not addressed to viewerId
 */
function assertNoLeaksForViewer(state: GameState, viewerId: string | null): void {
  const view = projectStateForPlayer(state, viewerId);
  const round = state.round;
  const isGameOver = state.phase === 'GAME_OVER';

  // 1. Token IDs and server-only stats must NEVER appear anywhere in the serialized view (excluding log, checked below)
  const { log: viewLog, ...viewWithoutLog } = view;
  const serialized = JSON.stringify(viewWithoutLog);
  if (serialized.includes('"tok-') || serialized.includes('"extra-tok-')) {
    throw new Error(`Leaked opaque token ID to viewer=${String(viewerId)}`);
  }
  if (
    serialized.includes('"matchStats"') ||
    serialized.includes('"eliminations"') ||
    serialized.includes('"lotusRounds"') ||
    serialized.includes('"cardsPlayed"')
  ) {
    throw new Error(`Leaked server-only match stats to viewer=${String(viewerId)}`);
  }

  // 2. Public player records must never leak unrevealed Houses, individual lock state, or pre-GameOver token values
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i]!;
    const pub = view.players[i]!;
    if ('hasSubmitted' in pub) {
      throw new Error(`Individual lock state hasSubmitted leaked on PublicPlayerView`);
    }
    if (!p.houseRevealed) {
      assertEq(pub.revealedHouse, null, `Unrevealed house leaked for ${p.id}`);
    } else {
      assertDeepEq(pub.revealedHouse, p.houseCard, `Revealed house mismatch for ${p.id}`);
    }
    if (!isGameOver) {
      assertEq(pub.finalTokens, null, `Pre-game-over finalTokens leaked for ${p.id}`);
      assertEq(pub.finalScore, null, `Pre-game-over finalScore leaked for ${p.id}`);
    }
  }

  // 2b. waitingOnPlayerIds ONLY allowed in HOUSE_VIEW and DRAFT; NEVER during Night!
  if (state.phase.startsWith('NIGHT_')) {
    if (
      view.submissionProgress &&
      'waitingOnPlayerIds' in view.submissionProgress
    ) {
      throw new Error(
        `waitingOnPlayerIds leaked during Night phase=${state.phase} step=${String(round?.nightStep)}`,
      );
    }
    if (serialized.includes('"waitingOnPlayerIds"')) {
      throw new Error(
        `waitingOnPlayerIds serialized during Night phase=${state.phase} to viewer=${String(viewerId)}`,
      );
    }
  } else if (state.phase === 'HOUSE_VIEW' && round) {
    const expectedWaiting = state.players
      .filter((p) => !round.houseViewReadyIds.includes(p.id))
      .map((p) => p.id);
    assertDeepEq(
      view.submissionProgress?.waitingOnPlayerIds,
      expectedWaiting,
      `HOUSE_VIEW waitingOnPlayerIds mismatch for viewer=${String(viewerId)}`,
    );
  } else if (
    (state.phase === 'DRAFT_PICK_1' || state.phase === 'DRAFT_PICK_2') &&
    round
  ) {
    const expectedWaiting = state.players
      .filter((p) => round.draftPicks[p.id] === undefined)
      .map((p) => p.id);
    assertDeepEq(
      view.submissionProgress?.waitingOnPlayerIds,
      expectedWaiting,
      `${state.phase} waitingOnPlayerIds mismatch for viewer=${String(viewerId)}`,
    );
  }

  // 3. Self view invariants (including Shapeshifter inspection lock -> Covered)
  if (viewerId === null) {
    assertEq(view.self, null, 'Spectator should have self === null');
  } else {
    const me = state.players.find((p) => p.id === viewerId)!;
    if (!view.self) throw new Error(`Missing self view for ${viewerId}`);
    assertEq(
      view.self.houseInspectionLocked,
      me.houseInspectionLocked,
      `houseInspectionLocked mismatch for ${viewerId}`,
    );
    const expectedOwnHouse =
      me.houseRevealed && me.houseCard
        ? me.houseCard
        : me.houseInspectionLocked
          ? null
          : me.seenHouseCard;
    assertDeepEq(
      view.self.seenHouseCard,
      expectedOwnHouse,
      `seenHouseCard mismatch (possible Shapeshifter lock leak) for ${viewerId}`,
    );

    // Knowledge entries must strictly belong to viewerId (never another player's private intel / seat notes)
    const otherKnowledgeIds = new Set<string>();
    for (const other of state.players) {
      if (other.id !== viewerId) {
        for (const k of other.knowledge) otherKnowledgeIds.add(k.id);
      }
    }
    for (const k of view.self.knowledge) {
      if (otherKnowledgeIds.has(k.id)) {
        throw new Error(`Leaked another player's private knowledge ${k.id} to ${viewerId}`);
      }
    }
    for (const otherId of otherKnowledgeIds) {
      if (serialized.includes(`"${otherId}"`)) {
        throw new Error(`Serialized view of ${viewerId} contained another player's intel ID ${otherId}`);
      }
    }
  }

  // 4. Prompt must NEVER expose secret peeks to non-actors (public targetIds are allowed)
  if (round?.pendingAction && viewerId !== round.pendingAction.actorId) {
    const pending = round.pendingAction;
    const expectedTargetIds =
      pending.kind === 'DECIDE_SWAP'
        ? [pending.targetAId, pending.targetBId]
        : pending.kind === 'DECIDE_REVEAL' ||
            pending.kind === 'SPIRIT_MERCHANT_SWAP' ||
            pending.kind === 'SHINOBI_DECIDE_KILL'
          ? [pending.targetId]
          : [];
    assertDeepEq(
      view.prompt,
      {
        kind: 'WAITING_FOR_ACTION',
        actorId: pending.actorId,
        cardKind: pending.card.kind,
        targetIds: expectedTargetIds,
      },
      `Secret action prompt leaked to non-actor ${String(viewerId)}`,
    );
  }
  if (round?.pendingReaction && viewerId !== round.pendingReaction.targetId) {
    assertDeepEq(
      view.prompt,
      {
        kind: 'WAITING_FOR_REACTION',
        attackerId: round.pendingReaction.attackerId,
        targetId: round.pendingReaction.targetId,
        sourceCardKind: round.pendingReaction.sourceCardKind,
      },
      `Secret reaction prompt leaked to non-target ${String(viewerId)}`,
    );
  }

  // 5. Private log entries strictly scoped to viewerId (and never embed raw opaque token IDs)
  let expectedCount = 0;
  for (const e of state.log) {
    const allowed =
      e.visibility === 'PUBLIC' ||
      (viewerId !== null && e.visibility.only.includes(viewerId));
    if (allowed) {
      const projected = viewLog[expectedCount++];
      if (!projected || projected.id !== e.id) {
        throw new Error(`Log projection mismatch at ${e.id} for viewer=${String(viewerId)}`);
      }
      if (viewerId === null && projected.isPrivate) {
        throw new Error(`Private log entry ${e.id} leaked to spectator`);
      }
      if (projected.text.includes('tok-')) {
        throw new Error(`Opaque token ID leaked in log text: ${projected.text}`);
      }
    }
  }
  assertEq(viewLog.length, expectedCount, `Extra log entries leaked to ${String(viewerId)}`);

  // 6. Card IDs that viewer is NOT allowed to know must not appear anywhere in the view
  if (round) {
    const allowedCardIds = new Set<string>();
    for (const rec of round.playedCards) {
      allowedCardIds.add(rec.card.id);
    }
    if (viewerId !== null) {
      const me = state.players.find((p) => p.id === viewerId)!;
      for (const c of me.hand) allowedCardIds.add(c.id);
      for (const c of round.draftPacks[viewerId] ?? []) allowedCardIds.add(c.id);
      for (const k of me.knowledge) {
        if (k.kind === 'MYSTIC_PEEK' && k.ninjaCard) {
          allowedCardIds.add(k.ninjaCard.id);
        }
        if (k.kind === 'GRAVE_DIGGER_PICK') {
          allowedCardIds.add(k.pickedCard.id);
        }
      }
      if (
        round.pendingAction?.kind === 'GRAVE_DIGGER_PICK' &&
        round.pendingAction.actorId === viewerId
      ) {
        for (const c of round.pendingAction.offeredCards) {
          allowedCardIds.add(c.id);
        }
      }
    }

    const checkSecretCard = (cardId: string, source: string) => {
      if (!allowedCardIds.has(cardId) && serialized.includes(`"${cardId}"`)) {
        throw new Error(
          `Secret card "${cardId}" (${source}) leaked to viewer=${String(viewerId)} in phase=${state.phase}`,
        );
      }
    };

    for (const p of state.players) {
      if (p.id !== viewerId) {
        for (const c of p.hand) checkSecretCard(c.id, `${p.id}.hand`);
      }
    }
    for (const [pid, pack] of Object.entries(round.draftPacks)) {
      if (pid !== viewerId) {
        for (const c of pack) checkSecretCard(c.id, `${pid}.draftPack`);
      }
    }
    for (const c of round.discard) checkSecretCard(c.id, 'discard');
    for (const c of round.setAside) checkSecretCard(c.id, 'setAside');
  }
}

describe('Hidden-Information Zero-Leak Audit', () => {
  it('never leaks any secret House, hand, discard, setAside, token, or private log across 120 full games (4-11 players)', () => {
    const totalGames = 120;
    let totalStatesChecked = 0;

    for (let g = 0; g < totalGames; g++) {
      const playerCount = 4 + (g % 8); // 4..11 players
      let state = createStartedGame(playerCount, 10_000 + g);
      let botSeed = 50_000 + g * 17;
      let steps = 0;

      while (state.phase !== 'GAME_OVER') {
        expect(steps).toBeLessThan(1_500);

        // Check every player's projected view AND spectator view at EVERY state transition
        for (const p of state.players) {
          assertNoLeaksForViewer(state, p.id);
        }
        assertNoLeaksForViewer(state, null);
        totalStatesChecked++;

        const { action, nextSeed } = pickRandomBotActionFromViews(state, botSeed, 0.04);
        botSeed = nextSeed;
        state = applyActionOrThrow(state, action, 100_000 + steps * 100);
        steps++;
      }

      // Final GAME_OVER check
      for (const p of state.players) {
        assertNoLeaksForViewer(state, p.id);
      }
      assertNoLeaksForViewer(state, null);
    }

    expect(totalStatesChecked).toBeGreaterThan(5_000);
  }, 60_000);

  it('exposes waitingOnPlayerIds during House view and draft, and NEVER during Night play/pass or reactions', () => {
    let state = createStartedGame(4, 777);

    // HOUSE_VIEW: initially waiting on all 4 players
    expect(projectStateForPlayer(state, 'p1').submissionProgress).toEqual({
      submitted: 0,
      total: 4,
      waitingOnPlayerIds: state.players.map((p) => p.id),
    });

    // After first player readies, they disappear from waitingOnPlayerIds
    const firstId = state.players[0]!.id;
    state = applyActionOrThrow(state, { type: 'READY_HOUSE_VIEW', playerId: firstId });
    expect(projectStateForPlayer(state, firstId).submissionProgress).toEqual({
      submitted: 1,
      total: 4,
      waitingOnPlayerIds: state.players.slice(1).map((p) => p.id),
    });

    // Advance to DRAFT_PICK_1
    for (const p of state.players.slice(1)) {
      state = applyActionOrThrow(state, { type: 'READY_HOUSE_VIEW', playerId: p.id });
    }
    expect(state.phase).toBe('DRAFT_PICK_1');
    const p0Pack = projectStateForPlayer(state, firstId).self!.draftPack!;
    state = applyActionOrThrow(state, {
      type: 'DRAFT_PICK',
      playerId: firstId,
      cardId: p0Pack[0]!.id,
    });
    expect(projectStateForPlayer(state, firstId).submissionProgress).toEqual({
      submitted: 1,
      total: 4,
      waitingOnPlayerIds: state.players.slice(1).map((p) => p.id),
    });

    // Fast-forward to NIGHT_SPY DECLARE
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> DRAFT_PICK_2
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> NIGHT_SPY ANNOUNCE
    state = applyActionOrThrow(state, { type: 'ADVANCE_TIMEOUT' }); // -> NIGHT_SPY DECLARE
    expect(state.phase).toBe('NIGHT_SPY');
    expect(state.round!.nightStep).toBe('DECLARE');

    // One player locks in at Night — submissionProgress MUST be count-only (NO waitingOnPlayerIds!)
    state = applyActionOrThrow(state, {
      type: 'DECLARE_PHASE_CARDS',
      playerId: firstId,
      cardIds: [],
    });
    for (const viewerId of [...state.players.map((p) => p.id), null]) {
      const view = projectStateForPlayer(state, viewerId);
      expect(view.submissionProgress).toEqual({ submitted: 1, total: 4 });
      expect('waitingOnPlayerIds' in view.submissionProgress!).toBe(false);
      expect(JSON.stringify(view)).not.toContain('waitingOnPlayerIds');
    }
  });
});

import type {
  ActivePromptView,
  NightPhase,
  PlayerGameView,
  PlayerKnowledgeEntry,
  PublicLogEntry,
  PublicPlayerView,
  SelfPlayerView,
  SubmissionProgress,
} from '@notn/shared';
import {
  getLivingPlayers,
  getMatchingCardsForPhase,
  getPlayer,
  getReactionCards,
  getValidTargetIds,
  isImmediatelyPlayableFromGraveDigger,
  isNightPhase,
  playerHonorTotal,
} from './helpers.js';
import type { GameState, PendingAction } from './state.js';

function getPublicTargetIdsForPendingAction(pending: PendingAction): string[] {
  switch (pending.kind) {
    case 'DECIDE_SWAP':
      return [pending.targetAId, pending.targetBId];
    case 'DECIDE_REVEAL':
    case 'SPIRIT_MERCHANT_SWAP':
    case 'SHINOBI_DECIDE_KILL':
      return [pending.targetId];
    default:
      return [];
  }
}

function buildPromptView(
  state: GameState,
  viewerId: string | null,
): ActivePromptView | null {
  const round = state.round;
  if (!round) return null;

  if (state.phase === 'HOUSE_VIEW') {
    return {
      kind: 'HOUSE_VIEW',
      ready: viewerId !== null ? round.houseViewReadyIds.includes(viewerId) : true,
    };
  }

  if (state.phase === 'DRAFT_PICK_1' || state.phase === 'DRAFT_PICK_2') {
    return {
      kind: 'DRAFT_PICK',
      pickNumber: state.phase === 'DRAFT_PICK_1' ? 1 : 2,
      alreadyPicked:
        viewerId !== null ? round.draftPicks[viewerId] !== undefined : true,
    };
  }

  if (state.phase === 'HOUSE_REVEAL') {
    return { kind: 'PHASE_BEAT', beat: 'HOUSE_REVEAL' };
  }

  if (state.phase === 'SCORING') {
    return { kind: 'PHASE_BEAT', beat: 'SCORING' };
  }

  if (isNightPhase(state.phase)) {
    const phase: NightPhase = state.phase;
    switch (round.nightStep) {
      case 'ANNOUNCE':
        return { kind: 'PHASE_BEAT', beat: 'ANNOUNCE' };

      case 'PHASE_END':
        return { kind: 'PHASE_BEAT', beat: 'PHASE_END' };

      case 'DECLARE': {
        const me = viewerId !== null ? getPlayer(state, viewerId) : undefined;
        if (!me || !me.alive) {
          return {
            kind: 'DECLARE_PHASE',
            canAct: false,
            alreadyDeclared: true,
            matchingCardIds: [],
          };
        }
        const matching = getMatchingCardsForPhase(me, phase);
        return {
          kind: 'DECLARE_PHASE',
          canAct: true,
          alreadyDeclared: round.declaredCards[me.id] !== undefined,
          matchingCardIds: matching.map((c) => c.id),
        };
      }

      case 'RESOLVE': {
        const pending = round.pendingAction;
        if (!pending) return null;

        // Non-actors NEVER see private peeked cards, but DO see named targets already selected
        if (viewerId !== pending.actorId) {
          return {
            kind: 'WAITING_FOR_ACTION',
            actorId: pending.actorId,
            cardKind: pending.card.kind,
            targetIds: getPublicTargetIdsForPendingAction(pending),
          };
        }

        switch (pending.kind) {
          case 'PICK_TARGET':
            return {
              kind: 'PICK_TARGET',
              cardKind: pending.cardKind,
              validTargetIds: getValidTargetIds(state, pending.actorId, pending.cardKind),
            };
          case 'PICK_TWO_TARGETS':
            return {
              kind: 'PICK_TWO_TARGETS',
              cardKind: 'SHAPESHIFTER',
              validTargetIds: getValidTargetIds(state, pending.actorId, 'SHAPESHIFTER'),
            };
          case 'DECIDE_SWAP':
            return {
              kind: 'DECIDE_SWAP',
              cardKind: 'SHAPESHIFTER',
              targetAId: pending.targetAId,
              targetBId: pending.targetBId,
              houseA: { ...pending.houseA },
              houseB: { ...pending.houseB },
            };
          case 'GRAVE_DIGGER_PICK':
            return {
              kind: 'GRAVE_DIGGER_PICK',
              cardKind: 'GRAVE_DIGGER',
              offeredCards: pending.offeredCards.map((c) => ({ ...c })),
              immediatelyPlayableCardIds: pending.offeredCards
                .filter(isImmediatelyPlayableFromGraveDigger)
                .map((c) => c.id),
            };
          case 'DECIDE_REVEAL':
            return {
              kind: 'DECIDE_REVEAL',
              cardKind: 'TROUBLEMAKER',
              targetId: pending.targetId,
              houseCard: { ...pending.houseCard },
            };
          case 'SPIRIT_MERCHANT_PEEK':
            return {
              kind: 'SPIRIT_MERCHANT_PEEK',
              cardKind: 'SPIRIT_MERCHANT',
              validTargetIds: getValidTargetIds(state, pending.actorId, 'SPIRIT_MERCHANT'),
            };
          case 'SPIRIT_MERCHANT_SWAP': {
            const actor = getPlayer(state, pending.actorId)!;
            const target = getPlayer(state, pending.targetId)!;
            return {
              kind: 'SPIRIT_MERCHANT_SWAP',
              cardKind: 'SPIRIT_MERCHANT',
              targetId: pending.targetId,
              peekedHouse: pending.peekedHouse ? { ...pending.peekedHouse } : null,
              peekedTokenIndex: pending.peekedTokenIndex,
              peekedTokenValue: pending.peekedTokenValue,
              myTokenCount: actor.tokens.length,
              theirTokenCount: target.tokens.length,
            };
          }
          case 'THIEF_STEAL':
            return {
              kind: 'THIEF_STEAL',
              cardKind: 'THIEF',
              validTargetIds: getValidTargetIds(state, pending.actorId, 'THIEF'),
            };
          case 'SHINOBI_DECIDE_KILL':
            return {
              kind: 'SHINOBI_DECIDE_KILL',
              cardKind: 'SHINOBI',
              targetId: pending.targetId,
              houseCard: { ...pending.houseCard },
            };
        }
      }

      case 'REACT': {
        const reaction = round.pendingReaction;
        if (!reaction) return null;

        if (viewerId === reaction.targetId) {
          const target = getPlayer(state, reaction.targetId)!;
          return {
            kind: 'REACT_TO_KILL',
            attackerId: reaction.attackerId,
            sourceCardKind: reaction.sourceCardKind,
            playableReactionCardIds: getReactionCards(target).map((c) => c.id),
          };
        }

        // Other players see that a reaction window is open, NEVER whether target has a react card
        return {
          kind: 'WAITING_FOR_REACTION',
          attackerId: reaction.attackerId,
          targetId: reaction.targetId,
          sourceCardKind: reaction.sourceCardKind,
        };
      }
    }
  }

  return null;
}

function parseKnowledgeSeq(id: string): number {
  const num = Number.parseInt(id.replace('intel-', ''), 10);
  return Number.isFinite(num) ? num : 0;
}

function projectKnowledgeEntry(
  entry: PlayerKnowledgeEntry,
  shapeshifterTargetSeq: Readonly<Record<string, number>>,
): PlayerKnowledgeEntry {
  const seq = parseKnowledgeSeq(entry.id);
  const wasLaterTargeted = (targetId: string): boolean => {
    const ssSeq = shapeshifterTargetSeq[targetId];
    return ssSeq !== undefined && seq < ssSeq;
  };

  switch (entry.kind) {
    case 'SPY_PEEK':
    case 'MYSTIC_PEEK':
    case 'TROUBLEMAKER_PEEK':
    case 'SPIRIT_MERCHANT_HOUSE':
    case 'SHINOBI_PEEK': {
      const stale = wasLaterTargeted(entry.targetId);
      return stale ? { ...entry, seenBeforeSwap: true } : { ...entry };
    }
    case 'SHAPESHIFTER_RESULT': {
      const staleA = wasLaterTargeted(entry.targetAId);
      const staleB = wasLaterTargeted(entry.targetBId);
      return {
        ...entry,
        ...(staleA ? { seenBeforeSwapA: true } : {}),
        ...(staleB ? { seenBeforeSwapB: true } : {}),
      };
    }
    default:
      return { ...entry };
  }
}

/**
 * Strictly projects the authoritative server GameState down to ONLY the data
 * `viewerId` (or `null` for a spectator) is legally allowed to see.
 *
 * Security invariants:
 * - Never includes another player's unrevealed House card.
 * - Never includes another player's unplayed Ninja hand.
 * - Never includes another player's Honor token values (until GAME_OVER).
 * - Never includes discard pile, set-aside cards, other players' draft packs, or tokenBag.
 * - Shows a player's `seenHouseCard`, NOT their post-Shapeshifter `houseCard`.
 */
export function projectStateForPlayer(
  state: GameState,
  viewerId: string | null,
): PlayerGameView {
  const round = state.round;
  const isGameOver = state.phase === 'GAME_OVER';

  const players: PublicPlayerView[] = state.players.map((p) => {
    const playedCards = round
      ? round.playedCards
          .filter((rec) => rec.playerId === p.id)
          .map((rec) => ({ ...rec.card }))
      : [];

    return {
      id: p.id,
      name: p.name,
      seat: p.seat,
      avatarStandee: p.avatarStandee ?? null,
      profileId: p.profileId ?? null,
      connected: p.connected,
      alive: p.alive,
      tokenCount: p.tokens.length,
      revealedHouse:
        p.houseRevealed && p.houseCard ? { ...p.houseCard } : null,
      playedCards,
      handCount: p.hand.length,
      finalTokens: isGameOver ? p.tokens.map((t) => t.value) : null,
      finalScore: isGameOver ? playerHonorTotal(p) : null,
    };
  });

  // Waiting-on player IDs are ONLY shown in HOUSE_VIEW and DRAFT (everyone must act there).
  // Night DECLARE stays count-only (never reveals who has/hasn't locked in).
  let submissionProgress: SubmissionProgress | null = null;
  if (round) {
    if (state.phase === 'HOUSE_VIEW') {
      submissionProgress = {
        submitted: round.houseViewReadyIds.length,
        total: state.players.length,
        waitingOnPlayerIds: state.players
          .filter((p) => !round.houseViewReadyIds.includes(p.id))
          .map((p) => p.id),
      };
    } else if (state.phase === 'DRAFT_PICK_1' || state.phase === 'DRAFT_PICK_2') {
      submissionProgress = {
        submitted: Object.keys(round.draftPicks).length,
        total: state.players.length,
        waitingOnPlayerIds: state.players
          .filter((p) => round.draftPicks[p.id] === undefined)
          .map((p) => p.id),
      };
    } else if (isNightPhase(state.phase) && round.nightStep === 'DECLARE') {
      submissionProgress = {
        submitted: Object.keys(round.declaredCards).length,
        total: getLivingPlayers(state).length,
      };
    }
  }

  let self: SelfPlayerView | null = null;
  if (viewerId !== null) {
    const me = getPlayer(state, viewerId);
    if (me) {
      const canSeeDraftPack =
        round !== null &&
        (state.phase === 'DRAFT_PICK_1' || state.phase === 'DRAFT_PICK_2') &&
        round.draftPicks[me.id] === undefined;

      // Public flip overrides Shapeshifter inspection lock; otherwise locked = Covered (null)
      const visibleOwnHouse =
        me.houseRevealed && me.houseCard
          ? { ...me.houseCard }
          : me.houseInspectionLocked
            ? null
            : me.seenHouseCard
              ? { ...me.seenHouseCard }
              : null;

      self = {
        id: me.id,
        seenHouseCard: visibleOwnHouse,
        houseInspectionLocked: me.houseInspectionLocked,
        hand: me.hand.map((c) => ({ ...c })),
        tokens: me.tokens.map((t) => t.value),
        totalHonor: playerHonorTotal(me),
        knowledge: me.knowledge.map((k) =>
          projectKnowledgeEntry(k, round?.shapeshifterTargetSeq ?? {}),
        ),
        draftPack: canSeeDraftPack
          ? (round.draftPacks[me.id]?.map((c) => ({ ...c })) ?? null)
          : null,
        shapeshifterActedThisRound: round?.shapeshifterActed ?? false,
      };
    }
  }

  const log: PublicLogEntry[] = state.log
    .filter(
      (entry) =>
        entry.visibility === 'PUBLIC' ||
        (viewerId !== null && entry.visibility.only.includes(viewerId)),
    )
    .map((entry) => ({
      id: entry.id,
      round: entry.round,
      phase: entry.phase,
      timestamp: entry.timestamp,
      text: entry.text,
      isPrivate: entry.visibility !== 'PUBLIC',
    }));

  return {
    roomCode: state.roomCode,
    rulesVersion: state.rulesVersion,
    stepId: state.stepId,
    hostId: state.hostId,
    settings: { ...state.settings },
    phase: state.phase,
    nightStep: round?.nightStep ?? null,
    roundNumber: round?.number ?? state.lastRoundSummary?.roundNumber ?? 0,
    deadline: state.deadline,
    paused: state.paused,
    submissionProgress,
    players,
    self,
    prompt: buildPromptView(state, viewerId),
    remainingTokensCount: state.tokenBag.length + state.reserveTokenBag.length,
    discardCount: round?.discard.length ?? 0,
    lastRoundSummary: state.lastRoundSummary
      ? {
          ...state.lastRoundSummary,
          awardedPlayerIds: [...state.lastRoundSummary.awardedPlayerIds],
          revealedHouses: Object.fromEntries(
            Object.entries(state.lastRoundSummary.revealedHouses).map(([k, v]) => [
              k,
              { ...v },
            ]),
          ),
        }
      : null,
    winnerIds: [...state.winnerIds],
    finalStandings: state.finalStandings
      ? state.finalStandings.map((s) => ({ ...s, tokens: [...s.tokens] }))
      : null,
    log,
  };
}

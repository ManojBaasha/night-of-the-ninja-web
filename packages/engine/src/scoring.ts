import type { FinalStanding, HouseCard, RoundSummary } from '@notn/shared';
import {
  appendLog,
  bumpStepId,
  drawHonorToken,
  ensurePlayerMatchStats,
  formatHouseCard,
  getLivingPlayers,
  playerHonorTotal,
  recordCardPlay,
} from './helpers.js';
import type { GameState } from './state.js';

/**
 * Compare sorted ascending rank arrays (where rank 1 is strongest).
 * Returns 'LOTUS' | 'CRANE' | null (null = total tie).
 */
export function compareSurvivingHouseRanks(
  lotusRanks: readonly number[],
  craneRanks: readonly number[],
): 'LOTUS' | 'CRANE' | null {
  const maxLen = Math.max(lotusRanks.length, craneRanks.length);
  for (let i = 0; i < maxLen; i++) {
    const l = lotusRanks[i];
    const c = craneRanks[i];
    if (l === undefined && c === undefined) return null;
    if (l !== undefined && c === undefined) return 'LOTUS';
    if (l === undefined && c !== undefined) return 'CRANE';
    if (l! < c!) return 'LOTUS';
    if (c! < l!) return 'CRANE';
  }
  return null;
}

/**
 * Enters HOUSE_REVEAL: flips ONLY surviving players' Houses (plus surviving Mastermind),
 * preserving any prior public reveals (Thief/Judge/Troublemaker) on dead players without
 * revealing dead players' still-hidden Houses.
 */
export function enterHouseReveal(state: GameState, nowMs: number): void {
  const round = state.round!;
  state.phase = 'HOUSE_REVEAL';
  round.nightStep = null;
  round.pendingAction = null;
  round.pendingReaction = null;
  state.deadline = nowMs + state.settings.revealBeatMs;
  bumpStepId(state);

  const survivors = getLivingPlayers(state);
  for (const survivor of survivors) {
    if (survivor.houseCard) {
      survivor.houseRevealed = true;
    }
  }

  const revealedHouses: Record<string, HouseCard> = {};
  for (const player of state.players) {
    if (player.houseRevealed && player.houseCard) {
      revealedHouses[player.id] = player.houseCard;
    }
  }

  // Check if any living player holds Mastermind
  let mastermindPlayerId: string | null = null;
  let winningHouse: 'LOTUS' | 'CRANE' | null = null;
  let isTotalTie = false;

  for (const survivor of survivors) {
    const mastermindIdx = survivor.hand.findIndex((c) => c.kind === 'MASTERMIND');
    if (mastermindIdx !== -1) {
      const [mastermindCard] = survivor.hand.splice(mastermindIdx, 1);
      if (mastermindCard) {
        round.playedCards.push({
          playerId: survivor.id,
          card: mastermindCard,
          phase: 'HOUSE_REVEAL',
          resolved: true,
        });
        recordCardPlay(state, survivor.id, mastermindCard.kind);
      }
      mastermindPlayerId = survivor.id;
      const house = survivor.houseCard?.house;
      if (house === 'LOTUS' || house === 'CRANE') {
        winningHouse = house;
        appendLog(
          state,
          nowMs,
          `${survivor.name} revealed Mastermind (${formatHouseCard(survivor.houseCard!)})! House ${house === 'LOTUS' ? 'Lotus' : 'Crane'} wins the round!`,
        );
      } else {
        winningHouse = null;
        appendLog(
          state,
          nowMs,
          `${survivor.name} revealed Mastermind as the Ronin! No House wins this round.`,
        );
      }
      break;
    }
  }

  if (mastermindPlayerId === null) {
    const lotusRanks = survivors
      .filter((p) => p.houseCard?.house === 'LOTUS' && p.houseCard.rank !== null)
      .map((p) => p.houseCard!.rank!)
      .sort((a, b) => a - b);

    const craneRanks = survivors
      .filter((p) => p.houseCard?.house === 'CRANE' && p.houseCard.rank !== null)
      .map((p) => p.houseCard!.rank!)
      .sort((a, b) => a - b);

    winningHouse = compareSurvivingHouseRanks(lotusRanks, craneRanks);
    if (winningHouse === null) {
      isTotalTie = true;
      appendLog(
        state,
        nowMs,
        survivors.length > 0
          ? 'House Reveal ended in a total tie! Every surviving player will draw an Honor token.'
          : 'No players survived the Night! No Honor tokens awarded.',
      );
    } else {
      appendLog(
        state,
        nowMs,
        `House ${winningHouse === 'LOTUS' ? 'Lotus' : 'Crane'} wins Round ${round.number}!`,
      );
    }
  }

  // Determine Ronin survival
  const survivingRonin = survivors.find((p) => p.houseCard?.house === 'RONIN');
  const roninWinnerId = survivingRonin ? survivingRonin.id : null;

  // Compute who will receive an Honor token in SCORING (deduplicated, in seat order)
  const awardedSet = new Set<string>();
  if (winningHouse !== null) {
    for (const p of state.players) {
      if (p.houseCard?.house === winningHouse) {
        awardedSet.add(p.id);
      }
    }
    if (roninWinnerId) {
      awardedSet.add(roninWinnerId);
    }
  } else if (mastermindPlayerId !== null) {
    // Ronin Mastermind: no House wins, Ronin still scores for surviving
    if (roninWinnerId) {
      awardedSet.add(roninWinnerId);
    }
  } else if (isTotalTie) {
    // Total tie: every surviving player draws 1 Honor token (Ronin draws 1 total)
    for (const s of survivors) {
      awardedSet.add(s.id);
    }
  }

  const awardedPlayerIds = state.players
    .filter((p) => awardedSet.has(p.id))
    .map((p) => p.id);

  // Record server-only round stats (survival & House rounds/wins)
  for (const player of state.players) {
    const stats = ensurePlayerMatchStats(state, player.id);
    stats.roundsPlayed += 1;
    if (player.alive) {
      stats.roundsSurvived += 1;
    }
    const house = player.houseCard?.house;
    if (house === 'LOTUS') {
      stats.lotusRounds += 1;
      if (winningHouse === 'LOTUS') stats.lotusWins += 1;
    } else if (house === 'CRANE') {
      stats.craneRounds += 1;
      if (winningHouse === 'CRANE') stats.craneWins += 1;
    } else if (house === 'RONIN') {
      stats.roninRounds += 1;
      if (roninWinnerId === player.id) stats.roninWins += 1;
    }
  }

  const summary: RoundSummary = {
    roundNumber: round.number,
    winningHouse,
    isTotalTie,
    mastermindPlayerId,
    roninWinnerId,
    awardedPlayerIds,
    revealedHouses,
  };

  state.lastRoundSummary = summary;
}

/**
 * Enters SCORING: distributes Honor tokens to awarded players and evaluates the 10+ Honor win check.
 * Per FAQ, the win check ONLY happens at end of round, never mid-round.
 */
export function enterScoring(state: GameState, nowMs: number): void {
  const summary = state.lastRoundSummary;
  state.phase = 'SCORING';
  state.deadline = nowMs + state.settings.scoringBeatMs;
  bumpStepId(state);

  if (summary) {
    for (const pid of summary.awardedPlayerIds) {
      const player = state.players.find((p) => p.id === pid);
      if (!player) continue;
      const token = drawHonorToken(state);
      if (token) {
        player.tokens.push(token);
        appendLog(
          state,
          nowMs,
          `You drew a ${token.value}-point Honor token (total: ${playerHonorTotal(player)}).`,
          { only: [player.id] },
        );
      }
    }

    if (summary.awardedPlayerIds.length > 0) {
      const names = summary.awardedPlayerIds
        .map((id) => state.players.find((p) => p.id === id)?.name ?? id)
        .join(', ');
      appendLog(state, nowMs, `Honor tokens awarded to: ${names}.`);
    }
  }

  // End-of-round win check
  const threshold = state.settings.winningHonorScore;
  const qualifying = state.players.filter((p) => playerHonorTotal(p) >= threshold);
  if (qualifying.length > 0) {
    const maxScore = Math.max(...qualifying.map(playerHonorTotal));
    state.winnerIds = qualifying
      .filter((p) => playerHonorTotal(p) === maxScore)
      .map((p) => p.id);
  }
}

export function computeFinalStandings(state: GameState): FinalStanding[] {
  const ranked = state.players
    .map((p) => ({
      playerId: p.id,
      name: p.name,
      seat: p.seat,
      score: playerHonorTotal(p),
      tokens: p.tokens.map((t) => t.value),
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.seat - b.seat;
    });

  const standings: FinalStanding[] = [];
  let prevScore: number | null = null;
  let prevPlace = 1;

  for (let i = 0; i < ranked.length; i++) {
    const entry = ranked[i]!;
    const place = prevScore !== null && entry.score === prevScore ? prevPlace : i + 1;
    prevScore = entry.score;
    prevPlace = place;
    standings.push({
      playerId: entry.playerId,
      name: entry.name,
      place,
      score: entry.score,
      tokens: entry.tokens,
    });
  }

  return standings;
}

export function finishScoring(state: GameState, nowMs: number): 'GAME_OVER' | 'NEXT_ROUND' {
  if (state.winnerIds.length > 0) {
    state.phase = 'GAME_OVER';
    state.deadline = null;
    bumpStepId(state);

    // Compute competition standings (1, 1, 3) before scrubbing terminal state
    state.finalStandings = computeFinalStandings(state);

    // Sync non-self kill counts into server-only matchStats before terminal state scrub
    for (const p of state.players) {
      const stats = ensurePlayerMatchStats(state, p.id);
      stats.kills = state.eliminations[p.id] ?? 0;
    }

    const winnerNames = state.winnerIds
      .map((id) => {
        const p = state.players.find((pl) => pl.id === id);
        return p ? `${p.name} (${playerHonorTotal(p)} Honor)` : id;
      })
      .join(' & ');
    appendLog(state, nowMs, `Game over! Winner: ${winnerNames}.`);

    // Terminal state scrub: discard hidden cards, private observations, private logs, and RNG entropy
    state.rngSeed = 0;
    state.tokenBag = [];
    state.reserveTokenBag = [];
    state.round = null;
    state.log = state.log.filter((e) => e.visibility === 'PUBLIC');
    for (const p of state.players) {
      p.hand = [];
      p.knowledge = [];
      p.seenHouseCard = null;
      p.houseInspectionLocked = false;
      if (!p.houseRevealed) {
        p.houseCard = null;
      }
    }

    return 'GAME_OVER';
  }
  return 'NEXT_ROUND';
}

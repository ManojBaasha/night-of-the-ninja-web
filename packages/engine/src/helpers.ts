import type {
  GamePhase,
  HonorToken,
  HonorTokenValue,
  HouseCard,
  LogVisibility,
  NightPhase,
  NinjaCard,
  NinjaCardCategory,
  NinjaCardKind,
  PlayerKnowledgeEntry,
} from '@notn/shared';
import { shuffle } from './rng.js';
import type { GameState, PlayerMatchStats, PlayerState } from './state.js';

export const NIGHT_PHASE_ORDER: readonly NightPhase[] = [
  'NIGHT_SPY',
  'NIGHT_MYSTIC',
  'NIGHT_TRICKSTER',
  'NIGHT_BLIND_ASSASSIN',
  'NIGHT_SHINOBI',
];

export function isNightPhase(phase: GamePhase): phase is NightPhase {
  return (NIGHT_PHASE_ORDER as readonly string[]).includes(phase);
}

export function nightPhaseToCategory(phase: NightPhase): NinjaCardCategory {
  switch (phase) {
    case 'NIGHT_SPY':
      return 'SPY';
    case 'NIGHT_MYSTIC':
      return 'MYSTIC';
    case 'NIGHT_TRICKSTER':
      return 'TRICKSTER';
    case 'NIGHT_BLIND_ASSASSIN':
      return 'BLIND_ASSASSIN';
    case 'NIGHT_SHINOBI':
      return 'SHINOBI';
  }
}

export function nextNightPhase(phase: NightPhase): NightPhase | null {
  const idx = NIGHT_PHASE_ORDER.indexOf(phase);
  if (idx < 0 || idx >= NIGHT_PHASE_ORDER.length - 1) return null;
  return NIGHT_PHASE_ORDER[idx + 1] ?? null;
}

export function isImmediatelyPlayableFromGraveDigger(card: NinjaCard): boolean {
  return card.category !== 'REACTION' && card.category !== 'REVEAL';
}

export function getPlayer(state: GameState, playerId: string): PlayerState | undefined {
  return state.players.find((p) => p.id === playerId);
}

export function getLivingPlayers(state: GameState): PlayerState[] {
  return state.players.filter((p) => p.alive);
}

export function getMatchingCardsForPhase(
  player: PlayerState,
  phase: NightPhase,
): NinjaCard[] {
  const category = nightPhaseToCategory(phase);
  return player.hand.filter((c) => c.category === category);
}

export function getReactionCards(player: PlayerState): NinjaCard[] {
  return player.hand.filter(
    (c) => c.kind === 'MIRROR_MONK' || c.kind === 'MARTYR',
  );
}

export function formatHouseCard(card: HouseCard): string {
  if (card.house === 'RONIN') return 'Ronin';
  const label = card.house === 'LOTUS' ? 'Lotus' : 'Crane';
  return `${label} ${card.rank}`;
}

export function bumpStepId(state: GameState): void {
  state.stepId = `step-${state.nextSeq++}`;
}

/**
 * Computes deadline for an interactive player decision step.
 * Returns null when room timers are disabled so the game waits without auto-timing out.
 */
export function playerStepDeadline(
  state: GameState,
  nowMs: number,
  durationMs: number,
): number | null {
  return state.settings.timersEnabled ? nowMs + durationMs : null;
}

export function appendLog(
  state: GameState,
  nowMs: number,
  text: string,
  visibility: LogVisibility = 'PUBLIC',
): void {
  const id = `log-${state.nextSeq++}`;
  state.log.push({
    id,
    round: state.round?.number ?? 0,
    phase: state.phase,
    timestamp: nowMs,
    text,
    visibility,
  });
}

export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

export function deepClone<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => deepClone(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      out[key] = deepClone((value as Record<string, unknown>)[key]);
    }
  }
  return out as T;
}

export function addKnowledge(
  state: GameState,
  player: PlayerState,
  entry: DistributiveOmit<PlayerKnowledgeEntry, 'id' | 'round'>,
): PlayerKnowledgeEntry {
  const id = `intel-${state.nextSeq++}`;
  const round = state.round?.number ?? 0;
  const full = { ...entry, id, round } as PlayerKnowledgeEntry;
  player.knowledge.push(full);
  return full;
}

const RESERVE_BATCH_VALUES: readonly HonorTokenValue[] = [2, 2, 3, 3, 4];

/**
 * Draws 1 Honor token from the primary 35-token bag, then the 5-token reserve bag.
 * If both bags are ever exhausted (e.g. an 11-player game with a high winning Honor target
 * up to 30), deterministically mints and shuffles a fresh [2, 2, 3, 3, 4] reserve batch
 * so the bag never runs dry.
 */
export function drawHonorToken(state: GameState): HonorToken {
  if (state.tokenBag.length > 0) {
    return state.tokenBag.shift()!;
  }
  if (state.reserveTokenBag.length === 0) {
    const freshBatch: HonorToken[] = RESERVE_BATCH_VALUES.map((value) => ({
      id: `extra-tok-${state.nextSeq++}`,
      value,
    }));
    const shuffled = shuffle(freshBatch, state.rngSeed);
    state.rngSeed = shuffled.nextSeed;
    state.reserveTokenBag.push(...shuffled.items);
  }
  return state.reserveTokenBag.shift()!;
}

export function playerHonorTotal(player: PlayerState): number {
  return player.tokens.reduce((sum, tok) => sum + tok.value, 0);
}

export function getValidTargetIds(
  state: GameState,
  actorId: string,
  cardKind:
    | 'SPY'
    | 'MYSTIC'
    | 'SHAPESHIFTER'
    | 'TROUBLEMAKER'
    | 'SPIRIT_MERCHANT'
    | 'THIEF'
    | 'JUDGE'
    | 'BLIND_ASSASSIN'
    | 'SHINOBI',
): string[] {
  const actor = getPlayer(state, actorId);
  if (!actor) return [];

  switch (cardKind) {
    // Info-gathering cards can inspect any other player (dead players still keep hidden Houses)
    case 'SPY':
    case 'MYSTIC':
    case 'TROUBLEMAKER':
    case 'SPIRIT_MERCHANT':
      return state.players.filter((p) => p.id !== actorId).map((p) => p.id);

    // Shapeshifter says "two players" (may include self or any other player, alive or dead)
    case 'SHAPESHIFTER':
      return state.players.map((p) => p.id);

    // Thief can take a token from any other player who strictly has more tokens than actor
    case 'THIEF':
      return state.players
        .filter((p) => p.id !== actorId && p.tokens.length > actor.tokens.length)
        .map((p) => p.id);

    // Cards worded "a player" permit self-targeting (must be living for kills)
    case 'JUDGE':
    case 'BLIND_ASSASSIN':
    case 'SHINOBI':
      return state.players
        .filter((p) => p.alive)
        .map((p) => p.id);
  }
}

export function ensurePlayerMatchStats(
  state: GameState,
  playerId: string,
): PlayerMatchStats {
  let stats = state.matchStats[playerId];
  if (!stats) {
    stats = {
      roundsPlayed: 0,
      roundsSurvived: 0,
      kills: 0,
      lotusRounds: 0,
      lotusWins: 0,
      craneRounds: 0,
      craneWins: 0,
      roninRounds: 0,
      roninWins: 0,
      cardsPlayed: {},
    };
    state.matchStats[playerId] = stats;
  }
  return stats;
}

export function recordCardPlay(
  state: GameState,
  playerId: string,
  kind: NinjaCardKind,
): void {
  const stats = ensurePlayerMatchStats(state, playerId);
  stats.cardsPlayed[kind] = (stats.cardsPlayed[kind] ?? 0) + 1;
}

export function getPhaseLabel(phase: NightPhase): string {
  switch (phase) {
    case 'NIGHT_SPY':
      return 'Spy';
    case 'NIGHT_MYSTIC':
      return 'Mystic';
    case 'NIGHT_TRICKSTER':
      return 'Trickster';
    case 'NIGHT_BLIND_ASSASSIN':
      return 'Blind Assassin';
    case 'NIGHT_SHINOBI':
      return 'Shinobi';
  }
}

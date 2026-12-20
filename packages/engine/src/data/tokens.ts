import type { HonorToken, HonorTokenValue } from '@notn/shared';
import { shuffle } from '../rng.js';

export type HonorTokenDistribution = Record<HonorTokenValue, number>;

/**
 * Configurable default distribution for the 35 Honor tokens in the box.
 *
 * TODO(provisional): Currently set to 14×2, 14×3, 7×4 based on a July 2022
 * BoardGameGeek player answer (not an official publisher manifest).
 * Verify against the physical box / publisher sheet and update here if needed.
 *
 * Sum: 14 + 14 + 7 = 35 tokens (98 total points).
 */
export const DEFAULT_HONOR_TOKEN_DISTRIBUTION: HonorTokenDistribution = {
  2: 14,
  3: 14,
  4: 7,
};

/**
 * The "+ 5 extra" spare Honor tokens listed in Box Contents (Page 1),
 * kept as a reserve bag if all 35 primary tokens are ever drawn in a long game.
 *
 * TODO(provisional): 2×2, 2×3, 1×4 (14 points). Combined with the 35 primary
 * tokens (98 + 14 = 112 pts > 11 * 9 = 99), this mathematically guarantees
 * an 11-player game can never exhaust tokens before someone reaches 10 points.
 */
export const DEFAULT_EXTRA_HONOR_TOKEN_DISTRIBUTION: HonorTokenDistribution = {
  2: 2,
  3: 2,
  4: 1,
};

export const EXPECTED_PRIMARY_TOKEN_COUNT = 35;
export const EXPECTED_EXTRA_TOKEN_COUNT = 5;

export function validateTokenDistributions(
  primaryDistribution: HonorTokenDistribution,
  extraDistribution: HonorTokenDistribution,
): void {
  const values: HonorTokenValue[] = [2, 3, 4];
  let primaryTotal = 0;
  let extraTotal = 0;
  for (const v of values) {
    const pCount = primaryDistribution[v];
    const eCount = extraDistribution[v];
    if (!Number.isInteger(pCount) || pCount < 0) {
      throw new Error(`Invalid primary Honor token count for value ${v}: ${String(pCount)}`);
    }
    if (!Number.isInteger(eCount) || eCount < 0) {
      throw new Error(`Invalid extra Honor token count for value ${v}: ${String(eCount)}`);
    }
    primaryTotal += pCount;
    extraTotal += eCount;
  }
  if (primaryTotal !== EXPECTED_PRIMARY_TOKEN_COUNT) {
    throw new Error(
      `Invalid Honor token manifest: expected ${EXPECTED_PRIMARY_TOKEN_COUNT} primary tokens, got ${primaryTotal}`,
    );
  }
  if (extraTotal !== EXPECTED_EXTRA_TOKEN_COUNT) {
    throw new Error(
      `Invalid Honor token manifest: expected ${EXPECTED_EXTRA_TOKEN_COUNT} extra tokens, got ${extraTotal}`,
    );
  }
}

export function buildHonorTokens(
  distribution: HonorTokenDistribution,
  idPrefix = 'tok',
): HonorToken[] {
  const tokens: HonorToken[] = [];
  let seq = 1;
  const values: HonorTokenValue[] = [2, 3, 4];
  for (const value of values) {
    const count = distribution[value];
    for (let i = 0; i < count; i++) {
      tokens.push({ id: `${idPrefix}-${seq++}`, value });
    }
  }
  return tokens;
}

export function createShuffledTokenBags(
  seed: number,
  primaryDistribution: HonorTokenDistribution = DEFAULT_HONOR_TOKEN_DISTRIBUTION,
  extraDistribution: HonorTokenDistribution = DEFAULT_EXTRA_HONOR_TOKEN_DISTRIBUTION,
): { primaryBag: HonorToken[]; reserveBag: HonorToken[]; nextSeed: number } {
  validateTokenDistributions(primaryDistribution, extraDistribution);
  const primary = shuffle(buildHonorTokens(primaryDistribution, 'tok'), seed);
  const reserve = shuffle(
    buildHonorTokens(extraDistribution, 'extra-tok'),
    primary.nextSeed,
  );
  return {
    primaryBag: primary.items,
    reserveBag: reserve.items,
    nextSeed: reserve.nextSeed,
  };
}

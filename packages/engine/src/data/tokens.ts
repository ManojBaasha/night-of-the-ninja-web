import type { HonorToken, HonorTokenValue } from '@notn/shared';
import { shuffle } from '../rng.js';

export type HonorTokenDistribution = Record<HonorTokenValue, number>;

/**
 * Configurable default distribution for the 35 Honor tokens in the box.
 * Update these numbers once the physical box split is confirmed.
 *
 * Sum: 15 + 13 + 7 = 35 tokens (97 total points).
 */
export const DEFAULT_HONOR_TOKEN_DISTRIBUTION: HonorTokenDistribution = {
  2: 15,
  3: 13,
  4: 7,
};

/**
 * The "+ 5 extra" spare Honor tokens listed in Box Contents (Page 1),
 * kept as a reserve bag if all 35 primary tokens are ever drawn in a long game.
 * Combined with the 35 primary tokens (97 + 14 = 111 pts > 11 * 9 = 99),
 * this mathematically guarantees an 11-player game can never exhaust tokens
 * before someone reaches 10 points.
 */
export const DEFAULT_EXTRA_HONOR_TOKEN_DISTRIBUTION: HonorTokenDistribution = {
  2: 2,
  3: 2,
  4: 1,
};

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

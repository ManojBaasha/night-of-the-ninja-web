/**
 * Deterministic Mulberry32 PRNG helpers.
 * All randomness in the engine flows through GameState.rngSeed so replays
 * and tests are 100% reproducible and JSON-serializable.
 */

export function nextFloat(seed: number): { value: number; nextSeed: number } {
  let t = (seed + 0x6d2b79f5) | 0;
  const nextSeed = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextSeed };
}

export function nextInt(
  seed: number,
  maxExclusive: number,
): { value: number; nextSeed: number } {
  if (maxExclusive <= 0) {
    throw new Error(`maxExclusive must be positive, got ${maxExclusive}`);
  }
  const { value, nextSeed } = nextFloat(seed);
  return { value: Math.floor(value * maxExclusive), nextSeed };
}

export function shuffle<T>(
  items: readonly T[],
  seed: number,
): { items: T[]; nextSeed: number } {
  const arr = [...items];
  let currentSeed = seed;
  for (let i = arr.length - 1; i > 0; i--) {
    const res = nextInt(currentSeed, i + 1);
    currentSeed = res.nextSeed;
    const j = res.value;
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return { items: arr, nextSeed: currentSeed };
}

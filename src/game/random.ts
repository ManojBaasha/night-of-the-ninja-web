// Reproducible entropy stream for the pure reducer. The 128-bit state is stored
// in canonical match state and never leaves the server. Production seeds come
// from server cryptographic randomness through the adapter.

export type Rng = [number, number, number, number];

function cyrb128(input: string): Rng {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < input.length; i++) {
    const k = input.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export function seedRng(seed: string): Rng {
  if (!seed) throw new Error("Entropy seed must be non-empty");
  const rng = cyrb128(seed);
  // Discard early outputs so similar seeds diverge.
  for (let i = 0; i < 12; i++) nextUint32(rng);
  return rng;
}

/** Mixes fresh entropy into an existing stream without discarding its history. */
export function reseed(rng: Rng, seed: string): Rng {
  return seedRng(`${rng.join(":")}|${seed}`);
}

/** sfc32. Mutates the stream in place and returns an unsigned 32-bit value. */
export function nextUint32(rng: Rng): number {
  let [a, b, c, d] = rng;
  a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
  const t = (((a + b) >>> 0) + d) >>> 0;
  d = (d + 1) >>> 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) >>> 0;
  c = ((c << 21) | (c >>> 11)) >>> 0;
  c = (c + t) >>> 0;
  rng[0] = a >>> 0; rng[1] = b; rng[2] = c; rng[3] = d;
  return t;
}

/** Uniform integer in [0, limit) using rejection sampling. */
export function below(rng: Rng, limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > 2 ** 32) throw new Error("Invalid random limit");
  const span = 2 ** 32;
  const ceiling = span - (span % limit);
  for (;;) {
    const value = nextUint32(rng);
    if (value < ceiling) return value % limit;
  }
}

/** Fisher–Yates shuffle returning a new array. */
export function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = below(rng, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

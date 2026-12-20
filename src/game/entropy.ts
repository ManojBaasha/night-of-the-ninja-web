import { createHmac } from "node:crypto";

// A reproducible stream addressed by absolute position. The reducer persists
// the cursor with the match so retries never resample and the same inputs
// replay identically. Production keys come from server cryptographic
// randomness; the key never enters match state.
export interface Entropy {
  readonly streamId: string;
  word(index: number): number;
}

const WORDS_PER_BLOCK = 8;

export function createHmacEntropy(streamId: string, key: string | Uint8Array): Entropy {
  if (!streamId) throw new Error("Entropy stream needs an id");
  let cachedBlock = -1;
  let cached: Uint32Array = new Uint32Array(WORDS_PER_BLOCK);
  return {
    streamId,
    word(index: number) {
      if (!Number.isSafeInteger(index) || index < 0) throw new Error("Invalid entropy index");
      const block = Math.floor(index / WORDS_PER_BLOCK);
      if (block !== cachedBlock) {
        const digest = createHmac("sha256", key).update(`${streamId}\u0000${block}`).digest();
        cached = new Uint32Array(WORDS_PER_BLOCK);
        for (let i = 0; i < WORDS_PER_BLOCK; i++) cached[i] = digest.readUInt32BE(i * 4);
        cachedBlock = block;
      }
      return cached[index % WORDS_PER_BLOCK];
    },
  };
}

export type EntropyCursor = { streamId: string; cursor: number };

// Mutable view over an entropy stream bound to a cloned match cursor.
export class Rng {
  constructor(private readonly entropy: Entropy, private readonly position: EntropyCursor) {
    if (entropy.streamId !== position.streamId) throw new Error("Entropy stream mismatch");
  }

  next(): number {
    const value = this.entropy.word(this.position.cursor) >>> 0;
    this.position.cursor += 1;
    return value;
  }

  // Exact uniform integer in [0, limit) by rejection sampling.
  below(limit: number): number {
    if (!Number.isInteger(limit) || limit <= 0 || limit > 0x100000000) throw new Error("Invalid bound");
    if (limit === 1) return 0;
    const ceiling = Math.floor(0x100000000 / limit) * limit;
    for (;;) {
      const value = this.next();
      if (value < ceiling) return value % limit;
    }
  }

  shuffle<T>(items: readonly T[]): T[] {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = this.below(i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  hex(words: number): string {
    let out = "";
    for (let i = 0; i < words; i++) out += this.next().toString(16).padStart(8, "0");
    return out;
  }
}

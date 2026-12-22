/**
 * Deterministic randomness for the simulator.
 * Each delivery gets its own generator from (scriptSeed, deliveryNo), so the match can be replayed exactly after a
 * Worker restart, and the same script produces the same balls (which keeps the commentary cache useful).
 */

/** Mixes two 32-bit integers into a well-distributed seed (murmur3 finalizer). */
export function hash32(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b + 0x632be5ab) | 0, 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Small, fast PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function rngFor(scriptSeed: number, deliveryNo: number): () => number {
  return mulberry32(hash32(scriptSeed, deliveryNo));
}

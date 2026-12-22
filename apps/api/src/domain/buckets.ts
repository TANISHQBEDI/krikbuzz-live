import { BUCKETS, type Bucket } from '@krikbuzz/shared';

/** Runs scored in an over (bat + extras) → the bucket fans predicted on. */
export function bucketFor(runs: number): Bucket {
  if (!Number.isInteger(runs) || runs < 0) throw new RangeError(`invalid runs: ${runs}`);
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * Exact bucket = 10 points, adjacent bucket ("the next one") = 3, otherwise 0.
 * Adjacent means one step apart in 0-5 → 6-10 → 11+, so 6-10 is adjacent to both others.
 */
export function pointsFor(predicted: Bucket, actual: Bucket): 0 | 3 | 10 {
  const distance = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actual));
  if (distance === 0) return 10;
  if (distance === 1) return 3;
  return 0;
}

export function isBucket(value: unknown): value is Bucket {
  return typeof value === 'string' && (BUCKETS as readonly string[]).includes(value);
}

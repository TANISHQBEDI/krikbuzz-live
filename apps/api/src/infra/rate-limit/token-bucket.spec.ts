import { TokenBucket } from './token-bucket.js';

describe('TokenBucket', () => {
  it('allows a burst up to capacity, then refills at the configured rate', () => {
    let t = 0;
    const bucket = new TokenBucket(3, 60, () => t); // 1 token per second
    expect([bucket.tryTake(), bucket.tryTake(), bucket.tryTake(), bucket.tryTake()]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    t = 999;
    expect(bucket.tryTake()).toBe(false);
    t = 1000;
    expect(bucket.tryTake()).toBe(true);
    t = 60_000;
    expect([bucket.tryTake(), bucket.tryTake(), bucket.tryTake(), bucket.tryTake()]).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('pauseFor blocks even with tokens left', () => {
    let t = 0;
    const bucket = new TokenBucket(5, 60, () => t);
    bucket.pauseFor(30_000);
    expect(bucket.tryTake()).toBe(false);
    t = 30_000;
    expect(bucket.tryTake()).toBe(true);
  });

  it('a daily cap stops it for the rest of the UTC day, then resets', () => {
    let t = Date.parse('2026-12-22T10:00:00Z');
    const bucket = new TokenBucket(10, 600, () => t, 3);
    expect([1, 2, 3, 4].map(() => bucket.tryTake())).toEqual([true, true, true, false]);
    t = Date.parse('2026-12-22T23:59:00Z');
    expect(bucket.tryTake()).toBe(false);
    t = Date.parse('2026-12-23T00:00:01Z');
    expect(bucket.tryTake()).toBe(true);
  });

  it('a zero rate means no LLM commentary at all', () => {
    expect(new TokenBucket(0, 0).tryTake()).toBe(false);
  });
});

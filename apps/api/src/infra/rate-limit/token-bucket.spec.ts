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

  it('a zero rate means no LLM commentary at all', () => {
    expect(new TokenBucket(0, 0).tryTake()).toBe(false);
  });
});

import { bucketFor, isBucket, pointsFor } from './buckets.js';

describe('bucketFor', () => {
  it.each([
    [0, '0-5'],
    [5, '0-5'],
    [6, '6-10'],
    [10, '6-10'],
    [11, '11+'],
    [36, '11+'],
  ] as const)('%i runs → %s', (runs, bucket) => {
    expect(bucketFor(runs)).toBe(bucket);
  });

  it('rejects negative or fractional runs', () => {
    expect(() => bucketFor(-1)).toThrow(RangeError);
    expect(() => bucketFor(2.5)).toThrow(RangeError);
  });
});

describe('pointsFor', () => {
  it('gives 10 for the exact bucket', () => {
    expect(pointsFor('0-5', '0-5')).toBe(10);
    expect(pointsFor('11+', '11+')).toBe(10);
  });

  it('gives 3 for an adjacent bucket, in both directions', () => {
    expect(pointsFor('0-5', '6-10')).toBe(3);
    expect(pointsFor('11+', '6-10')).toBe(3);
    expect(pointsFor('6-10', '0-5')).toBe(3);
    expect(pointsFor('6-10', '11+')).toBe(3);
  });

  it('gives 0 when two buckets apart', () => {
    expect(pointsFor('0-5', '11+')).toBe(0);
    expect(pointsFor('11+', '0-5')).toBe(0);
  });
});

describe('isBucket', () => {
  it('accepts only the three contract values', () => {
    expect(isBucket('6-10')).toBe(true);
    expect(isBucket('11')).toBe(false);
    expect(isBucket(7)).toBe(false);
  });
});

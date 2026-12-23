import type { BallMessage } from '@krikbuzz/shared';
import { describe, expect, it } from 'vitest';
import { ballLabel, ballTone } from './ball-format';
import { backoffMs } from './use-match-feed';

const b = (p: Partial<BallMessage>) =>
  ({ runs: 0, extras: 0, extraType: null, wicket: null, isLegal: true, ...p }) as BallMessage;

describe('ball chips', () => {
  it.each([
    [{ runs: 0 }, '•', 'dot'],
    [{ runs: 2 }, '2', 'runs'],
    [{ runs: 4 }, '4', 'four'],
    [{ runs: 6 }, '6', 'six'],
    [{ wicket: { kind: 'bowled', playerOut: 'X' } }, 'W', 'wicket'],
    [{ extras: 1, extraType: 'wide', isLegal: false }, 'wd', 'extra'],
    [{ extras: 5, extraType: 'wide', isLegal: false }, '5wd', 'extra'],
    [{ runs: 4, extras: 1, extraType: 'noball', isLegal: false }, '5nb', 'extra'],
    [{ extras: 4, extraType: 'bye' }, '4b', 'runs'],
    [{ extras: 1, extraType: 'legbye' }, '1lb', 'runs'],
  ] as const)('%o → %s (%s)', (p, label, tone) => {
    expect(ballLabel(b(p as Partial<BallMessage>))).toBe(label);
    expect(ballTone(b(p as Partial<BallMessage>))).toBe(tone);
  });

  it('four byes are not a FOUR boundary', () => {
    expect(ballTone(b({ extras: 4, extraType: 'bye' }))).not.toBe('four');
  });
});

describe('reconnect backoff', () => {
  it('doubles from 0.5 s and caps at 10 s, plus up to 50 % jitter', () => {
    const none = () => 0;
    expect([0, 1, 2, 3, 4, 5, 10].map((n) => backoffMs(n, none))).toEqual([
      500, 1000, 2000, 4000, 8000, 10000, 10000,
    ]);
    expect(backoffMs(0, () => 0.999)).toBe(750);
    expect(backoffMs(10, () => 0.999)).toBe(14995);
  });
});

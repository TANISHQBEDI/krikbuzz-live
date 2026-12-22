import { applyBall, EMPTY_SCORE, oversText, projectScore, runRate, toSnapshot } from './scoreboard.js';

const ball = (o: Partial<Parameters<typeof applyBall>[1]> = {}) => ({
  runsBat: 0,
  extras: 0,
  extraType: null,
  wicketKind: null,
  ...o,
});

describe('scoreboard projection', () => {
  it('counts bat runs, extras and wickets', () => {
    const s = projectScore([
      ball({ runsBat: 4 }),
      ball({ extras: 1, extraType: 'legbye' }),
      ball({ wicketKind: 'bowled' }),
    ]);
    expect(s).toEqual({ runs: 5, wickets: 1, legalBalls: 3 });
  });

  it('wides and no-balls add runs but not legal balls', () => {
    const s = projectScore([
      ball({ extras: 1, extraType: 'wide' }),
      ball({ runsBat: 4, extras: 1, extraType: 'noball' }),
      ball({ runsBat: 1 }),
    ]);
    expect(s).toEqual({ runs: 7, wickets: 0, legalBalls: 1 });
  });

  it('byes and leg-byes are legal balls', () => {
    expect(projectScore([ball({ extras: 2, extraType: 'bye' })]).legalBalls).toBe(1);
  });

  it('does not mutate the previous score', () => {
    const before = { ...EMPTY_SCORE };
    applyBall(before, ball({ runsBat: 6 }));
    expect(before).toEqual(EMPTY_SCORE);
  });
});

describe('oversText', () => {
  it.each([
    [0, '0.0'],
    [5, '0.5'],
    [6, '1.0'],
    [27, '4.3'],
    [120, '20.0'],
  ])('%i legal balls → %s', (balls, text) => {
    expect(oversText(balls)).toBe(text);
  });
});

describe('runRate / snapshot', () => {
  it('is runs per over to 2 decimals, 0 before the first legal ball', () => {
    expect(runRate(0, 0)).toBe(0);
    expect(runRate(38, 22)).toBe(10.36);
    expect(runRate(12, 6)).toBe(12);
  });

  it('includes the target only in a chase', () => {
    expect(toSnapshot({ runs: 10, wickets: 1, legalBalls: 9 })).toEqual({
      runs: 10,
      wickets: 1,
      overs: '1.3',
      runRate: 6.67,
    });
    expect(toSnapshot({ runs: 10, wickets: 1, legalBalls: 9 }, 50).target).toBe(50);
  });
});

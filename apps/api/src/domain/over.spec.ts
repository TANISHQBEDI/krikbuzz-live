import { nextPredictableOver } from './over.js';

const pos = (o: Partial<Parameters<typeof nextPredictableOver>[0] & object> = {}) => ({
  innings: 1,
  over: 0,
  overCompleted: false,
  inningsCompleted: false,
  matchCompleted: false,
  ...o,
});

describe('nextPredictableOver', () => {
  it('before any ball: innings 1, over 0', () => {
    expect(nextPredictableOver(null, 5)).toEqual({ innings: 1, over: 0 });
  });

  it('mid-over: the following over (the current one is locked)', () => {
    expect(nextPredictableOver(pos({ over: 2 }), 5)).toEqual({ innings: 1, over: 3 });
  });

  it('right after an over ends: the next over', () => {
    expect(nextPredictableOver(pos({ over: 2, overCompleted: true }), 5)).toEqual({ innings: 1, over: 3 });
  });

  it('during the last over of innings 1: innings 2, over 0', () => {
    expect(nextPredictableOver(pos({ over: 4 }), 5)).toEqual({ innings: 2, over: 0 });
  });

  it('after the innings or the match ends', () => {
    expect(nextPredictableOver(pos({ over: 1, inningsCompleted: true }), 5)).toEqual({ innings: 2, over: 0 });
    expect(
      nextPredictableOver(pos({ innings: 2, over: 3, inningsCompleted: true, matchCompleted: true }), 5),
    ).toEqual({ innings: 1, over: 0 });
  });
});

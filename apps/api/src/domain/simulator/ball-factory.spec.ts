import { isLegalDelivery } from '../scoreboard.js';
import { BallFactory } from './ball-factory.js';

describe('BallFactory', () => {
  it('a wide is 1 extra plus anything run, not legal, credited to no batter', () => {
    const f = BallFactory.create({ kind: 'wide', ran: 1 }, 'A');
    expect(f).toMatchObject({ runsBat: 0, extras: 2, extraType: 'wide', ranRuns: 1 });
    expect(isLegalDelivery(f.extraType)).toBe(false);
  });

  it('a no-ball is 1 extra plus bat runs, not legal', () => {
    const f = BallFactory.create({ kind: 'noball', runs: 4 }, 'A');
    expect(f).toMatchObject({ runsBat: 4, extras: 1, extraType: 'noball', ranRuns: 0 });
    expect(isLegalDelivery(f.extraType)).toBe(false);
  });

  it('leg-byes are extras on a legal ball', () => {
    const f = BallFactory.create({ kind: 'legbye', runs: 1 }, 'A');
    expect(f).toMatchObject({ runsBat: 0, extras: 1, extraType: 'legbye', ranRuns: 1 });
    expect(isLegalDelivery(f.extraType)).toBe(true);
  });

  it('boundaries are not run (no change of ends)', () => {
    expect(BallFactory.create({ kind: 'runs', runs: 4 }, 'A').ranRuns).toBe(0);
    expect(BallFactory.create({ kind: 'runs', runs: 6 }, 'A').ranRuns).toBe(0);
    expect(BallFactory.create({ kind: 'runs', runs: 3 }, 'A').ranRuns).toBe(3);
  });

  it('a wicket gets the striker out, scores nothing and is legal', () => {
    const f = BallFactory.create({ kind: 'wicket', how: 'bowled' }, 'Striker');
    expect(f).toMatchObject({
      runsBat: 0,
      extras: 0,
      extraType: null,
      wicketKind: 'bowled',
      playerOut: 'Striker',
    });
  });
});

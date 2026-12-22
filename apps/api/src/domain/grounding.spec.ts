import { checkGrounded, numbersIn, playersMentioned } from './grounding.js';

const roster = ['A. Kulkarni', 'R. Menon', 'L. Hartley', 'C. Whitmore'];
const facts = {
  innings: [{ score: { runs: 45, wickets: 2, overs: '4.3', runRate: 10 } }],
  batting: [{ name: 'A. Kulkarni', runs: 23, balls: 14, strikeRate: 164.29 }],
  bowling: [{ name: 'L. Hartley', economy: 7.5 }],
};

describe('numbersIn', () => {
  it('reads digits, decimals and written-out numbers', () => {
    expect(numbersIn('45/2 after 4.3 overs, twenty off seven')).toEqual([45, 2, 4.3, 20, 7]);
  });
});

describe('checkGrounded', () => {
  it('accepts numbers and players that are in the facts', () => {
    expect(checkGrounded('Kulkarni has 23 off 14 balls (SR 164.29).', { facts, roster })).toEqual({
      ok: true,
    });
    expect(checkGrounded('India are 45/2 after 4.3 overs.', { facts, roster }).ok).toBe(true);
  });

  it('allows a fact rounded to fewer decimals, not to a whole number', () => {
    expect(checkGrounded('strike rate 164.3', { facts, roster }).ok).toBe(true);
    expect(checkGrounded('strike rate 164', { facts, roster }).ok).toBe(false);
  });

  it('rejects an invented number, including a written-out one', () => {
    expect(checkGrounded('Kulkarni has 47.', { facts, roster })).toEqual({
      ok: false,
      reason: 'number 47 is not in the facts',
    });
    expect(checkGrounded('Kulkarni hit eight fours', { facts, roster }).ok).toBe(false);
  });

  it('rejects a player who is not in the facts (by surname too)', () => {
    expect(checkGrounded('Whitmore took the catch.', { facts, roster })).toEqual({
      ok: false,
      reason: 'player C. Whitmore is not in the facts',
    });
  });

  it('lets the answer repeat numbers from the question', () => {
    expect(checkGrounded('No, Kulkarni has not reached 30.', { facts, roster }).ok).toBe(false);
    expect(
      checkGrounded('No, Kulkarni has not reached 30.', { facts, roster, alsoAllowed: ['Has he got 30?'] })
        .ok,
    ).toBe(true);
  });
});

describe('playersMentioned', () => {
  it('matches full names and surnames as words only', () => {
    expect(playersMentioned('Menon and A. Kulkarni', roster)).toEqual(['A. Kulkarni', 'R. Menon']);
    expect(playersMentioned('Menonite', roster)).toEqual([]);
  });
});

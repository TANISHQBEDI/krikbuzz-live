import { DEMO_TEAMS } from '../simulator/squads.js';
import { type BallFacts, factsKey } from './ball-facts.js';
import { checkCommentary } from './commentary-guard.js';
import { templateCommentary } from './template.js';

const roster = DEMO_TEAMS.flatMap((t) => t.players);
const base: BallFacts = {
  ball: '2.3',
  innings: 1,
  battingTeam: 'India',
  bowler: 'L. Hartley',
  batter: 'A. Kulkarni',
  nonStriker: 'R. Menon',
  runsOffBat: 0,
  extras: 0,
  extraType: null,
  wicket: null,
  scoreAfter: '21/1',
  oversAfter: '2.3',
};
const variants: BallFacts[] = [
  base,
  { ...base, runsOffBat: 1, scoreAfter: '22/1' },
  { ...base, runsOffBat: 4, scoreAfter: '25/1' },
  { ...base, runsOffBat: 6, scoreAfter: '27/1' },
  { ...base, extraType: 'wide', extras: 1, scoreAfter: '22/1', oversAfter: '2.2' },
  { ...base, extraType: 'noball', extras: 1, runsOffBat: 2, scoreAfter: '24/1', oversAfter: '2.2' },
  { ...base, extraType: 'legbye', extras: 2, scoreAfter: '23/1' },
  { ...base, wicket: { kind: 'caught', playerOut: 'A. Kulkarni' }, scoreAfter: '21/2' },
  { ...base, wicket: { kind: 'run out', playerOut: 'R. Menon' }, runsOffBat: 1, scoreAfter: '22/2' },
];

describe('templateCommentary', () => {
  it.each(variants.map((v) => [`${v.runsOffBat}/${v.extraType}/${v.wicket?.kind}`, v] as const))(
    'is one grounded line that passes the guard: %s',
    (_label, facts) => {
      const text = templateCommentary(facts);
      expect(checkCommentary(text, facts, roster)).toEqual({ ok: true });
    },
  );

  it('is deterministic for the same facts', () => {
    expect(templateCommentary(base)).toBe(templateCommentary({ ...base }));
    expect(factsKey(base)).toBe(factsKey({ ...base }));
  });
});

describe('checkCommentary (LLM output guard)', () => {
  const four = variants[2]!;
  it('accepts a vivid line about what happened', () => {
    expect(checkCommentary('Hartley drops short and Kulkarni pulls it away for FOUR!', four, roster).ok).toBe(
      true,
    );
  });

  // real output seen live on a dot ball (Groq): a denial is not a claim
  it.each([
    ['no wicket', 'Hartley to Kulkarni ends the over with no runs scored and no wicket falling.'],
    ['no boundary', 'Kulkarni defends, no boundary this time.'],
    ['without a catch', 'Kulkarni edges it and it drops short of slip without a catch.'],
  ])('accepts a dot ball line that says %s', (_label, text) => {
    expect(checkCommentary(text, base, roster).ok).toBe(true);
  });

  it.each([
    ['a wicket also denied', 'No wicket for Hartley yet, but Kulkarni is caught at slip!', base],
    ['an invented number', 'Kulkarni moves to 47 with a FOUR!', four],
    ['an invented player (a fielder not in the facts)', 'FOUR! Whitmore misfields at cover.', four],
    ['a six that was a four', 'SIX! Kulkarni sends it into the stands', four],
    ['a wicket on a dot ball', 'OUT! Kulkarni is caught behind', base],
    ['no wicket call on a wicket', 'Kulkarni edges it towards slip.', variants[7]!],
    ['a boundary on a single', 'Kulkarni finds the boundary', variants[1]!],
    ['two lines', 'Dot ball.\nGreat bowling.', base],
    ['a written-out invented number', 'Kulkarni has hit seven fours today', four],
    ['an over-long line', `FOUR! ${'what a shot '.repeat(20)}`, four],
    // real output seen live from a free model, on a ball that went for six:
    [
      'a catch on a six',
      "Hartley's good-length ball skied high to mid-on, Kulkarni took a sharp catch as India slipped to 27 for 1.",
      variants[3]!,
    ],
    ['a six that is not called', 'Kulkarni lofts it high over long-on.', variants[3]!],
    ['a four that is not called', 'Kulkarni drives sweetly through cover.', four],
  ])('rejects %s', (_label, text, facts) => {
    expect(checkCommentary(text as string, facts as BallFacts, roster).ok).toBe(false);
  });
});

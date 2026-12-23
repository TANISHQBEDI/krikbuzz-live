import { type FactBall, FactSheetBuilder } from '../../../domain/facts/fact-sheet.js';
import { checkGrounded, playersMentioned } from '../../../domain/grounding.js';
import { MatchEngine } from '../../../domain/simulator/match-engine.js';
import { DEMO_TEAMS } from '../../../domain/simulator/squads.js';
import { ROSTER } from '../roster.js';
import { directAnswer } from './direct-answers.js';

const match = { teamA: DEMO_TEAMS[0]!.name, teamB: DEMO_TEAMS[1]!.name, oversPerInnings: 5 };

function simulate(cycle: number): FactBall[] {
  const engine = MatchEngine.start({ oversPerInnings: 5, teams: DEMO_TEAMS, scriptCount: 5 }, cycle);
  const balls: FactBall[] = [];
  for (let s = 1; ; s++) {
    const d = engine.next();
    balls.push({ ...d, seq: s });
    if (d.matchCompleted) break;
  }
  return balls;
}
const sheetAt = (balls: FactBall[]) => new FactSheetBuilder(match, balls).all().build();

const QUESTIONS = [
  'Who is the top scorer?',
  'who has the most runs in the first innings',
  'Who is the best bowler?',
  'who has taken the most wickets?',
  'Who hit the most sixes?',
  'most fours?',
  "What's the score?",
  'what was the first innings total',
  'How many wickets have fallen?',
  'What is the run rate?',
  'What is the required run rate?',
  'How many runs do they need to win?',
  'Who won?',
  'How many extras so far?',
  'Who is at the crease?',
  'How many runs has Bhatia scored?',
  "What are Nair's bowling figures?",
  'How many runs has Brennan conceded?',
];

describe('directAnswer (Ask fast path)', () => {
  const balls = simulate(3); // India 68/3; S. Bhatia 52* (19), 4x4 4x6; India won by 39 runs
  const mid = balls.filter((b) => b.innings === 1 || b.over < 3);
  const ask = (q: string, b = mid) => directAnswer(q, sheetAt(b), ROSTER);

  it('answers the common questions from the facts', () => {
    expect(ask('Who is the top scorer so far?')).toBe('S. Bhatia is the top scorer with 52 runs.');
    expect(ask('Who has the best bowling figures?')).toBe(
      'D. Chauhan and P. Nair are the best bowlers with 1/4 each.',
    );
    expect(ask('What is the required run rate now?')).toBe(
      'Australia need 57 runs from 12 balls, a required rate of 28.5 (target 69).',
    );
    expect(ask('How many runs has Bhatia scored?')).toBe(
      'S. Bhatia has 52 runs off 19 balls (4 fours, 4 sixes, strike rate 273.68), not out.',
    );
    expect(ask('what was the first innings score?')).toBe('India made 68/3 in 5.0 overs.');
    expect(ask('who won?', balls)).toBe('India won by 39 runs.');
  });

  it('a player question uses that player’s own line (never another player’s number)', () => {
    expect(ask('How many wickets has Brennan taken?')).toBe(
      'O. Brennan has figures of 1/7 from 1.0 overs (economy 7).',
    );
    expect(ask('how many runs has Brennan conceded')).toMatch(/^O\. Brennan has figures of/);
  });

  it.each([
    'Who will win this match?',
    "What is Kulkarni's career average?",
    'How many runs came off the 3rd over?',
    'Who won the IPL last year?',
    'Is Bhatia better than Kulkarni?',
    'Tell me a joke',
    'who is winning?',
  ])('leaves %s to the LLM (it answers or refuses)', (q) => {
    expect(ask(q)).toBeNull();
  });

  it('says so instead of inventing when there is nothing yet', () => {
    const first = balls.slice(0, 1);
    expect(directAnswer('who is the top scorer?', sheetAt([]), ROSTER)).toBeNull();
    expect(ask('who is the best bowler?', first)).toMatch(/No bowler has taken a wicket yet|best bowler/);
    expect(ask('what is the required run rate?', first)).toBe(
      'India are batting first, so there is no target yet.',
    );
  });

  it('every direct answer passes the same grounding check as LLM answers, over 5 whole matches', () => {
    let answered = 0;
    for (let cycle = 0; cycle < 5; cycle++) {
      const all = simulate(cycle);
      for (let n = 1; n <= all.length; n += 7) {
        const sheet = sheetAt(all.slice(0, n));
        for (const q of QUESTIONS) {
          const a = directAnswer(q, sheet, ROSTER);
          if (a === null) continue;
          answered++;
          // a player the question names may appear in "X hasn't batted yet"
          const named = playersMentioned(q, ROSTER);
          const verdict = checkGrounded(a, { facts: sheet, alsoAllowed: [q, ...named], roster: ROSTER });
          expect(verdict, `${q} → ${a}`).toEqual({ ok: true });
        }
      }
    }
    expect(answered).toBeGreaterThan(500);
  });
});

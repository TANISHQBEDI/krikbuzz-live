import { MatchEngine } from '../simulator/match-engine.js';
import { DEMO_TEAMS } from '../simulator/squads.js';
import { type FactBall, FactSheetBuilder } from './fact-sheet.js';

const match = { teamA: 'India', teamB: 'Australia', oversPerInnings: 5 };
let seq = 0;
const ball = (over: Partial<FactBall>): FactBall => ({
  seq: ++seq,
  innings: 1,
  over: 0,
  ballInOver: 1,
  battingTeam: 'India',
  batter: 'A',
  nonStriker: 'B',
  bowler: 'X',
  runsBat: 0,
  extras: 0,
  extraType: null,
  wicketKind: null,
  playerOut: null,
  ...over,
});

describe('FactSheetBuilder', () => {
  const balls: FactBall[] = [
    ball({ runsBat: 4 }),
    ball({ extraType: 'wide', extras: 1 }), // not a ball faced, charged to the bowler
    ball({ runsBat: 1, ballInOver: 2 }),
    ball({ batter: 'B', nonStriker: 'A', extraType: 'legbye', extras: 2, ballInOver: 3 }), // not charged to the bowler
    ball({ batter: 'B', nonStriker: 'A', extraType: 'noball', extras: 1, runsBat: 6, ballInOver: 4 }), // faced
    ball({ batter: 'B', nonStriker: 'A', wicketKind: 'caught', playerOut: 'B', ballInOver: 4 }),
    ball({ batter: 'C', nonStriker: 'A', ballInOver: 5 }),
    ball({ batter: 'C', nonStriker: 'A', runsBat: 1, ballInOver: 6 }),
  ];

  it('computes the score, batting and bowling cards, extras and fall of wickets', () => {
    const sheet = new FactSheetBuilder(match, balls).all().build();
    const inn = sheet.innings[0]!;
    expect(inn.score).toEqual({ runs: 16, wickets: 1, overs: '1.0', runRate: 16 });
    expect(inn.batting).toEqual([
      { name: 'A', runs: 5, balls: 2, fours: 1, sixes: 0, strikeRate: 250, status: 'not out' },
      { name: 'B', runs: 6, balls: 3, fours: 0, sixes: 1, strikeRate: 200, status: 'caught, bowler X' },
      { name: 'C', runs: 1, balls: 2, fours: 0, sixes: 0, strikeRate: 50, status: 'not out' },
    ]);
    expect(inn.bowling).toEqual([{ name: 'X', overs: '1.0', runs: 14, wickets: 1, economy: 14 }]);
    expect(inn.extras).toEqual({ total: 4, wides: 1, noBalls: 1, byes: 0, legByes: 2 });
    expect(inn.fallOfWickets).toEqual([{ wicket: 1, score: 15, overs: '0.4', player: 'B' }]);
    expect(inn.overs).toEqual([{ over: 1, bowler: 'X', runs: 16, wickets: 1 }]);
    expect(sheet.leaders).toEqual({
      topScorers: { names: ['B'], runs: 6 },
      bestBowling: { names: ['X'], wickets: 1, runs: 14 },
      mostSixes: { names: ['B'], sixes: 1 },
      mostFours: { names: ['A'], fours: 1 },
    });
    expect(sheet.asOf).toEqual({ seq: balls.at(-1)!.seq, innings: 1, overs: '1.0' });
  });

  it('lists tied leaders together', () => {
    const tied = [ball({ runsBat: 4 }), ball({ batter: 'B', nonStriker: 'A', runsBat: 4 })];
    expect(new FactSheetBuilder(match, tied).leaders().build().leaders!.topScorers).toEqual({
      names: ['A', 'B'],
      runs: 4,
    });
  });

  it('includes only the sections asked for', () => {
    const sheet = new FactSheetBuilder(match, balls).score().build();
    expect(Object.keys(sheet.innings[0]!).sort()).toEqual([
      'battingTeam',
      'bowlingTeam',
      'complete',
      'innings',
      'score',
    ]);
    expect(sheet.leaders).toBeUndefined();
  });

  it('is empty-safe before the first ball', () => {
    expect(new FactSheetBuilder(match, []).all().build()).toMatchObject({ asOf: null, innings: [] });
  });
});

describe('FactSheetBuilder on whole simulated matches (invariants)', () => {
  for (const cycle of [1, 2, 3, 4, 5]) {
    it(`loop ${cycle}: cards add up to the score; chase and result are consistent`, () => {
      const engine = MatchEngine.start({ oversPerInnings: 5, teams: DEMO_TEAMS, scriptCount: 5 }, cycle);
      const balls: FactBall[] = [];
      for (let s = 1; ; s++) {
        const d = engine.next();
        balls.push({ ...d, seq: s });
        if (d.matchCompleted) break;
      }
      const sheet = new FactSheetBuilder(match, balls).all().build();
      expect(sheet.innings).toHaveLength(2);

      for (const inn of sheet.innings) {
        const { runs, wickets } = inn.score!;
        const bat = inn.batting!.reduce((s, l) => s + l.runs, 0);
        expect(bat + inn.extras!.total).toBe(runs);
        const bowl = inn.bowling!.reduce((s, l) => s + l.runs, 0);
        expect(bowl + inn.extras!.byes + inn.extras!.legByes).toBe(runs);
        expect(inn.fallOfWickets).toHaveLength(wickets);
        expect(inn.overs!.reduce((s, o) => s + o.runs, 0)).toBe(runs);
        expect(inn.complete).toBe(true);
      }
      const [first, second] = sheet.innings;
      expect(second!.chase!.target).toBe(first!.score!.runs + 1);
      expect(sheet.result).toMatch(/won by|tied/);
      const allBatting = sheet.innings.flatMap((i) => i.batting!);
      expect(sheet.leaders!.topScorers!.runs).toBe(Math.max(...allBatting.map((l) => l.runs)));
    });
  }
});

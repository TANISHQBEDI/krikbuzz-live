import { projectScore } from '../scoreboard.js';
import { MatchEngine, type EngineConfig } from './match-engine.js';
import { DEMO_TEAMS } from './squads.js';
import type { BallDraft } from './types.js';

const cfg = (overs = 5): EngineConfig => ({ oversPerInnings: overs, teams: DEMO_TEAMS, scriptCount: 5 });

/** Bowls until the given predicate is true (with a safety cap). */
function bowlUntil(engine: MatchEngine, done: (b: BallDraft) => boolean, cap = 2_000): BallDraft[] {
  const balls: BallDraft[] = [];
  for (let i = 0; i < cap; i++) {
    const b = engine.next();
    balls.push(b);
    if (done(b)) return balls;
  }
  throw new Error('cap reached');
}

describe('MatchEngine', () => {
  it('is deterministic: same cycle → same balls', () => {
    const a = MatchEngine.start(cfg(), 1);
    const b = MatchEngine.start(cfg(), 1);
    for (let i = 0; i < 80; i++) expect(a.next()).toEqual(b.next());
  });

  it('different script seeds → different matches', () => {
    const a = bowlUntil(MatchEngine.start(cfg(), 1), (x) => x.inningsCompleted);
    const b = bowlUntil(MatchEngine.start(cfg(), 2), (x) => x.inningsCompleted);
    expect(a.map((x) => x.runsBat + x.extras)).not.toEqual(b.map((x) => x.runsBat + x.extras));
  });

  it('an over has exactly 6 legal balls; overCompleted marks the 6th', () => {
    const innings = bowlUntil(MatchEngine.start(cfg(), 1), (x) => x.inningsCompleted);
    const completedOvers = innings.filter((b) => b.overCompleted);
    for (const end of completedOvers) {
      const legal = innings.filter(
        (b) => b.over === end.over && b.extraType !== 'wide' && b.extraType !== 'noball',
      );
      expect(legal).toHaveLength(6);
      expect(end.ballInOver).toBe(6);
    }
  });

  it('the stored snapshot always equals a projection of the balls so far', () => {
    const innings = bowlUntil(MatchEngine.start(cfg(), 3), (x) => x.inningsCompleted);
    innings.forEach((b, i) => {
      const s = projectScore(innings.slice(0, i + 1));
      expect(b.scoreAfter.runs).toBe(s.runs);
      expect(b.scoreAfter.wickets).toBe(s.wickets);
      expect(b.scoreAfter.overs).toBe(`${Math.floor(s.legalBalls / 6)}.${s.legalBalls % 6}`);
    });
  });

  it('first innings ends after the configured overs (or all out)', () => {
    const innings = bowlUntil(MatchEngine.start(cfg(2), 1), (x) => x.inningsCompleted);
    const last = innings.at(-1)!;
    expect(last.scoreAfter.overs === '2.0' || last.scoreAfter.wickets === 10).toBe(true);
    expect(innings.every((b) => b.innings === 1)).toBe(true);
  });

  it('changes bowler every over and never bowls the same bowler twice in a row', () => {
    const innings = bowlUntil(MatchEngine.start(cfg(), 1), (x) => x.inningsCompleted);
    const byOver = new Map(innings.map((b) => [b.over, b.bowler]));
    const bowlers = [...byOver.values()];
    for (let i = 1; i < bowlers.length; i++) expect(bowlers[i]).not.toBe(bowlers[i - 1]);
    for (const b of innings) expect(byOver.get(b.over)).toBe(b.bowler); // one bowler per over
  });

  it('rotates strike on odd runs and at the end of an over', () => {
    const engine = MatchEngine.start(cfg(), 1);
    const balls = bowlUntil(engine, (x) => x.inningsCompleted);
    for (let i = 1; i < balls.length; i++) {
      const prev = balls[i - 1]!;
      const cur = balls[i]!;
      if (prev.wicketKind || prev.inningsCompleted) continue;
      const ran =
        prev.extraType === 'wide'
          ? prev.extras - 1
          : prev.extraType === 'noball'
            ? prev.runsBat
            : prev.extraType
              ? prev.extras
              : prev.runsBat;
      const boundary = ran === 4 || ran === 6;
      const swapped = (boundary ? 0 : ran) % 2 === 1;
      const expectSwap = swapped !== prev.overCompleted; // both → swapped back
      expect(cur.batter).toBe(expectSwap ? prev.nonStriker : prev.batter);
    }
  });

  it('second innings chases a target and the match then loops to the next cycle', () => {
    const engine = MatchEngine.start(cfg(2), 1);
    const match = bowlUntil(engine, (x) => x.matchCompleted);
    const first = match.filter((b) => b.innings === 1);
    const second = match.filter((b) => b.innings === 2);
    const target = first.at(-1)!.scoreAfter.runs + 1;
    expect(second[0]!.scoreAfter.target).toBe(target);
    expect(second[0]!.battingTeam).not.toBe(first[0]!.battingTeam);
    const end = second.at(-1)!;
    const chased = end.scoreAfter.runs >= target;
    expect(chased || end.scoreAfter.overs === '2.0' || end.scoreAfter.wickets === 10).toBe(true);

    const nextCycleBall = engine.next();
    expect(nextCycleBall).toMatchObject({ cycle: 2, innings: 1, over: 0 });
    expect(nextCycleBall.battingTeam).not.toBe(first[0]!.battingTeam); // teams alternate batting first
  });

  it('resume(): replaying N deliveries continues exactly where the original left off', () => {
    const original = MatchEngine.start(cfg(), 4);
    const played = Array.from({ length: 37 }, () => original.next());
    const { engine, last } = MatchEngine.resume(cfg(), 4, 37);
    expect(last).toEqual(played.at(-1));
    for (let i = 0; i < 60; i++) expect(engine.next()).toEqual(original.next());
  });
});

import type { ExtraType, ScoreSnapshot } from '@krikbuzz/shared';

/** Running totals of one innings. The scoreboard is a projection of the ball log (PATTERNS A3). */
export interface Score {
  runs: number;
  wickets: number;
  legalBalls: number;
}

export const EMPTY_SCORE: Readonly<Score> = Object.freeze({ runs: 0, wickets: 0, legalBalls: 0 });

export interface BallFigures {
  runsBat: number;
  extras: number;
  extraType: ExtraType | null;
  wicketKind: string | null;
}

/** Wides and no-balls are re-bowled, so they don't count towards the over. */
export function isLegalDelivery(extraType: ExtraType | null): boolean {
  return extraType !== 'wide' && extraType !== 'noball';
}

export function applyBall(score: Score, ball: BallFigures): Score {
  return {
    runs: score.runs + ball.runsBat + ball.extras,
    wickets: score.wickets + (ball.wicketKind ? 1 : 0),
    legalBalls: score.legalBalls + (isLegalDelivery(ball.extraType) ? 1 : 0),
  };
}

/** Rebuilds an innings score from its balls (used by tests and the Ask fact sheet). */
export function projectScore(balls: readonly BallFigures[]): Score {
  return balls.reduce<Score>(applyBall, EMPTY_SCORE);
}

/** Cricket notation: 27 legal balls → "4.3". Never produces "x.6". */
export function oversText(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

/** Runs per 6 legal balls, 2 decimals. */
export function runRate(runs: number, legalBalls: number): number {
  return legalBalls === 0 ? 0 : Math.round((runs * 600) / legalBalls) / 100;
}

export function toSnapshot(score: Score, target?: number): ScoreSnapshot {
  return {
    runs: score.runs,
    wickets: score.wickets,
    overs: oversText(score.legalBalls),
    runRate: runRate(score.runs, score.legalBalls),
    ...(target !== undefined ? { target } : {}),
  };
}

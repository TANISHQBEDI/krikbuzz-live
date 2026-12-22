import { createHash } from 'node:crypto';
import type { ExtraType, ScoreSnapshot } from '@krikbuzz/shared';

/** What one delivery's commentary may be based on: this ball's data only (spec M6a). */
export interface BallFacts {
  /** "3.4" = 4th ball of the 4th over (wides/no-balls repeat the ball number). */
  ball: string;
  innings: number;
  battingTeam: string;
  bowler: string;
  batter: string;
  nonStriker: string;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType | null;
  wicket: { kind: string; playerOut: string } | null;
  scoreAfter: string; // "45/2"
  oversAfter: string;
  target?: number;
}

export interface BallFactsSource {
  innings: number;
  over: number;
  ballInOver: number;
  battingTeam: string;
  bowler: string;
  batter: string;
  nonStriker: string;
  runsBat: number;
  extras: number;
  extraType: ExtraType | null;
  wicketKind: string | null;
  playerOut: string | null;
  scoreAfter: unknown;
}

export function ballFacts(b: BallFactsSource): BallFacts {
  const score = b.scoreAfter as ScoreSnapshot;
  return {
    ball: `${b.over}.${b.ballInOver}`,
    innings: b.innings,
    battingTeam: b.battingTeam,
    bowler: b.bowler,
    batter: b.batter,
    nonStriker: b.nonStriker,
    runsOffBat: b.runsBat,
    extras: b.extras,
    extraType: b.extraType,
    wicket: b.wicketKind ? { kind: b.wicketKind, playerOut: b.playerOut ?? b.batter } : null,
    scoreAfter: `${score.runs}/${score.wickets}`,
    oversAfter: score.overs,
    ...(score.target !== undefined ? { target: score.target } : {}),
  };
}

/**
 * Cache key: identical facts → identical commentary. The demo replays seeded scripts, so the same deliveries recur
 * and after one pass most commentary is a cache hit instead of an LLM call (HLD §9).
 */
export function factsKey(f: BallFacts): string {
  return createHash('sha256').update(JSON.stringify(f)).digest('hex');
}

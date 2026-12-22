import type { OverRef } from '@krikbuzz/shared';

export interface BallPosition {
  innings: number;
  over: number;
  overCompleted: boolean;
  inningsCompleted: boolean;
  matchCompleted: boolean;
}

/**
 * The next over that hasn't started yet, i.e. the earliest over fans can still predict.
 * Mid-over or right after an over ends, that's `over + 1`; after an innings it's the other innings' first over.
 */
export function nextPredictableOver(last: BallPosition | null, oversPerInnings: number): OverRef {
  if (!last || last.matchCompleted) return { innings: 1, over: 0 };
  if (last.inningsCompleted) return { innings: 2, over: 0 };
  const next = last.over + 1;
  if (next < oversPerInnings) return { innings: last.innings, over: next };
  return last.innings === 1 ? { innings: 2, over: 0 } : { innings: 1, over: 0 };
}

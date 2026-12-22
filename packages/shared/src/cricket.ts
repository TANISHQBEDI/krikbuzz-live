/** Runs bucket a fan predicts for an over. */
export type Bucket = '0-5' | '6-10' | '11+';
export const BUCKETS: readonly Bucket[] = ['0-5', '6-10', '11+'] as const;

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'run out' | 'stumped';

export type Role = 'fan' | 'admin';

/** Scoreboard of the current innings right after a ball. */
export interface ScoreSnapshot {
  runs: number;
  wickets: number;
  /** Overs as cricket text, legal balls only: "3.4" = 3 overs and 4 balls. */
  overs: string;
  runRate: number;
  /** Set in the second innings. */
  target?: number;
}

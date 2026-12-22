import type { ExtraType, ScoreSnapshot, WicketKind } from '@krikbuzz/shared';

export interface Team {
  name: string;
  /** Batting order. The last five players bowl. */
  players: readonly string[];
}

/** What happened on a delivery, before it's turned into a ball (see BallFactory). */
export type Outcome =
  | { kind: 'runs'; runs: 0 | 1 | 2 | 3 | 4 | 6 }
  | { kind: 'wide'; ran: number }
  | { kind: 'noball'; runs: number }
  | { kind: 'bye'; runs: number }
  | { kind: 'legbye'; runs: number }
  | { kind: 'wicket'; how: WicketKind };

/** The figures of one delivery. */
export interface DeliveryFacts {
  runsBat: number;
  extras: number;
  extraType: ExtraType | null;
  wicketKind: WicketKind | null;
  playerOut: string | null;
  /** Runs physically run by the batters: odd → they swap ends. */
  ranRuns: number;
}

/** A ball ready to be stored: everything except `seq`, which the database assigns. */
export interface BallDraft extends Omit<DeliveryFacts, 'ranRuns'> {
  cycle: number;
  innings: 1 | 2;
  /** 0-based. */
  over: number;
  /** 1..6: which legal ball of the over this delivery belongs to. */
  ballInOver: number;
  battingTeam: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  scoreAfter: ScoreSnapshot;
  overCompleted: boolean;
  inningsCompleted: boolean;
  matchCompleted: boolean;
}

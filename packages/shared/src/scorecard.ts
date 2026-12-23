/**
 * The match fact sheet: built by code from the stored balls (FactSheetBuilder in the API). It is what "Ask the match"
 * answers from and what GET /api/matches/:id/scorecard returns, so the web scorecard and the AI see the same numbers.
 */

export interface BattingLine {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  /** "not out", or how they were dismissed, e.g. "caught, bowler L. Hartley". */
  status: string;
}

export interface BowlingLine {
  name: string;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
}

export interface InningsFacts {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  complete: boolean;
  score?: { runs: number; wickets: number; overs: string; runRate: number };
  chase?: { target: number; runsNeeded: number; ballsLeft: number; requiredRunRate: number | null };
  batting?: BattingLine[];
  bowling?: BowlingLine[];
  extras?: { total: number; wides: number; noBalls: number; byes: number; legByes: number };
  fallOfWickets?: Array<{ wicket: number; score: number; overs: string; player: string }>;
  /** `over` is 1-based, as commentators say it ("the 3rd over"). */
  overs?: Array<{ over: number; bowler: string; runs: number; wickets: number }>;
}

export interface Leaders {
  topScorers: { names: string[]; runs: number } | null;
  bestBowling: { names: string[]; wickets: number; runs: number } | null;
  mostSixes: { names: string[]; sixes: number } | null;
  mostFours: { names: string[]; fours: number } | null;
}

export interface FactSheet {
  match: { teams: [string, string]; oversPerInnings: number; playersPerSide: number };
  asOf: { seq: number; innings: number; overs: string } | null;
  innings: InningsFacts[];
  leaders?: Leaders;
  result?: string;
}

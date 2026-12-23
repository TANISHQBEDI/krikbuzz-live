import type { Bucket, Role, ScoreSnapshot } from './cricket.js';
import type { BallMessage, LeaderboardEntry } from './messages.js';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

export interface MatchSummary {
  id: string;
  name: string;
  teamA: string;
  teamB: string;
  status: 'live' | 'paused' | 'completed';
  innings: number;
  lastSeq: number;
  score: ScoreSnapshot | null;
}

/** The innings/over a fan can still predict: the next over that hasn't started. */
export interface OverRef {
  innings: number;
  over: number;
}

export interface MatchDetail extends MatchSummary {
  oversPerInnings: number;
  cycle: number;
  battingTeam: string | null;
  /** Last ball bowled, if any. */
  lastBall: BallMessage | null;
  nextOver: OverRef;
}

export interface MatchesResponse {
  matches: MatchSummary[];
}

export interface BallsResponse {
  balls: BallMessage[];
}

export interface CreatePredictionRequest {
  innings: number;
  over: number;
  bucket: Bucket;
}

export interface LeaderboardResponse {
  leaderboard: LeaderboardEntry[];
}

export interface AskRequest {
  question: string;
}

export interface AskResponse {
  answer: string;
  /** True when the data can't answer it (the answer is then the standard refusal line). */
  refused: boolean;
  /** The ball the answer is based on; null before the first ball. */
  asOf: { seq: number; innings: number; overs: string } | null;
  /** 'data' = answered by code straight from the match data; 'ai' = phrased by the LLM and checked by code. */
  source: 'data' | 'ai';
}

export interface InningsSummaryView {
  innings: number;
  summary: string;
  highlights: string[];
  createdAt: string;
}

export interface SummariesResponse {
  /** Summaries of the current loop of the match, innings ascending. */
  summaries: InningsSummaryView[];
}

/** Every error response has this shape. */
export interface ApiError {
  error: string;
  message: string;
  details?: unknown;
}

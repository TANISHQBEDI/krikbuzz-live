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

export interface AskResponse {
  answer: string;
}

/** Every error response has this shape. */
export interface ApiError {
  error: string;
  message: string;
  details?: unknown;
}

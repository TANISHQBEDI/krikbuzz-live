import type { Bucket, ExtraType, ScoreSnapshot, WicketKind } from './cricket.js';

/**
 * Server → client WebSocket messages (`/ws?matchId=<id>&since=<seq>`).
 * Only `ball` messages carry `seq`, so "seq is strictly increasing" holds across the whole stream.
 */
export interface BallMessage {
  type: 'ball';
  seq: number;
  matchId: string;
  innings: number;
  /** 0-based over index: ball "3.4" has over = 3. */
  over: number;
  /** 1..6: which legal ball of the over this delivery belongs to. */
  ballInOver: number;
  battingTeam: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  runs: number;
  extras: number;
  extraType: ExtraType | null;
  isLegal: boolean;
  wicket: { kind: WicketKind; playerOut: string } | null;
  commentary: string | null;
  score: ScoreSnapshot;
  /** ISO time the ball was stored. */
  ts: string;
}

export interface CommentaryMessage {
  type: 'commentary';
  ballSeq: number;
  text: string;
}

export interface OverResultMessage {
  type: 'over_result';
  innings: number;
  over: number;
  runs: number;
  bucket: Bucket;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  rank: number;
}

export interface LeaderboardMessage {
  type: 'leaderboard';
  top: LeaderboardEntry[];
}

export interface ChatMessageEvent {
  type: 'chat';
  id: number;
  user: string;
  text: string;
  at: string;
}

export interface InningsSummaryMessage {
  type: 'innings_summary';
  innings: number;
  summary: string;
  highlights: string[];
}

export interface MatchStateMessage {
  type: 'match_state';
  matchId: string;
  cycle: number;
  innings: number;
  nextOver: number;
  status: 'live' | 'paused' | 'completed';
  lastSeq: number;
}

export type ServerMessage =
  | BallMessage
  | CommentaryMessage
  | OverResultMessage
  | LeaderboardMessage
  | ChatMessageEvent
  | InningsSummaryMessage
  | MatchStateMessage;

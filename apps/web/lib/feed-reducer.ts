import type {
  BallMessage,
  ChatMessageEvent,
  InningsSummaryMessage,
  LeaderboardEntry,
  MatchStateMessage,
  OverResultMessage,
  ServerMessage,
} from '@krikbuzz/shared';

/**
 * Pure reducer for one match's live state: (state, message) → state. The same idea as the server's projection:
 * the UI never computes cricket, it only files what the server sent. Pure, so it is unit-tested without a socket.
 *
 * Invariants:
 *  - `balls` is ascending by seq with no duplicates: a ball with seq ≤ lastSeq is dropped (a replay overlapping
 *    REST history, or a resent frame after reconnect).
 *  - Commentary that arrives before its ball (or for a ball we haven't loaded) waits in `pendingCommentary`.
 *  - When the demo match loops (a ball from innings 1 after innings 2), the previous match is cleared.
 */
export const MAX_BALLS = 400;
export const MAX_CHAT = 200;

export interface FeedState {
  balls: BallMessage[];
  lastSeq: number;
  pendingCommentary: Record<number, string>;
  overResults: OverResultMessage[];
  leaderboard: LeaderboardEntry[] | null;
  chat: ChatMessageEvent[];
  summaries: InningsSummaryMessage[];
  matchState: MatchStateMessage | null;
  /** Bumps when a new match loop starts, so views can reset what they fetched for the old one. */
  matchLoop: number;
}

export const initialFeed: FeedState = {
  balls: [],
  lastSeq: 0,
  pendingCommentary: {},
  overResults: [],
  leaderboard: null,
  chat: [],
  summaries: [],
  matchState: null,
  matchLoop: 0,
};

export type FeedAction =
  | ServerMessage
  | { type: 'history'; balls: BallMessage[] }
  | { type: 'chat_history'; messages: ChatMessageEvent[] }
  | { type: 'summaries'; summaries: InningsSummaryMessage[] }
  | { type: 'leaderboard_snapshot'; top: LeaderboardEntry[] };

export function feedReducer(state: FeedState, action: FeedAction): FeedState {
  switch (action.type) {
    case 'ball':
      return addBalls(state, [action]);
    case 'history':
      return addBalls(state, action.balls);
    case 'commentary': {
      const i = state.balls.findIndex((b) => b.seq === action.ballSeq);
      if (i === -1) {
        return { ...state, pendingCommentary: { ...state.pendingCommentary, [action.ballSeq]: action.text } };
      }
      const balls = state.balls.slice();
      balls[i] = { ...balls[i], commentary: action.text };
      return { ...state, balls };
    }
    case 'over_result': {
      const rest = state.overResults.filter((o) => !(o.innings === action.innings && o.over === action.over));
      return { ...state, overResults: [...rest, action].slice(-40) };
    }
    case 'leaderboard':
    case 'leaderboard_snapshot':
      return { ...state, leaderboard: action.top };
    case 'chat':
      return addChat(state, [action]);
    case 'chat_history':
      return addChat(state, action.messages);
    case 'innings_summary':
    case 'summaries': {
      const incoming: InningsSummaryMessage[] = action.type === 'summaries' ? action.summaries : [action];
      const byInnings = new Map(state.summaries.map((s) => [s.innings, s]));
      for (const s of incoming) byInnings.set(s.innings, s);
      return { ...state, summaries: [...byInnings.values()].sort((a, b) => a.innings - b.innings) };
    }
    case 'match_state':
      return { ...state, matchState: action };
    default:
      return state;
  }
}

function addBalls(state: FeedState, incoming: BallMessage[]): FeedState {
  const fresh = incoming.filter((b) => b.seq > state.lastSeq).sort((a, b) => a.seq - b.seq);
  if (fresh.length === 0) return state;

  let { overResults, summaries, matchLoop, lastSeq } = state;
  let balls = state.balls.slice();
  const pendingCommentary = { ...state.pendingCommentary };
  for (const raw of fresh) {
    if (raw.seq <= lastSeq) continue; // duplicate inside the same batch
    const prev = balls.at(-1);
    if (prev && raw.innings < prev.innings) {
      // The demo match looped: a new match starts, drop the old one's balls and over results.
      balls = [];
      overResults = [];
      summaries = [];
      matchLoop += 1;
    }
    const waiting = pendingCommentary[raw.seq];
    delete pendingCommentary[raw.seq];
    balls.push(waiting !== undefined && !raw.commentary ? { ...raw, commentary: waiting } : raw);
    lastSeq = raw.seq;
  }
  if (balls.length > MAX_BALLS) balls = balls.slice(-MAX_BALLS);
  return { ...state, balls, pendingCommentary, lastSeq, overResults, summaries, matchLoop };
}

function addChat(state: FeedState, incoming: ChatMessageEvent[]): FeedState {
  const seen = new Set(state.chat.map((m) => m.id));
  const fresh = incoming.filter((m) => !seen.has(m.id));
  if (fresh.length === 0) return state;
  const chat = [...state.chat, ...fresh].sort((a, b) => a.id - b.id).slice(-MAX_CHAT);
  return { ...state, chat };
}

/** Balls of the latest innings, grouped by over, newest over first (what the Live tab shows). */
export function oversOfCurrentInnings(balls: BallMessage[]): Array<{ over: number; balls: BallMessage[] }> {
  const last = balls.at(-1);
  if (!last) return [];
  const groups = new Map<number, BallMessage[]>();
  for (const b of balls) {
    if (b.innings !== last.innings) continue;
    const g = groups.get(b.over);
    if (g) g.push(b);
    else groups.set(b.over, [b]);
  }
  return [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([over, list]) => ({ over, balls: list }));
}

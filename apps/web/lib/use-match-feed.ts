'use client';

import type { BallMessage, MatchDetail, ServerMessage } from '@krikbuzz/shared';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { api, ApiError, wsUrl } from './api';
import { feedReducer, initialFeed, type FeedState } from './feed-reducer';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

/** How many past balls the page loads on open: the current match fits easily (2 × 5 overs + extras). */
const HISTORY_BALLS = 150;
const BACKOFF_MIN_MS = 500;
const BACKOFF_MAX_MS = 10_000;

/**
 * Exponential backoff with jitter: 0.5 s, 1 s, 2 s … capped at 10 s, each stretched by a random 0–50 %.
 * The jitter matters at scale: when a server restarts, 100k phones must not all reconnect in the same millisecond.
 */
export function backoffMs(attempt: number, random = Math.random): number {
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** attempt);
  return Math.round(base * (1 + random() * 0.5));
}

/** A ball after which the "next over you can predict" may change: the server's answer is refetched. */
function movesPredictableOver(ball: BallMessage, prev: BallMessage | undefined): boolean {
  if (!prev || prev.innings !== ball.innings || prev.over !== ball.over) return true; // a new over started
  if (ball.isLegal && ball.ballInOver === 6) return true; // over complete
  if (ball.wicket) return true; // may end the innings
  return ball.score.target !== undefined && ball.score.runs >= ball.score.target; // chase won
}

export interface MatchFeed extends FeedState {
  detail: MatchDetail | null;
  status: ConnectionStatus;
  /** Set when the first load failed (unknown match, server down). */
  loadError: ApiError | null;
  retry(): void;
}

/**
 * Live state of one match (LLD §13).
 * Open: REST loads the match, the last HISTORY_BALLS balls, chat, summaries and the leaderboard; then the socket
 * opens with `since=<last seq we hold>`, so the server replays anything bowled in between before live balls.
 * Drop: reconnect with backoff + jitter, again with `since`, so a fan who lost signal gets every missed ball in
 * order. The reducer drops any ball it already has, so overlaps are harmless.
 */
export function useMatchFeed(matchId: string): MatchFeed {
  const [state, dispatch] = useReducer(feedReducer, initialFeed);
  const [detail, setDetail] = useState<MatchDetail | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [attemptKey, setAttemptKey] = useState(0);

  const lastSeq = useRef(0);
  const lastBall = useRef<BallMessage | undefined>(undefined);
  const detailTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const refreshDetail = useCallback(() => {
    clearTimeout(detailTimer.current);
    detailTimer.current = setTimeout(() => {
      api.match(matchId).then(setDetail, () => {});
    }, 250);
  }, [matchId]);

  const onBalls = useCallback(
    (balls: BallMessage[]) => {
      for (const b of balls) {
        if (b.seq <= lastSeq.current) continue;
        if (movesPredictableOver(b, lastBall.current)) refreshDetail();
        lastSeq.current = b.seq;
        lastBall.current = b;
      }
    },
    [refreshDetail],
  );

  useEffect(() => {
    let disposed = false;
    let socket: WebSocket | null = null;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      if (disposed) return;
      clearTimeout(timer);
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('offline');
        return; // the `online` event reconnects
      }
      const since = lastSeq.current > 0 ? `&since=${lastSeq.current}` : '';
      const ws = new WebSocket(wsUrl(`/ws?matchId=${encodeURIComponent(matchId)}${since}`));
      socket = ws;
      ws.onopen = () => {
        attempt = 0;
        setStatus('live');
        setLoadError((e) => (e?.status === 404 ? e : null));
      };
      ws.onmessage = (ev) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(ev.data as string) as ServerMessage;
        } catch {
          return;
        }
        if (msg.type === 'ball') onBalls([msg]);
        dispatch(msg);
      };
      ws.onclose = () => {
        if (socket !== ws || disposed) return;
        socket = null;
        setStatus(navigator.onLine ? 'reconnecting' : 'offline');
        timer = setTimeout(connect, backoffMs(attempt++));
      };
      ws.onerror = () => ws.close();
    };

    const reconnectNow = () => {
      if (disposed || socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING)
        return;
      attempt = 0;
      connect();
    };
    const onVisible = () => document.visibilityState === 'visible' && reconnectNow();
    const onOffline = () => setStatus('offline');

    (async () => {
      setStatus('connecting');
      setLoadError(null);
      try {
        const d = await api.match(matchId);
        if (disposed) return;
        setDetail(d);
        const from = Math.max(lastSeq.current, d.lastSeq - HISTORY_BALLS);
        const [{ balls }] = await Promise.all([
          api.balls(matchId, from, 1000),
          api.chatHistory(matchId).then(
            (r) => dispatch({ type: 'chat_history', messages: r.messages }),
            () => {},
          ),
          api.summaries(matchId).then(
            (r) =>
              dispatch({
                type: 'summaries',
                summaries: r.summaries.map((s) => ({ type: 'innings_summary', ...s })),
              }),
            () => {},
          ),
          api.leaderboard(matchId).then(
            (r) => dispatch({ type: 'leaderboard_snapshot', top: r.leaderboard }),
            () => {},
          ),
        ]);
        if (disposed) return;
        onBalls(balls);
        dispatch({ type: 'history', balls });
      } catch (e) {
        if (disposed) return;
        const err =
          e instanceof ApiError ? e : new ApiError(0, 'unknown', 'Something went wrong loading the match.');
        // A 404 is final. Anything else: still open the socket, it may work and it replays what we missed.
        if (err.status === 404 || lastSeq.current === 0) {
          setLoadError(err);
          if (err.status === 404) return;
        }
      }
      connect();
    })();

    window.addEventListener('online', reconnectNow);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      clearTimeout(timer);
      window.removeEventListener('online', reconnectNow);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      socket?.close();
    };
  }, [matchId, onBalls, attemptKey]);

  useEffect(() => () => clearTimeout(detailTimer.current), []);

  const retry = useCallback(() => setAttemptKey((k) => k + 1), []);
  return { ...state, detail, status, loadError, retry };
}

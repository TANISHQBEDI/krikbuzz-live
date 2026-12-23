import type {
  AskResponse,
  AuthResponse,
  BallsResponse,
  Bucket,
  ChatMessageEvent,
  FactSheet,
  LeaderboardResponse,
  MatchDetail,
  MatchesResponse,
  SummariesResponse,
} from '@krikbuzz/shared';

/**
 * Where the API lives. Production default '' = same origin: Caddy serves the web app, /api and /ws together.
 * `next dev` defaults to the local Nest server. NEXT_PUBLIC_API_URL overrides both (read at build time).
 */
export const API_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? (process.env.NODE_ENV === 'development' ? 'http://localhost:3001' : '')
).replace(/\/$/, '');

export function wsUrl(path: string): string {
  const base = API_URL || (typeof window === 'undefined' ? '' : window.location.origin);
  return base.replace(/^http/, 'ws') + path;
}

/** Every non-2xx response, with the API's `{ error, message }` body and Retry-After when the server sent one. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfterSec: number | null = null,
  ) {
    super(message);
  }
}

let tokenGetter: () => string | null = () => null;
/** The auth provider registers how to read the current token, so callers never pass it around. */
export function setTokenGetter(get: () => string | null): void {
  tokenGetter = get;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  const token = tokenGetter();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, { ...init, headers, cache: 'no-store' });
  } catch {
    throw new ApiError(0, 'network', 'Can’t reach the server. Check your connection and try again.');
  }
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const retry = Number(res.headers.get('Retry-After'));
    throw new ApiError(
      res.status,
      body?.error ?? 'http_error',
      body?.message ?? `Request failed (${res.status}).`,
      Number.isFinite(retry) && retry > 0 ? retry : null,
    );
  }
  return body as T;
}

const post = <T>(path: string, data: unknown) =>
  request<T>(path, { method: 'POST', body: JSON.stringify(data) });

export interface PredictionView {
  id: number;
  innings: number;
  over: number;
  bucket: Bucket;
  points: number | null;
  cycle: number;
}
export interface MyPredictionsResponse {
  predictions: PredictionView[];
  totalPoints: number;
  rank: number | null;
}

export const api = {
  signup: (email: string, password: string, name: string) =>
    post<AuthResponse>('/auth/signup', { email, password, name }),
  login: (email: string, password: string) => post<AuthResponse>('/auth/login', { email, password }),

  matches: () => request<MatchesResponse>('/matches'),
  match: (id: string) => request<MatchDetail>(`/matches/${encodeURIComponent(id)}`),
  balls: (id: string, since: number, limit?: number) =>
    request<BallsResponse>(
      `/matches/${encodeURIComponent(id)}/balls?since=${since}${limit ? `&limit=${limit}` : ''}`,
    ),
  scorecard: (id: string) => request<FactSheet>(`/matches/${encodeURIComponent(id)}/scorecard`),
  summaries: (id: string) => request<SummariesResponse>(`/matches/${encodeURIComponent(id)}/summaries`),

  predict: (id: string, innings: number, over: number, bucket: Bucket) =>
    post<PredictionView>(`/matches/${encodeURIComponent(id)}/predictions`, { innings, over, bucket }),
  myPredictions: (id: string) =>
    request<MyPredictionsResponse>(`/matches/${encodeURIComponent(id)}/predictions/me`),
  leaderboard: (id: string) => request<LeaderboardResponse>(`/matches/${encodeURIComponent(id)}/leaderboard`),

  chatHistory: (id: string, limit = 50) =>
    request<{ messages: ChatMessageEvent[] }>(`/matches/${encodeURIComponent(id)}/chat?limit=${limit}`),
  chat: (id: string, text: string) =>
    post<ChatMessageEvent>(`/matches/${encodeURIComponent(id)}/chat`, { text }),

  ask: (id: string, question: string) =>
    post<AskResponse>(`/matches/${encodeURIComponent(id)}/ask`, { question }),
};

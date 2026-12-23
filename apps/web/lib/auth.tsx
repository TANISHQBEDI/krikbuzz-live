'use client';

import type { AuthResponse, PublicUser } from '@krikbuzz/shared';
import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
import { api, setTokenGetter } from './api';

/**
 * The session lives in localStorage: the contract requires Bearer tokens, so there is no cookie to lean on.
 * Trade-off (LLD §13): readable by XSS, so the app never renders user-supplied HTML.
 * useSyncExternalStore keeps every tab in step: logging out in one tab logs out the others (the `storage` event).
 */
const KEY = 'krikbuzz.session';

interface Session {
  token: string;
  user: PublicUser;
}

function read(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

let cached: { raw: string | null; session: Session | null } = { raw: null, session: null };
function snapshot(): Session | null {
  const raw = localStorage.getItem(KEY);
  if (raw !== cached.raw) cached = { raw, session: read() };
  return cached.session;
}

const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener('storage', cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', cb);
  };
}
function write(session: Session | null) {
  if (session) localStorage.setItem(KEY, JSON.stringify(session));
  else localStorage.removeItem(KEY);
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') setTokenGetter(() => snapshot()?.token ?? null);

interface AuthValue {
  user: PublicUser | null;
  /** False during server render and the first client render: don't flash "Log in" before we know. */
  ready: boolean;
  login(email: string, password: string): Promise<PublicUser>;
  signup(email: string, password: string, name: string): Promise<PublicUser>;
  logout(): void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const session = useSyncExternalStore(subscribe, snapshot, () => undefined);
  const save = useCallback((res: AuthResponse) => {
    write({ token: res.token, user: res.user });
    return res.user;
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      user: session?.user ?? null,
      ready: session !== undefined,
      login: (email, password) => api.login(email, password).then(save),
      signup: (email, password, name) => api.signup(email, password, name).then(save),
      logout: () => write(null),
    }),
    [session, save],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** Call when the API answers 401 to a stored token (expired or revoked): drop it so the UI asks to log in again. */
export function clearSession(): void {
  write(null);
}

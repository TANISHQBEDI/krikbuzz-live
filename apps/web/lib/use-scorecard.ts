'use client';

import type { FactSheet } from '@krikbuzz/shared';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';

const MIN_GAP_MS = 1500;
const cacheKey = (matchId: string) => `krikbuzz.scorecard.${matchId}`;

export interface Scorecard {
  sheet: FactSheet | null;
  /** True when `sheet` came from this device's last copy because the server can't be reached. */
  offline: boolean;
  error: boolean;
}

/**
 * The scorecard (batting/bowling cards, extras, fall of wickets) is the server's fact sheet: the same data "Ask the
 * match" answers from. It is refetched when a new ball lands (the server caches it per ball, so this is cheap) at
 * most every 1.5 s, and the last copy is kept on the device so the scorecard still opens offline (PWA bonus).
 */
export function useScorecard(matchId: string, lastSeq: number): Scorecard {
  const [state, setState] = useState<Scorecard>({ sheet: null, offline: false, error: false });
  const lastFetch = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const run = () => {
      lastFetch.current = Date.now();
      api.scorecard(matchId).then(
        (sheet) => {
          setState({ sheet, offline: false, error: false });
          try {
            localStorage.setItem(cacheKey(matchId), JSON.stringify(sheet));
          } catch {
            /* storage full or disabled: the live view still works */
          }
        },
        () =>
          setState((s) => {
            // Server unreachable: fall back to the copy saved on this device, if there is one.
            const sheet = s.sheet ?? savedCopy(matchId);
            return { sheet, offline: sheet !== null, error: sheet === null };
          }),
      );
    };
    const wait = Math.max(0, MIN_GAP_MS - (Date.now() - lastFetch.current));
    clearTimeout(timer.current);
    timer.current = setTimeout(run, wait);
    return () => clearTimeout(timer.current);
  }, [matchId, lastSeq]);

  return state;
}

function savedCopy(matchId: string): FactSheet | null {
  try {
    const raw = localStorage.getItem(cacheKey(matchId));
    return raw ? (JSON.parse(raw) as FactSheet) : null;
  } catch {
    return null;
  }
}

'use client';

import { useSyncExternalStore } from 'react';

/** False on the server and first paint, then the real answer. Used to pick the one-column or two-column layout. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', cb);
      return () => mql.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

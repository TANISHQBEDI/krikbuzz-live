'use client';

import type { MatchSummary } from '@krikbuzz/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';

const STATUS: Record<MatchSummary['status'], string> = {
  live: 'Live now',
  paused: 'Paused',
  completed: 'Finished',
};

/** Matches with their live score; refreshed every 10 s (the match page itself is the realtime view). */
export function MatchList() {
  const [matches, setMatches] = useState<MatchSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api.matches().then(
        (r) => {
          if (!alive) return;
          setMatches(r.matches);
          setError(null);
        },
        (e) => alive && setError(e instanceof ApiError ? e.message : 'Couldn’t load matches.'),
      );
    void load();
    const t = setInterval(load, 10_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [attempt]);

  if (error && !matches) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Matches didn’t load.</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-3">
          {error}
          <Button size="sm" variant="outline" onClick={() => setAttempt((a) => a + 1)}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (!matches) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading matches">
        <Skeleton className="h-36 w-full rounded-xl" />
      </div>
    );
  }
  if (matches.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
        No matches right now.
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {matches.map((m) => (
        <li key={m.id}>
          <Link
            href={`/match/${encodeURIComponent(m.id)}`}
            className="group block rounded-xl bg-outfield p-4 text-board-text transition-colors hover:bg-outfield-deep focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span className="flex items-center justify-between gap-3 text-sm text-board-muted">
              <span>{m.name}</span>
              <span className="inline-flex items-center gap-1.5">
                {m.status === 'live' && (
                  <span aria-hidden className="size-2 rounded-full bg-[#4ade80] motion-safe:animate-pulse" />
                )}
                {STATUS[m.status]}
              </span>
            </span>
            <span className="mt-1 block font-board text-3xl font-bold">
              {m.teamA} v {m.teamB}
            </span>
            {m.score ? (
              <span className="mt-2 block font-board text-xl tabular">
                {m.score.runs}/{m.score.wickets}{' '}
                <span className="text-base text-board-muted">
                  ({m.score.overs} ov, innings {m.innings})
                </span>
              </span>
            ) : (
              <span className="mt-2 block text-board-muted">Starting soon</span>
            )}
            <span className="mt-3 inline-block text-sm font-medium underline-offset-4 group-hover:underline">
              Open the match centre
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

'use client';

import type { LeaderboardEntry } from '@krikbuzz/shared';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

/** Live leaderboard: the server pushes a fresh top list after every scored over. */
export function LeaderboardPanel({ entries }: { entries: LeaderboardEntry[] | null }) {
  const { user } = useAuth();

  if (entries === null) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading leaderboard">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-11 w-full" />
        ))}
      </div>
    );
  }
  if (entries.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
        No points yet. Predict the next over and you could top this table when it ends.
      </p>
    );
  }

  return (
    <section aria-labelledby="lb-title">
      <h2 id="lb-title" className="sr-only">
        Leaderboard
      </h2>
      <ol className="divide-y rounded-lg bg-card ring-1 ring-border">
        {entries.map((e) => {
          const me = user?.id === e.userId;
          return (
            <li
              key={e.userId}
              className={cn('flex items-center gap-3 px-3 py-2.5', me && 'bg-accent')}
              aria-current={me ? 'true' : undefined}
            >
              <span
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-full font-board text-lg font-bold tabular',
                  e.rank === 1 ? 'bg-six text-ink' : 'text-muted-foreground',
                )}
              >
                {e.rank}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">
                {e.name}
                {me && <span className="text-muted-foreground"> (you)</span>}
              </span>
              <span className="font-board text-lg font-semibold tabular">
                {e.points}
                <span className="ml-1 font-sans text-xs font-normal text-muted-foreground">pts</span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MatchCentre } from '@/components/match/match-centre';
import { Skeleton } from '@/components/ui/skeleton';

export const metadata: Metadata = { title: 'Live match' };

/** The shell renders at once; the live centre is a client component that opens the socket in the browser. */
export default function MatchPage({ params }: PageProps<'/match/[id]'>) {
  return (
    <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 lg:py-6">
      <Suspense fallback={<MatchSkeleton />}>
        {params.then(({ id }) => (
          <MatchCentre key={id} matchId={id} />
        ))}
      </Suspense>
    </main>
  );
}

function MatchSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading match">
      <Skeleton className="h-56 w-full rounded-xl" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

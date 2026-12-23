import type { BallMessage, InningsSummaryMessage, OverResultMessage } from '@krikbuzz/shared';
import { oversOfCurrentInnings } from '@/lib/feed-reducer';
import { ballOutcome, ballPosition } from '@/lib/ball-format';
import { cn } from '@/lib/utils';
import { BallChip } from './ball-chip';
import { InningsSummaries } from './innings-summaries';

interface Props {
  balls: BallMessage[];
  overResults: OverResultMessage[];
  summaries: InningsSummaryMessage[];
  loading: boolean;
}

/** Ball-by-ball for the current innings, newest over first, each ball with its AI commentary line. */
export function BallFeed({ balls, overResults, summaries, loading }: Props) {
  const overs = oversOfCurrentInnings(balls);
  const innings = balls.at(-1)?.innings;

  if (loading && balls.length === 0) return <FeedSkeleton />;

  return (
    <div className="space-y-4">
      <InningsSummaries summaries={summaries} />
      {overs.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
          No balls bowled in this innings yet. Each delivery shows up here with a line of commentary.
        </p>
      ) : (
        <ol className="space-y-4" aria-label={`Innings ${innings}, ball by ball`}>
          {overs.map(({ over, balls: list }) => {
            const result = overResults.find((o) => o.innings === innings && o.over === over);
            return (
              <li key={over}>
                <section aria-labelledby={`over-${over}`} className="rounded-lg bg-card ring-1 ring-border">
                  <h3
                    id={`over-${over}`}
                    className="flex items-baseline justify-between border-b px-3 py-2 font-board text-base font-semibold"
                  >
                    <span>Over {over + 1}</span>
                    {result && (
                      <span className="text-sm font-medium text-muted-foreground tabular">
                        {result.runs} run{result.runs === 1 ? '' : 's'}, bucket {result.bucket}
                      </span>
                    )}
                  </h3>
                  <ol className="divide-y">
                    {[...list].reverse().map((b) => (
                      <BallRow key={b.seq} ball={b} />
                    ))}
                  </ol>
                </section>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function BallRow({ ball }: { ball: BallMessage }) {
  return (
    <li className={cn('flex gap-3 px-3 py-2.5', ball.wicket && 'bg-leather/6')}>
      <BallChip ball={ball} />
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground tabular">
          {ballPosition(ball)} {ball.bowler} to {ball.batter}
          <span className="sr-only">: {ballOutcome(ball)}</span>
        </p>
        {ball.commentary ? (
          <p className="mt-0.5 text-[0.95rem] leading-snug">{ball.commentary}</p>
        ) : (
          <p className="mt-0.5 text-[0.95rem] leading-snug text-muted-foreground">{ballOutcome(ball)}</p>
        )}
      </div>
      <span
        className="self-start pt-0.5 text-xs text-muted-foreground tabular"
        aria-label={`Score ${ball.score.runs} for ${ball.score.wickets}`}
      >
        {ball.score.runs}/{ball.score.wickets}
      </span>
    </li>
  );
}

function FeedSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading balls">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex gap-3 rounded-lg bg-card p-3 ring-1 ring-border">
          <div className="size-9 shrink-0 animate-pulse rounded-full bg-muted" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-32 animate-pulse rounded bg-muted" />
            <div className="h-4 w-full animate-pulse rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

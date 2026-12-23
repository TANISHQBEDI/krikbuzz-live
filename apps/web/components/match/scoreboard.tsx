import type { BallMessage, FactSheet, MatchDetail, ScoreSnapshot } from '@krikbuzz/shared';
import { Skeleton } from '@/components/ui/skeleton';
import type { ConnectionStatus } from '@/lib/use-match-feed';
import { BallChip } from './ball-chip';
import { ConnectionPill } from './connection-pill';

interface Props {
  detail: MatchDetail | null;
  lastBall: BallMessage | undefined;
  thisOver: BallMessage[];
  sheet: FactSheet | null;
  status: ConnectionStatus;
  /** Set when the scorecard shown is this device's saved copy (offline). */
  staleOvers?: string | null;
}

/**
 * The scoreboard: the thing a fan opens the app for. Runs, wickets, overs and run rate come straight from the
 * latest ball's `score` (the server's projection), so the board is correct to the ball the moment it lands.
 */
export function Scoreboard({ detail, lastBall, thisOver, sheet, status, staleOvers }: Props) {
  // Offline with nothing live yet: the scorecard copy saved on this device still gives the last known score.
  const saved = sheet?.innings.filter((i) => i.score).at(-1);
  const score: ScoreSnapshot | null = lastBall?.score ?? detail?.score ?? saved?.score ?? null;
  const battingTeam = lastBall?.battingTeam ?? detail?.battingTeam ?? saved?.battingTeam ?? null;
  const innings = sheet?.innings.find((i) => i.innings === (lastBall?.innings ?? detail?.innings));
  const fresh = sheet?.asOf?.seq === lastBall?.seq;

  const striker = lastBall && innings?.batting?.find((b) => b.name === lastBall.batter);
  const nonStriker = lastBall && innings?.batting?.find((b) => b.name === lastBall.nonStriker);
  const bowler = lastBall && innings?.bowling?.find((b) => b.name === lastBall.bowler);

  return (
    <section
      aria-labelledby="scoreboard-title"
      className="relative overflow-hidden rounded-xl bg-outfield text-board-text shadow-[inset_0_-40px_80px_-40px_rgba(0,0,0,0.35)]"
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-3">
        <h1 id="scoreboard-title" className="font-board text-sm font-semibold tracking-wide text-board-muted">
          {detail ? (
            <>
              {detail.teamA} v {detail.teamB}
              <span className="sr-only">: live scoreboard</span>
            </>
          ) : (
            <Skeleton className="h-4 w-40 bg-white/15" />
          )}
        </h1>
        <ConnectionPill status={status} />
      </div>

      <div className="px-4 pb-3 pt-1">
        {score && battingTeam ? (
          <>
            <p className="font-board text-lg font-semibold">{battingTeam}</p>
            <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span
                className="font-board text-6xl font-bold leading-none tabular"
                aria-label={`${score.runs} for ${score.wickets}`}
              >
                {score.runs}/{score.wickets}
              </span>
              <span className="font-board text-2xl font-semibold tabular">
                {score.overs}
                <span className="ml-1 text-base font-medium text-board-muted">ov</span>
              </span>
              <span className="text-sm text-board-muted tabular">Run rate {score.runRate.toFixed(2)}</span>
            </p>
            <ChaseLine target={score.target} runs={score.runs} chase={fresh ? innings?.chase : undefined} />
            {sheet?.result && <p className="mt-2 font-medium text-six">{sheet.result}</p>}
          </>
        ) : detail && !lastBall ? (
          <p className="py-6 text-board-muted">
            The first ball is coming up. Stay on this page and it appears here live.
          </p>
        ) : (
          <div className="space-y-2 py-1" aria-label="Loading score">
            <Skeleton className="h-5 w-32 bg-white/15" />
            <Skeleton className="h-14 w-56 bg-white/15" />
          </div>
        )}
        {staleOvers && (
          <p className="mt-2 rounded bg-black/25 px-2 py-1 text-xs">
            You’re offline. Showing the last score saved on this device, after {staleOvers} overs.
          </p>
        )}
      </div>

      {lastBall && (
        <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t border-white/12 px-4 py-2.5 text-sm">
          <dl className="space-y-0.5">
            <PlayerRow
              name={lastBall.batter}
              on="striker"
              figures={striker ? `${striker.runs} (${striker.balls})` : null}
            />
            <PlayerRow
              name={lastBall.nonStriker}
              figures={nonStriker ? `${nonStriker.runs} (${nonStriker.balls})` : null}
            />
          </dl>
          <dl className="text-right">
            <dt className="text-board-muted">Bowling</dt>
            <dd className="font-medium">
              {lastBall.bowler}
              {bowler && (
                <span className="ml-2 font-board tabular text-board-muted">
                  {bowler.wickets}-{bowler.runs} ({bowler.overs})
                </span>
              )}
            </dd>
          </dl>
        </div>
      )}

      {lastBall && (
        <div className="flex items-center gap-3 border-t border-white/12 bg-outfield-deep/60 px-4 py-2.5">
          <span className="shrink-0 text-xs text-board-muted">Over {lastBall.over + 1}</span>
          <ol className="flex flex-wrap gap-1.5" aria-label={`Over ${lastBall.over + 1} so far`}>
            {thisOver.map((b) => (
              <li key={b.seq}>
                <BallChip ball={b} onBoard animate={b.seq === lastBall.seq} />
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

function PlayerRow({ name, figures, on }: { name: string; figures: string | null; on?: 'striker' }) {
  return (
    <div className="flex gap-2">
      <dt className="font-medium">
        {name}
        {on && (
          <span aria-label=" (on strike)" className="ml-0.5 text-six">
            *
          </span>
        )}
      </dt>
      <dd className="font-board tabular text-board-muted">{figures ?? ''}</dd>
    </div>
  );
}

function ChaseLine({
  target,
  runs,
  chase,
}: {
  target: number | undefined;
  runs: number;
  chase: { runsNeeded: number; ballsLeft: number; requiredRunRate: number | null } | undefined;
}) {
  if (target === undefined) return null;
  if (runs >= target) return <p className="mt-1.5 text-sm">Target {target} reached.</p>;
  return (
    <p className="mt-1.5 text-sm">
      Target {target}
      {chase && (
        <>
          , need <strong className="font-semibold">{chase.runsNeeded}</strong> from {chase.ballsLeft} balls
          {chase.requiredRunRate !== null && (
            <span className="text-board-muted"> (required rate {chase.requiredRunRate.toFixed(2)})</span>
          )}
        </>
      )}
    </p>
  );
}

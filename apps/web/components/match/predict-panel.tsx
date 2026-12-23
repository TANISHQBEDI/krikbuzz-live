'use client';

import {
  BUCKETS,
  type BallMessage,
  type Bucket,
  type MatchDetail,
  type OverResultMessage,
} from '@krikbuzz/shared';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api, ApiError, type MyPredictionsResponse } from '@/lib/api';
import { clearSession, useAuth } from '@/lib/auth';
import { LoginPrompt } from './login-prompt';

const BUCKET_HINT: Record<Bucket, string> = {
  '0-5': 'a tight over',
  '6-10': 'a steady over',
  '11+': 'a big over',
};

interface Props {
  matchId: string;
  detail: MatchDetail | null;
  lastBall: BallMessage | undefined;
  overResults: OverResultMessage[];
}

/**
 * M4: pick the runs bucket for the next over before it starts. The server is the referee (one prediction per fan
 * per over, locked at the first ball); this panel only mirrors its answers.
 */
export function PredictPanel({ matchId, detail, lastBall, overResults }: Props) {
  const { user, ready } = useAuth();
  const target = detail?.nextOver ?? null;
  const targetKey = target ? `${detail?.cycle}:${target.innings}:${target.over}` : '';
  // Pick and error belong to one over: when the next over opens they reset by themselves.
  const [picked, setPicked] = useState<{ key: string; bucket: Bucket | '' }>({ key: '', bucket: '' });
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const pick = picked.key === targetKey ? picked.bucket : '';
  const error = failed?.key === targetKey ? failed.message : null;
  const setPick = (bucket: Bucket | '') => setPicked({ key: targetKey, bucket });
  const setError = (message: string | null) => setFailed(message ? { key: targetKey, message } : null);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<MyPredictionsResponse | null>(null);

  // Between a new over's first ball and the refreshed match detail, the target over may already have started.
  const started =
    !!target && !!lastBall && lastBall.innings === target.innings && lastBall.over >= target.over;
  const cycle = detail?.cycle;
  const current = mine?.predictions.filter((p) => p.cycle === cycle) ?? [];
  const already = target
    ? current.find((p) => p.innings === target.innings && p.over === target.over)
    : undefined;

  const loadMine = useCallback(() => {
    if (!user) return;
    api.myPredictions(matchId).then(setMine, (e) => {
      if (e instanceof ApiError && e.status === 401) clearSession();
    });
  }, [matchId, user]);

  // Reload when an over is scored: that is when points land.
  const scored = overResults.length;
  useEffect(() => {
    loadMine();
  }, [loadMine, scored]);

  if (!ready) return null;
  if (!user) return <LoginPrompt action="predict each over and climb the leaderboard" />;

  async function submit() {
    if (!target || !pick) return;
    setBusy(true);
    setError(null);
    try {
      await api.predict(matchId, target.innings, target.over, pick);
      toast.success(`Prediction saved: ${pick} runs in over ${target.over + 1}`);
      loadMine();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clearSession();
        return;
      }
      setError(e instanceof ApiError ? friendly(e) : 'Couldn’t save your prediction. Try again.');
      if (e instanceof ApiError && e.code === 'already_predicted') loadMine();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <section aria-labelledby="predict-title" className="rounded-lg bg-card p-4 ring-1 ring-border">
        {!target ? (
          <p className="text-muted-foreground">Loading the next over…</p>
        ) : (
          <>
            <h2 id="predict-title" className="font-board text-2xl font-semibold">
              How many runs in over {target.over + 1}?
            </h2>
            <p className="text-sm text-muted-foreground">
              Innings {target.innings}. 10 points for the right bucket, 3 for the one next to it. Closes when
              the over starts.
            </p>

            {already ? (
              <p className="mt-4 rounded-md bg-accent px-3 py-3">
                You picked <strong>{already.bucket}</strong> for this over. Good luck.
              </p>
            ) : started ? (
              <p className="mt-4 rounded-md bg-muted px-3 py-3 text-muted-foreground" role="status">
                Over {target.over + 1} has started, so it’s closed. The next over opens in a moment.
              </p>
            ) : (
              <form
                className="mt-4 space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit();
                }}
              >
                <ToggleGroup
                  type="single"
                  value={pick}
                  onValueChange={(v) => setPick(v as Bucket | '')}
                  aria-label="Runs in the over"
                  className="grid w-full grid-cols-3 gap-2"
                  spacing={2}
                >
                  {BUCKETS.map((b) => (
                    <ToggleGroupItem
                      key={b}
                      value={b}
                      variant="outline"
                      className="h-auto flex-col gap-0 rounded-lg! py-3 data-[state=on]:border-outfield data-[state=on]:bg-outfield data-[state=on]:text-white"
                    >
                      <span className="font-board text-2xl font-bold">{b}</span>
                      <span className="text-xs opacity-80">{BUCKET_HINT[b]}</span>
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <Button type="submit" size="lg" className="h-11 w-full text-base" disabled={!pick || busy}>
                  {busy ? 'Saving…' : pick ? `Predict ${pick} for over ${target.over + 1}` : 'Pick a bucket'}
                </Button>
              </form>
            )}
            {error && (
              <Alert variant="destructive" className="mt-3">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </>
        )}
      </section>

      <section aria-labelledby="my-preds">
        <div className="flex items-baseline justify-between">
          <h2 id="my-preds" className="font-board text-xl font-semibold">
            Your predictions
          </h2>
          {mine && (
            <p className="text-sm tabular">
              <strong>{mine.totalPoints}</strong> pts{mine.rank !== null && <>, rank {mine.rank}</>}
            </p>
          )}
        </div>
        {current.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No predictions in this match yet. Pick a bucket above for the next over.
          </p>
        ) : (
          <ul className="mt-2 divide-y rounded-lg bg-card ring-1 ring-border">
            {current.map((p) => {
              const actual = overResults.find((o) => o.innings === p.innings && o.over === p.over);
              return (
                <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span>
                    Innings {p.innings}, over {p.over + 1}: <strong>{p.bucket}</strong>
                    {actual && <span className="text-muted-foreground"> (went for {actual.runs})</span>}
                  </span>
                  <span className="shrink-0 font-board text-base font-semibold tabular">
                    {p.points === null ? (
                      <span className="font-sans text-xs text-muted-foreground">Waiting</span>
                    ) : (
                      `+${p.points}`
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function friendly(e: ApiError): string {
  if (e.code === 'already_predicted') return 'You already predicted this over. One prediction per over.';
  if (e.code === 'over_locked') return 'That over has started, so predictions are closed. Try the next one.';
  return e.message;
}

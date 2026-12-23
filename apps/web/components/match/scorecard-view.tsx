import type { FactSheet, InningsFacts } from '@krikbuzz/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

/** Full scorecard from the server's fact sheet: the same numbers "Ask the match" answers from. */
export function ScorecardView({
  sheet,
  error,
  offline,
}: {
  sheet: FactSheet | null;
  error: boolean;
  offline: boolean;
}) {
  if (!sheet) {
    if (error)
      return (
        <Alert variant="destructive">
          <AlertDescription>
            The scorecard didn’t load. It retries when the next ball is bowled.
          </AlertDescription>
        </Alert>
      );
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading scorecard">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const played = sheet.innings.filter((i) => i.score);
  if (played.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
        The scorecard fills in from the first ball.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {offline && (
        <Alert>
          <AlertDescription>
            You’re offline. This is the scorecard saved on this device
            {sheet.asOf ? `, after ${sheet.asOf.overs} overs of innings ${sheet.asOf.innings}` : ''}.
          </AlertDescription>
        </Alert>
      )}
      {sheet.result && <p className="font-board text-xl font-semibold text-outfield">{sheet.result}</p>}
      {[...played].reverse().map((inn) => (
        <InningsCard key={inn.innings} inn={inn} />
      ))}
    </div>
  );
}

function InningsCard({ inn }: { inn: InningsFacts }) {
  const s = inn.score!;
  return (
    <section
      aria-labelledby={`inn-${inn.innings}`}
      className="overflow-hidden rounded-lg bg-card ring-1 ring-border"
    >
      <h3
        id={`inn-${inn.innings}`}
        className="flex items-baseline justify-between gap-2 bg-outfield px-3 py-2 font-board text-lg font-semibold text-board-text"
      >
        <span>{inn.battingTeam}</span>
        <span className="tabular">
          {s.runs}/{s.wickets} <span className="text-sm font-medium text-board-muted">({s.overs} ov)</span>
        </span>
      </h3>

      {inn.batting && inn.batting.length > 0 && (
        <Table>
          <caption className="sr-only">{inn.battingTeam} batting</caption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Batter</TableHead>
              <TableHead scope="col" className="text-right">
                R
              </TableHead>
              <TableHead scope="col" className="text-right">
                B
              </TableHead>
              <TableHead scope="col" className="text-right">
                4s
              </TableHead>
              <TableHead scope="col" className="text-right">
                6s
              </TableHead>
              <TableHead scope="col" className="text-right">
                SR
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {inn.batting.map((b) => (
              <TableRow key={b.name}>
                <TableCell className="whitespace-normal">
                  <span className="font-medium">{b.name}</span>
                  <span className="block text-xs text-muted-foreground">{b.status}</span>
                </TableCell>
                <TableCell className="text-right font-semibold tabular">{b.runs}</TableCell>
                <TableCell className="text-right tabular">{b.balls}</TableCell>
                <TableCell className="text-right tabular">{b.fours}</TableCell>
                <TableCell className="text-right tabular">{b.sixes}</TableCell>
                <TableCell className="text-right tabular">{b.strikeRate.toFixed(1)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {inn.extras && (
        <p className="border-t px-3 py-2 text-sm">
          Extras <strong className="tabular">{inn.extras.total}</strong>{' '}
          <span className="text-muted-foreground tabular">
            (wd {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes})
          </span>
        </p>
      )}

      {inn.fallOfWickets && inn.fallOfWickets.length > 0 && (
        <p className="border-t px-3 py-2 text-sm">
          <span className="font-medium">Fall of wickets: </span>
          <span className="text-muted-foreground tabular">
            {inn.fallOfWickets.map((f) => `${f.score}-${f.wicket} (${f.player}, ${f.overs})`).join(', ')}
          </span>
        </p>
      )}

      {inn.bowling && inn.bowling.length > 0 && (
        <Table className="border-t">
          <caption className="sr-only">{inn.bowlingTeam} bowling</caption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Bowler</TableHead>
              <TableHead scope="col" className="text-right">
                O
              </TableHead>
              <TableHead scope="col" className="text-right">
                R
              </TableHead>
              <TableHead scope="col" className="text-right">
                W
              </TableHead>
              <TableHead scope="col" className="text-right">
                Econ
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {inn.bowling.map((b) => (
              <TableRow key={b.name}>
                <TableCell className="font-medium">{b.name}</TableCell>
                <TableCell className="text-right tabular">{b.overs}</TableCell>
                <TableCell className="text-right tabular">{b.runs}</TableCell>
                <TableCell className="text-right font-semibold tabular">{b.wickets}</TableCell>
                <TableCell className="text-right tabular">{b.economy.toFixed(2)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

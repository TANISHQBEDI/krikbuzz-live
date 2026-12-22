import type { ExtraType } from '@krikbuzz/shared';
import { isLegalDelivery, oversText, runRate } from '../scoreboard.js';

/** The ball fields the fact sheet needs (a stored `Ball` row satisfies it). */
export interface FactBall {
  seq: number;
  innings: number;
  over: number; // 0-based
  ballInOver: number;
  battingTeam: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  runsBat: number;
  extras: number;
  extraType: ExtraType | null;
  wicketKind: string | null;
  playerOut: string | null;
}

export interface MatchInfo {
  teamA: string;
  teamB: string;
  oversPerInnings: number;
}

export interface BattingLine {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  /** "not out", or how they were dismissed, e.g. "caught, bowler L. Hartley". */
  status: string;
}

export interface BowlingLine {
  name: string;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
}

export interface InningsFacts {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  complete: boolean;
  score?: { runs: number; wickets: number; overs: string; runRate: number };
  chase?: { target: number; runsNeeded: number; ballsLeft: number; requiredRunRate: number | null };
  batting?: BattingLine[];
  bowling?: BowlingLine[];
  extras?: { total: number; wides: number; noBalls: number; byes: number; legByes: number };
  fallOfWickets?: Array<{ wicket: number; score: number; overs: string; player: string }>;
  /** `over` is 1-based, as commentators say it ("the 3rd over"). */
  overs?: Array<{ over: number; bowler: string; runs: number; wickets: number }>;
}

export interface Leaders {
  topScorers: { names: string[]; runs: number } | null;
  bestBowling: { names: string[]; wickets: number; runs: number } | null;
  mostSixes: { names: string[]; sixes: number } | null;
  mostFours: { names: string[]; fours: number } | null;
}

export interface FactSheet {
  match: { teams: [string, string]; oversPerInnings: number; playersPerSide: number };
  asOf: { seq: number; innings: number; overs: string } | null;
  innings: InningsFacts[];
  leaders?: Leaders;
  result?: string;
}

type Section = 'score' | 'batting' | 'bowling' | 'extras' | 'fallOfWickets' | 'overs' | 'leaders' | 'result';

const PLAYERS_PER_SIDE = 11;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Builds the facts an LLM may use (PATTERNS B7 Builder, A12 grounding): every number a fan could ask about is computed
 * here, in code, so the model only phrases answers and never adds, sorts or divides.
 *
 *   new FactSheetBuilder(match, balls).score().batting().bowling().leaders().build()
 *
 * Pure: the same balls always give the same sheet, so it's unit-tested directly and cacheable per last seq.
 */
export class FactSheetBuilder {
  private readonly sections = new Set<Section>();
  private inningsFilter: number | null = null;

  constructor(
    private readonly match: MatchInfo,
    /** Balls of ONE loop of the match, in seq order. */
    private readonly balls: readonly FactBall[],
  ) {}

  score(): this {
    return this.with('score');
  }
  batting(): this {
    return this.with('batting');
  }
  bowling(): this {
    return this.with('bowling');
  }
  extras(): this {
    return this.with('extras');
  }
  fallOfWickets(): this {
    return this.with('fallOfWickets');
  }
  overs(): this {
    return this.with('overs');
  }
  leaders(): this {
    return this.with('leaders');
  }
  result(): this {
    return this.with('result');
  }
  /** Everything (what "Ask the match" uses). */
  all(): this {
    for (const s of [
      'score',
      'batting',
      'bowling',
      'extras',
      'fallOfWickets',
      'overs',
      'leaders',
      'result',
    ] as const) {
      this.sections.add(s);
    }
    return this;
  }
  /** Only one innings (what an innings summary uses). */
  onlyInnings(n: number): this {
    this.inningsFilter = n;
    return this;
  }

  build(): FactSheet {
    const { teamA, teamB, oversPerInnings } = this.match;
    const byInnings = new Map<number, FactBall[]>();
    for (const b of this.balls) byInnings.set(b.innings, [...(byInnings.get(b.innings) ?? []), b]);

    const all = [...byInnings.entries()]
      .sort(([a], [b]) => a - b)
      .map(([n, balls]) => this.inningsFacts(n, balls));
    const first = all.find((i) => i.innings === 1);
    const firstRuns = first ? sumRuns(byInnings.get(1)!) : 0;
    if (first && all[1] && this.sections.has('score')) {
      const chasing = all[1];
      const balls2 = byInnings.get(2)!;
      const runs = sumRuns(balls2);
      const legal = balls2.filter((b) => isLegalDelivery(b.extraType)).length;
      const target = firstRuns + 1;
      const ballsLeft = Math.max(0, oversPerInnings * 6 - legal);
      const runsNeeded = Math.max(0, target - runs);
      chasing.chase = {
        target,
        runsNeeded,
        ballsLeft,
        requiredRunRate: ballsLeft > 0 && runsNeeded > 0 ? round2((runsNeeded * 6) / ballsLeft) : null,
      };
    }

    const last = this.balls.at(-1);
    const sheet: FactSheet = {
      match: { teams: [teamA, teamB], oversPerInnings, playersPerSide: PLAYERS_PER_SIDE },
      asOf: last
        ? {
            seq: last.seq,
            innings: last.innings,
            overs: oversText(byInnings.get(last.innings)!.filter((b) => isLegalDelivery(b.extraType)).length),
          }
        : null,
      innings: this.inningsFilter === null ? all : all.filter((i) => i.innings === this.inningsFilter),
    };
    if (this.sections.has('leaders')) {
      const scope =
        this.inningsFilter === null ? this.balls : this.balls.filter((b) => b.innings === this.inningsFilter);
      sheet.leaders = leadersOf(scope);
    }
    if (this.sections.has('result')) {
      const result = this.resultOf(all, byInnings);
      if (result) sheet.result = result;
    }
    return sheet;
  }

  private with(s: Section): this {
    this.sections.add(s);
    return this;
  }

  private inningsFacts(n: number, balls: FactBall[]): InningsFacts {
    const battingTeam = balls[0]!.battingTeam;
    const bowlingTeam = battingTeam === this.match.teamA ? this.match.teamB : this.match.teamA;
    const legal = balls.filter((b) => isLegalDelivery(b.extraType)).length;
    const runs = sumRuns(balls);
    const wickets = balls.filter((b) => b.wicketKind).length;
    const complete = this.inningsComplete(n, balls, legal, wickets);
    const f: InningsFacts = { innings: n, battingTeam, bowlingTeam, complete };

    if (this.sections.has('score'))
      f.score = { runs, wickets, overs: oversText(legal), runRate: runRate(runs, legal) };
    if (this.sections.has('batting')) f.batting = battingCard(balls);
    if (this.sections.has('bowling')) f.bowling = bowlingCard(balls);
    if (this.sections.has('extras')) {
      const sum = (t: ExtraType) => balls.filter((b) => b.extraType === t).reduce((s, b) => s + b.extras, 0);
      f.extras = {
        total: balls.reduce((s, b) => s + b.extras, 0),
        wides: sum('wide'),
        noBalls: sum('noball'),
        byes: sum('bye'),
        legByes: sum('legbye'),
      };
    }
    if (this.sections.has('fallOfWickets')) {
      const fow: NonNullable<InningsFacts['fallOfWickets']> = [];
      let r = 0;
      let l = 0;
      for (const b of balls) {
        r += b.runsBat + b.extras;
        if (isLegalDelivery(b.extraType)) l++;
        if (b.wicketKind)
          fow.push({
            wicket: fow.length + 1,
            score: r,
            overs: oversText(l),
            player: b.playerOut ?? b.batter,
          });
      }
      f.fallOfWickets = fow;
    }
    if (this.sections.has('overs')) {
      const overs = new Map<number, { over: number; bowler: string; runs: number; wickets: number }>();
      for (const b of balls) {
        const o = overs.get(b.over) ?? { over: b.over + 1, bowler: b.bowler, runs: 0, wickets: 0 };
        o.runs += b.runsBat + b.extras;
        if (b.wicketKind) o.wickets++;
        overs.set(b.over, o);
      }
      f.overs = [...overs.values()];
    }
    return f;
  }

  private inningsComplete(n: number, balls: FactBall[], legal: number, wickets: number): boolean {
    if (legal >= this.match.oversPerInnings * 6 || wickets >= PLAYERS_PER_SIDE - 1) return true;
    if (n === 2) {
      const firstRuns = sumRuns(this.balls.filter((b) => b.innings === 1));
      return sumRuns(balls) > firstRuns;
    }
    return this.balls.some((b) => b.innings > n);
  }

  private resultOf(all: InningsFacts[], byInnings: Map<number, FactBall[]>): string | null {
    const [first, second] = all;
    if (!first || !second || !second.complete) return null;
    const r1 = sumRuns(byInnings.get(1)!);
    const r2 = sumRuns(byInnings.get(2)!);
    const w2 = byInnings.get(2)!.filter((b) => b.wicketKind).length;
    if (r2 > r1) {
      const left = PLAYERS_PER_SIDE - 1 - w2;
      return `${second.battingTeam} won by ${left} wicket${left === 1 ? '' : 's'}`;
    }
    if (r2 === r1) return 'Match tied';
    const margin = r1 - r2;
    return `${first.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
  }
}

function sumRuns(balls: readonly FactBall[]): number {
  return balls.reduce((s, b) => s + b.runsBat + b.extras, 0);
}

function battingCard(balls: readonly FactBall[]): BattingLine[] {
  const lines = new Map<string, BattingLine>();
  const line = (name: string) => {
    let l = lines.get(name);
    if (!l)
      lines.set(
        name,
        (l = { name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, status: 'not out' }),
      );
    return l;
  };
  for (const b of balls) {
    const striker = line(b.batter);
    line(b.nonStriker); // at the crease, even on 0 balls
    striker.runs += b.runsBat;
    if (b.extraType !== 'wide') striker.balls++; // a wide isn't a ball faced; a no-ball is
    if (b.runsBat === 4) striker.fours++;
    if (b.runsBat === 6) striker.sixes++;
    if (b.wicketKind) {
      const out = line(b.playerOut ?? b.batter);
      out.status = b.wicketKind === 'run out' ? 'run out' : `${b.wicketKind}, bowler ${b.bowler}`;
    }
  }
  for (const l of lines.values()) l.strikeRate = l.balls === 0 ? 0 : round2((l.runs * 100) / l.balls);
  return [...lines.values()];
}

function bowlingCard(balls: readonly FactBall[]): BowlingLine[] {
  const acc = new Map<string, { legal: number; runs: number; wickets: number }>();
  for (const b of balls) {
    const a = acc.get(b.bowler) ?? { legal: 0, runs: 0, wickets: 0 };
    if (isLegalDelivery(b.extraType)) a.legal++;
    // Byes and leg byes aren't charged to the bowler; wides and no-balls are.
    a.runs += b.runsBat + (b.extraType === 'wide' || b.extraType === 'noball' ? b.extras : 0);
    if (b.wicketKind && b.wicketKind !== 'run out') a.wickets++;
    acc.set(b.bowler, a);
  }
  return [...acc.entries()].map(([name, a]) => ({
    name,
    overs: oversText(a.legal),
    runs: a.runs,
    wickets: a.wickets,
    economy: a.legal === 0 ? 0 : round2((a.runs * 6) / a.legal),
  }));
}

/** Ties are listed together, so "who is the top scorer?" is never answered with half the truth. */
function leadersOf(balls: readonly FactBall[]): Leaders {
  const innings = [...new Set(balls.map((b) => b.innings))];
  const batting = innings.flatMap((n) => battingCard(balls.filter((b) => b.innings === n)));
  const bowling = innings.flatMap((n) => bowlingCard(balls.filter((b) => b.innings === n)));

  const top = <T>(items: T[], score: (t: T) => number, name: (t: T) => string) => {
    if (!items.length) return null;
    const best = Math.max(...items.map(score));
    return { names: items.filter((t) => score(t) === best).map(name), best };
  };
  const scorers = top(
    batting,
    (l) => l.runs,
    (l) => l.name,
  );
  const sixes = top(
    batting,
    (l) => l.sixes,
    (l) => l.name,
  );
  const fours = top(
    batting,
    (l) => l.fours,
    (l) => l.name,
  );
  // Best bowling: most wickets, then fewest runs.
  const mostWkts = top(
    bowling,
    (l) => l.wickets,
    (l) => l.name,
  );
  let bestBowling: Leaders['bestBowling'] = null;
  if (mostWkts && mostWkts.best > 0) {
    const contenders = bowling.filter((l) => l.wickets === mostWkts.best);
    const fewest = Math.min(...contenders.map((l) => l.runs));
    bestBowling = {
      names: contenders.filter((l) => l.runs === fewest).map((l) => l.name),
      wickets: mostWkts.best,
      runs: fewest,
    };
  }
  return {
    topScorers: scorers && scorers.best > 0 ? { names: scorers.names, runs: scorers.best } : null,
    bestBowling,
    mostSixes: sixes && sixes.best > 0 ? { names: sixes.names, sixes: sixes.best } : null,
    mostFours: fours && fours.best > 0 ? { names: fours.names, fours: fours.best } : null,
  };
}

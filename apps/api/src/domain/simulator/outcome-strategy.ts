import type { Outcome } from './types.js';

/** Strategy (PATTERNS B2): how likely each outcome is. The engine doesn't care which one it gets. */
export interface OutcomeStrategy {
  pick(rng: () => number): Outcome;
}

export class WeightedOutcomeStrategy implements OutcomeStrategy {
  private readonly total: number;

  constructor(private readonly table: ReadonlyArray<readonly [Outcome, number]>) {
    this.total = table.reduce((sum, [, w]) => sum + w, 0);
  }

  pick(rng: () => number): Outcome {
    let r = rng() * this.total;
    for (const [outcome, weight] of this.table) {
      r -= weight;
      if (r < 0) return outcome;
    }
    return this.table[0]![0];
  }
}

/** Roughly T20-like: ~7.5 runs an over, a wicket every ~20 balls, the odd wide. */
export const normalOvers = new WeightedOutcomeStrategy([
  [{ kind: 'runs', runs: 0 }, 34],
  [{ kind: 'runs', runs: 1 }, 30],
  [{ kind: 'runs', runs: 2 }, 8],
  [{ kind: 'runs', runs: 3 }, 1],
  [{ kind: 'runs', runs: 4 }, 10],
  [{ kind: 'runs', runs: 6 }, 5],
  [{ kind: 'wicket', how: 'caught' }, 2.4],
  [{ kind: 'wicket', how: 'bowled' }, 1.2],
  [{ kind: 'wicket', how: 'lbw' }, 0.8],
  [{ kind: 'wicket', how: 'run out' }, 0.4],
  [{ kind: 'wicket', how: 'stumped' }, 0.2],
  [{ kind: 'wide', ran: 0 }, 3.5],
  [{ kind: 'wide', ran: 4 }, 0.2],
  [{ kind: 'noball', runs: 0 }, 0.6],
  [{ kind: 'noball', runs: 1 }, 0.2],
  [{ kind: 'noball', runs: 4 }, 0.2],
  [{ kind: 'legbye', runs: 1 }, 1.5],
  [{ kind: 'legbye', runs: 4 }, 0.3],
  [{ kind: 'bye', runs: 1 }, 0.4],
]);

/** Last over of an innings: batters swing, so more boundaries and more wickets. */
export const deathOvers = new WeightedOutcomeStrategy([
  [{ kind: 'runs', runs: 0 }, 26],
  [{ kind: 'runs', runs: 1 }, 28],
  [{ kind: 'runs', runs: 2 }, 9],
  [{ kind: 'runs', runs: 3 }, 1],
  [{ kind: 'runs', runs: 4 }, 13],
  [{ kind: 'runs', runs: 6 }, 9],
  [{ kind: 'wicket', how: 'caught' }, 3.6],
  [{ kind: 'wicket', how: 'bowled' }, 1.5],
  [{ kind: 'wicket', how: 'run out' }, 0.9],
  [{ kind: 'wide', ran: 0 }, 4],
  [{ kind: 'noball', runs: 0 }, 0.6],
  [{ kind: 'noball', runs: 6 }, 0.4],
  [{ kind: 'legbye', runs: 1 }, 1.5],
]);

import type { DeliveryFacts, Outcome } from './types.js';

/**
 * Factory (PATTERNS B6): the only place that knows how each kind of delivery is scored.
 * - wide: 1 extra + anything run, not a legal ball, never a wicket here
 * - no-ball: 1 extra + bat runs, not legal
 * - bye / leg-bye: extras, but a legal ball
 * - wicket: legal ball, no runs; the striker is out (run-outs simplified to the striker)
 */
export const BallFactory = {
  create(outcome: Outcome, striker: string): DeliveryFacts {
    switch (outcome.kind) {
      case 'runs':
        return {
          runsBat: outcome.runs,
          extras: 0,
          extraType: null,
          wicketKind: null,
          playerOut: null,
          // Boundaries aren't run.
          ranRuns: outcome.runs === 4 || outcome.runs === 6 ? 0 : outcome.runs,
        };
      case 'wide':
        return {
          runsBat: 0,
          extras: 1 + outcome.ran,
          extraType: 'wide',
          wicketKind: null,
          playerOut: null,
          ranRuns: outcome.ran === 4 ? 0 : outcome.ran,
        };
      case 'noball':
        return {
          runsBat: outcome.runs,
          extras: 1,
          extraType: 'noball',
          wicketKind: null,
          playerOut: null,
          ranRuns: outcome.runs === 4 || outcome.runs === 6 ? 0 : outcome.runs,
        };
      case 'bye':
      case 'legbye':
        return {
          runsBat: 0,
          extras: outcome.runs,
          extraType: outcome.kind,
          wicketKind: null,
          playerOut: null,
          ranRuns: outcome.runs === 4 ? 0 : outcome.runs,
        };
      case 'wicket':
        return {
          runsBat: 0,
          extras: 0,
          extraType: null,
          wicketKind: outcome.how,
          playerOut: striker,
          ranRuns: 0,
        };
    }
  },
};

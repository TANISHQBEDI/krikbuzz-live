import { applyBall, EMPTY_SCORE, isLegalDelivery, type Score, toSnapshot } from '../scoreboard.js';
import { rngFor } from '../rng.js';
import { BallFactory } from './ball-factory.js';
import { deathOvers, normalOvers, type OutcomeStrategy } from './outcome-strategy.js';
import type { BallDraft, Team } from './types.js';

export interface EngineConfig {
  oversPerInnings: number;
  teams: readonly [Team, Team];
  /** Number of distinct seeded scripts the demo cycles through (keeps commentary cacheable). */
  scriptCount: number;
}

interface InningsState {
  innings: 1 | 2;
  batting: Team;
  bowling: Team;
  striker: string;
  nonStriker: string;
  nextBatterIdx: number;
  over: number;
  legalInOver: number;
  score: Score;
  target?: number;
}

/**
 * State pattern (PATTERNS B5). Every state returns exactly one ball per call, so the "a ball at least every 3 s"
 * rule holds through innings breaks and match restarts.
 */
export interface MatchState {
  readonly name: string;
  bowl(engine: MatchEngine): BallDraft;
}

class InningsInProgress implements MatchState {
  readonly name = 'innings_in_progress';
  bowl(engine: MatchEngine): BallDraft {
    const draft = engine.deliver();
    if (draft.matchCompleted) engine.transitionTo(new MatchOver());
    else if (draft.inningsCompleted) engine.transitionTo(new InningsBreak());
    return draft;
  }
}

class InningsBreak implements MatchState {
  readonly name = 'innings_break';
  bowl(engine: MatchEngine): BallDraft {
    engine.startSecondInnings();
    engine.transitionTo(new InningsInProgress());
    return engine.state.bowl(engine); // no gap: innings 2, ball 1 right away
  }
}

class MatchOver implements MatchState {
  readonly name = 'match_over';
  bowl(engine: MatchEngine): BallDraft {
    engine.startCycle(engine.cycle + 1); // the demo loops forever
    engine.transitionTo(new InningsInProgress());
    return engine.state.bowl(engine);
  }
}

/**
 * Pure, deterministic match simulator: no timers, no I/O. The Worker calls `next()` on each tick.
 * Randomness comes only from rngFor(scriptSeed, deliveryNo), so replaying N deliveries rebuilds the exact state.
 */
export class MatchEngine {
  state: MatchState = new InningsInProgress();
  cycle = 1;
  scriptSeed = 0;
  /** Deliveries bowled so far in this cycle (both innings). */
  deliveryNo = 0;
  private inn!: InningsState;

  private constructor(private readonly cfg: EngineConfig) {}

  /** A fresh match at the start of `cycle`. */
  static start(cfg: EngineConfig, cycle: number): MatchEngine {
    const engine = new MatchEngine(cfg);
    engine.startCycle(cycle);
    return engine;
  }

  /**
   * Rebuilds the engine after a restart by replaying `deliveriesSoFar` deliveries of `cycle` (event-sourcing style).
   * Returns the last replayed ball so the caller can check it matches what's stored.
   */
  static resume(
    cfg: EngineConfig,
    cycle: number,
    deliveriesSoFar: number,
  ): { engine: MatchEngine; last: BallDraft | null } {
    const engine = MatchEngine.start(cfg, cycle);
    let last: BallDraft | null = null;
    for (let i = 0; i < deliveriesSoFar; i++) last = engine.next();
    return { engine, last };
  }

  next(): BallDraft {
    return this.state.bowl(this);
  }

  transitionTo(state: MatchState): void {
    this.state = state;
  }

  // ---- transitions (called by states) -------------------------------------------------------

  startCycle(cycle: number): void {
    this.cycle = cycle;
    this.scriptSeed = 1_000 + (cycle % this.cfg.scriptCount);
    this.deliveryNo = 0;
    // Alternate who bats first each loop.
    const [a, b] = this.cfg.teams;
    const [first, second] = cycle % 2 === 1 ? [a, b] : [b, a];
    this.inn = this.newInnings(1, first, second);
  }

  startSecondInnings(): void {
    const target = this.inn.score.runs + 1;
    this.inn = this.newInnings(2, this.inn.bowling, this.inn.batting, target);
  }

  // ---- one delivery ---------------------------------------------------------------------------

  deliver(): BallDraft {
    const inn = this.inn;
    const isLastOver = inn.over === this.cfg.oversPerInnings - 1;
    const strategy: OutcomeStrategy = isLastOver ? deathOvers : normalOvers;
    const outcome = strategy.pick(rngFor(this.scriptSeed, this.deliveryNo));
    this.deliveryNo++;

    const batter = inn.striker;
    const nonStriker = inn.nonStriker;
    const bowler = this.bowlerFor(inn.over);
    const over = inn.over;
    const ballInOver = inn.legalInOver + 1;
    const facts = BallFactory.create(outcome, batter);
    const legal = isLegalDelivery(facts.extraType);

    inn.score = applyBall(inn.score, facts);
    if (legal) inn.legalInOver++;

    // Who faces next.
    if (facts.wicketKind) {
      inn.striker = inn.batting.players[inn.nextBatterIdx] ?? '';
      inn.nextBatterIdx++;
    } else if (facts.ranRuns % 2 === 1) {
      [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
    }

    const overCompleted = legal && inn.legalInOver === 6;
    const allOut = inn.score.wickets >= inn.batting.players.length - 1;
    const oversDone = inn.score.legalBalls >= this.cfg.oversPerInnings * 6;
    const chased = inn.target !== undefined && inn.score.runs >= inn.target;
    const inningsCompleted = allOut || oversDone || chased;

    if (overCompleted) {
      [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker]; // ends change
      inn.over++;
      inn.legalInOver = 0;
    }

    return {
      runsBat: facts.runsBat,
      extras: facts.extras,
      extraType: facts.extraType,
      wicketKind: facts.wicketKind,
      playerOut: facts.playerOut,
      cycle: this.cycle,
      innings: inn.innings,
      over,
      ballInOver,
      battingTeam: inn.batting.name,
      batter,
      nonStriker,
      bowler,
      scoreAfter: toSnapshot(inn.score, inn.target),
      overCompleted,
      inningsCompleted,
      matchCompleted: inningsCompleted && inn.innings === 2,
    };
  }

  // ---- helpers --------------------------------------------------------------------------------

  private newInnings(innings: 1 | 2, batting: Team, bowling: Team, target?: number): InningsState {
    return {
      innings,
      batting,
      bowling,
      striker: batting.players[0]!,
      nonStriker: batting.players[1]!,
      nextBatterIdx: 2,
      over: 0,
      legalInOver: 0,
      score: { ...EMPTY_SCORE },
      ...(target !== undefined ? { target } : {}),
    };
  }

  /** The last five players bowl in rotation, so nobody bowls two overs in a row. */
  private bowlerFor(over: number): string {
    const bowlers = this.inn.bowling.players.slice(-5);
    return bowlers[over % bowlers.length]!;
  }
}

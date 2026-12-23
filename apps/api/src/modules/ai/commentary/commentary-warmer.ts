import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { type BallFacts, ballFacts, factsKey } from '../../../domain/commentary/ball-facts.js';
import { type EngineConfig, MatchEngine } from '../../../domain/simulator/match-engine.js';
import { LlmRateLimitedError } from '../../../infra/llm/llm-client.js';
import type { BatchCommentator } from './batch-commentator.js';
import type { CommentaryCacheStore } from './commentator.js';

export interface WarmStore extends CommentaryCacheStore {
  /** Which of these keys already have a line. */
  existing(keys: string[]): Promise<Set<string>>;
}

export interface WarmerOptions {
  /** Off with the fake provider (nothing to warm with) or COMMENTARY_WARMUP=false. */
  enabled: boolean;
  engine: EngineConfig;
  /** Pause between LLM calls (free tiers limit tokens per minute). */
  gapMs: number;
  /** The loop the simulator is on now: its matches are warmed first. */
  currentCycle: () => Promise<number>;
  maxBatch?: number;
  rateLimitWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface WarmReport {
  /** True when the run stopped early because the provider kept rate limiting (quota spent): next boot resumes. */
  stoppedOnQuota: boolean;
  deliveries: number;
  alreadyCached: number;
  written: number;
  missing: number;
  calls: number;
}

class QuotaExhausted extends Error {}

interface Pending {
  key: string;
  facts: BallFacts;
}

/**
 * Commentary warm-up (PATTERNS A16). The demo replays a fixed set of seeded matches (`scriptCount` scripts, each with
 * either team batting first), so every delivery it will ever bowl is known in advance: 560 with the defaults. At Worker
 * boot this writes an AI line for each one into the commentary cache, one LLM call per innings (~20 calls in total
 * instead of one per ball), paced under the provider's per-minute limits. From then on the live pipeline finds every
 * ball in the cache, so every ball gets AI commentary at no quota cost. It runs in the background and never blocks
 * the feed; a ball bowled before its line is ready gets the live path (budgeted LLM, else template) as before.
 * Idempotent: only deliveries without a cached line are sent, so a restart resumes where it stopped.
 */
export class CommentaryWarmer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(CommentaryWarmer.name);
  private stopped = false;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly batch: BatchCommentator,
    private readonly store: WarmStore,
    private readonly opts: WarmerOptions,
  ) {
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  onApplicationBootstrap(): void {
    if (!this.opts.enabled) return;
    void this.run().then(
      (r) =>
        this.log.log(
          `Commentary warm-up done: ${r.deliveries} deliveries, ${r.alreadyCached} already cached, ` +
            `${r.written} written in ${r.calls} calls, ${r.missing} left to the live path` +
            (r.stoppedOnQuota ? ' (stopped: provider quota spent; the next boot resumes)' : ''),
        ),
      (e: unknown) => this.log.warn(`Commentary warm-up stopped: ${(e as Error).message}`),
    );
  }

  onModuleDestroy(): void {
    this.stopped = true;
  }

  async run(): Promise<WarmReport> {
    const innings = await this.inningsInOrder();
    const report: WarmReport = {
      stoppedOnQuota: false,
      deliveries: 0,
      alreadyCached: 0,
      written: 0,
      missing: 0,
      calls: 0,
    };
    report.deliveries = innings.reduce((n, inn) => n + inn.length, 0);

    // Pass 1: every innings, in the order the simulator will bowl them. Pass 2: whatever the guard rejected.
    let todo: Pending[][] = [];
    for (const inn of innings) {
      const have = await this.store.existing(inn.map((p) => p.key));
      report.alreadyCached += have.size;
      const missing = inn.filter((p) => !have.has(p.key));
      if (missing.length) todo.push(missing);
    }
    try {
      for (let pass = 1; pass <= 2 && todo.length && !this.stopped; pass++) {
        const retry: Pending[] = [];
        for (const [g, group] of todo.entries()) {
          for (const [c, chunk] of chunks(group, this.opts.maxBatch ?? 36).entries()) {
            if (this.stopped) break;
            let lines: Array<string | null>;
            try {
              lines = await this.call(chunk, report);
            } catch (e) {
              if (!(e instanceof QuotaExhausted)) throw e;
              // everything not written yet stays missing
              const rest = [...group.slice(c * (this.opts.maxBatch ?? 36)), ...todo.slice(g + 1).flat()];
              todo = [[...retry, ...rest]];
              report.stoppedOnQuota = true;
              throw e;
            }
            for (const [i, line] of lines.entries()) {
              if (line === null) retry.push(chunk[i]!);
              else {
                await this.store.set(chunk[i]!.key, line);
                report.written++;
              }
            }
          }
        }
        todo = retry.length ? [retry] : [];
      }
    } catch (e) {
      if (!(e instanceof QuotaExhausted)) throw e;
    }
    report.missing = todo.reduce((n, g) => n + g.length, 0);
    return report;
  }

  /**
   * One LLM call, paced. A 429 waits and retries (3 tries); still 429 → the quota is spent for now, so the whole run
   * stops (`QuotaExhausted`) instead of retrying every remaining innings: the next boot resumes. Any other failure
   * leaves the chunk to pass 2.
   */
  private async call(chunk: Pending[], report: WarmReport): Promise<Array<string | null>> {
    for (let attempt = 1; ; attempt++) {
      if (report.calls > 0) await this.sleep(this.opts.gapMs);
      report.calls++;
      try {
        return await this.batch.comment(chunk.map((p) => p.facts));
      } catch (e) {
        if (e instanceof LlmRateLimitedError) {
          if (attempt >= 3) throw new QuotaExhausted();
          await this.sleep(this.opts.rateLimitWaitMs ?? 60_000);
          continue;
        }
        this.log.warn(`Warm-up batch failed: ${(e as Error).message}`);
        return chunk.map(() => null);
      }
    }
  }

  /** Every distinct scripted match as innings of deliveries, starting with the loop the simulator is on. */
  private async inningsInOrder(): Promise<Pending[][]> {
    const distinct = lcm(this.opts.engine.scriptCount, 2); // script × who bats first
    const start = await this.opts.currentCycle();
    const seen = new Set<string>();
    const out: Pending[][] = [];
    for (let k = 0; k < distinct; k++) {
      const engine = MatchEngine.start(this.opts.engine, start + k);
      let inn: Pending[] = [];
      for (;;) {
        const draft = engine.next();
        const facts = ballFacts(draft);
        const key = factsKey(facts);
        if (!seen.has(key)) {
          seen.add(key);
          inn.push({ key, facts });
        }
        if (draft.inningsCompleted || draft.matchCompleted) {
          if (inn.length) out.push(inn);
          inn = [];
        }
        if (draft.matchCompleted) break;
      }
    }
    return out;
  }
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function lcm(a: number, b: number): number {
  const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
  return (a * b) / gcd(a, b);
}

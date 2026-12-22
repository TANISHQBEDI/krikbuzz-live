import { Logger } from '@nestjs/common';
import { type BallFacts, factsKey } from '../../../domain/commentary/ball-facts.js';
import { checkCommentary } from '../../../domain/commentary/commentary-guard.js';
import { templateCommentary } from '../../../domain/commentary/template.js';
import { type LlmClient, LlmRateLimitedError } from '../../../infra/llm/llm-client.js';
import type { TokenBucket } from '../../../infra/rate-limit/token-bucket.js';

export type CommentarySource = 'cache' | 'llm' | 'template';
export interface Commentary {
  text: string;
  source: CommentarySource;
}

/**
 * One interface, stacked decorators (PATTERNS B1). Each layer adds one concern and delegates the rest:
 *
 *   Caching → Guarded(fallback: template) → Budgeted → Llm
 *
 * so "use the cache", "never publish an unchecked line", "stay within the free tier" and "call the model" are four
 * small classes instead of one tangled method, and each is tested on its own.
 */
export interface Commentator {
  comment(facts: BallFacts, opts: { timeoutMs: number }): Promise<Commentary>;
}

export class TemplateCommentator implements Commentator {
  async comment(facts: BallFacts): Promise<Commentary> {
    return { text: templateCommentary(facts), source: 'template' };
  }
}

const SYSTEM = `You are a lively TV cricket commentator. Write ONE line (at most 20 words) about the delivery in FACTS.
Use ONLY the FACTS: no other players or fielders, no numbers that are not in FACTS, no statistics, no history.
Describe exactly what happened (runs, extras, wicket). Plain text: no quotes, emojis, hashtags or line breaks.`;

/** The model sees this ball's facts and nothing else (spec M6a: "generated from the ball data only"). */
export class LlmCommentator implements Commentator {
  constructor(private readonly llm: LlmClient) {}

  async comment(facts: BallFacts, { timeoutMs }: { timeoutMs: number }): Promise<Commentary> {
    const raw = await this.llm.complete({
      purpose: 'commentary',
      model: 'fast',
      system: SYSTEM,
      user: `FACTS:\n${JSON.stringify(facts)}`,
      maxTokens: 60,
      temperature: 0.8,
      timeoutMs,
    });
    return { text: raw.trim().replace(/^["'“]+|["'”]+$/g, ''), source: 'llm' };
  }
}

export class BudgetExhaustedError extends Error {}

/** Spends a token per LLM call; empty bucket → error (the guard above falls back). A 429 pauses the bucket. */
export class BudgetedCommentator implements Commentator {
  constructor(
    private readonly bucket: TokenBucket,
    private readonly inner: Commentator,
    private readonly cooldownMs = 60_000,
  ) {}

  async comment(facts: BallFacts, opts: { timeoutMs: number }): Promise<Commentary> {
    if (!this.bucket.tryTake()) throw new BudgetExhaustedError('commentary budget exhausted');
    try {
      return await this.inner.comment(facts, opts);
    } catch (e) {
      if (e instanceof LlmRateLimitedError) this.bucket.pauseFor(this.cooldownMs);
      throw e;
    }
  }
}

/** Never lets an unchecked line out: any error, or output failing the guard, becomes the fallback's line. */
export class GuardedCommentator implements Commentator {
  private readonly log = new Logger('Commentary');

  constructor(
    private readonly inner: Commentator,
    private readonly fallback: Commentator,
    private readonly roster: readonly string[],
  ) {}

  async comment(facts: BallFacts, opts: { timeoutMs: number }): Promise<Commentary> {
    try {
      const out = await this.inner.comment(facts, opts);
      const verdict = checkCommentary(out.text, facts, this.roster);
      if (verdict.ok) return out;
      this.log.warn(`Rejected LLM commentary for ${facts.ball} (${verdict.reason}); using template`);
    } catch (e) {
      if (!(e instanceof BudgetExhaustedError))
        this.log.warn(`LLM commentary unavailable: ${(e as Error).message}`);
    }
    return this.fallback.comment(facts, opts);
  }
}

export interface CommentaryCacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, text: string): Promise<void>;
}

/**
 * Cache-aside (PATTERNS A10): only LLM lines are stored, so a template today can still become an LLM line later.
 * A hit is re-checked with the current guard before use: tightening the guard also retires lines cached under an
 * older, looser version (cheap: no LLM call).
 */
export class CachingCommentator implements Commentator {
  constructor(
    private readonly store: CommentaryCacheStore,
    private readonly inner: Commentator,
    private readonly roster: readonly string[],
  ) {}

  async comment(facts: BallFacts, opts: { timeoutMs: number }): Promise<Commentary> {
    const key = factsKey(facts);
    const hit = await this.store.get(key);
    if (hit !== null && checkCommentary(hit, facts, this.roster).ok) return { text: hit, source: 'cache' };
    const out = await this.inner.comment(facts, opts);
    if (out.source === 'llm') await this.store.set(key, out.text); // replaces a retired line
    return out;
  }
}

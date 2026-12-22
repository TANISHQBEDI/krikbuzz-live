import type { BallFacts } from '../../../domain/commentary/ball-facts.js';
import { templateCommentary } from '../../../domain/commentary/template.js';
import { FakeLlmClient } from '../../../infra/llm/fake.client.js';
import { LlmRateLimitedError } from '../../../infra/llm/llm-client.js';
import { TokenBucket } from '../../../infra/rate-limit/token-bucket.js';
import { ROSTER } from '../roster.js';
import {
  BudgetedCommentator,
  CachingCommentator,
  type Commentator,
  type CommentaryCacheStore,
  GuardedCommentator,
  LlmCommentator,
  TemplateCommentator,
} from './commentator.js';

const four: BallFacts = {
  ball: '1.2',
  innings: 1,
  battingTeam: 'India',
  bowler: 'L. Hartley',
  batter: 'A. Kulkarni',
  nonStriker: 'R. Menon',
  runsOffBat: 4,
  extras: 0,
  extraType: null,
  wicket: null,
  scoreAfter: '12/0',
  oversAfter: '1.2',
};
const opts = { timeoutMs: 1000 };

class MemoryCache implements CommentaryCacheStore {
  readonly map = new Map<string, string>();
  async get(k: string) {
    return this.map.get(k) ?? null;
  }
  async set(k: string, v: string) {
    this.map.set(k, v);
  }
}

function stack(llm: FakeLlmClient, bucket = new TokenBucket(10, 10), cache = new MemoryCache()): Commentator {
  return new CachingCommentator(
    cache,
    new GuardedCommentator(
      new BudgetedCommentator(bucket, new LlmCommentator(llm)),
      new TemplateCommentator(),
      ROSTER,
    ),
    ROSTER,
  );
}

describe('commentary decorator chain', () => {
  it('LLM line that passes the guard is used, then served from the cache without another call', async () => {
    const llm = new FakeLlmClient({ commentary: () => '"Kulkarni dances down and lofts Hartley for FOUR!"' });
    const commentator = stack(llm);
    expect(await commentator.comment(four, opts)).toEqual({
      text: 'Kulkarni dances down and lofts Hartley for FOUR!', // quotes stripped
      source: 'llm',
    });
    expect(await commentator.comment({ ...four }, opts)).toMatchObject({ source: 'cache' });
    expect(llm.calls).toHaveLength(1);
  });

  it('the model sees only this ball’s facts, with the caller’s timeout', async () => {
    const llm = new FakeLlmClient({ commentary: () => 'FOUR!' });
    await stack(llm).comment(four, { timeoutMs: 1234 });
    expect(llm.calls[0]).toMatchObject({ purpose: 'commentary', model: 'fast', timeoutMs: 1234 });
    expect(llm.calls[0]!.user).toBe(`FACTS:\n${JSON.stringify(four)}`);
  });

  it('an ungrounded LLM line falls back to the template, and is not cached', async () => {
    const llm = new FakeLlmClient({ commentary: () => 'Kulkarni brings up his 50 with a FOUR!' });
    const cache = new MemoryCache();
    expect(await stack(llm, undefined, cache).comment(four, opts)).toEqual({
      text: templateCommentary(four),
      source: 'template',
    });
    expect(cache.map.size).toBe(0);
  });

  it('a cached line that fails the current guard is not reused (and is replaced)', async () => {
    const cache = new MemoryCache();
    const { factsKey } = await import('../../../domain/commentary/ball-facts.js');
    cache.map.set(factsKey(four), 'Kulkarni took a sharp catch!'); // cached under an older, looser guard
    const llm = new FakeLlmClient({ commentary: () => 'Kulkarni pulls Hartley for FOUR!' });
    expect(await stack(llm, undefined, cache).comment(four, opts)).toMatchObject({ source: 'llm' });
    expect(cache.map.get(factsKey(four))).toBe('Kulkarni pulls Hartley for FOUR!');
  });

  it('LLM down → template', async () => {
    const llm = new FakeLlmClient(); // commentary: unavailable
    expect(await stack(llm).comment(four, opts)).toMatchObject({ source: 'template' });
  });

  it('out of budget → template without calling the model', async () => {
    const llm = new FakeLlmClient({ commentary: () => 'FOUR!' });
    const commentator = stack(llm, new TokenBucket(1, 0));
    expect((await commentator.comment(four, opts)).source).toBe('llm');
    expect((await commentator.comment({ ...four, ball: '1.3' }, opts)).source).toBe('template');
    expect(llm.calls).toHaveLength(1);
  });

  it('a 429 from the provider pauses the budget', async () => {
    let t = 0;
    const bucket = new TokenBucket(10, 10, () => t);
    const llm = new FakeLlmClient({
      commentary: () => {
        throw new LlmRateLimitedError();
      },
    });
    const commentator = stack(llm, bucket);
    expect((await commentator.comment(four, opts)).source).toBe('template');
    await commentator.comment({ ...four, ball: '1.3' }, opts);
    expect(llm.calls).toHaveLength(1); // paused: the second ball didn't try
    t = 61_000;
    await commentator.comment({ ...four, ball: '1.4' }, opts);
    expect(llm.calls).toHaveLength(2);
  });
});

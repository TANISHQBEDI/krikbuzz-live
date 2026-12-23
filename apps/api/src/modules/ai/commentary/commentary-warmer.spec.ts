import type { BallFacts } from '../../../domain/commentary/ball-facts.js';
import { templateCommentary } from '../../../domain/commentary/template.js';
import { DEMO_TEAMS } from '../../../domain/simulator/squads.js';
import { FakeLlmClient } from '../../../infra/llm/fake.client.js';
import { LlmRateLimitedError, type LlmRequest } from '../../../infra/llm/llm-client.js';
import { ROSTER } from '../roster.js';
import { BatchCommentator } from './batch-commentator.js';
import { CommentaryWarmer, type WarmStore } from './commentary-warmer.js';

/** The deliveries the batch was sent, as the model sees them. */
const deliveriesOf = (req: LlmRequest) =>
  JSON.parse(req.user.slice('DELIVERIES:\n'.length)) as Array<BallFacts & { i: number }>;
/** A well-behaved model: one valid line per delivery (templates pass the guard). */
const goodModel = (req: LlmRequest) =>
  JSON.stringify({ lines: deliveriesOf(req).map((d) => ({ i: d.i, text: templateCommentary(d) })) });

class MemoryStore implements WarmStore {
  readonly lines = new Map<string, string>();
  async get(key: string) {
    return this.lines.get(key) ?? null;
  }
  async set(key: string, text: string) {
    this.lines.set(key, text);
  }
  async existing(keys: string[]) {
    return new Set(keys.filter((k) => this.lines.has(k)));
  }
}

const dot: BallFacts = {
  ball: '0.1',
  innings: 1,
  battingTeam: 'India',
  bowler: 'L. Hartley',
  batter: 'A. Kulkarni',
  nonStriker: 'R. Menon',
  runsOffBat: 0,
  extras: 0,
  extraType: null,
  wicket: null,
  scoreAfter: '0/0',
  oversAfter: '0.1',
};
const six: BallFacts = { ...dot, ball: '0.2', runsOffBat: 6, scoreAfter: '6/0', oversAfter: '0.2' };

describe('BatchCommentator', () => {
  it('one call for many deliveries; each line is guarded like a live line; aligned by index', async () => {
    const llm = new FakeLlmClient({
      commentary: () =>
        JSON.stringify({
          lines: [
            { i: 1, text: 'Kulkarni launches Hartley for SIX!' },
            { i: 0, text: 'Kulkarni is caught at slip!' }, // a wicket on a dot ball → rejected
            { i: 1, text: 'a duplicate index is ignored' },
            { i: 7, text: 'an unknown index is ignored' },
          ],
        }),
    });
    const lines = await new BatchCommentator(llm, ROSTER).comment([dot, six]);
    expect(lines).toEqual([null, 'Kulkarni launches Hartley for SIX!']);
    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0]).toMatchObject({ purpose: 'commentary', json: true });
  });

  it('a reply that is not the expected JSON → every line null (the live path covers them)', async () => {
    const llm = new FakeLlmClient({ commentary: () => 'Sorry, I cannot help with that.' });
    expect(await new BatchCommentator(llm, ROSTER).comment([dot, six])).toEqual([null, null]);
  });
});

describe('CommentaryWarmer', () => {
  const engine = { oversPerInnings: 1, teams: DEMO_TEAMS, scriptCount: 1 }; // 2 distinct matches = 4 innings
  const setup = (commentary: (req: LlmRequest) => string, store = new MemoryStore()) => {
    const llm = new FakeLlmClient({ commentary });
    const sleeps: number[] = [];
    const warmer = new CommentaryWarmer(new BatchCommentator(llm, ROSTER), store, {
      enabled: true,
      engine,
      gapMs: 45_000,
      currentCycle: async () => 1,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    return { llm, store, warmer, sleeps };
  };

  it('writes a line for every scripted delivery, one call per innings, paced', async () => {
    const { llm, store, warmer, sleeps } = setup(goodModel);
    const r = await warmer.run();
    expect(r.calls).toBe(4);
    expect(llm.calls).toHaveLength(4);
    expect(r).toMatchObject({ alreadyCached: 0, missing: 0 });
    expect(r.written).toBe(r.deliveries);
    expect(store.lines.size).toBe(r.deliveries);
    expect(sleeps).toEqual([45_000, 45_000, 45_000]); // a gap before every call but the first
  });

  it('is idempotent: a second boot finds everything cached and makes no call', async () => {
    const first = setup(goodModel);
    await first.warmer.run();
    const second = setup(goodModel, first.store);
    const r = await second.warmer.run();
    expect(r).toMatchObject({ calls: 0, written: 0, alreadyCached: r.deliveries });
    expect(second.llm.calls).toHaveLength(0);
  });

  it('lines the guard rejected get a second pass; a 429 waits and retries', async () => {
    let n = 0;
    const { warmer, sleeps } = setup((req) => {
      n++;
      if (n === 1) throw new LlmRateLimitedError('slow down');
      if (n === 2) return JSON.stringify({ lines: [] }); // first innings: model returned nothing
      return goodModel(req);
    });
    const r = await warmer.run();
    expect(r.missing).toBe(0);
    expect(r.written).toBe(r.deliveries);
    expect(sleeps).toContain(60_000);
    expect(r.calls).toBe(6); // 429 + empty + 3 innings + 1 retry pass
  });

  it('stops when the quota is spent (still 429 after 3 tries) and resumes on the next boot', async () => {
    let limited = true;
    const store = new MemoryStore();
    const first = setup((req) => {
      if (first.llm.calls.length > 1 && limited) throw new LlmRateLimitedError('daily quota');
      return goodModel(req);
    }, store);
    const r1 = await first.warmer.run();
    expect(r1.stoppedOnQuota).toBe(true);
    expect(r1.calls).toBe(4); // 1 innings written, then 3 rate-limited tries, then stop (not 3 tries per innings)
    expect(r1.written + r1.missing).toBe(r1.deliveries);
    expect(r1.missing).toBeGreaterThan(0);

    limited = false;
    const r2 = await setup(goodModel, store).warmer.run();
    expect(r2).toMatchObject({ stoppedOnQuota: false, missing: 0, alreadyCached: r1.written });
    expect(r2.written).toBe(r1.missing);
  });

  it('does nothing when disabled (fake provider or COMMENTARY_WARMUP=false)', async () => {
    const llm = new FakeLlmClient({ commentary: goodModel });
    const warmer = new CommentaryWarmer(new BatchCommentator(llm, ROSTER), new MemoryStore(), {
      enabled: false,
      engine,
      gapMs: 0,
      currentCycle: async () => 1,
    });
    warmer.onApplicationBootstrap();
    await new Promise((r) => setTimeout(r, 20));
    expect(llm.calls).toHaveLength(0);
  });
});

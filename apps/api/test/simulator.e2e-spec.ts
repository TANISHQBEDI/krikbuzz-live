import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Redis } from 'ioredis';
import type { BallMessage } from '@krikbuzz/shared';
import { MatchEngine } from '../src/domain/simulator/match-engine.js';
import { DEMO_TEAMS } from '../src/domain/simulator/squads.js';
import { matchChannel } from '../src/infra/events/channels.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { RedisService } from '../src/infra/redis/redis.service.js';
import { DEMO_MATCH_ID, SimulatorService } from '../src/modules/simulator/simulator.service.js';
import { WorkerModule } from '../src/worker.module.js';
import { sleep, waitFor } from './support/wait.js';

/** The real Worker against the test database: bowls, stores, publishes, survives a restart, obeys commands. */
describe('Simulator (Worker integration)', () => {
  let worker: INestApplication;
  let sub: Redis;
  let seen: BallMessage[] = [];
  const previousInterval = process.env.BALL_INTERVAL_MS;

  async function startWorker(): Promise<INestApplication> {
    const moduleRef = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    const app = moduleRef.createNestApplication();
    await app.init(); // runs onApplicationBootstrap → restore + start ticking
    return app;
  }

  beforeAll(async () => {
    process.env.BALL_INTERVAL_MS = '500';
    worker = await startWorker();
    sub = worker.get(RedisService).duplicate();
    sub.on('message', (_c: string, raw: string) => {
      const msg = JSON.parse(raw) as BallMessage;
      if (msg.type === 'ball') seen.push(msg);
    });
    await sub.subscribe(matchChannel(DEMO_MATCH_ID));
  });

  afterAll(async () => {
    await sub.quit();
    await worker?.close();
    process.env.BALL_INTERVAL_MS = previousInterval;
  });

  it('bowls a ball every interval and publishes it with consecutive seq', async () => {
    await waitFor(() => seen.length >= 3, 5_000);
    const seqs = seen.map((b) => b.seq);
    seqs.slice(1).forEach((s, i) => expect(s).toBe(seqs[i]! + 1));
    const stored = await worker
      .get(PrismaService)
      .ball.findMany({ where: { matchId: DEMO_MATCH_ID, seq: { in: seqs } } });
    expect(stored).toHaveLength(seqs.length); // stored before published
  });

  it('after a restart it continues the same match exactly (replays the ball log)', async () => {
    await worker.close();
    const prisma = await startPrismaOnly();
    const last = await prisma.ball.findFirstOrThrow({
      where: { matchId: DEMO_MATCH_ID },
      orderBy: { seq: 'desc' },
    });
    const count = await prisma.ball.count({ where: { matchId: DEMO_MATCH_ID, cycle: last.cycle } });
    const { engine } = MatchEngine.resume(
      { oversPerInnings: 5, teams: DEMO_TEAMS, scriptCount: 5 },
      last.cycle,
      count,
    );
    const expected = engine.next();
    await prisma.$disconnect();

    seen = [];
    worker = await startWorker();
    const next = await waitFor(() => seen.find((b) => b.seq === last.seq + 1), 5_000);
    expect(next).toMatchObject({
      innings: expected.innings,
      over: expected.over,
      batter: expected.batter,
      bowler: expected.bowler,
      runs: expected.runsBat,
      extras: expected.extras,
    });
  });

  it('pause stops the feed; "ball" bowls exactly one; resume restarts it', async () => {
    const sim = worker.get(SimulatorService);
    await sim.handle({ matchId: DEMO_MATCH_ID, action: 'pause' });
    await sleep(700); // let an in-flight tick land
    const before = seen.length;
    await sleep(1_200);
    expect(seen.length).toBe(before);

    await sim.handle({ matchId: DEMO_MATCH_ID, action: 'ball' });
    await waitFor(() => seen.length === before + 1, 2_000);
    await sleep(800);
    expect(seen.length).toBe(before + 1);

    await sim.handle({ matchId: DEMO_MATCH_ID, action: 'resume' });
    await waitFor(() => seen.length >= before + 3, 3_000);
  });

  it('scores each over automatically when it ends (OverScorer observes ball.appended)', async () => {
    const prisma = worker.get(PrismaService);
    const startedAt = new Date();
    const result = await waitFor(
      () => prisma.overResult.findFirst({ where: { matchId: DEMO_MATCH_ID, scoredAt: { gte: startedAt } } }),
      10_000,
      100,
    );
    const balls = await prisma.ball.findMany({
      where: { matchId: DEMO_MATCH_ID, cycle: result.cycle, innings: result.innings, over: result.over },
    });
    expect(result.runs).toBe(balls.reduce((s, b) => s + b.runsBat + b.extras, 0));
  });

  it('every ball gets commentary in the background (template without an LLM)', async () => {
    const prisma = worker.get(PrismaService);
    const recent = await prisma.ball.findMany({
      where: { matchId: DEMO_MATCH_ID },
      orderBy: { seq: 'desc' },
      take: 3,
    });
    const ids = recent.map((b) => b.id);
    const done = await waitFor(
      async () => {
        const rows = await prisma.ball.findMany({ where: { id: { in: ids } } });
        return rows.every((r) => r.commentary) ? rows : null;
      },
      5_000,
      100,
    );
    expect(done).toHaveLength(3);
  });

  async function startPrismaOnly(): Promise<PrismaService> {
    const moduleRef = await Test.createTestingModule({ imports: [WorkerModule] })
      .overrideProvider(SimulatorService)
      .useValue({})
      .compile();
    return moduleRef.get(PrismaService);
  }
});

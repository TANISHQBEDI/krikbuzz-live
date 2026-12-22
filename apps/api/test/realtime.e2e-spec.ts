import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { MatchEngine } from '../src/domain/simulator/match-engine.js';
import { DEMO_TEAMS } from '../src/domain/simulator/squads.js';
import { EventPublisher } from '../src/infra/events/event-publisher.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { toBallMessage } from '../src/modules/feed/ball.mapper.js';
import { FeedWriter } from '../src/modules/simulator/feed-writer.js';
import { createTestApp } from './support/test-app.js';
import { sleep, waitFor } from './support/wait.js';
import { expectContiguous, TestClient } from './support/ws-client.js';

/**
 * WebSocket contract (M3) and the 2-instance backplane (G1), against real Postgres + Redis.
 * `bowl()` does exactly what the Worker does: store the ball (seq from the DB), then publish it to Redis.
 */
describe('Realtime /ws (contract)', () => {
  let appA: INestApplication;
  let appB: INestApplication;
  let urlA: string;
  let urlB: string;
  let writer: FeedWriter;
  let publisher: EventPublisher;
  let prisma: PrismaService;
  const clients: TestClient[] = [];

  async function listen(app: INestApplication): Promise<string> {
    await app.listen(0);
    const { port } = app.getHttpServer().address() as AddressInfo;
    return `ws://127.0.0.1:${port}`;
  }

  async function newMatch() {
    const id = `ws-${randomUUID().slice(0, 8)}`;
    await prisma.match.create({
      data: { id, name: 'WS test', teamA: 'India', teamB: 'Australia', oversPerInnings: 5 },
    });
    const engine = MatchEngine.start({ oversPerInnings: 5, teams: DEMO_TEAMS, scriptCount: 5 }, 1);
    return {
      id,
      /** Store + publish n balls (like the Worker). Returns the seqs. */
      async bowl(n = 1, { publish = true } = {}): Promise<number[]> {
        const seqs: number[] = [];
        for (let i = 0; i < n; i++) {
          const row = await writer.append(id, engine.next());
          if (publish) await publisher.publish(id, toBallMessage(row));
          seqs.push(row.seq);
        }
        return seqs;
      },
    };
  }

  async function client(url: string, query: string): Promise<TestClient> {
    const c = await TestClient.connect(url, query);
    clients.push(c);
    return c;
  }

  beforeAll(async () => {
    appA = await createTestApp();
    appB = await createTestApp(); // a second API instance: same code, its own hub, same Redis
    urlA = await listen(appA);
    urlB = await listen(appB);
    prisma = appA.get(PrismaService);
    writer = new FeedWriter(prisma);
    publisher = appA.get(EventPublisher);
  });

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
  });

  afterAll(async () => {
    await appA.close();
    await appB.close();
  });

  it('rejects bad upgrades with HTTP errors: no matchId 400, bad since 400, unknown match 404, wrong path 404', async () => {
    const m = await newMatch();
    expect(await TestClient.rejectedStatus(urlA, '/ws')).toBe(400);
    expect(await TestClient.rejectedStatus(urlA, `/ws?matchId=${m.id}&since=-3`)).toBe(400);
    expect(await TestClient.rejectedStatus(urlA, `/ws?matchId=${m.id}&since=abc`)).toBe(400);
    expect(await TestClient.rejectedStatus(urlA, '/ws?matchId=nope')).toBe(404);
    expect(await TestClient.rejectedStatus(urlA, `/socket?matchId=${m.id}`)).toBe(404);
  });

  it('greets with match_state, replays balls after `since`, then streams live ones', async () => {
    const m = await newMatch();
    await m.bowl(5);
    const c = await client(urlA, `matchId=${m.id}&since=2`);
    await c.waitForSeq(5);
    expect(c.messages[0]!.msg).toMatchObject({ type: 'match_state', matchId: m.id, lastSeq: 5 });
    await m.bowl(3);
    await c.waitForSeq(8);
    expectContiguous(c.ballSeqs, 3, 8);
    for (const { msg } of c.messages) if (msg.type === 'ball') expect(msg.matchId).toBe(m.id);
  });

  it('a reconnecting fan gets every missed ball, in order, before live ones', async () => {
    const m = await newMatch();
    await m.bowl(3);
    const first = await client(urlA, `matchId=${m.id}&since=0`);
    await first.waitForSeq(3);
    const lastSeen = first.ballSeqs.at(-1)!;
    await first.close();

    await m.bowl(4); // missed while offline: 4..7
    const again = await client(urlA, `matchId=${m.id}&since=${lastSeen}`);
    await again.waitForSeq(7);
    await m.bowl(2); // live: 8, 9
    await again.waitForSeq(9);
    expectContiguous(again.ballSeqs, 4, 9);
  });

  it('no loss or duplicates when balls are published WHILE fans are connecting and replaying', async () => {
    const m = await newMatch();
    await m.bowl(10);
    const bowling = (async () => {
      for (let i = 0; i < 30; i++) {
        await m.bowl(1);
        await sleep(5);
      }
    })();
    const joiners = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        await sleep(i * 7); // join at different moments during the burst
        return client(i % 2 ? urlA : urlB, `matchId=${m.id}&since=0`);
      }),
    );
    await bowling;
    for (const c of joiners) {
      await c.waitForSeq(40);
      expectContiguous(c.ballSeqs, 1, 40);
    }
  });

  it('G1: fans on two different API instances both get every ball via Redis', async () => {
    const m = await newMatch();
    const onA = await client(urlA, `matchId=${m.id}&since=0`);
    const onB = await client(urlB, `matchId=${m.id}&since=0`);
    await m.bowl(5);
    await onA.waitForSeq(5);
    await onB.waitForSeq(5);
    expectContiguous(onA.ballSeqs, 1, 5);
    expectContiguous(onB.ballSeqs, 1, 5);
  });

  it('a ball whose Redis message was lost is back-filled from the database', async () => {
    const m = await newMatch();
    const c = await client(urlA, `matchId=${m.id}&since=0`);
    await m.bowl(2);
    await c.waitForSeq(2);
    await m.bowl(1, { publish: false }); // seq 3: stored, never published
    await m.bowl(1); // seq 4 arrives → gap detected → 3 fetched first
    await c.waitForSeq(4);
    expectContiguous(c.ballSeqs, 1, 4);
  });

  it('without `since` the connection is live-only', async () => {
    const m = await newMatch();
    await m.bowl(4);
    const c = await client(urlA, `matchId=${m.id}`);
    await waitFor(() => c.messages.length >= 1); // match_state
    await m.bowl(2);
    await c.waitForSeq(6);
    expect(c.ballSeqs).toEqual([5, 6]);
  });

  it('only messages of the subscribed match are delivered', async () => {
    const m1 = await newMatch();
    const m2 = await newMatch();
    const c = await client(urlA, `matchId=${m1.id}&since=0`);
    await m2.bowl(3);
    await m1.bowl(1);
    await c.waitForSeq(1);
    await sleep(100);
    expect(c.ballSeqs).toEqual([1]);
  });

  it('50 fans across 2 instances: every ball reaches every fan, in order, within 1 s', async () => {
    const m = await newMatch();
    const fans = await Promise.all(
      Array.from({ length: 50 }, (_, i) => client(i % 2 ? urlA : urlB, `matchId=${m.id}&since=0`)),
    );
    await Promise.all(fans.map((f) => waitFor(() => f.messages.length >= 1))); // all connected + greeted

    const publishedAt = new Map<number, number>();
    for (let i = 0; i < 5; i++) {
      const [seq] = await m.bowl(1);
      publishedAt.set(seq!, Date.now());
      await sleep(100);
    }
    await Promise.all(fans.map((f) => f.waitForSeq(5)));

    let worst = 0;
    for (const f of fans) {
      expectContiguous(f.ballSeqs, 1, 5);
      for (const { msg, at } of f.messages) {
        if (msg.type === 'ball') worst = Math.max(worst, at - publishedAt.get(msg.seq)!);
      }
    }
    expect(worst).toBeLessThan(1_000);
  });
});

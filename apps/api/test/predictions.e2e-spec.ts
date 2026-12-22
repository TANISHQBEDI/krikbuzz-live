import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { Redis } from 'ioredis';
import request from 'supertest';
import type { AuthResponse, Bucket, ServerMessage } from '@krikbuzz/shared';
import { BUCKETS } from '@krikbuzz/shared';
import { pointsFor } from '../src/domain/buckets.js';
import { MatchEngine } from '../src/domain/simulator/match-engine.js';
import { DEMO_TEAMS } from '../src/domain/simulator/squads.js';
import { matchChannel } from '../src/infra/events/channels.js';
import { EventPublisher } from '../src/infra/events/event-publisher.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { RedisService } from '../src/infra/redis/redis.service.js';
import { LeaderboardService } from '../src/modules/predictions/leaderboard.service.js';
import { OverScorer } from '../src/modules/predictions/over-scorer.js';
import { FeedWriter } from '../src/modules/simulator/feed-writer.js';
import { createTestApp, signupFan } from './support/test-app.js';
import { waitFor } from './support/wait.js';

describe('Predictions + leaderboard (contract)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let writer: FeedWriter;
  let scorer: OverScorer;
  let sub: Redis;
  const published: Array<{ matchId: string; msg: ServerMessage }> = [];
  const http = () => request(app.getHttpServer());

  async function newMatch(overs = 5) {
    const id = `p-${randomUUID().slice(0, 8)}`;
    await prisma.match.create({
      data: { id, name: 'P test', teamA: 'India', teamB: 'Australia', oversPerInnings: overs },
    });
    const engine = MatchEngine.start({ oversPerInnings: overs, teams: DEMO_TEAMS, scriptCount: 5 }, 1);
    return {
      id,
      bowlOne: () => writer.append(id, engine.next()),
      /** Bowls to the end of the current over (or innings); returns the over's balls. */
      async bowlOver() {
        const balls = [];
        for (;;) {
          const b = await writer.append(id, engine.next());
          balls.push(b);
          if (b.overCompleted || b.inningsCompleted) return balls;
        }
      },
    };
  }

  const predict = (token: string, matchId: string, body: object) =>
    http().post(`/api/matches/${matchId}/predictions`).set('Authorization', `Bearer ${token}`).send(body);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    writer = new FeedWriter(prisma);
    scorer = new OverScorer(prisma, app.get(EventPublisher), app.get(LeaderboardService));
    sub = app.get(RedisService).duplicate();
    sub.on('pmessage', (_p: string, ch: string, raw: string) =>
      published.push({ matchId: ch.slice('match:'.length), msg: JSON.parse(raw) as ServerMessage }),
    );
    await sub.psubscribe(matchChannel('p-*'));
  });

  afterAll(async () => {
    await sub.quit();
    await app.close();
  });

  describe('placing a prediction', () => {
    it('201 → the stored prediction, before the over starts', async () => {
      const m = await newMatch();
      const fan = await signupFan(app);
      const res = await predict(fan.token, m.id, { innings: 1, over: 0, bucket: '6-10' }).expect(201);
      expect(res.body).toMatchObject({
        matchId: m.id,
        innings: 1,
        over: 0,
        bucket: '6-10',
        points: null,
        cycle: 1,
      });
    });

    it('401 without a token; 404 for an unknown match', async () => {
      const m = await newMatch();
      await http()
        .post(`/api/matches/${m.id}/predictions`)
        .send({ innings: 1, over: 0, bucket: '0-5' })
        .expect(401);
      const fan = await signupFan(app);
      const res = await predict(fan.token, 'nope', { innings: 1, over: 0, bucket: '0-5' }).expect(404);
      expect(res.body.error).toBe('match_not_found');
    });

    it('400 for a bad bucket, innings, over beyond the innings, or extra fields', async () => {
      const m = await newMatch(5);
      const fan = await signupFan(app);
      for (const body of [
        { innings: 1, over: 0, bucket: '7-9' },
        { innings: 3, over: 0, bucket: '0-5' },
        { innings: 1, over: -1, bucket: '0-5' },
        { innings: 1, over: 5, bucket: '0-5' }, // 5-over innings: overs 0..4
        { innings: 1, over: 0, bucket: '0-5', points: 10 },
        { innings: '1', over: 0, bucket: '0-5' },
      ]) {
        const res = await predict(fan.token, m.id, body).expect(400);
        expect(res.body.error).toBe('validation_failed');
      }
    });

    it('one prediction per fan per over: 409 already_predicted (other overs and other fans are fine)', async () => {
      const m = await newMatch();
      const fan = await signupFan(app);
      await predict(fan.token, m.id, { innings: 1, over: 2, bucket: '0-5' }).expect(201);
      const dup = await predict(fan.token, m.id, { innings: 1, over: 2, bucket: '11+' }).expect(409);
      expect(dup.body.error).toBe('already_predicted');
      await predict(fan.token, m.id, { innings: 1, over: 3, bucket: '11+' }).expect(201);
      await predict(fan.token, m.id, { innings: 2, over: 2, bucket: '11+' }).expect(201);
      const other = await signupFan(app);
      await predict(other.token, m.id, { innings: 1, over: 2, bucket: '6-10' }).expect(201);
    });

    it('10 simultaneous identical requests → exactly one 201, nine 409', async () => {
      const m = await newMatch();
      const fan = await signupFan(app);
      const results = await Promise.all(
        Array.from({ length: 10 }, () => predict(fan.token, m.id, { innings: 1, over: 1, bucket: '6-10' })),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(9);
      expect(await prisma.prediction.count({ where: { matchId: m.id } })).toBe(1);
    });

    it('locks when the over starts: its first delivery closes it (409 over_locked)', async () => {
      const m = await newMatch();
      const fan = await signupFan(app);
      await m.bowlOne(); // over 0 has started
      const res = await predict(fan.token, m.id, { innings: 1, over: 0, bucket: '0-5' }).expect(409);
      expect(res.body.error).toBe('over_locked');
      await predict(fan.token, m.id, { innings: 1, over: 1, bucket: '0-5' }).expect(201); // next over still open
      await m.bowlOver(); // finish over 0
      await m.bowlOne(); // over 1 starts
      await predict(fan.token, m.id, { innings: 1, over: 1, bucket: '0-5' }).expect(409);
    });
  });

  describe('scoring an over', () => {
    it('10 for the right bucket, 3 for the adjacent one, 0 otherwise; announced live', async () => {
      const m = await newMatch();
      const fans: Record<Bucket, AuthResponse> = {
        '0-5': await signupFan(app, 'Low'),
        '6-10': await signupFan(app, 'Mid'),
        '11+': await signupFan(app, 'High'),
      };
      for (const b of BUCKETS)
        await predict(fans[b].token, m.id, { innings: 1, over: 0, bucket: b }).expect(201);

      const over = await m.bowlOver();
      const runs = over.reduce((s, b) => s + b.runsBat + b.extras, 0);
      const result = await scorer.scoreAndAnnounce({ matchId: m.id, cycle: 1, innings: 1, over: 0 });
      expect(result).toMatchObject({ runs, scoredPredictions: 3 });

      for (const b of BUCKETS) {
        const p = await prisma.prediction.findFirstOrThrow({
          where: { matchId: m.id, userId: fans[b].user.id },
        });
        expect(p.points).toBe(pointsFor(b, result!.bucket));
      }

      const announced = await waitFor(() =>
        published
          .filter((p) => p.matchId === m.id)
          .map((p) => p.msg.type)
          .includes('leaderboard')
          ? published.filter((p) => p.matchId === m.id)
          : null,
      );
      expect(announced.map((p) => p.msg)).toEqual(
        expect.arrayContaining([
          { type: 'over_result', innings: 1, over: 0, runs, bucket: result!.bucket },
          expect.objectContaining({ type: 'leaderboard' }),
        ]),
      );
    });

    it('is idempotent: scoring the same over twice changes nothing', async () => {
      const m = await newMatch();
      const fan = await signupFan(app);
      await predict(fan.token, m.id, { innings: 1, over: 0, bucket: '6-10' }).expect(201);
      await m.bowlOver();
      const key = { matchId: m.id, cycle: 1, innings: 1, over: 0 };
      const first = await scorer.score(key);
      expect(first).not.toBeNull();
      expect(await scorer.score(key)).toBeNull();
      const rows = await prisma.overResult.count({ where: { matchId: m.id } });
      expect(rows).toBe(1);
    });

    it('catches up on overs that ended while the Worker was down', async () => {
      const m = await newMatch();
      await m.bowlOver();
      await m.bowlOver();
      await scorer.onApplicationBootstrap();
      const results = await prisma.overResult.findMany({
        where: { matchId: m.id },
        orderBy: { over: 'asc' },
      });
      expect(results.map((r) => r.over)).toEqual([0, 1]);
    });
  });

  describe('leaderboard', () => {
    it('ranks fans by total points (ties share a rank) and shows each fan their standing', async () => {
      const m = await newMatch();
      const [a, b, c] = [
        await signupFan(app, 'Ava'),
        await signupFan(app, 'Ben'),
        await signupFan(app, 'Cy'),
      ];
      // Learn over 0's bucket from an identical engine (deterministic), then predict so Ava & Ben are exact, Cy is not.
      const probe = MatchEngine.start({ oversPerInnings: 5, teams: DEMO_TEAMS, scriptCount: 5 }, 1);
      let runs = 0;
      for (;;) {
        const d = probe.next();
        runs += d.runsBat + d.extras;
        if (d.overCompleted || d.inningsCompleted) break;
      }
      const exact: Bucket = runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+';
      const far: Bucket = exact === '0-5' ? '11+' : '0-5';
      await predict(a.token, m.id, { innings: 1, over: 0, bucket: exact }).expect(201);
      await predict(b.token, m.id, { innings: 1, over: 0, bucket: exact }).expect(201);
      await predict(c.token, m.id, { innings: 1, over: 0, bucket: far }).expect(201);
      await m.bowlOver();
      await scorer.score({ matchId: m.id, cycle: 1, innings: 1, over: 0 });

      const res = await http().get(`/api/matches/${m.id}/leaderboard`).expect(200);
      const board = res.body.leaderboard as Array<{ name: string; points: number; rank: number }>;
      expect(board.slice(0, 2).map((r) => [r.points, r.rank])).toEqual([
        [10, 1],
        [10, 1],
      ]);
      expect(board[2]).toMatchObject({ name: 'Cy', rank: 3 });

      const me = await http()
        .get(`/api/matches/${m.id}/predictions/me`)
        .set('Authorization', `Bearer ${a.token}`)
        .expect(200);
      expect(me.body).toMatchObject({ totalPoints: 10, rank: 1 });
      expect(me.body.predictions[0]).toMatchObject({ over: 0, bucket: exact, points: 10 });
    });

    it('is empty before anything is scored; 404 for an unknown match', async () => {
      const m = await newMatch();
      expect((await http().get(`/api/matches/${m.id}/leaderboard`).expect(200)).body).toEqual({
        leaderboard: [],
      });
      await http().get('/api/matches/nope/leaderboard').expect(404);
    });
  });
});

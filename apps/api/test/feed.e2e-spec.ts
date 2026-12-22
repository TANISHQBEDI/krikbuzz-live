import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { BallMessage, MatchDetail } from '@krikbuzz/shared';
import { MatchEngine } from '../src/domain/simulator/match-engine.js';
import { DEMO_TEAMS } from '../src/domain/simulator/squads.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { FeedWriter } from '../src/modules/simulator/feed-writer.js';
import { createTestApp } from './support/test-app.js';

describe('Feed (contract)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let writer: FeedWriter;
  const http = () => request(app.getHttpServer());

  async function createMatch(): Promise<string> {
    const id = `t-${randomUUID().slice(0, 8)}`;
    await prisma.match.create({
      data: { id, name: 'Test match', teamA: 'India', teamB: 'Australia', oversPerInnings: 5 },
    });
    return id;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    writer = new FeedWriter(prisma);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('a match with 20 balls', () => {
    let matchId: string;

    beforeAll(async () => {
      matchId = await createMatch();
      const engine = MatchEngine.start({ oversPerInnings: 5, teams: DEMO_TEAMS, scriptCount: 5 }, 1);
      for (let i = 0; i < 20; i++) await writer.append(matchId, engine.next());
    });

    it('GET /api/matches lists it with its latest score', async () => {
      const res = await http().get('/api/matches').expect(200);
      const m = res.body.matches.find((x: { id: string }) => x.id === matchId);
      expect(m).toMatchObject({ id: matchId, lastSeq: 20, status: 'live' });
      expect(m.score).toEqual(
        expect.objectContaining({ runs: expect.any(Number), overs: expect.any(String) }),
      );
    });

    it('GET /balls?since=0 → every ball, seq 1..20 ascending, each typed "ball"', async () => {
      const res = await http().get(`/api/matches/${matchId}/balls?since=0`).expect(200);
      const balls = res.body.balls as BallMessage[];
      expect(balls.map((b) => b.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
      expect(balls.every((b) => b.type === 'ball' && b.matchId === matchId)).toBe(true);
    });

    it('GET /balls?since=15 → only the balls after 15, in order', async () => {
      const res = await http().get(`/api/matches/${matchId}/balls?since=15`).expect(200);
      expect(res.body.balls.map((b: BallMessage) => b.seq)).toEqual([16, 17, 18, 19, 20]);
    });

    it('since omitted = since 0; since at the head → empty list', async () => {
      const all = await http().get(`/api/matches/${matchId}/balls`).expect(200);
      expect(all.body.balls).toHaveLength(20);
      const none = await http().get(`/api/matches/${matchId}/balls?since=20`).expect(200);
      expect(none.body).toEqual({ balls: [] });
    });

    it('scoreboard on each ball counts legal balls only', async () => {
      const res = await http().get(`/api/matches/${matchId}/balls`).expect(200);
      const balls = res.body.balls as BallMessage[];
      const legal = balls.filter((b) => b.isLegal).length;
      const runs = balls.reduce((sum, b) => sum + b.runs + b.extras, 0);
      const last = balls.at(-1)!;
      expect(last.score.overs).toBe(`${Math.floor(legal / 6)}.${legal % 6}`);
      expect(last.score.runs).toBe(runs);
    });

    it('GET /api/matches/:id → detail with the last ball and the next over to predict', async () => {
      const res = await http().get(`/api/matches/${matchId}`).expect(200);
      const detail = res.body as MatchDetail;
      expect(detail.lastBall?.seq).toBe(20);
      expect(detail.nextOver.innings).toBe(1);
      expect(detail.nextOver.over).toBe(detail.lastBall!.over + 1);
    });
  });

  it('400 for a bad since; 404 for an unknown match', async () => {
    const id = await createMatch();
    expect((await http().get(`/api/matches/${id}/balls?since=-1`).expect(400)).body.error).toBe(
      'validation_failed',
    );
    await http().get(`/api/matches/${id}/balls?since=abc`).expect(400);
    const res = await http().get('/api/matches/does-not-exist/balls').expect(404);
    expect(res.body.error).toBe('match_not_found');
  });

  it('seq allocation stays gap-free and unique under 25 concurrent writers', async () => {
    const id = await createMatch();
    const engine = MatchEngine.start({ oversPerInnings: 5, teams: DEMO_TEAMS, scriptCount: 5 }, 1);
    const drafts = Array.from({ length: 25 }, () => engine.next());
    const rows = await Promise.all(drafts.map((d) => writer.append(id, d)));
    expect(rows.map((r) => r.seq).sort((a, b) => a - b)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
  });
});

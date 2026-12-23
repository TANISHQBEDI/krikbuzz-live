import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { LLM_CLIENT, LlmUnavailableError } from '../src/infra/llm/llm-client.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { SlidingWindowLimiter } from '../src/infra/rate-limit/sliding-window.limiter.js';
import { createTestApp, signupFan } from './support/test-app.js';
import { sleep, waitFor } from './support/wait.js';
import { TestClient } from './support/ws-client.js';

describe('Fan chat (contract)', () => {
  let appA: INestApplication;
  let appB: INestApplication; // second API instance sharing Redis: limits and fan-out must work across instances
  let matchId: string;

  const post = (app: INestApplication, token: string | undefined, body: object, id = matchId) => {
    const req = request(app.getHttpServer()).post(`/api/matches/${id}/chat`);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req.send(body);
  };

  beforeAll(async () => {
    appA = await createTestApp();
    appB = await createTestApp();
    await appA.listen(0);
    await appB.listen(0);
    matchId = `c-${randomUUID().slice(0, 8)}`;
    await appA.get(PrismaService).match.create({
      data: { id: matchId, name: 'Chat test', teamA: 'India', teamB: 'Australia', oversPerInnings: 5 },
    });
  });

  afterAll(async () => {
    await appA.close();
    await appB.close();
  });

  it('201 → the message; every fan on every instance receives it live', async () => {
    const url = (app: INestApplication) =>
      `ws://localhost:${(app.getHttpServer().address() as AddressInfo).port}`;
    const [onA, onB] = await Promise.all([
      TestClient.connect(url(appA), `matchId=${matchId}`),
      TestClient.connect(url(appB), `matchId=${matchId}`),
    ]);
    const fan = await signupFan(appA, 'Asha');
    const res = await post(appA, fan.token, { text: '  What a shot!  ' }).expect(201);
    expect(res.body).toMatchObject({ type: 'chat', user: 'Asha', text: 'What a shot!' });
    expect(typeof res.body.id).toBe('number');

    for (const client of [onA, onB]) {
      const got = await waitFor(() => client.messages.find((m) => m.msg.type === 'chat')?.msg);
      expect(got).toEqual(res.body);
    }
    await Promise.all([onA.close(), onB.close()]);
  });

  it('400 for empty, too long (281 chars) or extra fields; 401 without a token; 404 unknown match', async () => {
    const fan = await signupFan(appA);
    for (const body of [
      { text: '' },
      { text: '   ' },
      { text: 'x'.repeat(281) },
      { text: 'hi', user: 'admin' },
      {},
    ]) {
      expect((await post(appA, fan.token, body).expect(400)).body.error).toBe('validation_failed');
    }
    await post(appA, fan.token, { text: 'x'.repeat(280) }).expect(201);
    await post(appA, undefined, { text: 'hi' }).expect(401);
    expect((await post(appA, fan.token, { text: 'hi' }, 'nope').expect(404)).body.error).toBe(
      'match_not_found',
    );
  });

  describe('rate limit: 5 messages per 10 seconds', () => {
    it('the 6th message gets 429 with Retry-After, even when spread across both instances', async () => {
      const fan = await signupFan(appA);
      for (let i = 0; i < 5; i++)
        await post(i % 2 ? appB : appA, fan.token, { text: `msg ${i}` }).expect(201);
      const sixth = await post(appB, fan.token, { text: 'one too many' }).expect(429);
      expect(sixth.body.error).toBe('rate_limited');
      const retryAfter = Number(sixth.headers['retry-after']);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(10);
    });

    it('is per fan: another fan can still post', async () => {
      const [a, b] = [await signupFan(appA), await signupFan(appA)];
      for (let i = 0; i < 5; i++) await post(appA, a.token, { text: `a ${i}` }).expect(201);
      await post(appA, a.token, { text: 'a 6' }).expect(429);
      await post(appA, b.token, { text: 'b 1' }).expect(201);
    });

    it('5 at once → all 201, then the window is full (atomic: no over-admission under concurrency)', async () => {
      const fan = await signupFan(appA);
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) => post(i % 2 ? appB : appA, fan.token, { text: `burst ${i}` })),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(5);
      expect(results.filter((r) => r.status === 429)).toHaveLength(3);
    });

    it('the window slides: a slot frees when the oldest message is older than the window', async () => {
      const limiter = appA.get(SlidingWindowLimiter);
      const key = `test:${randomUUID()}`;
      for (let i = 0; i < 2; i++) expect((await limiter.tryAcquire(key, 2, 400)).allowed).toBe(true);
      const blocked = await limiter.tryAcquire(key, 2, 400);
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterMs).toBeGreaterThan(0);
      expect(blocked.retryAfterMs).toBeLessThanOrEqual(400);
      await sleep(450);
      expect((await limiter.tryAcquire(key, 2, 400)).allowed).toBe(true);
    });
  });

  describe('moderation', () => {
    it('422 blocked_by_moderation for abuse (blocklist and LLM); nothing stored or broadcast', async () => {
      const fan = await signupFan(appA);
      for (const text of [
        'you bastard',
        'b1tch',
        'you absolute idiot' /* only the (fake) LLM flags this */,
      ]) {
        const res = await post(appA, fan.token, { text }).expect(422);
        expect(res.body.error).toBe('blocked_by_moderation');
      }
      const stored = await appA.get(PrismaService).chatMessage.count({ where: { userId: fan.user.id } });
      expect(stored).toBe(0);
    });

    it('allows banter about the cricket', async () => {
      const fan = await signupFan(appA);
      for (const text of ['their bowling is trash', 'worst over ever 😭', 'Class shot!']) {
        await post(appA, fan.token, { text }).expect(201);
      }
    });

    it('a blocked message does not use one of the 5 posting slots', async () => {
      const fan = await signupFan(appA);
      await post(appA, fan.token, { text: 'you bastard' }).expect(422);
      for (let i = 1; i <= 5; i++) await post(appA, fan.token, { text: `clean ${i}` }).expect(201);
      await post(appA, fan.token, { text: 'clean 6' }).expect(429);
    });

    it('moderation attempts are capped at 2× the limit (spam cannot burn the LLM quota)', async () => {
      const fan = await signupFan(appA);
      for (let i = 0; i < 10; i++) await post(appA, fan.token, { text: 'you bastard' }).expect(422);
      await post(appA, fan.token, { text: 'sorry, nice shot' }).expect(429);
    });

    it('LLM down → fail open: subtle messages pass, the blocklist still blocks', async () => {
      const app = await createTestApp((b) =>
        b
          .overrideProvider(LLM_CLIENT)
          .useValue({ complete: () => Promise.reject(new LlmUnavailableError('down')) }),
      );
      try {
        const fan = await signupFan(app);
        await post(app, fan.token, { text: 'you absolute idiot' }).expect(201);
        await post(app, fan.token, { text: 'you bastard' }).expect(422);
      } finally {
        await app.close();
      }
    });
  });

  it('GET history: newest first, paged with ?before=, public', async () => {
    const id = `c-${randomUUID().slice(0, 8)}`;
    await appA.get(PrismaService).match.create({
      data: { id, name: 'History', teamA: 'India', teamB: 'Australia', oversPerInnings: 5 },
    });
    const fan = await signupFan(appA, 'Ravi');
    for (let i = 1; i <= 3; i++) await post(appA, fan.token, { text: `m${i}` }, id).expect(201);

    const first = await request(appA.getHttpServer()).get(`/api/matches/${id}/chat?limit=2`).expect(200);
    expect(first.body.messages.map((m: { text: string }) => m.text)).toEqual(['m3', 'm2']);
    const before = first.body.messages[1].id;
    const older = await request(appA.getHttpServer())
      .get(`/api/matches/${id}/chat?before=${before}`)
      .expect(200);
    expect(older.body.messages.map((m: { text: string; user: string }) => [m.text, m.user])).toEqual([
      ['m1', 'Ravi'],
    ]);
    await request(appA.getHttpServer()).get(`/api/matches/${id}/chat?limit=0`).expect(400);
    await request(appA.getHttpServer()).get('/api/matches/nope/chat').expect(404);
  });
});

import type { INestApplication } from '@nestjs/common';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { SIM_COMMANDS_CHANNEL } from '../src/infra/events/channels.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { RedisService } from '../src/infra/redis/redis.service.js';
import { createTestApp, loginAdmin, signupFan } from './support/test-app.js';
import { waitFor } from './support/wait.js';

describe('POST /api/matches/:id/simulate (contract)', () => {
  let app: INestApplication;
  let sub: Redis;
  const received: unknown[] = [];
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    await app.get(PrismaService).match.upsert({
      where: { id: 'demo' },
      create: { id: 'demo', name: 'Demo', teamA: 'India', teamB: 'Australia', oversPerInnings: 5 },
      update: {},
    });
    sub = app.get(RedisService).duplicate();
    sub.on('message', (_c: string, msg: string) => received.push(JSON.parse(msg)));
    await sub.subscribe(SIM_COMMANDS_CHANNEL);
  });

  afterAll(async () => {
    await sub.quit();
    await app.close();
  });

  it('admin → 202 and the command reaches the Worker channel', async () => {
    const { token } = await loginAdmin(app);
    const res = await http()
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'speed', speedMs: 1000 })
      .expect(202);
    expect(res.body).toEqual({
      accepted: true,
      command: { matchId: 'demo', action: 'speed', speedMs: 1000 },
    });
    await waitFor(() => received.find((m) => (m as { action: string }).action === 'speed'));
  });

  it('an empty body means "bowl one ball"', async () => {
    const { token } = await loginAdmin(app);
    const res = await http()
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token}`)
      .expect(202);
    expect(res.body.command.action).toBe('ball');
  });

  it('fan → 403, no token → 401 (admin only, enforced on the server)', async () => {
    const fan = await signupFan(app);
    await http().post('/api/matches/demo/simulate').set('Authorization', `Bearer ${fan.token}`).expect(403);
    await http().post('/api/matches/demo/simulate').expect(401);
  });

  it('400 for an unknown action or a missing speed; 404 for an unknown match', async () => {
    const { token } = await loginAdmin(app);
    const auth = { Authorization: `Bearer ${token}` };
    await http().post('/api/matches/demo/simulate').set(auth).send({ action: 'explode' }).expect(400);
    await http().post('/api/matches/demo/simulate').set(auth).send({ action: 'speed' }).expect(400);
    await http().post('/api/matches/nope/simulate').set(auth).expect(404);
  });
});

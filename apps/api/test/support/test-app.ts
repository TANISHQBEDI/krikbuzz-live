import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { AuthResponse } from '@krikbuzz/shared';
import { ApiModule } from '../../src/api.module.js';
import { configureApp } from '../../src/app.setup.js';

/** Boots the real API module (real Postgres + Redis) with the production HTTP pipeline. */
export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [ApiModule] }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

export const uniqueEmail = (prefix = 'fan') => `${prefix}-${randomUUID()}@test.krikbuzz`;

export async function signupFan(app: INestApplication, name = 'Test Fan'): Promise<AuthResponse> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/signup')
    .send({ email: uniqueEmail(), password: 'password123', name })
    .expect(201);
  return res.body as AuthResponse;
}

export async function loginAdmin(app: INestApplication): Promise<AuthResponse> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })
    .expect(200);
  return res.body as AuthResponse;
}

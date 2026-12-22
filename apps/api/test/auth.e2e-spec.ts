import { Controller, Get, type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ApiModule } from '../src/api.module.js';
import { configureApp } from '../src/app.setup.js';
import { Auth } from '../src/modules/auth/auth.decorators.js';
import { AuthModule } from '../src/modules/auth/auth.module.js';
import { loginAdmin, signupFan, uniqueEmail } from './support/test-app.js';

/** Test-only routes to exercise role enforcement independently of any feature. */
@Controller('test-roles')
class RolesProbeController {
  @Get('any')
  @Auth()
  any() {
    return { ok: true };
  }

  @Get('admin')
  @Auth('admin')
  admin() {
    return { ok: true };
  }
}

@Module({ imports: [AuthModule], controllers: [RolesProbeController] })
class RolesProbeModule {}

describe('Auth + roles (contract)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ApiModule, RolesProbeModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /api/auth/signup', () => {
    it('201 → { token, user } as a fan, without leaking the password hash', async () => {
      const email = uniqueEmail();
      const res = await http()
        .post('/api/auth/signup')
        .send({ email, password: 'password123', name: 'Asha' })
        .expect(201);
      expect(res.body.token).toEqual(expect.any(String));
      expect(res.body.user).toEqual({ id: expect.any(String), email, name: 'Asha', role: 'fan' });
      expect(JSON.stringify(res.body)).not.toMatch(/password/i);
    });

    it('409 email_taken for an existing email, case-insensitively', async () => {
      const email = uniqueEmail();
      await http().post('/api/auth/signup').send({ email, password: 'password123', name: 'A' }).expect(201);
      const res = await http()
        .post('/api/auth/signup')
        .send({ email: email.toUpperCase(), password: 'password123', name: 'B' })
        .expect(409);
      expect(res.body.error).toBe('email_taken');
    });

    it('400 validation_failed for a bad email or short password', async () => {
      const res = await http()
        .post('/api/auth/signup')
        .send({ email: 'nope', password: 'short', name: 'A' })
        .expect(400);
      expect(res.body.error).toBe('validation_failed');
      expect(res.body.details.map((d: { path: string }) => d.path).sort()).toEqual(['email', 'password']);
    });

    it('400 when the client tries to choose its role', async () => {
      const res = await http()
        .post('/api/auth/signup')
        .send({ email: uniqueEmail(), password: 'password123', name: 'Sneaky', role: 'admin' })
        .expect(400);
      expect(res.body.error).toBe('validation_failed');
    });
  });

  describe('POST /api/auth/login', () => {
    it('200 → { token, user } with the right password', async () => {
      const email = uniqueEmail();
      await http().post('/api/auth/signup').send({ email, password: 'password123', name: 'L' }).expect(201);
      const res = await http().post('/api/auth/login').send({ email, password: 'password123' }).expect(200);
      expect(res.body.user.email).toBe(email);
      expect(res.body.token).toEqual(expect.any(String));
    });

    it('401 invalid_credentials for a wrong password or unknown email (same message)', async () => {
      const email = uniqueEmail();
      await http().post('/api/auth/signup').send({ email, password: 'password123', name: 'L' }).expect(201);
      const wrong = await http().post('/api/auth/login').send({ email, password: 'nope-nope' }).expect(401);
      const unknown = await http()
        .post('/api/auth/login')
        .send({ email: uniqueEmail(), password: 'password123' })
        .expect(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body.error).toBe('invalid_credentials');
    });

    it('the seeded admin logs in with role admin', async () => {
      const { user } = await loginAdmin(app);
      expect(user.role).toBe('admin');
    });
  });

  describe('Bearer auth and roles', () => {
    it('GET /api/auth/me returns the user for a valid token', async () => {
      const { token, user } = await signupFan(app, 'Me');
      const res = await http().get('/api/auth/me').set('Authorization', `Bearer ${token}`).expect(200);
      expect(res.body).toEqual(user);
    });

    it('401 without a token, with a garbage token, or with a token signed by someone else', async () => {
      await http().get('/api/test-roles/any').expect(401);
      await http().get('/api/test-roles/any').set('Authorization', 'Bearer not-a-jwt').expect(401);
      const forged =
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' +
        Buffer.from(JSON.stringify({ sub: 'x', role: 'admin', name: 'x' })).toString('base64url') +
        '.c2lnbmF0dXJl';
      const res = await http()
        .get('/api/test-roles/admin')
        .set('Authorization', `Bearer ${forged}`)
        .expect(401);
      expect(res.body.error).toBe('unauthorized');
    });

    it('a fan gets 403 on an admin route; an admin gets through', async () => {
      const fan = await signupFan(app);
      await http().get('/api/test-roles/any').set('Authorization', `Bearer ${fan.token}`).expect(200);
      const res = await http()
        .get('/api/test-roles/admin')
        .set('Authorization', `Bearer ${fan.token}`)
        .expect(403);
      expect(res.body.error).toBe('forbidden');

      const admin = await loginAdmin(app);
      await http().get('/api/test-roles/admin').set('Authorization', `Bearer ${admin.token}`).expect(200);
    });
  });
});

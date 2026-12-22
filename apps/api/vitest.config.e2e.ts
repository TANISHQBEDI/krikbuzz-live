import { defineConfig } from 'vitest/config';

const DB_BASE = process.env.TEST_DATABASE_BASE ?? 'postgresql://krikbuzz:krikbuzz@localhost:5432';

/** Tests use their own database and Redis db, so they never touch dev data. */
const testEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: `${DB_BASE}/krikbuzz_test`,
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1',
  JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
  ADMIN_EMAIL: 'admin@test.krikbuzz',
  ADMIN_PASSWORD: 'admin-password-123',
  LLM_PROVIDER: 'fake',
};
// test.env only reaches test workers; globalSetup (migrations) runs in this process and needs it too.
Object.assign(process.env, testEnv);

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['test/support/global-setup.ts'],
    // Contract tests share one database; run files one after another to keep timing-sensitive tests stable.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: testEnv,
  },
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    // Minimal valid config; tests that need a real database/Redis start their own (Testcontainers).
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://krikbuzz:krikbuzz@localhost:5432/krikbuzz',
      REDIS_URL: 'redis://localhost:6379',
      JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
      LLM_PROVIDER: 'fake',
    },
  },
});

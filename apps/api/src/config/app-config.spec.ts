import { ConfigError, loadConfig } from './app-config.js';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(32),
};

describe('loadConfig', () => {
  it('applies defaults', () => {
    const c = loadConfig(base);
    expect(c.sim).toEqual({ oversPerInnings: 5, ballIntervalMs: 2500, scriptCount: 5 });
    expect(c.chat).toEqual({ limit: 5, windowMs: 10_000 });
    expect(c.llm.provider).toBe('fake');
    expect(c.admin).toBeNull();
  });

  it('lets match length change through one env var', () => {
    expect(loadConfig({ ...base, OVERS_PER_INNINGS: '20' }).sim.oversPerInnings).toBe(20);
  });

  it('refuses a ball interval above the 3 s rule', () => {
    expect(() => loadConfig({ ...base, BALL_INTERVAL_MS: '3500' })).toThrow(ConfigError);
  });

  it('refuses a short JWT secret', () => {
    expect(() => loadConfig({ ...base, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  it('requires Groq settings when the provider is groq', () => {
    expect(() => loadConfig({ ...base, LLM_PROVIDER: 'groq' })).toThrow(/GROQ_API_KEY/);
  });

  it('lower-cases the admin email', () => {
    const c = loadConfig({ ...base, ADMIN_EMAIL: 'Admin@Example.com', ADMIN_PASSWORD: 'pw-123456' });
    expect(c.admin?.email).toBe('admin@example.com');
  });
});

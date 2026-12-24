import { ConfigError, loadConfig } from './app-config.js';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(32),
};

describe('loadConfig', () => {
  it('applies defaults', () => {
    const c = loadConfig(base);
    expect(c.sim).toEqual({
      oversPerInnings: 5,
      ballIntervalMs: 2500,
      scriptCount: 5,
      ballRetentionLoops: 0,
    });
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

  it('requires a base URL and a model for an OpenAI-compatible provider; the smart model defaults to the fast one', () => {
    expect(() => loadConfig({ ...base, LLM_PROVIDER: 'openai-compatible' })).toThrow(/LLM_BASE_URL/);
    expect(loadConfig({ ...base, LLM_BASE_URL: '', LLM_MODEL_FAST: '' }).llm.baseUrl).toBeUndefined(); // as in .env.example
    expect(() => loadConfig({ ...base, LLM_BASE_URL: 'not a url' })).toThrow(/LLM_BASE_URL/);
    expect(loadConfig({ ...base, LLM_EXTRA_BODY: '{"reasoning":{"effort":"none"}}' }).llm.extraBody).toEqual({
      reasoning: { effort: 'none' },
    });
    expect(() => loadConfig({ ...base, LLM_EXTRA_BODY: '[1]' })).toThrow(/LLM_EXTRA_BODY/);
    expect(() => loadConfig({ ...base, LLM_EXTRA_BODY: '{bad' })).toThrow(/LLM_EXTRA_BODY/);
    const cfg = loadConfig({
      ...base,
      LLM_PROVIDER: 'openai-compatible',
      LLM_BASE_URL: 'http://localhost:11434/v1/',
      LLM_MODEL_FAST: 'small-model',
    });
    expect(cfg.llm).toMatchObject({
      baseUrl: 'http://localhost:11434/v1',
      apiKey: undefined, // e.g. a local Ollama needs none
      modelFast: 'small-model',
      modelSmart: 'small-model',
      jsonMode: true,
    });
  });

  it('lower-cases the admin email', () => {
    const c = loadConfig({ ...base, ADMIN_EMAIL: 'Admin@Example.com', ADMIN_PASSWORD: 'pw-123456' });
    expect(c.admin?.email).toBe('admin@example.com');
  });
});

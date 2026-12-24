import { z } from 'zod';

/** Treats unset and blank env vars the same way. */
const optionalString = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : undefined));

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),

  DATABASE_URL: z.string().min(1),
  // Connections per process. Hosted poolers cap clients (Supabase free session pooler: ~15), so deploys lower it.
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  REDIS_URL: z.string().min(1),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_TTL: z.string().default('12h'),
  ADMIN_EMAIL: optionalString,
  ADMIN_PASSWORD: optionalString,
  ADMIN_NAME: z.string().default('Krikbuzz Admin'),

  OVERS_PER_INNINGS: z.coerce.number().int().min(1).max(50).default(5),
  BALL_INTERVAL_MS: z.coerce.number().int().min(500).max(3000).default(2500),
  SIM_SCRIPT_COUNT: z.coerce.number().int().min(1).max(100).default(5),
  // Delete balls of loops older than this many (0 = keep everything). Keeps a 24/7 demo inside a small free database.
  BALL_RETENTION_LOOPS: z.coerce.number().int().min(0).default(0),

  // Any provider with an OpenAI-compatible chat completions API: Groq, OpenRouter, Gemini, OpenAI, Mistral, Together,
  // a local Ollama... `fake` = canned answers (tests, no key).
  LLM_PROVIDER: z.enum(['openai-compatible', 'fake']).default('fake'),
  LLM_BASE_URL: optionalString.pipe(z.url().optional()), // empty line in .env = not set
  LLM_API_KEY: optionalString,
  LLM_MODEL_FAST: optionalString,
  LLM_MODEL_SMART: optionalString,
  // Provider-specific request options, merged into every call as JSON, e.g. {"reasoning":{"effort":"none"}} on
  // OpenRouter to stop reasoning models spending the whole token budget thinking.
  LLM_EXTRA_BODY: optionalString.pipe(
    z
      .string()
      .transform((v, ctx) => {
        try {
          const parsed: unknown = JSON.parse(v);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
            return parsed as Record<string, unknown>;
        } catch {
          // reported below
        }
        ctx.addIssue({ code: 'custom', message: 'must be a JSON object' });
        return z.NEVER;
      })
      .optional(),
  ),
  LLM_JSON_MODE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  LLM_COMMENTARY_PER_MIN: z.coerce.number().int().min(0).default(20),
  LLM_COMMENTARY_PER_DAY: z.coerce.number().int().min(0).default(0), // 0 = no daily cap
  COMMENTARY_STALE_MS: z.coerce.number().int().min(1000).max(60_000).default(5000),
  // Worker boot: write AI commentary for every scripted delivery in batches (one call per innings), cached for good.
  COMMENTARY_WARMUP: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  // Pause between warm-up calls: keeps a ~4K-token batch under free-tier tokens-per-minute limits (Groq: 8K/min).
  COMMENTARY_WARMUP_GAP_MS: z.coerce.number().int().min(0).default(60_000),
  ASK_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(5),
  // How long a chat message may wait for the LLM moderator before it is let through (blocklist already passed)
  LLM_MODERATION_TIMEOUT_MS: z.coerce.number().int().min(200).max(10_000).default(1500),

  WS_REPLAY_LIMIT: z.coerce.number().int().min(100).max(100_000).default(5000),
  WS_MAX_BUFFERED_BYTES: z.coerce
    .number()
    .int()
    .min(64 * 1024)
    .default(1024 * 1024),
  WS_RECENT_BALLS: z.coerce.number().int().min(0).max(10_000).default(500),

  CHAT_LIMIT: z.coerce.number().int().min(1).default(5),
  CHAT_WINDOW_MS: z.coerce.number().int().min(1000).default(10_000),

  // Reverse proxies in front of the API (Caddy = 1). Lets req.ip be the fan's address, for per-IP rate limits.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
});

/**
 * Typed, validated configuration (Options pattern, PATTERNS.md B10).
 * Declared as a class so it can be used directly as a DI token: `constructor(private config: AppConfig)`.
 */
export abstract class AppConfig {
  declare readonly env: 'development' | 'test' | 'production';
  declare readonly port: number;
  declare readonly webOrigins: string[];
  declare readonly trustProxy: number;
  declare readonly databaseUrl: string;
  declare readonly databasePoolMax: number;
  declare readonly redisUrl: string;
  declare readonly jwt: { secret: string; ttl: string };
  declare readonly admin: { email: string; password: string; name: string } | null;
  declare readonly sim: {
    oversPerInnings: number;
    ballIntervalMs: number;
    scriptCount: number;
    ballRetentionLoops: number;
  };
  declare readonly llm: {
    provider: 'openai-compatible' | 'fake';
    baseUrl?: string;
    apiKey?: string;
    modelFast?: string;
    modelSmart?: string;
    /** Send response_format=json_object for JSON tasks (turn off for providers that reject it). */
    jsonMode: boolean;
    /** Extra provider-specific fields merged into every request body. */
    extraBody?: Record<string, unknown>;
    commentaryPerMin: number;
    /** 0 = no daily cap. */
    commentaryPerDay: number;
    /** A ball whose commentary would arrive later than this uses the template (late commentary is useless). */
    commentaryStaleMs: number;
    /** Batch-generate commentary for every scripted delivery at Worker boot (PATTERNS A16). */
    commentaryWarmup: boolean;
    commentaryWarmupGapMs: number;
    askLimitPerMin: number;
    moderationTimeoutMs: number;
  };
  declare readonly ws: { replayLimit: number; maxBufferedBytes: number; recentBalls: number };
  declare readonly chat: { limit: number; windowMs: number };
}

export class ConfigError extends Error {}

/** Parses process.env once. Throws a readable error listing every bad variable. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new ConfigError(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;

  if (e.LLM_PROVIDER === 'openai-compatible' && (!e.LLM_BASE_URL || !e.LLM_MODEL_FAST)) {
    throw new ConfigError(
      'LLM_PROVIDER=openai-compatible needs LLM_BASE_URL and LLM_MODEL_FAST (LLM_API_KEY if the provider requires one)',
    );
  }
  if (Boolean(e.ADMIN_EMAIL) !== Boolean(e.ADMIN_PASSWORD)) {
    throw new ConfigError('Set both ADMIN_EMAIL and ADMIN_PASSWORD, or neither');
  }

  return Object.freeze({
    env: e.NODE_ENV,
    port: e.PORT,
    webOrigins: e.WEB_ORIGIN.split(',').map((o) => o.trim()),
    trustProxy: e.TRUST_PROXY,
    databaseUrl: e.DATABASE_URL,
    databasePoolMax: e.DATABASE_POOL_MAX,
    redisUrl: e.REDIS_URL,
    jwt: { secret: e.JWT_SECRET, ttl: e.JWT_TTL },
    admin:
      e.ADMIN_EMAIL && e.ADMIN_PASSWORD
        ? { email: e.ADMIN_EMAIL.toLowerCase(), password: e.ADMIN_PASSWORD, name: e.ADMIN_NAME }
        : null,
    sim: {
      oversPerInnings: e.OVERS_PER_INNINGS,
      ballIntervalMs: e.BALL_INTERVAL_MS,
      scriptCount: e.SIM_SCRIPT_COUNT,
      ballRetentionLoops: e.BALL_RETENTION_LOOPS,
    },
    llm: {
      provider: e.LLM_PROVIDER,
      baseUrl: e.LLM_BASE_URL?.replace(/\/+$/, ''),
      apiKey: e.LLM_API_KEY,
      modelFast: e.LLM_MODEL_FAST,
      modelSmart: e.LLM_MODEL_SMART ?? e.LLM_MODEL_FAST, // one model is enough
      commentaryPerMin: e.LLM_COMMENTARY_PER_MIN,
      commentaryPerDay: e.LLM_COMMENTARY_PER_DAY,
      commentaryStaleMs: e.COMMENTARY_STALE_MS,
      commentaryWarmup: e.COMMENTARY_WARMUP,
      commentaryWarmupGapMs: e.COMMENTARY_WARMUP_GAP_MS,
      askLimitPerMin: e.ASK_LIMIT_PER_MIN,
      moderationTimeoutMs: e.LLM_MODERATION_TIMEOUT_MS,
      jsonMode: e.LLM_JSON_MODE,
      extraBody: e.LLM_EXTRA_BODY,
    },
    ws: {
      replayLimit: e.WS_REPLAY_LIMIT,
      maxBufferedBytes: e.WS_MAX_BUFFERED_BYTES,
      recentBalls: e.WS_RECENT_BALLS,
    },
    chat: { limit: e.CHAT_LIMIT, windowMs: e.CHAT_WINDOW_MS },
  }) as AppConfig;
}

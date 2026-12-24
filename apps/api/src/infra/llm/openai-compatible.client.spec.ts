import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { LlmRateLimitedError, type LlmRequest, LlmUnavailableError } from './llm-client.js';
import { parseJsonObject } from './json-reply.js';
import { OpenAiCompatibleLlmClient } from './openai-compatible.client.js';

/** A stand-in provider on localhost: proves the HTTP contract without calling any real service. */
describe('OpenAiCompatibleLlmClient', () => {
  let server: Server;
  let baseUrl: string;
  let handler: (req: IncomingMessage, body: string, res: ServerResponse) => void;
  const seen: Array<{ url?: string; auth?: string; body: Record<string, unknown> }> = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        seen.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body || '{}') });
        handler(req, body, res);
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}/v1`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));
  beforeEach(() => (seen.length = 0));

  const reply =
    (status: number, json: unknown) => (_req: IncomingMessage, _b: string, res: ServerResponse) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(json));
    };
  const client = (over: Partial<ConstructorParameters<typeof OpenAiCompatibleLlmClient>[0]> = {}) =>
    new OpenAiCompatibleLlmClient({
      provider: 'openai-compatible',
      baseUrl,
      apiKey: 'test-key',
      modelFast: 'fast-model',
      modelSmart: 'smart-model',
      jsonMode: true,
      commentaryPerMin: 20,
      commentaryPerDay: 0,
      commentaryStaleMs: 5000,
      commentaryWarmup: false,
      commentaryWarmupGapMs: 0,
      askLimitPerMin: 5,
      moderationTimeoutMs: 1500,
      ...over,
    });
  const req: LlmRequest = {
    purpose: 'ask',
    model: 'smart',
    system: 'sys',
    user: 'usr',
    maxTokens: 50,
    temperature: 0.2,
  };

  it('sends a standard chat completion and returns the trimmed text', async () => {
    handler = reply(200, { choices: [{ message: { content: '  Hello  ' } }] });
    expect(await client().complete(req)).toBe('Hello');
    expect(seen[0]).toEqual({
      url: '/v1/chat/completions',
      auth: 'Bearer test-key',
      body: {
        model: 'smart-model',
        messages: [
          { role: 'system', content: 'sys' },
          { role: 'user', content: 'usr' },
        ],
        max_tokens: 50,
        temperature: 0.2,
      },
    });
  });

  it('uses the fast model, JSON mode only when asked and enabled, no auth header without a key', async () => {
    handler = reply(200, { choices: [{ message: { content: '{}' } }] });
    await client({ apiKey: undefined }).complete({ ...req, model: 'fast', json: true });
    expect(seen[0]!.auth).toBeUndefined();
    expect(seen[0]!.body).toMatchObject({ model: 'fast-model', response_format: { type: 'json_object' } });
    await client({ jsonMode: false }).complete({ ...req, json: true });
    expect(seen[1]!.body.response_format).toBeUndefined();
  });

  it('maps 429 to LlmRateLimitedError and other failures to LlmUnavailableError', async () => {
    handler = reply(429, { error: 'slow down' });
    await expect(client().complete(req)).rejects.toBeInstanceOf(LlmRateLimitedError);
    handler = reply(500, { error: 'boom' });
    await expect(client().complete(req)).rejects.toBeInstanceOf(LlmUnavailableError);
    handler = reply(200, { unexpected: true });
    await expect(client().complete(req)).rejects.toBeInstanceOf(LlmUnavailableError);
    await expect(client({ baseUrl: 'http://localhost:1/v1' }).complete(req)).rejects.toBeInstanceOf(
      LlmUnavailableError,
    );
  });

  it('merges provider-specific extra fields, without letting them override ours', async () => {
    handler = reply(200, { choices: [{ message: { content: 'ok' } }] });
    await client({
      extraBody: { reasoning: { effort: 'none' }, model: 'sneaky', provider: { sort: 'latency' } },
    }).complete(req);
    expect(seen[0]!.body).toMatchObject({
      reasoning: { effort: 'none' },
      provider: { sort: 'latency' },
      model: 'smart-model',
    });
  });

  it('an empty answer (e.g. a reasoning model that ran out of tokens) is "unavailable"', async () => {
    handler = reply(200, { choices: [{ message: { content: null }, finish_reason: 'length' }] });
    await expect(client().complete(req)).rejects.toThrow('no answer within max_tokens');
  });

  it('gives up after timeoutMs', async () => {
    handler = (_q, _b, res) => setTimeout(() => reply(200, { choices: [] })(_q, _b, res), 500);
    const started = Date.now();
    await expect(client().complete({ ...req, timeoutMs: 100 })).rejects.toThrow('timeout');
    expect(Date.now() - started).toBeLessThan(400);
  });
});

describe('parseJsonObject', () => {
  it('reads plain, fenced or chatty JSON replies; null when there is none', () => {
    expect(parseJsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonObject('Sure! {"a":{"b":2}} Hope that helps')).toEqual({ a: { b: 2 } });
    expect(parseJsonObject('no json here')).toBeNull();
    expect(parseJsonObject('{broken')).toBeNull();
  });
});

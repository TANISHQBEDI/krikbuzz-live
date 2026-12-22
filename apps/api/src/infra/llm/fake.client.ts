import { type LlmClient, type LlmRequest, LlmUnavailableError } from './llm-client.js';

/**
 * Deterministic stand-in for tests and for running without a provider (LLM_PROVIDER=fake).
 * - moderation: flags a few insults the blocklist deliberately lacks, so tests prove the LLM link of the chain runs;
 * - ask: always the refusal token (it has no facts to answer from);
 * - commentary, summary: "unavailable", so those features show their deterministic fallbacks.
 * Tests pass `overrides` to script any other reply.
 */
export class FakeLlmClient implements LlmClient {
  static readonly FLAGGED = ['idiot', 'moron', 'loser', 'kill you', 'shut up'];
  calls: LlmRequest[] = [];

  constructor(
    private readonly overrides: Partial<Record<LlmRequest['purpose'], (req: LlmRequest) => string>> = {},
  ) {}

  async complete(req: LlmRequest): Promise<string> {
    this.calls.push(req);
    const override = this.overrides[req.purpose];
    if (override) return override(req);
    switch (req.purpose) {
      case 'moderation': {
        const text = req.user.toLowerCase();
        const hit = FakeLlmClient.FLAGGED.find((w) => text.includes(w));
        return JSON.stringify(
          hit ? { abusive: true, category: 'harassment' } : { abusive: false, category: 'none' },
        );
      }
      case 'ask':
        return 'REFUSAL';
      case 'commentary':
      case 'summary':
        throw new LlmUnavailableError('fake LLM: no AI configured');
    }
  }
}

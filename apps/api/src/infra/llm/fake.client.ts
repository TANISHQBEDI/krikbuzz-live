import type { LlmClient, LlmRequest } from './llm-client.js';

/**
 * Deterministic stand-in for tests and for running without an API key (LLM_PROVIDER=fake).
 * Moderation: flags a few insults the local blocklist deliberately doesn't contain, so tests can prove the LLM layer
 * of the chain is consulted. Other purposes return simple, data-free placeholders.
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
      case 'commentary':
        return 'And that is bowled.';
      case 'ask':
        return "I can only answer from this match's data, and it doesn't cover that.";
      case 'summary':
        return JSON.stringify({ summary: 'An innings was played.', highlights: ['One', 'Two', 'Three'] });
    }
  }
}

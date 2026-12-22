import { Logger } from '@nestjs/common';
import Groq, { APIConnectionTimeoutError, RateLimitError } from 'groq-sdk';
import type { AppConfig } from '../../config/app-config.js';
import { type LlmClient, LlmRateLimitedError, type LlmRequest, LlmUnavailableError } from './llm-client.js';

/**
 * Adapter (PATTERNS B3): turns our LlmRequest into a Groq chat completion and Groq's errors into ours.
 * Nothing outside infra/llm imports groq-sdk, so switching provider is one new class.
 */
export class GroqLlmClient implements LlmClient {
  private readonly log = new Logger(GroqLlmClient.name);
  private readonly groq: Groq;

  constructor(private readonly cfg: AppConfig['llm']) {
    // No SDK retries: callers have their own fallbacks, and a retry would just burn free-tier quota.
    this.groq = new Groq({ apiKey: cfg.groqApiKey, maxRetries: 0 });
  }

  async complete(req: LlmRequest): Promise<string> {
    const model = req.model === 'fast' ? this.cfg.modelFast! : this.cfg.modelSmart!;
    try {
      const res = await this.groq.chat.completions.create(
        {
          model,
          messages: [
            { role: 'system', content: req.system },
            { role: 'user', content: req.user },
          ],
          max_tokens: req.maxTokens,
          temperature: req.temperature,
          ...(req.json ? { response_format: { type: 'json_object' as const } } : {}),
        },
        { timeout: req.timeoutMs ?? 5_000 },
      );
      return res.choices[0]?.message?.content?.trim() ?? '';
    } catch (e) {
      if (e instanceof RateLimitError) throw new LlmRateLimitedError();
      const reason = e instanceof APIConnectionTimeoutError ? 'timeout' : (e as Error).message;
      this.log.warn(`Groq ${req.purpose} call failed: ${reason}`);
      throw new LlmUnavailableError(reason);
    }
  }
}

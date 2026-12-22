import { Logger } from '@nestjs/common';
import type { AppConfig } from '../../config/app-config.js';
import { type LlmClient, LlmRateLimitedError, type LlmRequest, LlmUnavailableError } from './llm-client.js';

interface ChatCompletion {
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
}

/**
 * Adapter (PATTERNS B3) for any provider speaking the OpenAI-compatible `POST {baseUrl}/chat/completions` API —
 * Groq, OpenRouter, Gemini, OpenAI, Mistral, Together, local Ollama / LM Studio — chosen purely by config
 * (LLM_BASE_URL, LLM_API_KEY, LLM_MODEL_*). Plain fetch: no provider SDK, no hidden retries (callers have fallbacks,
 * and retries would burn free-tier quota). A provider without this API is one more class implementing LlmClient.
 */
export class OpenAiCompatibleLlmClient implements LlmClient {
  private readonly log = new Logger(OpenAiCompatibleLlmClient.name);
  private readonly host: string;

  constructor(private readonly cfg: AppConfig['llm']) {
    this.host = new URL(cfg.baseUrl!).host;
  }

  async complete(req: LlmRequest): Promise<string> {
    const model = req.model === 'smart' ? this.cfg.modelSmart! : this.cfg.modelFast!;
    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(this.cfg.apiKey ? { authorization: `Bearer ${this.cfg.apiKey}` } : {}),
        },
        body: JSON.stringify({
          ...this.cfg.extraBody, // provider-specific options first: our fields below always win
          model,
          messages: [
            { role: 'system', content: req.system },
            { role: 'user', content: req.user },
          ],
          max_tokens: req.maxTokens,
          temperature: req.temperature,
          ...(req.json && this.cfg.jsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: AbortSignal.timeout(req.timeoutMs ?? 5_000),
      });
    } catch (e) {
      const reason = (e as Error).name === 'TimeoutError' ? 'timeout' : 'network error';
      return this.fail(req, reason);
    }

    if (res.status === 429) {
      await res.body?.cancel();
      this.log.warn(`${this.host} rate limited a ${req.purpose} call`);
      throw new LlmRateLimitedError();
    }
    if (!res.ok) {
      // Status only: provider error bodies can echo the prompt back.
      await res.body?.cancel();
      return this.fail(req, `HTTP ${res.status}`);
    }
    const body = (await res.json().catch(() => null)) as ChatCompletion | null;
    const choice = body?.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      // Typical of reasoning models: the whole max_tokens went on hidden "thinking" (see LLM_EXTRA_BODY).
      return this.fail(
        req,
        choice?.finish_reason === 'length' ? 'no answer within max_tokens' : 'empty response',
      );
    }
    return content.trim();
  }

  private fail(req: LlmRequest, reason: string): never {
    this.log.warn(`${this.host} ${req.purpose} call failed: ${reason}`);
    throw new LlmUnavailableError(reason);
  }
}

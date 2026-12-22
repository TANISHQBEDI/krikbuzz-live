/**
 * Our own LLM interface (PATTERNS B2 Strategy): callers never import a provider SDK.
 * `model` is a tier, not a name: `fast` (moderation, commentary) / `smart` (ask, summaries); config maps tiers to models.
 */
export type LlmPurpose = 'moderation' | 'commentary' | 'ask' | 'summary';

export interface LlmRequest {
  purpose: LlmPurpose;
  model: 'fast' | 'smart';
  system: string;
  user: string;
  maxTokens: number;
  temperature: number;
  /** Ask the model for a single JSON object. */
  json?: boolean;
  timeoutMs?: number;
}

export interface LlmClient {
  complete(req: LlmRequest): Promise<string>;
}

/** DI token (an interface can't be one). */
export const LLM_CLIENT = Symbol('LLM_CLIENT');

/** The provider said "slow down" (HTTP 429 / quota). */
export class LlmRateLimitedError extends Error {
  constructor(message = 'LLM rate limited') {
    super(message);
  }
}

/** Timeout, network error, 5xx, bad key… anything that means "no answer this time". */
export class LlmUnavailableError extends Error {}

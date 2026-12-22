import { HttpException, HttpStatus } from '@nestjs/common';

/** 429 that also tells the client when to retry (`Retry-After`, seconds), set by the global exception filter. */
export class RateLimitedException extends HttpException {
  readonly retryAfterSeconds: number;

  constructor(retryAfterMs: number, message = 'Too many requests. Slow down.') {
    super({ error: 'rate_limited', message }, HttpStatus.TOO_MANY_REQUESTS);
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  }
}

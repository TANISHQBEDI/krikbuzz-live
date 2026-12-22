import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiError } from '@krikbuzz/shared';
import type { Response } from 'express';
import { RateLimitedException } from './rate-limited.exception.js';

const DEFAULT_CODES: Record<number, string> = {
  400: 'validation_failed',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  422: 'unprocessable',
  429: 'rate_limited',
  503: 'unavailable',
};

/**
 * Every error leaves the API in one shape: `{ error, message, details? }` (LLD §12).
 * Throw `new ConflictException({ error: 'already_predicted', message: '...' })` to set a specific code.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly log = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const obj = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
      const error =
        typeof obj.error === 'string' && /^[a-z_]+$/.test(obj.error)
          ? obj.error
          : (DEFAULT_CODES[status] ?? 'error');
      const message = Array.isArray(obj.message)
        ? obj.message.join('; ')
        : typeof obj.message === 'string'
          ? obj.message
          : exception.message;
      const payload: ApiError = { error, message, ...(obj.details ? { details: obj.details } : {}) };
      if (exception instanceof RateLimitedException)
        res.setHeader('Retry-After', String(exception.retryAfterSeconds));
      res.status(status).json(payload);
      return;
    }

    this.log.error(exception instanceof Error ? exception.stack : String(exception));
    const payload: ApiError = { error: 'internal', message: 'Something went wrong.' };
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json(payload);
  }
}

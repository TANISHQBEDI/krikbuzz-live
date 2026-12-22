import { BadRequestException, StandardSchemaValidationPipe } from '@nestjs/common';

/**
 * Global request validation with zod schemas declared on the parameter: `@Body({ schema: SignupSchema })`.
 * Failures become `400 { error: 'validation_failed', message, details: [{ path, message }] }`.
 */
export function createValidationPipe(): StandardSchemaValidationPipe {
  return new StandardSchemaValidationPipe({
    exceptionFactory: (issues) => {
      const details = issues.map((i) => ({
        path: (i.path ?? []).map((p) => (typeof p === 'object' ? String(p.key) : String(p))).join('.'),
        message: i.message,
      }));
      return new BadRequestException({
        error: 'validation_failed',
        message: details.map((d) => (d.path ? `${d.path}: ${d.message}` : d.message)).join('; '),
        details,
      });
    },
  });
}

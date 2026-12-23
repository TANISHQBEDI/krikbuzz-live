import type { INestApplication } from '@nestjs/common';
import type { Express } from 'express';
import { HttpExceptionFilter } from './common/http-exception.filter.js';
import { createValidationPipe } from './common/validation/validation.pipe.js';
import { AppConfig } from './config/app-config.js';

/** Shared by main.ts and the e2e tests, so tests exercise the same HTTP pipeline as production. */
export function configureApp(app: INestApplication): void {
  const config = app.get(AppConfig);
  // Behind Caddy, the fan's IP is in X-Forwarded-For; trust only the configured number of proxy hops.
  if (config.trustProxy > 0)
    (app.getHttpAdapter().getInstance() as Express).set('trust proxy', config.trustProxy);
  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.webOrigins });
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableShutdownHooks();
}

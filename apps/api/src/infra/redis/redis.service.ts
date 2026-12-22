import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { AppConfig } from '../../config/app-config.js';

/**
 * Shared Redis connection for commands and PUBLISH.
 * A connection in subscriber mode can't run other commands, so subscribers call `this.duplicate()`.
 */
@Injectable()
export class RedisService extends Redis implements OnModuleDestroy {
  private readonly log = new Logger(RedisService.name);

  constructor(config: AppConfig) {
    super(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 3 });
    this.on('error', (err) => this.log.warn(`Redis error: ${err.message}`));
  }

  async onModuleDestroy(): Promise<void> {
    if (this.status !== 'end' && this.status !== 'wait') await this.quit();
  }
}

import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { MATCH_CHANNEL_PATTERN } from '../../infra/events/channels.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { Hub } from './hub.js';

/**
 * Every API instance subscribes to `match:*` and hands each message to its local hub (PATTERNS A4).
 * Uses its own connection: a Redis connection in subscriber mode can't run other commands.
 */
@Injectable()
export class RedisSubscriber implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(RedisSubscriber.name);
  private sub: Redis | undefined;
  private readyOnce = false;

  constructor(
    private readonly redis: RedisService,
    private readonly hub: Hub,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.sub = this.redis.duplicate();
    this.sub.on('pmessage', (_pattern: string, channel: string, json: string) => {
      this.hub.broadcast(channel.slice('match:'.length), json);
    });
    this.sub.on('ready', () => {
      // ioredis re-subscribes by itself after a reconnect, but anything published meanwhile is gone.
      if (this.readyOnce) {
        this.log.warn('Redis reconnected: resyncing every connection from the database');
        this.hub.resyncAll();
      }
      this.readyOnce = true;
    });
    await this.sub.psubscribe(MATCH_CHANNEL_PATTERN);
  }

  async onModuleDestroy(): Promise<void> {
    await this.sub?.quit().catch(() => undefined);
  }
}

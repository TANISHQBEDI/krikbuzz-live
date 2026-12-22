import { Injectable } from '@nestjs/common';
import type { ServerMessage } from '@krikbuzz/shared';
import { RedisService } from '../redis/redis.service.js';
import { matchChannel } from './channels.js';

/**
 * Publishes a WebSocket message for a match to every API instance (PATTERNS A4).
 * Serialized once here; each instance forwards the same string to its sockets.
 */
@Injectable()
export class EventPublisher {
  constructor(private readonly redis: RedisService) {}

  async publish(matchId: string, message: ServerMessage): Promise<void> {
    await this.redis.publish(matchChannel(matchId), JSON.stringify(message));
  }
}

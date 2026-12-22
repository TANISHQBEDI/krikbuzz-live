import { Module } from '@nestjs/common';
import { FeedModule } from '../feed/feed.module.js';
import { Hub } from './hub.js';
import { RedisSubscriber } from './redis-subscriber.js';
import { ReplaySource } from './replay-source.js';
import { WsGateway } from './ws.gateway.js';

/** API side of real-time: the /ws endpoint, the per-instance hub and the Redis backplane subscriber. */
@Module({
  imports: [FeedModule],
  providers: [Hub, ReplaySource, RedisSubscriber, WsGateway],
  exports: [Hub],
})
export class RealtimeModule {}

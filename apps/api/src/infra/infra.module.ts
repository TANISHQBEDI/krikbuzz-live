import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module.js';
import { EventsModule } from './events/events.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';

/** Config, database, Redis and event publishing: everything both processes (API and Worker) need. */
@Module({
  imports: [ConfigModule, PrismaModule, RedisModule, EventsModule],
})
export class InfraModule {}

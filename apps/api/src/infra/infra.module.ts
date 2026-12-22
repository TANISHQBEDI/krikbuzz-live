import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module.js';
import { EventsModule } from './events/events.module.js';
import { LlmModule } from './llm/llm.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';

/** Config, database, Redis, event publishing and the LLM client: everything both processes need. */
@Module({
  imports: [ConfigModule, PrismaModule, RedisModule, EventsModule, LlmModule],
})
export class InfraModule {}

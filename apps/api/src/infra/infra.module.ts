import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';

/** Config, database and Redis: everything both processes (API and Worker) need. */
@Module({
  imports: [ConfigModule, PrismaModule, RedisModule],
})
export class InfraModule {}

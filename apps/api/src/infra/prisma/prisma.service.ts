import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { AppConfig } from '../../config/app-config.js';
import { PrismaClient } from '../../generated/prisma/client.js';

/**
 * The one Prisma client per process. Connects lazily on the first query.
 * Pool size (DATABASE_POOL_MAX, default 10) per process keeps 2 API instances + 1 Worker well under Postgres's
 * default 100 connections; the Supabase deploy sets 5 so both processes fit its session pooler's client cap.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: AppConfig) {
    super({ adapter: new PrismaPg({ connectionString: config.databaseUrl, max: config.databasePoolMax }) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

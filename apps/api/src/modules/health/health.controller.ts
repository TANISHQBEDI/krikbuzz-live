import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** Liveness: the process is up and serving HTTP. Required contract: `{ "status": "ok" }`. */
  @Get()
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** Readiness: dependencies reachable. Used by the load balancer / deploy checks. */
  @Get('ready')
  async ready(): Promise<{ status: 'ok'; db: 'ok'; redis: 'ok' }> {
    const [db, redis] = await Promise.allSettled([this.prisma.$queryRaw`SELECT 1`, this.redis.ping()]);
    if (db.status === 'rejected' || redis.status === 'rejected') {
      throw new ServiceUnavailableException({
        error: 'not_ready',
        message: `db: ${db.status === 'fulfilled' ? 'ok' : 'down'}, redis: ${redis.status === 'fulfilled' ? 'ok' : 'down'}`,
      });
    }
    return { status: 'ok', db: 'ok', redis: 'ok' };
  }
}

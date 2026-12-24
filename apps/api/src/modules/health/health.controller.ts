import { readFileSync } from 'node:fs';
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
  async ready(): Promise<{ status: 'ok'; db: 'ok'; redis: 'ok'; memoryMb: MemoryReport }> {
    const [db, redis] = await Promise.allSettled([this.prisma.$queryRaw`SELECT 1`, this.redis.ping()]);
    if (db.status === 'rejected' || redis.status === 'rejected') {
      throw new ServiceUnavailableException({
        error: 'not_ready',
        message: `db: ${db.status === 'fulfilled' ? 'ok' : 'down'}, redis: ${redis.status === 'fulfilled' ? 'ok' : 'down'}`,
      });
    }
    return { status: 'ok', db: 'ok', redis: 'ok', memoryMb: memoryReport() };
  }
}

interface MemoryReport {
  /** This Node process. */
  process: number;
  /** The whole container (all processes) and its limit, from cgroup v2; null outside a container. */
  container: number | null;
  containerPeak: number | null;
  limit: number | null;
}

const MB = 1024 * 1024;
function cgroupMb(file: string): number | null {
  try {
    const v = Number(readFileSync(`/sys/fs/cgroup/${file}`, 'utf8').trim());
    return Number.isFinite(v) ? Math.round(v / MB) : null; // "max" (no limit) → null
  } catch {
    return null;
  }
}

/** Memory in MB, so a small host (Render free: 512 MB) can be watched without paid log access. */
function memoryReport(): MemoryReport {
  return {
    process: Math.round(process.memoryUsage().rss / MB),
    container: cgroupMb('memory.current'),
    containerPeak: cgroupMb('memory.peak'),
    limit: cgroupMb('memory.max'),
  };
}

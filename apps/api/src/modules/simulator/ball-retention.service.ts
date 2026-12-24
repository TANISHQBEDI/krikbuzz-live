import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

const EVERY_MS = 10 * 60_000;

/**
 * Worker only: deletes the balls of old demo loops (BALL_RETENTION_LOOPS; 0 = off). The demo plays ~35K balls a day,
 * which would fill a 500 MB-1 GB free database within weeks. Predictions, over results, summaries and chat are kept:
 * the leaderboard and fans' histories do not depend on old balls, and live replay only needs the current loop.
 */
@Injectable()
export class BallRetentionService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(BallRetentionService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.sim.ballRetentionLoops <= 0) return;
    this.timer = setInterval(() => void this.prune().catch((e: Error) => this.log.warn(e.message)), EVERY_MS);
    this.timer.unref();
    void this.prune().catch((e: Error) => this.log.warn(e.message));
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** Deletes balls of loops before (current loop - BALL_RETENTION_LOOPS) for every match. Returns rows deleted. */
  async prune(): Promise<number> {
    const keep = this.config.sim.ballRetentionLoops;
    let deleted = 0;
    for (const m of await this.prisma.match.findMany({ select: { id: true, cycle: true } })) {
      const { count } = await this.prisma.ball.deleteMany({
        where: { matchId: m.id, cycle: { lt: m.cycle - keep } },
      });
      deleted += count;
    }
    if (deleted > 0) this.log.log(`Deleted ${deleted} balls from loops older than the last ${keep}`);
    return deleted;
  }
}

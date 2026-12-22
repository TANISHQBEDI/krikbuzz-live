import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { BUCKETS } from '@krikbuzz/shared';
import { bucketFor, pointsFor } from '../../domain/buckets.js';
import type { Ball } from '../../generated/prisma/client.js';
import { EventPublisher } from '../../infra/events/event-publisher.js';
import { isUniqueViolation } from '../../infra/prisma/prisma-errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { BALL_APPENDED } from '../simulator/simulator.events.js';
import { toDbBucket } from './bucket-codec.js';
import { LeaderboardService } from './leaderboard.service.js';

export interface OverKey {
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
}

export interface OverScore extends OverKey {
  runs: number;
  bucket: (typeof BUCKETS)[number];
  scoredPredictions: number;
}

/**
 * Scores an over once it ends (Worker only). Observer of `ball.appended` (PATTERNS B8).
 * Idempotent: `over_results` has a primary key on the over, so a second attempt changes nothing (PATTERNS A8).
 */
@Injectable()
export class OverScorer implements OnApplicationBootstrap {
  private readonly log = new Logger(OverScorer.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly publisher: EventPublisher,
    private readonly leaderboard: LeaderboardService,
  ) {}

  /** A crash between storing the last ball of an over and scoring it would leave it unscored: catch up on boot. */
  async onApplicationBootstrap(): Promise<void> {
    const missed = await this.prisma.$queryRaw<OverKey[]>`
      SELECT DISTINCT b.match_id AS "matchId", b.cycle, b.innings, b.over
      FROM balls b
      LEFT JOIN over_results r
        ON r.match_id = b.match_id AND r.cycle = b.cycle AND r.innings = b.innings AND r.over = b.over
      WHERE (b.over_completed OR b.innings_completed) AND r.match_id IS NULL`;
    for (const key of missed) await this.scoreAndAnnounce(key);
    if (missed.length) this.log.warn(`Scored ${missed.length} over(s) missed while the Worker was down`);
  }

  @OnEvent(BALL_APPENDED, { async: true, promisify: true })
  async onBall(ball: Ball): Promise<void> {
    if (!ball.overCompleted && !ball.inningsCompleted) return;
    try {
      await this.scoreAndAnnounce(ball);
    } catch (err) {
      this.log.error(`Scoring over ${ball.innings}:${ball.over} failed: ${(err as Error).message}`);
    }
  }

  /** Scores the over in one transaction, then publishes over_result + leaderboard. */
  async scoreAndAnnounce(key: OverKey): Promise<OverScore | null> {
    const score = await this.score(key);
    if (!score) return null;
    await this.publisher.publish(key.matchId, {
      type: 'over_result',
      innings: key.innings,
      over: key.over,
      runs: score.runs,
      bucket: score.bucket,
    });
    await this.publisher.publish(key.matchId, {
      type: 'leaderboard',
      top: await this.leaderboard.top(key.matchId, 10),
    });
    return score;
  }

  /** Returns null if the over was already scored. Overs that end early (all out / target reached) count as they are. */
  async score({ matchId, cycle, innings, over }: OverKey): Promise<OverScore | null> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const where = { matchId, cycle, innings, over };
        const sums = await tx.ball.aggregate({ where, _sum: { runsBat: true, extras: true } });
        const runs = (sums._sum.runsBat ?? 0) + (sums._sum.extras ?? 0);
        const actual = bucketFor(runs);

        await tx.overResult.create({ data: { ...where, runs, bucket: toDbBucket(actual) } }); // run-once guard

        let scoredPredictions = 0;
        for (const predicted of BUCKETS) {
          const { count } = await tx.prediction.updateMany({
            where: { ...where, bucket: toDbBucket(predicted) },
            data: { points: pointsFor(predicted, actual) },
          });
          scoredPredictions += count;
        }
        return { ...where, runs, bucket: actual, scoredPredictions };
      });
    } catch (e) {
      if (isUniqueViolation(e)) return null; // already scored
      throw e;
    }
  }
}

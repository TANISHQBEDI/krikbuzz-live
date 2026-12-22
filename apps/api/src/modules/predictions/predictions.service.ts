import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isUniqueViolation } from '../../infra/prisma/prisma-errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { Prediction } from '../../generated/prisma/client.js';
import { fromDbBucket, toDbBucket } from './bucket-codec.js';
import { LeaderboardService } from './leaderboard.service.js';
import type { CreatePredictionDto } from './predictions.schemas.js';
import type { MyPredictionsResponse, PredictionView } from './predictions.types.js';

interface MatchLockRow {
  cycle: number;
  innings: number;
  overs_per_innings: number;
}

const OVER_LOCKED = (innings: number, over: number) => ({
  error: 'over_locked',
  message: `Predictions for innings ${innings}, over ${over} are closed: that over has already started.`,
});

@Injectable()
export class PredictionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leaderboard: LeaderboardService,
  ) {}

  /**
   * One prediction per fan per over, accepted only while the over hasn't started (LLD §8.2).
   *
   * `SELECT ... FOR SHARE` on the match row conflicts with the Worker's `UPDATE matches SET last_seq = ...` that
   * stores every ball, so "prediction accepted" and "first ball of the over stored" can never interleave: whichever
   * commits first wins. The unique index then guarantees one prediction per fan per over (PATTERNS A8).
   */
  async place(userId: string, matchId: string, dto: CreatePredictionDto): Promise<PredictionView> {
    const created = await this.prisma.$transaction(async (tx) => {
      const [match] = await tx.$queryRaw<MatchLockRow[]>`
        SELECT cycle, innings, overs_per_innings FROM matches WHERE id = ${matchId} FOR SHARE`;
      if (!match)
        throw new NotFoundException({ error: 'match_not_found', message: `No match with id "${matchId}".` });
      if (dto.over >= match.overs_per_innings) {
        throw new BadRequestException({
          error: 'validation_failed',
          message: `over must be between 0 and ${match.overs_per_innings - 1}.`,
        });
      }

      // Between the last ball of a loop and the first ball of the next, predictions belong to the next loop.
      const last = await tx.ball.findFirst({
        where: { matchId },
        orderBy: { seq: 'desc' },
        select: { matchCompleted: true },
      });
      const nextLoop = last?.matchCompleted ?? false;
      const cycle = nextLoop ? match.cycle + 1 : match.cycle;
      const currentInnings = nextLoop ? 1 : match.innings;

      const started =
        dto.innings < currentInnings ||
        (await tx.ball.findFirst({
          where: { matchId, cycle, innings: dto.innings, over: dto.over },
          select: { id: true },
        })) !== null;
      if (started) throw new ConflictException(OVER_LOCKED(dto.innings, dto.over));

      try {
        return await tx.prediction.create({
          data: {
            userId,
            matchId,
            cycle,
            innings: dto.innings,
            over: dto.over,
            bucket: toDbBucket(dto.bucket),
          },
        });
      } catch (e) {
        if (isUniqueViolation(e)) {
          throw new ConflictException({
            error: 'already_predicted',
            message: `You already predicted innings ${dto.innings}, over ${dto.over}.`,
          });
        }
        throw e;
      }
    });
    return toView(created);
  }

  async mine(userId: string, matchId: string): Promise<MyPredictionsResponse> {
    await this.requireMatch(matchId);
    const [rows, standing] = await Promise.all([
      this.prisma.prediction.findMany({ where: { userId, matchId }, orderBy: { id: 'desc' }, take: 100 }),
      this.leaderboard.standing(matchId, userId),
    ]);
    return { predictions: rows.map(toView), ...standing };
  }

  async requireMatch(matchId: string): Promise<void> {
    const found = await this.prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!found)
      throw new NotFoundException({ error: 'match_not_found', message: `No match with id "${matchId}".` });
  }
}

function toView(p: Prediction): PredictionView {
  return {
    id: p.id,
    matchId: p.matchId,
    cycle: p.cycle,
    innings: p.innings,
    over: p.over,
    bucket: fromDbBucket(p.bucket),
    points: p.points,
    createdAt: p.createdAt.toISOString(),
  };
}

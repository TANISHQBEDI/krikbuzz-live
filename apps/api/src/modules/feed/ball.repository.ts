import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { Ball } from '../../generated/prisma/client.js';

/** Repository (PATTERNS B9): every query on `balls` lives here. */
@Injectable()
export class BallRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Every ball with seq > `since`, oldest first (uses the unique (match_id, seq) index). */
  after(matchId: string, since: number, limit?: number): Promise<Ball[]> {
    return this.prisma.ball.findMany({
      where: { matchId, seq: { gt: since } },
      orderBy: { seq: 'asc' },
      ...(limit ? { take: limit } : {}),
    });
  }

  last(matchId: string): Promise<Ball | null> {
    return this.prisma.ball.findFirst({ where: { matchId }, orderBy: { seq: 'desc' } });
  }

  countInCycle(matchId: string, cycle: number): Promise<number> {
    return this.prisma.ball.count({ where: { matchId, cycle } });
  }
}

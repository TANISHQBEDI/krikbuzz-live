import { Injectable, NotFoundException } from '@nestjs/common';
import type { BallMessage, MatchDetail, MatchSummary, ScoreSnapshot } from '@krikbuzz/shared';
import { nextPredictableOver } from '../../domain/over.js';
import type { Ball, Match } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { toBallMessage } from './ball.mapper.js';
import { BallRepository } from './ball.repository.js';

@Injectable()
export class FeedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly balls: BallRepository,
  ) {}

  async listMatches(): Promise<MatchSummary[]> {
    const matches = await this.prisma.match.findMany({ orderBy: { createdAt: 'asc' } });
    return Promise.all(matches.map(async (m) => toSummary(m, await this.balls.last(m.id))));
  }

  async getMatch(matchId: string): Promise<MatchDetail> {
    const match = await this.requireMatch(matchId);
    const last = await this.balls.last(matchId);
    return {
      ...toSummary(match, last),
      oversPerInnings: match.oversPerInnings,
      cycle: match.cycle,
      battingTeam: last?.battingTeam ?? null,
      lastBall: last ? toBallMessage(last) : null,
      nextOver: nextPredictableOver(last, match.oversPerInnings),
    };
  }

  /** Every ball after `since`, in seq order (contract: GET /api/matches/:id/balls?since=). */
  async ballsAfter(matchId: string, since: number, limit?: number): Promise<BallMessage[]> {
    await this.requireMatch(matchId);
    const rows = await this.balls.after(matchId, since, limit);
    return rows.map(toBallMessage);
  }

  async requireMatch(matchId: string): Promise<Match> {
    const match = await this.prisma.match.findUnique({ where: { id: matchId } });
    if (!match)
      throw new NotFoundException({ error: 'match_not_found', message: `No match with id "${matchId}".` });
    return match;
  }
}

function toSummary(m: Match, last: Ball | null): MatchSummary {
  return {
    id: m.id,
    name: m.name,
    teamA: m.teamA,
    teamB: m.teamB,
    status: m.status,
    innings: m.innings,
    lastSeq: m.lastSeq,
    score: last ? (last.scoreAfter as unknown as ScoreSnapshot) : null,
  };
}

import { Injectable } from '@nestjs/common';
import type { LeaderboardEntry } from '@krikbuzz/shared';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

interface Row {
  user_id: string;
  name: string;
  points: number;
  rank: number;
}

/** Points per fan per match (all loops of the demo), ranked; ties share a rank. */
@Injectable()
export class LeaderboardService {
  constructor(private readonly prisma: PrismaService) {}

  async top(matchId: string, limit = 20): Promise<LeaderboardEntry[]> {
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT user_id, name, points, rank FROM (
        SELECT p.user_id, u.name,
               SUM(p.points)::int AS points,
               RANK() OVER (ORDER BY SUM(p.points) DESC)::int AS rank,
               MIN(p.created_at) AS first_at
        FROM predictions p JOIN users u ON u.id = p.user_id
        WHERE p.match_id = ${matchId} AND p.points IS NOT NULL
        GROUP BY p.user_id, u.name
      ) ranked
      ORDER BY rank, first_at
      LIMIT ${limit}`;
    return rows.map((r) => ({ userId: r.user_id, name: r.name, points: r.points, rank: r.rank }));
  }

  /** The caller's total and rank (null rank until one of their predictions has been scored). */
  async standing(matchId: string, userId: string): Promise<{ totalPoints: number; rank: number | null }> {
    const rows = await this.prisma.$queryRaw<{ points: number; rank: number }[]>`
      SELECT points, rank FROM (
        SELECT p.user_id,
               SUM(p.points)::int AS points,
               RANK() OVER (ORDER BY SUM(p.points) DESC)::int AS rank
        FROM predictions p
        WHERE p.match_id = ${matchId} AND p.points IS NOT NULL
        GROUP BY p.user_id
      ) ranked
      WHERE user_id = ${userId}::uuid`;
    const me = rows[0];
    return me ? { totalPoints: me.points, rank: me.rank } : { totalPoints: 0, rank: null };
  }
}

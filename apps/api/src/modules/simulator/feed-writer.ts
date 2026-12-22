import { Injectable } from '@nestjs/common';
import type { BallDraft } from '../../domain/simulator/types.js';
import type { Ball, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

/**
 * Appends a ball to the match's log (PATTERNS A2 Single Writer).
 * `seq` comes from an atomic `UPDATE matches SET last_seq = last_seq + 1 ... RETURNING` in the same transaction as
 * the insert: gap-free, ordered, and safe even if two writers ever raced (the row lock serializes them).
 */
@Injectable()
export class FeedWriter {
  constructor(private readonly prisma: PrismaService) {}

  append(matchId: string, d: BallDraft): Promise<Ball> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ last_seq: number }[]>`
        UPDATE matches SET last_seq = last_seq + 1, cycle = ${d.cycle}, innings = ${d.innings}
        WHERE id = ${matchId}
        RETURNING last_seq`;
      const seq = rows[0]?.last_seq;
      if (seq === undefined) throw new Error(`match "${matchId}" does not exist`);

      return tx.ball.create({
        data: {
          matchId,
          seq,
          cycle: d.cycle,
          innings: d.innings,
          over: d.over,
          ballInOver: d.ballInOver,
          battingTeam: d.battingTeam,
          batter: d.batter,
          nonStriker: d.nonStriker,
          bowler: d.bowler,
          runsBat: d.runsBat,
          extras: d.extras,
          extraType: d.extraType,
          wicketKind: d.wicketKind,
          playerOut: d.playerOut,
          scoreAfter: { ...d.scoreAfter } as Prisma.InputJsonObject,
          overCompleted: d.overCompleted,
          inningsCompleted: d.inningsCompleted,
          matchCompleted: d.matchCompleted,
        },
      });
    });
  }
}

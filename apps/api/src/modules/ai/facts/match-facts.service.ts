import { Injectable, NotFoundException } from '@nestjs/common';
import { type FactSheet, FactSheetBuilder } from '../../../domain/facts/fact-sheet.js';
import type { Ball } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';

/** Loads the current loop of a match and builds its fact sheet. Ask caches the result per last seq. */
@Injectable()
export class MatchFactsService {
  // Per match: the current loop's balls held in memory, so each new ball costs one small query, not a reload of the
  // whole loop (keeps database egress flat on free tiers when fans leave a tab open for days).
  private readonly cache = new Map<
    string,
    { cycle: number; lastSeq: number; balls: Ball[]; sheet: FactSheet }
  >();

  constructor(private readonly prisma: PrismaService) {}

  /** Full sheet for "Ask the match" and the scorecard, rebuilt only when a ball has been added. */
  async current(matchId: string): Promise<FactSheet> {
    const match = await this.prisma.match.findUnique({ where: { id: matchId } });
    if (!match)
      throw new NotFoundException({ error: 'match_not_found', message: `No match with id "${matchId}".` });
    const cached = this.cache.get(matchId);
    if (cached && cached.cycle === match.cycle && cached.lastSeq === match.lastSeq) return cached.sheet;

    const sameLoop = cached?.cycle === match.cycle;
    const fresh = await this.prisma.ball.findMany({
      where: { matchId, cycle: match.cycle, ...(sameLoop ? { seq: { gt: cached.lastSeq } } : {}) },
      orderBy: { seq: 'asc' },
    });
    const balls = sameLoop ? [...cached.balls, ...fresh] : fresh;
    const sheet = new FactSheetBuilder(match, balls).all().build();
    // The last ball actually loaded, not match.lastSeq: a ball stored between the two queries must not load twice.
    const lastSeq = balls.at(-1)?.seq ?? match.lastSeq;
    this.cache.set(matchId, { cycle: match.cycle, lastSeq, balls, sheet });
    return sheet;
  }

  /** One innings, for its summary. */
  async innings(matchId: string, cycle: number, innings: number): Promise<FactSheet> {
    const match = await this.prisma.match.findUniqueOrThrow({ where: { id: matchId } });
    const balls = await this.prisma.ball.findMany({
      where: { matchId, cycle, innings: { lte: innings } }, // innings 1 is needed for the chase figures
      orderBy: { seq: 'asc' },
    });
    return new FactSheetBuilder(match, balls).all().onlyInnings(innings).build();
  }
}

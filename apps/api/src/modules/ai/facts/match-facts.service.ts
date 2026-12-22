import { Injectable, NotFoundException } from '@nestjs/common';
import { type FactSheet, FactSheetBuilder } from '../../../domain/facts/fact-sheet.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';

/** Loads the current loop of a match and builds its fact sheet. Ask caches the result per last seq. */
@Injectable()
export class MatchFactsService {
  private readonly cache = new Map<string, { lastSeq: number; sheet: FactSheet }>();

  constructor(private readonly prisma: PrismaService) {}

  /** Full sheet for "Ask the match", cached until the next ball. */
  async current(matchId: string): Promise<FactSheet> {
    const match = await this.prisma.match.findUnique({ where: { id: matchId } });
    if (!match)
      throw new NotFoundException({ error: 'match_not_found', message: `No match with id "${matchId}".` });
    const cached = this.cache.get(matchId);
    if (cached && cached.lastSeq === match.lastSeq) return cached.sheet;

    const balls = await this.prisma.ball.findMany({
      where: { matchId, cycle: match.cycle },
      orderBy: { seq: 'asc' },
    });
    const sheet = new FactSheetBuilder(match, balls).all().build();
    this.cache.set(matchId, { lastSeq: match.lastSeq, sheet });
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

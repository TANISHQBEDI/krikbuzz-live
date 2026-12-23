import { Body, Controller, Get, HttpCode, Ip, NotFoundException, Param, Post } from '@nestjs/common';
import type { AskResponse, FactSheet, SummariesResponse } from '@krikbuzz/shared';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { CurrentUser, OptionalAuth } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { type AskDto, AskSchema } from './ask/ask.schemas.js';
import { AskService } from './ask/ask.service.js';
import { MatchFactsService } from './facts/match-facts.service.js';

@Controller('matches/:id')
export class AiController {
  constructor(
    private readonly askService: AskService,
    private readonly facts: MatchFactsService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Full scorecard of the current loop: score, batting and bowling cards, extras, fall of wickets, over-by-over,
   * leaders, chase and result. Public. It is the same fact sheet Ask answers from (cached per instance until the next
   * ball), so the scorecard and the AI can never disagree.
   */
  @Get('scorecard')
  scorecard(@Param('id') matchId: string): Promise<FactSheet> {
    return this.facts.current(matchId);
  }

  /**
   * 200 { answer, refused, asOf, source } (refusals are 200 too) — 400, 401 (bad token), 404, 429 + Retry-After,
   * 503 ai_unavailable. Open to anonymous fans (the spec's contract shows no token); LLM questions are rate-limited
   * per user, or per IP when anonymous.
   */
  @Post('ask')
  @HttpCode(200)
  @OptionalAuth()
  ask(
    @Param('id') matchId: string,
    @CurrentUser() user: AuthUser | undefined,
    @Ip() ip: string,
    @Body({ schema: AskSchema }) dto: AskDto,
  ): Promise<AskResponse> {
    return this.askService.ask({ userId: user?.id, ip }, matchId, dto.question);
  }

  /** AI innings summaries (G2) of the match's current loop. */
  @Get('summaries')
  async summaries(@Param('id') matchId: string): Promise<SummariesResponse> {
    const match = await this.prisma.match.findUnique({ where: { id: matchId }, select: { cycle: true } });
    if (!match)
      throw new NotFoundException({ error: 'match_not_found', message: `No match with id "${matchId}".` });
    const rows = await this.prisma.inningsSummary.findMany({
      where: { matchId, cycle: match.cycle },
      orderBy: { innings: 'asc' },
    });
    return {
      summaries: rows.map((r) => ({
        innings: r.innings,
        summary: r.summary,
        highlights: r.highlights as string[],
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }
}

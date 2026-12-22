import { Controller, Get, Param, Query } from '@nestjs/common';
import type { BallsResponse, MatchDetail, MatchesResponse } from '@krikbuzz/shared';
import { z } from 'zod';
import { FeedService } from './feed.service.js';

const BallsQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(5000).optional(),
});
type BallsQuery = z.infer<typeof BallsQuerySchema>;

@Controller('matches')
export class MatchesController {
  constructor(private readonly feed: FeedService) {}

  @Get()
  async list(): Promise<MatchesResponse> {
    return { matches: await this.feed.listMatches() };
  }

  @Get(':id')
  get(@Param('id') id: string): Promise<MatchDetail> {
    return this.feed.getMatch(id);
  }

  /** Every ball with seq > since, ascending. `since` defaults to 0 (whole history). */
  @Get(':id/balls')
  async balls(
    @Param('id') id: string,
    @Query({ schema: BallsQuerySchema }) q: BallsQuery,
  ): Promise<BallsResponse> {
    return { balls: await this.feed.ballsAfter(id, q.since, q.limit) };
  }
}

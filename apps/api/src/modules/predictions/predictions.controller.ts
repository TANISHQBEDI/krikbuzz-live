import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import type { LeaderboardResponse } from '@krikbuzz/shared';
import { Auth, CurrentUser } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { LeaderboardService } from './leaderboard.service.js';
import { type CreatePredictionDto, CreatePredictionSchema } from './predictions.schemas.js';
import { PredictionsService } from './predictions.service.js';
import type { MyPredictionsResponse, PredictionView } from './predictions.types.js';

@Controller('matches/:id')
export class PredictionsController {
  constructor(
    private readonly predictions: PredictionsService,
    private readonly leaderboard: LeaderboardService,
  ) {}

  /** 201 prediction — 400 invalid, 401 no token, 404 match, 409 already_predicted / over_locked. */
  @Post('predictions')
  @Auth()
  place(
    @Param('id') matchId: string,
    @CurrentUser() user: AuthUser,
    @Body({ schema: CreatePredictionSchema }) dto: CreatePredictionDto,
  ): Promise<PredictionView> {
    return this.predictions.place(user.id, matchId, dto);
  }

  /** The caller's predictions (newest first), total points and rank. */
  @Get('predictions/me')
  @Auth()
  mine(@Param('id') matchId: string, @CurrentUser() user: AuthUser): Promise<MyPredictionsResponse> {
    return this.predictions.mine(user.id, matchId);
  }

  @Get('leaderboard')
  async top(@Param('id') matchId: string): Promise<LeaderboardResponse> {
    await this.predictions.requireMatch(matchId);
    return { leaderboard: await this.leaderboard.top(matchId) };
  }
}

import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { LeaderboardService } from './leaderboard.service.js';
import { PredictionsController } from './predictions.controller.js';
import { PredictionsService } from './predictions.service.js';

/** API side: place predictions, my predictions, leaderboard. */
@Module({
  imports: [AuthModule],
  controllers: [PredictionsController],
  providers: [PredictionsService, LeaderboardService],
})
export class PredictionsModule {}

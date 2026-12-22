import { Module } from '@nestjs/common';
import { LeaderboardService } from './leaderboard.service.js';
import { OverScorer } from './over-scorer.js';

/** Worker side: score overs as they end and announce over_result + leaderboard. */
@Module({
  providers: [OverScorer, LeaderboardService],
  exports: [OverScorer],
})
export class ScoringModule {}

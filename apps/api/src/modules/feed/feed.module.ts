import { Module } from '@nestjs/common';
import { BallRepository } from './ball.repository.js';
import { FeedService } from './feed.service.js';
import { MatchesController } from './matches.controller.js';

@Module({
  controllers: [MatchesController],
  providers: [FeedService, BallRepository],
  exports: [FeedService, BallRepository],
})
export class FeedModule {}

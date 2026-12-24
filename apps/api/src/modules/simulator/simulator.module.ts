import { Module } from '@nestjs/common';
import { BallRepository } from '../feed/ball.repository.js';
import { BallRetentionService } from './ball-retention.service.js';
import { FeedWriter } from './feed-writer.js';
import { SimulatorService } from './simulator.service.js';

/** Worker side of the simulator: the tick loop and the single writer of balls. */
@Module({
  providers: [SimulatorService, FeedWriter, BallRepository, BallRetentionService],
  exports: [SimulatorService, FeedWriter],
})
export class SimulatorModule {}

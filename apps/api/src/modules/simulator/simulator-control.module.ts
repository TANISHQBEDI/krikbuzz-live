import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { FeedModule } from '../feed/feed.module.js';
import { SimulateController } from './simulate.controller.js';

/** API side of the simulator: the admin endpoint only. */
@Module({
  imports: [AuthModule, FeedModule],
  controllers: [SimulateController],
})
export class SimulatorControlModule {}

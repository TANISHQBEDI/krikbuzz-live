import { Module } from '@nestjs/common';
import { InfraModule } from './infra/infra.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { FeedModule } from './modules/feed/feed.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { SimulatorControlModule } from './modules/simulator/simulator-control.module.js';

/**
 * Root module of the API process (HTTP + WebSocket hub, runs x2).
 * Feature modules are added here as they are built: Predictions, Chat, AI.
 */
@Module({
  imports: [InfraModule, HealthModule, AuthModule, FeedModule, RealtimeModule, SimulatorControlModule],
})
export class ApiModule {}

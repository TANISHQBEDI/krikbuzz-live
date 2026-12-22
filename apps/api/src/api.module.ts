import { Module } from '@nestjs/common';
import { InfraModule } from './infra/infra.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './modules/health/health.module.js';

/**
 * Root module of the API process (HTTP + WebSocket hub, runs x2).
 * Feature modules are added here as they are built: Auth, Feed, Realtime, Predictions, Chat, AI.
 */
@Module({
  imports: [InfraModule, HealthModule, AuthModule],
})
export class ApiModule {}

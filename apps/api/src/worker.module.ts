import { Module } from '@nestjs/common';
import { InfraModule } from './infra/infra.module.js';

/**
 * Root module of the Worker process (runs x1): everything that must happen exactly once.
 * Simulator, commentary/summary processors and the over scorer are added here as they are built.
 */
@Module({
  imports: [InfraModule],
})
export class WorkerModule {}

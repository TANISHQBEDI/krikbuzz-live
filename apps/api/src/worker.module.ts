import { Module } from '@nestjs/common';
import { InfraModule } from './infra/infra.module.js';
import { SimulatorModule } from './modules/simulator/simulator.module.js';

/**
 * Root module of the Worker process (runs x1): everything that must happen exactly once.
 * Commentary/summary processors and the over scorer are added here as they are built.
 */
@Module({
  imports: [InfraModule, SimulatorModule],
})
export class WorkerModule {}

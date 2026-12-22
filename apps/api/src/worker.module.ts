import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { InfraModule } from './infra/infra.module.js';
import { AiWorkerModule } from './modules/ai/ai-worker.module.js';
import { ScoringModule } from './modules/predictions/scoring.module.js';
import { SimulatorModule } from './modules/simulator/simulator.module.js';

/**
 * Root module of the Worker process (runs x1): everything that must happen exactly once.
 * The simulator emits `ball.appended`; observers (over scorer, commentary, innings summaries) react to it.
 */
@Module({
  imports: [EventEmitterModule.forRoot(), InfraModule, SimulatorModule, ScoringModule, AiWorkerModule],
})
export class WorkerModule {}

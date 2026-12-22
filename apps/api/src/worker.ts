import './config/load-env.js';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module.js';

/** Worker process: simulator + background jobs, no HTTP server. Run exactly 1 instance. */
const app = await NestFactory.createApplicationContext(WorkerModule);
app.enableShutdownHooks();
Logger.log('Worker started', 'Bootstrap');

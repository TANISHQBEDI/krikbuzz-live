import './config/load-env.js';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ApiModule } from './api.module.js';
import { configureApp } from './app.setup.js';
import { AppConfig } from './config/app-config.js';

/** API process: REST under /api and (soon) the WebSocket hub at /ws. Run 2+ instances behind the load balancer. */
const app = await NestFactory.create(ApiModule);
configureApp(app);
const { port } = app.get(AppConfig);
await app.listen(port);
Logger.log(`API listening on http://localhost:${port}/api`, 'Bootstrap');

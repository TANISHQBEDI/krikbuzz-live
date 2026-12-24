import './config/load-env.js';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { ApiModule } from './api.module.js';
import { configureApp } from './app.setup.js';
import { AppConfig } from './config/app-config.js';

/** API process: REST under /api and the WebSocket hub at /ws. Run 2+ instances behind the load balancer. */
// The adapter is passed explicitly: Nest's implicit driver lookup depends on how npm hoists packages in a workspace.
const app = await NestFactory.create(ApiModule, new ExpressAdapter());
configureApp(app);
const { port } = app.get(AppConfig);
await app.listen(port);
Logger.log(
  `API listening on http://localhost:${port}/api (WebSocket: ws://localhost:${port}/ws)`,
  'Bootstrap',
);

// Small single-host deploys (Render free tier, 512 MB): run the Worker inside this API process instead of its own,
// saving one Node runtime (~60 MB). It is still a separate Nest context, so the code paths are the same as x1 Worker.
// Set on exactly one API instance.
if (process.env.EMBED_WORKER === 'true') await import('./worker.js');

import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { bootstrapEnv } from './bootstrap-env';
import { initErrorReporting } from './observability/error-reporter';
import { installGracefulShutdown } from './observability/shutdown';

import type { Server } from 'node:http';

async function bootstrap() {
  const env = bootstrapEnv('api');
  const errorTracking = initErrorReporting(env, 'api');

  const app = await NestFactory.create(AppModule.register({ runWorker: env.RUN_WORKER_IN_API }), {
    bodyParser: false,
    bufferLogs: true,
  });
  configureApp(app, env);

  await app.listen(env.API_PORT);
  const logger = app.get(Logger);
  installGracefulShutdown(app, {
    graceMs: env.SHUTDOWN_GRACE_MS,
    logger,
    server: app.getHttpServer() as Server,
  });
  logger.log(
    `API listening on :${env.API_PORT} (queue worker in-process: ${env.RUN_WORKER_IN_API}; error tracking: ${errorTracking ? 'on' : 'off'})`,
  );
}

void bootstrap();

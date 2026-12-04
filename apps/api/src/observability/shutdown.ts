import { Global, Injectable, Module } from '@nestjs/common';

import { closeErrorReporting } from './error-reporter';

import type { INestApplicationContext } from '@nestjs/common';
import type { Server } from 'node:http';

/** Process-wide drain flag: readiness answers 503 once shutdown has begun (P14). */
@Injectable()
export class ShutdownState {
  private drainingSince: number | null = null;

  get draining(): boolean {
    return this.drainingSince !== null;
  }

  beginDrain(now = Date.now()): void {
    this.drainingSince ??= now;
  }
}

@Global()
@Module({ providers: [ShutdownState], exports: [ShutdownState] })
export class ShutdownModule {}

interface ShutdownLogger {
  log(message: string): void;
  error(message: string): void;
}

/**
 * Graceful shutdown on SIGTERM / SIGINT (replaces `enableShutdownHooks`):
 *  1. readiness turns 503 so the load balancer stops sending traffic;
 *  2. after `drainDelayMs`, open long-lived connections (SSE) are closed — clients resume with
 *     `Last-Event-ID` on another instance — and `app.close()` stops the HTTP server, closes BullMQ
 *     workers (active jobs finish; unfinished ones are retried) and runs destroy hooks;
 *  3. pending error reports are flushed;
 *  4. if all of this takes longer than `graceMs`, the process exits with code 1 anyway.
 */
export function installGracefulShutdown(
  app: INestApplicationContext,
  options: { graceMs: number; logger: ShutdownLogger; server?: Server; drainDelayMs?: number },
): void {
  let started = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (started) return;
    started = true;
    const { graceMs, logger, server } = options;
    app.get(ShutdownState).beginDrain();
    logger.log(`${signal} received: draining (grace ${graceMs} ms)`);
    const force = setTimeout(() => {
      logger.error(`Shutdown exceeded ${graceMs} ms; exiting`);
      process.exit(1);
    }, graceMs);
    force.unref();
    const drainDelayMs = Math.min(options.drainDelayMs ?? 5_000, Math.floor(graceMs / 3));
    void new Promise((resolve) => setTimeout(resolve, drainDelayMs))
      .then(() => {
        server?.closeAllConnections();
        return app.close();
      })
      .then(() => closeErrorReporting())
      .then(() => {
        clearTimeout(force);
        logger.log('Shutdown complete');
        process.exit(0);
      })
      .catch((error: unknown) => {
        logger.error(`Shutdown failed: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

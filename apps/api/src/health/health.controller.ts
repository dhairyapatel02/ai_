import { Controller, Get } from '@nestjs/common';
import { z } from 'zod';

import { Public } from '../auth/auth.decorators';
import { AppException } from '../common/app-exception';
import { ApiDoc } from '../common/zod-validation';
import { ShutdownState } from '../observability/shutdown';
import { APP_VERSION } from '../version';
import { HealthService } from './health.service';

const startedAt = Date.now();
const VERSION = APP_VERSION;

@Controller('health')
@Public()
export class HealthController {
  constructor(
    private readonly healthService: HealthService,
    private readonly shutdown: ShutdownState,
  ) {}

  /**
   * Readiness: 200 when Postgres and Redis respond, 503 otherwise (compose healthchecks) — and 503
   * as soon as a graceful shutdown starts, so load balancers stop routing here first (P14).
   */
  @Get()
  @ApiDoc({
    summary: 'Readiness (database + Redis)',
    tags: ['health'],
    response: z.object({
      status: z.literal('ok'),
      checks: z.object({ database: z.enum(['ok', 'fail']), redis: z.enum(['ok', 'fail']) }),
    }),
  })
  async check() {
    if (this.shutdown.draining) {
      throw new AppException('UPSTREAM_UNAVAILABLE', 'This instance is shutting down', {
        status: 'draining',
      });
    }
    const report = await this.healthService.check();
    if (report.status !== 'ok') {
      throw new AppException('UPSTREAM_UNAVAILABLE', 'A dependency is unavailable', report);
    }
    return report;
  }

  /** Liveness: no dependencies. */
  @Get('live')
  @ApiDoc({
    summary: 'Liveness (no dependencies)',
    tags: ['health'],
    response: z.object({ status: z.literal('ok'), version: z.string(), uptimeSeconds: z.number() }),
  })
  live() {
    return {
      status: 'ok' as const,
      version: VERSION,
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    };
  }
}

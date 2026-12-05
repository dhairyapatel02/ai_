import { timingSafeEqual } from 'node:crypto';

import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get, Headers, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { Gauge, Registry, collectDefaultMetrics } from 'prom-client';

import { AI_QUEUE } from '../ai/ai.constants';
import { Public } from '../auth/auth.decorators';
import { AppException } from '../common/app-exception';
import { RawResponse } from '../common/envelope.interceptor';
import { EMAIL_QUEUE } from '../email/email.constants';
import { MAINTENANCE_QUEUE } from '../maintenance/maintenance.constants';
import { PrismaService } from '../prisma/prisma.service';
import { METRICS_QUEUE, SYNC_QUEUE } from '../sync/sync.constants';
import { RateLimit } from '../throttle/rate-limit';

import type { Env } from '../config/env';
import type { Response } from 'express';

const STATES = ['waiting', 'active', 'delayed', 'failed', 'prioritized'] as const;

/**
 * Prometheus scrape endpoint (P14 monitoring): queue depth per state, sync outcomes over the
 * last 24 h (the ≥ 99 % sync success target) and Node process metrics. Aggregates only — no
 * user ids or names. Disabled (404) unless `METRICS_TOKEN` is set; then a Bearer match is
 * required (constant-time).
 */
@Controller('ops')
@Public()
export class OpsMetricsController {
  private readonly registry = new Registry();
  private readonly queueJobs = new Gauge({
    name: 'devimpact_queue_jobs',
    help: 'Jobs per queue and state',
    labelNames: ['queue', 'state'],
    registers: [this.registry],
  });
  private readonly syncRuns = new Gauge({
    name: 'devimpact_sync_runs_24h',
    help: 'Finished sync runs in the last 24 hours by status (targeted runs excluded)',
    labelNames: ['status'],
    registers: [this.registry],
  });
  private readonly integrations = new Gauge({
    name: 'devimpact_integrations',
    help: 'Integrations by status',
    labelNames: ['status'],
    registers: [this.registry],
  });
  private readonly queues: Queue[];

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
    @InjectQueue(SYNC_QUEUE) sync: Queue,
    @InjectQueue(METRICS_QUEUE) metrics: Queue,
    @InjectQueue(AI_QUEUE) ai: Queue,
    @InjectQueue(EMAIL_QUEUE) email: Queue,
    @InjectQueue(MAINTENANCE_QUEUE) maintenance: Queue,
  ) {
    this.queues = [sync, metrics, ai, email, maintenance];
    collectDefaultMetrics({ register: this.registry, prefix: 'devimpact_api_' });
  }

  @Get('metrics')
  @RawResponse()
  @RateLimit('public')
  async metrics(@Headers('authorization') authorization: string | undefined, @Res() res: Response) {
    const token = this.config.get('METRICS_TOKEN', { infer: true });
    if (!token) throw AppException.notFound('Route');
    const given = Buffer.from(authorization?.replace(/^Bearer /, '') ?? '');
    const expected = Buffer.from(token);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw AppException.unauthenticated('Invalid metrics token');
    }
    await this.collect();
    res.setHeader('Content-Type', this.registry.contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.send(await this.registry.metrics());
  }

  private async collect(): Promise<void> {
    for (const queue of this.queues) {
      const counts = await queue.getJobCounts(...STATES);
      for (const state of STATES)
        this.queueJobs.set({ queue: queue.name, state }, counts[state] ?? 0);
    }
    // user-scope: aggregate counts across all users, no identifiers leave this method.
    const since = new Date(Date.now() - 86_400_000);
    const runs = await this.prisma.syncRun.groupBy({
      by: ['status'],
      where: { finishedAt: { gte: since }, kind: { not: 'TARGETED' } },
      _count: { _all: true },
    });
    this.syncRuns.reset();
    for (const row of runs) this.syncRuns.set({ status: row.status }, row._count._all);
    // user-scope: aggregate counts across all users.
    const integrations = await this.prisma.integration.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    this.integrations.reset();
    for (const row of integrations) this.integrations.set({ status: row.status }, row._count._all);
  }
}

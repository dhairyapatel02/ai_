import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue } from 'bullmq';

import { runJobInTrace } from '../observability/queue-trace';
import {
  MAINTENANCE_JOBS,
  MAINTENANCE_QUEUE,
  RETENTION_CRON,
  RETENTION_SCHEDULER_ID,
} from './maintenance.constants';
import { RetentionService } from './retention.service';

import type { Env } from '../config/env';

/** `maintenance` queue consumer (concurrency 1): retention today, other housekeeping later. */
@Processor(MAINTENANCE_QUEUE, { concurrency: 1 })
export class MaintenanceProcessor extends WorkerHost {
  private readonly logger = new Logger(MaintenanceProcessor.name);

  constructor(private readonly retention: RetentionService) {
    super();
  }

  process(job: Job): Promise<unknown> {
    return runJobInTrace(job, async () => {
      if (job.name === MAINTENANCE_JOBS.retention) return this.retention.run();
      this.logger.warn({ name: job.name }, 'Unknown maintenance job ignored');
      return null;
    });
  }
}

/**
 * Registers the daily retention job scheduler on worker boot (idempotent upsert, like
 * `MetricsScheduler`), or removes it when `RETENTION_ENABLED=false`.
 */
@Injectable()
export class MaintenanceScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(MaintenanceScheduler.name);

  constructor(
    @InjectQueue(MAINTENANCE_QUEUE) private readonly queue: Queue,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.get('RETENTION_ENABLED', { infer: true })) {
      await this.queue.removeJobScheduler(RETENTION_SCHEDULER_ID);
      this.logger.warn('Retention disabled (RETENTION_ENABLED=false)');
      return;
    }
    await this.queue.upsertJobScheduler(
      RETENTION_SCHEDULER_ID,
      { pattern: RETENTION_CRON, tz: 'UTC' },
      {
        name: MAINTENANCE_JOBS.retention,
        data: {},
        opts: { removeOnComplete: 30, removeOnFail: 50 },
      },
    );
    this.logger.log(`Job scheduler "${RETENTION_SCHEDULER_ID}" registered (${RETENTION_CRON})`);
  }
}

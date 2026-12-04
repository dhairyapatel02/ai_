import { BullModule, InjectQueue } from '@nestjs/bullmq';
import { Global, Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AI_QUEUE } from '../ai/ai.constants';
import { EMAIL_QUEUE } from '../email/email.constants';
import { MAINTENANCE_QUEUE } from '../maintenance/maintenance.constants';
import { installQueueTracing } from '../observability/queue-trace';
import { METRICS_QUEUE, SYNC_QUEUE } from './sync.constants';

import type { Env } from '../config/env';
import type { Queue } from 'bullmq';

const prefixed = (name: string) =>
  BullModule.registerQueueAsync({
    name,
    inject: [ConfigService],
    useFactory: (config: ConfigService<Env, true>) => ({
      prefix: config.get('QUEUE_PREFIX', { infer: true }),
    }),
  });

/** Jobs enqueued inside a request or job carry its trace id to the worker (OPS-13, P14). */
@Injectable()
class QueueTracing implements OnModuleInit {
  constructor(
    @InjectQueue(SYNC_QUEUE) private readonly sync: Queue,
    @InjectQueue(METRICS_QUEUE) private readonly metrics: Queue,
    @InjectQueue(AI_QUEUE) private readonly ai: Queue,
    @InjectQueue(EMAIL_QUEUE) private readonly email: Queue,
    @InjectQueue(MAINTENANCE_QUEUE) private readonly maintenance: Queue,
  ) {}

  onModuleInit() {
    for (const queue of [this.sync, this.metrics, this.ai, this.email, this.maintenance]) {
      installQueueTracing(queue);
    }
  }
}

/**
 * The `sync`, `metrics`, `ai`, `email` and `maintenance` queues with the per-environment prefix
 * (OPS-17).
 */
@Global()
@Module({
  imports: [
    prefixed(SYNC_QUEUE),
    prefixed(METRICS_QUEUE),
    prefixed(AI_QUEUE),
    prefixed(EMAIL_QUEUE),
    prefixed(MAINTENANCE_QUEUE),
  ],
  providers: [QueueTracing],
  exports: [BullModule],
})
export class QueuesModule {}

import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

import { REDIS_CLIENT } from '../redis/redis.module';

import type { Env } from '../config/env';

/** Kept long enough to outlive any in-flight score computation; recreated at 0 when it expires. */
const VERSION_TTL_SECONDS = 7 * 86_400;

/**
 * Per-user metrics data version (PERF-06). `metrics.recompute` bumps it before invalidating cached
 * scores; a score computed while the version changed is not kept, so a GET racing a recompute can
 * never leave a row built from pre-recompute data. A row written before the bump is removed by the
 * recompute's own invalidation, which runs after the bump.
 */
@Injectable()
export class MetricsDataVersion {
  private readonly prefix: string;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    config: ConfigService<Env, true>,
  ) {
    this.prefix = config.get('QUEUE_PREFIX', { infer: true });
  }

  private key(userId: string): string {
    return `metrics-data-version:${this.prefix}:${userId}`;
  }

  async current(userId: string): Promise<string> {
    return (await this.redis.get(this.key(userId))) ?? '0';
  }

  async bump(userId: string): Promise<void> {
    await this.redis
      .multi()
      .incr(this.key(userId))
      .expire(this.key(userId), VERSION_TTL_SECONDS)
      .exec();
  }
}

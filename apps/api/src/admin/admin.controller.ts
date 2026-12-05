import { Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

import { type AuthUser, CurrentUser } from '../auth/auth.decorators';
import { AppException } from '../common/app-exception';
import { ApiDoc } from '../common/zod-validation';
import { REDIS_CLIENT } from '../redis/redis.module';
import { QUEUE_BOARD_PATH, isAdmin, issueAdminTicket } from './queue-board';

import type { Env } from '../config/env';
import type Redis from 'ioredis';

/** Operator endpoints (API_CONTRACT_V2 §19, P14). */
@Controller('admin')
export class AdminController {
  constructor(
    private readonly config: ConfigService<Env, true>,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Single-use ticket for the queue dashboard; 404 for everyone not in ADMIN_USER_IDS. */
  @Post('session')
  @HttpCode(200)
  @ApiDoc({
    summary: 'Queue dashboard sign-in ticket (ADMIN_USER_IDS only)',
    tags: ['admin'],
    rateLimit: 'default',
    response: z.object({ url: z.string() }),
  })
  async session(@CurrentUser() user: AuthUser) {
    const admins = this.config.get('ADMIN_USER_IDS', { infer: true });
    if (!isAdmin({ ADMIN_USER_IDS: admins }, user.id)) throw AppException.notFound('Route');
    const ticket = await issueAdminTicket(this.redis, user.id);
    return { url: `${QUEUE_BOARD_PATH}/enter?ticket=${ticket}` };
  }
}

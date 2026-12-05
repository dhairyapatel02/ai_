import { randomBytes } from 'node:crypto';

import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { getQueueToken } from '@nestjs/bullmq';

import { AI_QUEUE } from '../ai/ai.constants';
import { EMAIL_QUEUE } from '../email/email.constants';
import { MAINTENANCE_QUEUE } from '../maintenance/maintenance.constants';
import { REDIS_CLIENT } from '../redis/redis.module';
import { METRICS_QUEUE, SYNC_QUEUE } from '../sync/sync.constants';

import type { Env } from '../config/env';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { NextFunction, Request, Response } from 'express';
import type Redis from 'ioredis';

/**
 * Queue dashboard (Bull Board) at `/api/admin/queues`, for the user ids in `ADMIN_USER_IDS` only
 * (P14, D-031). Not mounted at all when the list is empty.
 *
 * The board is a browser page, so it cannot send the API's Bearer token. Sign-in is a two-step,
 * single-use hand-off:
 *  1. the web app calls `POST /api/admin/session` with the admin's JWT → a random ticket
 *     (Redis, 60 s, single use);
 *  2. the browser opens `/api/admin/queues/enter?ticket=…` → the ticket is exchanged for an
 *     opaque session id in an HttpOnly, SameSite=Lax cookie scoped to `/api/admin/queues`
 *     (Redis, 15 min); every board request re-checks the session and the admin list.
 * State-changing board requests (retry, clean, pause) must come from this origin (Origin check +
 * SameSite=Lax), so another site cannot drive them with the admin's cookie.
 */
export const QUEUE_BOARD_PATH = '/api/admin/queues';
export const ADMIN_COOKIE = 'di_admin';
const TICKET_TTL_MS = 60_000;
export const ADMIN_SESSION_TTL_MS = 15 * 60_000;
const ticketKey = (ticket: string) => `admin-ticket:${ticket}`;
const sessionKey = (id: string) => `admin-session:${id}`;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function isAdmin(env: Pick<Env, 'ADMIN_USER_IDS'>, userId: string): boolean {
  return env.ADMIN_USER_IDS.includes(userId);
}

/** Step 1 (called by `AdminController` after JWT auth and the admin check). */
export async function issueAdminTicket(redis: Redis, userId: string): Promise<string> {
  const ticket = randomBytes(32).toString('base64url');
  await redis.set(ticketKey(ticket), userId, 'PX', TICKET_TTL_MS);
  return ticket;
}

function cookieOf(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === ADMIN_COOKIE) return rest.join('=');
  }
  return undefined;
}

function deny(res: Response, status: 401 | 403 | 404, message: string): void {
  res.status(status).setHeader('Cache-Control', 'no-store').type('text/plain').send(message);
}

export function mountQueueBoard(
  app: INestApplication,
  env: Pick<Env, 'ADMIN_USER_IDS' | 'NODE_ENV'>,
): boolean {
  if (env.ADMIN_USER_IDS.length === 0) return false;
  const redis = app.get<Redis>(REDIS_CLIENT);
  const queues = [SYNC_QUEUE, METRICS_QUEUE, AI_QUEUE, EMAIL_QUEUE, MAINTENANCE_QUEUE].map(
    (name) => new BullMQAdapter(app.get<Queue>(getQueueToken(name))),
  );
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath(QUEUE_BOARD_PATH);
  createBullBoard({
    queues,
    serverAdapter,
    options: { uiConfig: { boardTitle: 'DevImpact queues' } },
  });
  const secure = env.NODE_ENV === 'production';

  const gate = async (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    try {
      if (req.method === 'GET' && req.path === '/enter') {
        const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : '';
        const userId = TOKEN.test(ticket) ? await redis.getdel(ticketKey(ticket)) : null;
        if (!userId || !isAdmin(env, userId)) {
          deny(res, 401, 'This sign-in link is invalid or has expired.');
          return;
        }
        const id = randomBytes(32).toString('base64url');
        await redis.set(sessionKey(id), userId, 'PX', ADMIN_SESSION_TTL_MS);
        res.cookie(ADMIN_COOKIE, id, {
          httpOnly: true,
          sameSite: 'lax',
          secure,
          path: QUEUE_BOARD_PATH,
          maxAge: ADMIN_SESSION_TTL_MS,
        });
        res.redirect(303, `${QUEUE_BOARD_PATH}/`);
        return;
      }
      const id = cookieOf(req);
      const userId = id && TOKEN.test(id) ? await redis.get(sessionKey(id)) : null;
      if (!userId || !isAdmin(env, userId)) {
        deny(res, 401, 'Sign in again from the DevImpact settings page.');
        return;
      }
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) {
          deny(res, 403, 'Cross-origin request refused.');
          return;
        }
      }
      next();
    } catch (error) {
      next(error);
    }
  };
  app.use(QUEUE_BOARD_PATH, (req: Request, res: Response, next: NextFunction) => {
    void gate(req, res, next);
  });
  app.use(
    QUEUE_BOARD_PATH,
    serverAdapter.getRouter() as (req: Request, res: Response, next: NextFunction) => void,
  );
  return true;
}

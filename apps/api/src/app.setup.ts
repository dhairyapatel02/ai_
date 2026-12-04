import { Reflector } from '@nestjs/core';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';

import { mountQueueBoard } from './admin/queue-board';
import { EnvelopeInterceptor } from './common/envelope.interceptor';
import { HttpExceptionFilter, sendError } from './common/http-exception.filter';
import { REQUEST_ID_HEADER } from './common/request-id';
import { TRACE_ID_HEADER, traceMiddleware } from './observability/trace-context';
import { mountOpenApiDocs } from './openapi/openapi';

import type { Env } from './config/env';
import type { INestApplication } from '@nestjs/common';

/** Max JSON body (API_CONTRACT_V2 §1). Webhooks get their own raw-body parser (below). */
export const JSON_BODY_LIMIT = '256kb';
/** GitHub caps webhook payloads at 25 MB (API_CONTRACT_V2 §18). */
export const WEBHOOK_BODY_LIMIT = '25mb';
export const WEBHOOK_PATHS = [
  '/api/webhooks/github',
  '/api/webhooks/gitlab',
  '/api/webhooks/jira',
  '/api/webhooks/linear',
];

/**
 * HTTP configuration shared by `main.ts` and the integration-test app (`test/utils/app.ts`).
 * The app must be created with `{ bodyParser: false }` so the JSON parser below (with the size
 * limit and envelope errors) is the only one.
 */
export function configureApp(
  app: INestApplication,
  env: Pick<Env, 'WEB_ORIGINS' | 'NODE_ENV'> &
    Partial<Pick<Env, 'TRUST_PROXY_HOPS' | 'ADMIN_USER_IDS'>>,
): void {
  const server = app.getHttpAdapter().getInstance() as express.Express;
  server.disable('x-powered-by');
  // `req.ip` (rate limits, webhook signature cap) is the client only when the hop count is right.
  server.set('trust proxy', env.TRUST_PROXY_HOPS ?? 0);
  // Trace context first, so every later middleware, log line and queued job sees it (OPS-13).
  app.use(traceMiddleware);

  app.useLogger(app.get(Logger));

  // Security headers (SEC-08). The API serves JSON only, so the default CSP is fine; it also
  // covers Swagger UI (no inline scripts).
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));

  // Strict CORS allow-list; no cookies — the API authenticates with Bearer tokens only.
  app.enableCors({
    origin: env.WEB_ORIGINS,
    credentials: false,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      REQUEST_ID_HEADER,
      'Last-Event-ID',
      'traceparent',
    ],
    exposedHeaders: [
      REQUEST_ID_HEADER,
      TRACE_ID_HEADER,
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
      'Retry-After',
      // Export downloads read the server's filename (API_CONTRACT_V2 §13.2).
      'Content-Disposition',
    ],
    maxAge: 600,
  });

  // Webhooks: the HMAC is computed over the exact bytes GitHub sent, so these routes get the raw
  // body (Buffer) and never pass through the JSON parser (body-parser skips parsed requests).
  const raw = express.raw({ type: () => true, limit: WEBHOOK_BODY_LIMIT });
  app.use(WEBHOOK_PATHS, (req: Request, res: Response, next: NextFunction) => {
    raw(req, res, (err?: unknown) => {
      if (err) {
        sendError(req, res, err);
        return;
      }
      next();
    });
  });

  // Queue dashboard for ADMIN_USER_IDS (own auth + JSON parsing; not mounted when the list is empty).
  mountQueueBoard(app, { ADMIN_USER_IDS: env.ADMIN_USER_IDS ?? [], NODE_ENV: env.NODE_ENV });

  // JSON body parser with the 256 KB limit; parse/size errors use the error envelope.
  const json = express.json({ limit: JSON_BODY_LIMIT, strict: true });
  app.use((req: Request, res: Response, next: NextFunction) => {
    json(req, res, (err?: unknown) => {
      if (err) {
        sendError(req, res, err);
        return;
      }
      next();
    });
  });

  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new EnvelopeInterceptor(app.get(Reflector)));
  app.setGlobalPrefix('api');

  if (env.NODE_ENV !== 'production') mountOpenApiDocs(app);
}

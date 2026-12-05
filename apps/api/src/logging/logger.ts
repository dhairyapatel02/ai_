import { ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';

import { genRequestId } from '../common/request-id';
import { currentTraceId, traceIdOfRequest } from '../observability/trace-context';

import type { AuthenticatedRequest } from '../auth/auth.decorators';
import type { Env } from '../config/env';
import type { IncomingMessage } from 'node:http';
import type { DestinationStream } from 'pino';

/**
 * Paths never written to logs (ARCHITECTURE_V2 §10). Matching is on the logged object, so these
 * cover request headers, error objects and anything a service logs with these keys.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  '*.authorization',
  '*.cookie',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.access_token',
  '*.refresh_token',
  '*.accessTokenEnc',
  '*.refreshTokenEnc',
  '*.password',
  '*.code',
  '*.state',
  '*.codeVerifier',
  '*.clientSecret',
  '*.client_secret',
  '*.privateKey',
  'ANTHROPIC_API_KEY',
  '*.ANTHROPIC_API_KEY',
  '*.GITHUB_APP_CLIENT_SECRET',
  '*.GITHUB_APP_PRIVATE_KEY',
  '*.GITHUB_WEBHOOK_SECRET',
  '*.TOKEN_ENCRYPTION_KEYS',
  '*.OAUTH_STATE_SECRET',
];

/**
 * Request headers that may appear in logs (allow-list, SEC-20). Everything else is dropped, so a
 * new credential-bearing header (webhook tokens such as `X-Gitlab-Token`, signatures, API keys)
 * can never leak by default. `authorization` / `cookie` are kept only to show that they were sent
 * (their values are redacted above).
 */
export const LOGGED_HEADERS = [
  'authorization',
  'cookie',
  'host',
  'user-agent',
  'content-type',
  'content-length',
  'accept',
  'origin',
  'referer',
  'x-request-id',
  'traceparent',
  'x-github-event',
  'x-github-delivery',
  'x-gitlab-event',
  'x-gitlab-event-uuid',
  'x-atlassian-webhook-identifier',
  'linear-event',
  'linear-delivery',
];

/** Copies only allow-listed headers (values of authorization/cookie are redacted by pino). */
export function pickLoggedHeaders(headers: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of LOGGED_HEADERS) {
    if (headers[name] !== undefined) out[name] = headers[name];
  }
  return out;
}

export interface LoggingOptions {
  /** Test hook: write log lines here instead of stdout. */
  stream?: DestinationStream;
}

/** Structured JSON logs with request id, user id and latency (nestjs-pino). */
export function loggerModule(options: LoggingOptions = {}) {
  return LoggerModule.forRootAsync({
    inject: [ConfigService],
    useFactory: (config: ConfigService<Env, true>) => {
      const level = options.stream ? 'info' : config.get('LOG_LEVEL', { infer: true });
      const httpOptions = {
        level,
        genReqId: genRequestId,
        redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
        customProps: (req: IncomingMessage) => {
          const user = (req as AuthenticatedRequest).user;
          const traceId = traceIdOfRequest(req);
          return { ...(user ? { userId: user.id } : {}), ...(traceId ? { traceId } : {}) };
        },
        // Every other log line inside a request or job carries its trace id (OPS-13).
        mixin: () => {
          const traceId = currentTraceId();
          return traceId ? { traceId } : {};
        },
        serializers: {
          req: (req: {
            id: unknown;
            method: string;
            url: string;
            headers: Record<string, unknown>;
          }) => ({
            id: req.id,
            method: req.method,
            // Query strings are dropped: they can carry cursors or search text.
            url: req.url.split('?')[0],
            headers: pickLoggedHeaders(req.headers),
          }),
        },
        autoLogging: {
          ignore: (req: IncomingMessage) => (req.url ?? '').startsWith('/api/health'),
        },
        customLogLevel: (_req: IncomingMessage, res: { statusCode: number }, err?: Error) =>
          err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      } as const;
      return { pinoHttp: options.stream ? [httpOptions, options.stream] : httpOptions };
    },
  });
}

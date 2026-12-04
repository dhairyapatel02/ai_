import { nativeRequire } from '../common/native-require';
import { currentTraceId } from './trace-context';

import type { Env } from '../config/env';

/**
 * Error tracking (OPS-13, P14, D-031): Sentry, only when `SENTRY_DSN` is set — otherwise every
 * function here is a no-op and the SDK is never loaded. Reports carry the trace id, the user id
 * (an opaque cuid), the release and the process role; never request bodies, headers, cookies,
 * query strings, breadcrumbs or anything that looks like a token or an email address.
 */
export interface ErrorContext {
  userId?: string;
  /** Short, non-sensitive tags (route, queue, job name). */
  tags?: Record<string, string>;
}

interface SentryLike {
  init(options: Record<string, unknown>): void;
  withScope(fn: (scope: ScopeLike) => void): void;
  captureException(error: unknown): string;
  close(timeoutMs?: number): Promise<boolean>;
  onUncaughtExceptionIntegration?: () => unknown;
  onUnhandledRejectionIntegration?: (options?: Record<string, unknown>) => unknown;
}
interface ScopeLike {
  setTag(key: string, value: string): void;
  setUser(user: { id: string } | null): void;
}

let sentry: SentryLike | null = null;

const SECRET_PATTERNS: [RegExp, string][] = [
  [/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]'],
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[JWT]'],
  [/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '[GITHUB_TOKEN]'],
  [/\bglpat-[A-Za-z0-9_-]{16,}\b/g, '[GITLAB_TOKEN]'],
  [/\blin_(api|oauth)_[A-Za-z0-9]{16,}\b/g, '[LINEAR_TOKEN]'],
  [/\bsk-ant-[A-Za-z0-9_-]{16,}\b/g, '[ANTHROPIC_KEY]'],
  [/\bre_[A-Za-z0-9]{16,}\b/g, '[RESEND_KEY]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]'],
  [/([?&](?:token|code|state|access_token|refresh_token)=)[^&\s"']+/gi, '$1[REDACTED]'],
];

/** Redacts token- and email-shaped substrings. Exported for tests. */
export function scrubText(value: string): string {
  return SECRET_PATTERNS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), value);
}

const SENSITIVE_KEY =
  /^(authorization|cookie|set-cookie|password|secret|token|access_?token|refresh_?token|api_?key|client_?secret|code|state)$/i;

function scrubDeep(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => scrubDeep(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key)
      ? '[REDACTED]'
      : scrubDeep(v, depth + 1);
  }
  return out;
}

/** Sentry `beforeSend`: drops request data and user fields except the id, scrubs the rest. */
export function scrubEvent<T extends Record<string, unknown>>(event: T): T {
  const copy: Record<string, unknown> = { ...event };
  const request = copy.request as Record<string, unknown> | undefined;
  if (request) {
    copy.request = {
      method: request.method,
      url: typeof request.url === 'string' ? request.url.split('?')[0] : undefined,
    };
  }
  const user = copy.user as { id?: unknown } | undefined;
  copy.user = typeof user?.id === 'string' ? { id: user.id } : undefined;
  delete copy.breadcrumbs;
  delete copy.extra;
  delete copy.server_name; // host names of the deployment are not needed
  return scrubDeep(copy) as T;
}

/** Initialises Sentry for this process when `SENTRY_DSN` is set. Idempotent. */
export function initErrorReporting(
  env: Pick<Env, 'SENTRY_DSN' | 'SENTRY_ENVIRONMENT' | 'SENTRY_RELEASE' | 'NODE_ENV'>,
  role: 'api' | 'worker',
): boolean {
  if (sentry || !env.SENTRY_DSN) return Boolean(sentry);
  const sdk = nativeRequire(__filename)('@sentry/node') as SentryLike;
  sdk.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    release: env.SENTRY_RELEASE,
    // No user info, cookies, headers, bodies or query strings collected by the SDK.
    dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
      },
    // No auto-instrumentation (no request bodies, no OpenTelemetry spans): errors only.
    defaultIntegrations: false,
    integrations: [
      sdk.onUncaughtExceptionIntegration?.(),
      sdk.onUnhandledRejectionIntegration?.({ mode: 'warn' }),
    ].filter(Boolean),
    tracesSampleRate: 0,
    maxBreadcrumbs: 0,
    initialScope: { tags: { role } },
    beforeSend: (event: Record<string, unknown>) => scrubEvent(event),
  });
  sentry = sdk;
  return true;
}

/** Reports an unexpected error (5xx, final job failure). No-op without a DSN. */
export function reportError(error: unknown, context: ErrorContext = {}): void {
  const sdk = sentry;
  if (!sdk) return;
  sdk.withScope((scope) => {
    const traceId = currentTraceId();
    if (traceId) scope.setTag('traceId', traceId);
    if (context.userId) scope.setUser({ id: context.userId });
    for (const [key, value] of Object.entries(context.tags ?? {})) scope.setTag(key, value);
    sdk.captureException(error);
  });
}

/** Flushes pending reports (graceful shutdown). */
export async function closeErrorReporting(timeoutMs = 2000): Promise<void> {
  const sdk = sentry;
  sentry = null;
  if (sdk) await sdk.close(timeoutMs).catch(() => false);
}

/** Test hook. */
export function setErrorReporterForTests(sdk: SentryLike | null): void {
  sentry = sdk;
}

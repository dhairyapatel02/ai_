import type { Instrumentation } from 'next';

/**
 * Server-side error tracking for the web app (OPS-13, P14): `@sentry/node`, loaded only in the
 * Node.js runtime and only when `SENTRY_DSN` is set. Errors only (no tracing, no request data);
 * events are scrubbed with the same rules as the browser and the API.
 */
type NodeSdk = typeof import('@sentry/node');
let sentry: NodeSdk | null = null;

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || !process.env.SENTRY_DSN) return;
  const [Sentry, { scrubEvent }] = await Promise.all([
    import('@sentry/node'),
    import('@/lib/scrub'),
  ]);
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    release: process.env.SENTRY_RELEASE,
    // No user info, cookies, headers, bodies or query strings collected by the SDK.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    defaultIntegrations: false,
    tracesSampleRate: 0,
    maxBreadcrumbs: 0,
    initialScope: { tags: { role: 'web' } },
    beforeSend: (event) =>
      scrubEvent(event as unknown as Record<string, unknown>) as unknown as typeof event,
  });
  sentry = Sentry;
}

export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  if (!sentry) return;
  const traceparent = request.headers.traceparent;
  const traceId = typeof traceparent === 'string' ? traceparent.split('-')[1] : undefined;
  sentry.captureException(error, {
    tags: {
      routePath: context.routePath,
      routeType: context.routeType,
      ...(traceId ? { traceId } : {}),
    },
  });
};

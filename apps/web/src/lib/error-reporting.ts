import { useEffect } from 'react';

import { scrubEvent } from './scrub';

/**
 * Browser error tracking (OPS-13, P14): `@sentry/browser`, loaded only when
 * `NEXT_PUBLIC_SENTRY_DSN` is set at build time (otherwise this module is a no-op and the SDK
 * chunk is never requested). Errors only — no session replay, no performance tracing, no
 * breadcrumbs, no PII; events are scrubbed before sending.
 */
type BrowserSdk = typeof import('@sentry/browser');

let sdk: Promise<BrowserSdk | null> | null = null;

export function initBrowserErrorReporting(): Promise<BrowserSdk | null> {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return Promise.resolve(null);
  sdk ??= import('@sentry/browser')
    .then((Sentry) => {
      Sentry.init({
        dsn,
        environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
        release: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
        // No user info, cookies, headers, bodies or query strings collected by the SDK.
        dataCollection: {
          userInfo: false,
          cookies: false,
          httpHeaders: false,
          httpBodies: [],
          urlQueryParams: false,
        },
        defaultIntegrations: false,
        integrations: [Sentry.globalHandlersIntegration(), Sentry.dedupeIntegration()],
        tracesSampleRate: 0,
        maxBreadcrumbs: 0,
        beforeSend: (event) =>
          scrubEvent(event as unknown as Record<string, unknown>) as unknown as typeof event,
      });
      return Sentry;
    })
    .catch(() => null);
  return sdk;
}

/** Reports an error caught by a route error boundary. */
export function reportClientError(error: Error & { digest?: string }): void {
  void initBrowserErrorReporting().then((Sentry) => {
    Sentry?.captureException(error, error.digest ? { tags: { digest: error.digest } } : undefined);
  });
}

/** Route error boundaries: report each distinct error once. */
export function useReportError(error: Error & { digest?: string }): void {
  useEffect(() => {
    reportClientError(error);
  }, [error]);
}

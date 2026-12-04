import { initBrowserErrorReporting } from '@/lib/error-reporting';

// Browser error tracking when NEXT_PUBLIC_SENTRY_DSN is set (OPS-13); a no-op otherwise.
void initBrowserErrorReporting();

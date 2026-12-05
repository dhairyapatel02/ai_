import { z } from 'zod';

import { initBrowserErrorReporting } from '@/lib/error-reporting';

// Zod 4 probes `new Function('')` to JIT object parsers. The CSP (SEC-08) has no 'unsafe-eval',
// so the probe only logs a CSP violation and Zod falls back anyway: skip it (P14, Lighthouse).
z.config({ jitless: true });

// Browser error tracking when NEXT_PUBLIC_SENTRY_DSN is set (OPS-13); a no-op otherwise.
void initBrowserErrorReporting();

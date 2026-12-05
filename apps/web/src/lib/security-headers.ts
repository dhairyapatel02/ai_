/**
 * Web security headers (SEC-08, P14, D-031). Used by `src/proxy.ts` (per-request CSP with a nonce)
 * and `next.config.js` (static headers on every response, incl. route handlers and assets).
 *
 * CSP policy:
 * - Scripts: `'self'` + a per-request nonce + `'strict-dynamic'` (Next.js applies the nonce to its
 *   own scripts; next-themes gets it for the no-flash inline script). `'unsafe-eval'` only in
 *   `next dev` (React's dev tooling needs it).
 * - Styles: `'self' 'unsafe-inline'`. React renders `style=""` attributes (Radix, Recharts,
 *   sonner) and the shadcn chart emits a `<style>` element; a style nonce would block attributes.
 *   Style injection cannot execute script, so the residual risk is CSS-based UI redress only.
 * - Connections: same origin + the API origin (+ the error tracker's ingest origin when set,
 *   + webpack/Turbopack HMR websockets in dev).
 * - Images: same origin, `data:`/`blob:` and any `https:` host (avatars come from GitHub, Google,
 *   GitLab, Atlassian and Linear CDNs).
 * - No plugins, no framing by others, `<base>` pinned, forms only post to this origin.
 */

export interface CspOptions {
  nonce: string;
  dev: boolean;
  /** Absolute API base (NEXT_PUBLIC_API_URL); its origin goes into connect-src. */
  apiUrl: string;
  /** Browser error tracker DSN (NEXT_PUBLIC_SENTRY_DSN); its origin goes into connect-src. */
  errorTrackerDsn?: string;
}

function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

/** Builds the Content-Security-Policy header value for one page response. */
export function buildContentSecurityPolicy(options: CspOptions): string {
  const connect = new Set<string>(["'self'"]);
  const api = originOf(options.apiUrl);
  if (api) connect.add(api);
  const tracker = originOf(options.errorTrackerDsn);
  if (tracker) connect.add(tracker);
  if (options.dev) {
    connect.add('ws:');
    connect.add('wss:');
  }
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    [
      'script-src',
      [
        "'self'",
        `'nonce-${options.nonce}'`,
        "'strict-dynamic'",
        ...(options.dev ? ["'unsafe-eval'"] : []),
      ],
    ],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:', 'https:']],
    ['font-src', ["'self'", 'data:']],
    ['connect-src', [...connect]],
    ['frame-src', ["'self'"]],
    ['worker-src', ["'self'", 'blob:']],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  const policy = directives.map(([name, values]) => `${name} ${values.join(' ')}`);
  if (!options.dev) policy.push('upgrade-insecure-requests');
  return policy.join('; ');
}

/** A fresh, unpredictable nonce (128 bits, base64) for one response. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Headers for every response (pages, route handlers, static files). HSTS only when the app is
 * served over HTTPS in production (a local `next start` on http must stay reachable).
 */
export function staticSecurityHeaders(options: { production: boolean; https: boolean }) {
  const headers = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'X-DNS-Prefetch-Control', value: 'off' },
  ];
  if (options.production && options.https) {
    headers.push({
      key: 'Strict-Transport-Security',
      value: 'max-age=31536000; includeSubDomains',
    });
  }
  return headers;
}

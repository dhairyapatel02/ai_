import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

import { buildContentSecurityPolicy, createNonce, staticSecurityHeaders } from './security-headers';

describe('Content-Security-Policy (SEC-08)', () => {
  const base = { nonce: 'abc123==', apiUrl: 'https://api.devimpact.dev/api' };

  it('production: nonce + strict-dynamic, no eval, API origin only, no framing', () => {
    const csp = buildContentSecurityPolicy({ ...base, dev: false });
    expect(csp).toContain("script-src 'self' 'nonce-abc123==' 'strict-dynamic'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("connect-src 'self' https://api.devimpact.dev");
    expect(csp).not.toContain('ws:');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain('upgrade-insecure-requests');
    // A script nonce must never leak into style-src (it would disable 'unsafe-inline').
    expect(csp).toMatch(/style-src 'self' 'unsafe-inline';/);
  });

  it('dev: allows eval and HMR websockets', () => {
    const csp = buildContentSecurityPolicy({ ...base, dev: true });
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain('ws:');
    expect(csp).not.toContain('upgrade-insecure-requests');
  });

  it('adds the error tracker origin and ignores non-http(s) values', () => {
    expect(
      buildContentSecurityPolicy({
        ...base,
        dev: false,
        errorTrackerDsn: 'https://key@o1.ingest.example.io/42',
      }),
    ).toContain('https://o1.ingest.example.io');
    expect(
      buildContentSecurityPolicy({ ...base, dev: false, apiUrl: 'javascript:alert(1)' }),
    ).toContain("connect-src 'self';");
  });

  it('nonces are unique and 128-bit', () => {
    const a = createNonce();
    expect(a).not.toBe(createNonce());
    expect(Buffer.from(a, 'base64')).toHaveLength(16);
  });
});

describe('static security headers', () => {
  it('next.config.js serves the same headers as staticSecurityHeaders()', async () => {
    // Loaded with require so the TS project (and type-aware lint) does not include the JS config.
    const nextConfig = createRequire(import.meta.url)('../../next.config.js') as (
      phase: string,
    ) => { headers: () => Promise<unknown> };
    const config = nextConfig('test');
    const [rule] = (await config.headers()) as { source: string; headers: unknown[] }[];
    expect(rule?.source).toBe('/:path*');
    expect(rule?.headers).toEqual(staticSecurityHeaders({ production: false, https: false }));
  });

  it('HSTS only for https production deployments', () => {
    const keys = (o: { production: boolean; https: boolean }) =>
      staticSecurityHeaders(o).map((h) => h.key);
    expect(keys({ production: true, https: true })).toContain('Strict-Transport-Security');
    expect(keys({ production: true, https: false })).not.toContain('Strict-Transport-Security');
    expect(keys({ production: false, https: true })).not.toContain('Strict-Transport-Security');
  });
});

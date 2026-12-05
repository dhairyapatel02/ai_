import { getSessionCookie } from 'better-auth/cookies';
import { NextResponse, type NextRequest } from 'next/server';

import { buildContentSecurityPolicy, createNonce } from '@/lib/security-headers';

/**
 * Optimistic route protection (edge): pages require a Better Auth session cookie, otherwise the
 * visitor is sent to /sign-in. The session itself is validated by Better Auth on every API call
 * (`/api/auth/token`), and the NestJS API verifies the resulting JWT — this is UX, not security.
 *
 * Every page response also gets a per-request CSP nonce (SEC-08, D-031): Next.js reads it from the
 * request's `Content-Security-Policy` header and applies it to its scripts; the root layout passes
 * `x-nonce` to next-themes' inline script.
 */
// `/unsubscribe` works from an email link without signing in (S24, F-63); `/privacy` is the public
// privacy notice (P15).
const PUBLIC_PATHS = ['/sign-in', '/unsubscribe', '/privacy'];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const nonce = createNonce();
  const csp = buildContentSecurityPolicy({
    nonce,
    dev: process.env.NODE_ENV === 'development',
    apiUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api',
    errorTrackerDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  });

  const hasSession = Boolean(getSessionCookie(request));
  if (!PUBLIC_PATHS.includes(pathname) && !hasSession) {
    const url = request.nextUrl.clone();
    url.pathname = '/sign-in';
    url.search = '';
    if (pathname !== '/') url.searchParams.set('callbackUrl', `${pathname}${search}`);
    const redirect = NextResponse.redirect(url);
    redirect.headers.set('Content-Security-Policy', csp);
    return redirect;
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  // Everything except Next internals, static files and API route handlers (which protect themselves).
  matcher: ['/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|svg|ico|txt)$).*)'],
};

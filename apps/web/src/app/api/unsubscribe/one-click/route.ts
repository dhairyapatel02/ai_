import { getServerEnv } from '@/env';

/**
 * RFC 8058 one-click unsubscribe (GAP-21, P14). Emails carry
 * `List-Unsubscribe: <WEB_URL/api/unsubscribe/one-click?token=…>` and
 * `List-Unsubscribe-Post: List-Unsubscribe=One-Click`; the mailbox provider POSTs here without
 * cookies, and the signed token is the only credential. The API verifies it
 * (`POST /notifications/unsubscribe`, `public` rate class). A GET (a person opening the link)
 * goes to the confirmation page instead, so nothing changes without the explicit POST.
 */
export const dynamic = 'force-dynamic';

const MAX_TOKEN_LENGTH = 1024;

function tokenOf(request: Request): string | null {
  const token = new URL(request.url).searchParams.get('token');
  return token && token.length <= MAX_TOKEN_LENGTH ? token : null;
}

export function GET(request: Request) {
  const env = getServerEnv();
  const token = tokenOf(request);
  const target = new URL('/unsubscribe', env.WEB_URL);
  if (token) target.searchParams.set('token', token);
  return Response.redirect(target, 303);
}

export async function POST(request: Request) {
  const token = tokenOf(request);
  if (!token) return new Response(null, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  const env = getServerEnv();
  const res = await fetch(`${env.API_INTERNAL_URL}/notifications/unsubscribe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const status = res === null ? 502 : res.ok ? 200 : res.status === 429 ? 429 : 400;
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
}

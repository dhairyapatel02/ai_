import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET, POST } from './route';

const url = (token?: string) =>
  `http://localhost:3000/api/unsubscribe/one-click${token ? `?token=${token}` : ''}`;

describe('/api/unsubscribe/one-click (RFC 8058, GAP-21)', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv('DATABASE_URL', 'postgresql://u:p@localhost:5432/db');
    vi.stubEnv('BETTER_AUTH_SECRET', 'x'.repeat(40));
    vi.stubEnv('WEB_URL', 'http://localhost:3000');
    vi.stubEnv('API_INTERNAL_URL', 'http://api.internal:4000/api');
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('POST forwards only the signed token to the API and answers 200 without a body', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    const res = await POST(
      new Request(url('abc.def'), {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          cookie: 'better-auth.session_token=s',
          'x-forwarded-for': '6.6.6.6',
        },
        body: 'List-Unsubscribe=One-Click',
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [target, init] = fetchMock.mock.calls[0]!;
    expect(target).toBe('http://api.internal:4000/api/notifications/unsubscribe');
    expect(init?.body).toBe(JSON.stringify({ token: 'abc.def' }));
    expect(init?.headers).toEqual({ 'content-type': 'application/json' });
  });

  it('POST maps API failures: invalid/expired → 400, rate limited → 429, unreachable → 502', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 410 }));
    expect((await POST(new Request(url('t'), { method: 'POST' }))).status).toBe(400);
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429 }));
    expect((await POST(new Request(url('t'), { method: 'POST' }))).status).toBe(429);
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect((await POST(new Request(url('t'), { method: 'POST' }))).status).toBe(502);
  });

  it('POST without a token or with an oversized one never calls the API', async () => {
    expect((await POST(new Request(url(), { method: 'POST' }))).status).toBe(400);
    expect((await POST(new Request(url('x'.repeat(2000)), { method: 'POST' }))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('GET (a person opening the link) redirects to the confirmation page and changes nothing', async () => {
    const res = GET(new Request(url('abc.def')));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('http://localhost:3000/unsubscribe?token=abc.def');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

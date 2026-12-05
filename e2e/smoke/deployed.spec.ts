import { expect, test } from '@playwright/test';

/**
 * Post-deploy smoke (P15, release workflow): the web app, the API and the wiring between them.
 * Anonymous checks only: production has no dev login and no test account.
 */
const WEB_URL = (process.env.SMOKE_WEB_URL ?? '').replace(/\/+$/, '');
const API_URL = (process.env.SMOKE_API_URL ?? '').replace(/\/+$/, '');
// The canonical web origin the API allows (CORS). Differs from SMOKE_WEB_URL when the release
// workflow smoke-tests a staged Vercel deployment URL before promoting it to the domain.
const WEB_ORIGIN = (process.env.SMOKE_WEB_ORIGIN ?? WEB_URL).replace(/\/+$/, '');
const EXPECT_HTTPS = process.env.SMOKE_EXPECT_HTTPS !== 'false';
const EXPECT_VERSION = process.env.SMOKE_EXPECT_VERSION;

test.beforeAll(() => {
  expect(WEB_URL, 'SMOKE_WEB_URL is required').not.toBe('');
  expect(API_URL, 'SMOKE_API_URL is required').not.toBe('');
});

test('API readiness: database and Redis are reachable', async ({ request }) => {
  const res = await request.get(`${API_URL}/health`);
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({
    success: true,
    data: { status: 'ok', checks: { database: 'ok', redis: 'ok' } },
  });
});

test('API rejects anonymous calls and allows the web origin (CORS)', async ({ request }) => {
  const me = await request.get(`${API_URL}/me`, { headers: { origin: WEB_ORIGIN } });
  expect(me.status()).toBe(401);
  expect(me.headers()['access-control-allow-origin']).toBe(WEB_ORIGIN);
  const other = await request.get(`${API_URL}/health`, {
    headers: { origin: 'https://evil.example' },
  });
  expect(other.headers()['access-control-allow-origin']).toBeUndefined();
});

test('web serves its health route, the JWKS and no dev login', async ({ request }) => {
  expect((await request.get(`${WEB_URL}/api/health`)).status()).toBe(200);
  const jwks = await request.get(`${WEB_URL}/api/auth/jwks`);
  expect(jwks.status()).toBe(200);
  const body = (await jwks.json()) as { keys: { alg: string }[] };
  expect(body.keys.length).toBeGreaterThan(0);
  expect(body.keys[0]?.alg).toBe('EdDSA');
  expect((await request.post(`${WEB_URL}/api/dev-login`, { data: {} })).status()).toBe(404);
});

test('sign-in page renders under the CSP without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  const res = await page.goto('/dashboard');
  expect(res?.status()).toBe(200);
  await expect(page).toHaveURL(/\/sign-in\?callbackUrl=%2Fdashboard/);
  await expect(page.getByRole('heading', { name: 'Sign in to DevImpact' })).toBeVisible();
  await expect(page.getByText('Development only')).toHaveCount(0);
  const headers = (await page.request.get('/sign-in')).headers();
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-frame-options']).toBe('DENY');
  if (EXPECT_HTTPS) expect(headers['strict-transport-security']).toContain('max-age=');
  expect(errors).toEqual([]);
});

test('the footer shows the deployed version', async ({ page }) => {
  test.skip(!EXPECT_VERSION, 'SMOKE_EXPECT_VERSION not set');
  await page.goto('/sign-in');
  await expect(page.getByText(`v${EXPECT_VERSION}`)).toBeVisible();
});

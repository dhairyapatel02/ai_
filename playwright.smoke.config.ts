import { defineConfig, devices } from '@playwright/test';

/**
 * Post-deploy smoke tests against a running deployment (P15, release workflow). No local servers,
 * no seed data, no sign-in: they check what an anonymous visitor and the platform wiring must get
 * right. Run against any environment:
 *
 *   SMOKE_WEB_URL=https://staging.devimpact.example.com \
 *   SMOKE_API_URL=https://api.staging.devimpact.example.com/api \
 *   npx playwright test -c playwright.smoke.config.ts --trace off
 *
 * Locally against docker-compose.prod.yml without TLS: SMOKE_WEB_URL=http://localhost:8080,
 * SMOKE_API_URL=http://api.localhost:8080/api, SMOKE_EXPECT_HTTPS=false.
 */
export default defineConfig({
  testDir: './e2e/smoke',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.SMOKE_WEB_URL,
    trace: 'off',
    extraHTTPHeaders: process.env.VERCEL_AUTOMATION_BYPASS_SECRET
      ? { 'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET }
      : {},
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});

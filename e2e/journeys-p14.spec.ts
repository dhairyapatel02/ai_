import { execFileSync } from 'node:child_process';

import { expect, test, type Page } from '@playwright/test';

import { api, API_URL, DEMO_EMAIL, hideDevOverlay, signIn, waitForHydration } from './helpers';

/**
 * P14 E2E gaps for the PRD "Must" journeys (docs/v2/qa/TEST_PLAN.md), on the seeded demo user:
 * - UJ-8 GitHub reconnect: a revoked GitHub integration shows "Needs reconnection" in the top bar,
 *   the dashboard and Settings → Integrations; Reconnect runs the GitHub round trip (intercepted in
 *   the browser — never reaches github.com) and the warnings clear once the integration is active.
 * - UJ-7 privacy controls: excluding a repository and the AI redaction toggle persist.
 * - UJ-5 weekly reflection: the digest's "Capture this" link → activity drawer → "Turn into
 *   achievement" (fake Anthropic API) → saved → shown in the Career timeline.
 */
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const setGitHubStatus = (status: 'ACTIVE' | 'NEEDS_REAUTH') => {
  execFileSync(
    'npx',
    [
      'tsx',
      'apps/api/prisma/scripts/set-integration-status.ts',
      DEMO_EMAIL,
      'github',
      status,
      ...(status === 'NEEDS_REAUTH' ? ['GITHUB_TOKEN_REVOKED'] : []),
    ],
    { stdio: 'pipe' },
  );
};

async function open(page: Page, path: string) {
  await page.goto(path);
  await hideDevOverlay(page);
  await waitForHydration(page);
}

const envelope = (data: unknown) => JSON.stringify({ success: true, data });

test.describe('PRD must journeys (P14)', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test.afterAll(() => {
    setGitHubStatus('ACTIVE');
  });

  test('UJ-8: revoked GitHub → "Needs reconnection" everywhere → Reconnect → cleared', async ({
    page,
  }) => {
    setGitHubStatus('NEEDS_REAUTH');
    const me = (await (await api(page, 'GET', '/me')).json()) as {
      data: { integrations: { id: string; provider: string }[] };
    };
    const github = me.data.integrations.find((i) => i.provider === 'github');
    if (!github) throw new Error('No seeded GitHub integration');

    await open(page, '/dashboard');
    await expect(page.getByTestId('sync-status-sidebar')).toHaveAccessibleName(
      /Sync status: Needs reconnection/,
    );
    await expect(page.getByText('GitHub needs to be reconnected')).toBeVisible();

    await open(page, '/settings/integrations');
    await expect(
      page.getByText(
        'GitHub access was revoked. Reconnect to resume syncing — nothing has been deleted.',
      ),
    ).toBeVisible();

    // Reconnect from the dashboard banner; GitHub's authorize screen is skipped (intercepted).
    await page.route(`${API_URL}/integrations/${github.id}/reconnect`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: envelope({
          url: 'http://localhost:3000/integrations/github/callback?code=e2e-code&state=e2e-state',
          mode: 'authorize',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        }),
      }),
    );
    await page.route(`${API_URL}/integrations/github/callback`, async (route) => {
      // The real API would exchange the code with GitHub and reactivate the integration.
      setGitHubStatus('ACTIVE');
      const integrations = (await (await api(page, 'GET', '/integrations')).json()) as {
        data: { id: string }[];
      };
      const runs = (await (
        await api(page, 'GET', `/sync/runs?integrationId=${github.id}&limit=1`)
      ).json()) as {
        data: unknown[];
      };
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: envelope({
          integration: integrations.data.find((i) => i.id === github.id),
          syncRun: runs.data[0],
          returnTo: '/settings/integrations',
        }),
      });
    });
    await open(page, '/dashboard');
    await page.getByRole('button', { name: 'Reconnect GitHub' }).click();
    await expect(page).toHaveURL(/\/settings\/integrations$/, { timeout: 60_000 });
    await expect(page.getByText('GitHub connected')).toBeVisible();

    await open(page, '/dashboard');
    await expect(page.getByTestId('sync-status-sidebar')).not.toHaveAccessibleName(
      /Needs reconnection/,
    );
    await expect(page.getByText('GitHub needs to be reconnected')).toHaveCount(0);
  });

  test('UJ-7: exclude a repository and the AI redaction toggle persist across reloads', async ({
    page,
  }) => {
    await open(page, '/settings/integrations');
    const row = page.getByTestId('repo-row').first();
    const toggle = row.getByRole('switch');
    await expect(toggle).toBeChecked();
    const name = (await toggle.getAttribute('aria-label'))?.replace(/^Include /, '') ?? '';
    await toggle.click();
    await expect(page.getByText(`${name} excluded. KPIs are being recalculated.`)).toBeVisible();
    await expect(row).toContainText('Excluded — data kept, never counted');

    await open(page, '/settings/integrations');
    const again = page.getByRole('switch', { name: `Include ${name}` });
    await expect(again).not.toBeChecked();
    await again.click(); // restore
    await expect(page.getByText(`${name} included. KPIs are being recalculated.`)).toBeVisible();
    await expect(again).toBeChecked();

    await open(page, '/settings/privacy');
    const redact = page.getByTestId('toggle-redact');
    const before = await redact.getAttribute('aria-checked');
    await redact.click();
    await expect(page.getByText('Saved')).toBeVisible();
    await open(page, '/settings/privacy');
    await expect(page.getByTestId('toggle-redact')).not.toHaveAttribute(
      'aria-checked',
      before ?? '',
    );
    await page.getByTestId('toggle-redact').click(); // restore
    await expect(page.getByTestId('toggle-redact')).toHaveAttribute('aria-checked', before ?? '');
  });

  test('UJ-5: digest "Capture this" → Turn into achievement → Career timeline', async ({
    page,
  }) => {
    const preview = (await (
      await api(page, 'POST', '/notifications/digest/preview', {})
    ).json()) as {
      data: { html: string };
    };
    const href = /<a href="([^"]+)"[^>]*>Capture this<\/a>/.exec(preview.data.html)?.[1];
    expect(href, 'the seeded week has a merged PR worth capturing').toBeTruthy();
    const target = new URL((href ?? '').replaceAll('&amp;', '&'));
    expect(target.pathname).toBe('/activity');
    expect(target.searchParams.get('item')).toMatch(/^pr_merged:/);

    await open(page, `${target.pathname}${target.search}`);
    await page.getByRole('button', { name: /Turn into achievement/ }).click();
    const dialog = page.getByTestId('achievement-dialog');
    await expect(dialog).toContainText('Drafted by AI from');
    const title = await dialog.getByLabel('Title').inputValue();
    expect(title.length).toBeGreaterThan(0);
    const unique = `${title} (e2e-${Date.now().toString(36)})`.slice(0, 200);
    await dialog.getByLabel('Title').fill(unique);
    await dialog.getByRole('button', { name: 'Save achievement' }).click();
    await expect(dialog).toHaveCount(0);

    await open(page, '/career');
    await expect(page.getByText(unique).first()).toBeVisible();

    // Clean up through the API (the UI delete has an Undo window).
    const list = (await (await api(page, 'GET', '/achievements?limit=100')).json()) as {
      data: { id: string; title: string }[];
    };
    const created = list.data.find((a) => a.title === unique);
    if (created) {
      const token = (
        (await (await page.request.get('/api/auth/token')).json()) as { token: string }
      ).token;
      await page.request.delete(`${API_URL}/achievements/${created.id}`, {
        headers: { authorization: `Bearer ${token}` },
      });
    }
  });
});

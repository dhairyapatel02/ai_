import { expect, test, type Page } from '@playwright/test';

import { expectNoSeriousA11yViolations, hideDevOverlay, signIn, waitForHydration } from './helpers';

/**
 * P14 accessibility sweep (docs/v2/qa/A11Y_REPORT.md): the shell overlays and document dialogs the
 * P10–P13 axe loops never opened, in light and dark at 1440 and 390, plus the keyboard findings of
 * the manual pass as regressions — dialogs opened from state give focus back to their opener, and
 * the fixed mobile bottom bar never hides the focused element (WCAG 2.4.3, 2.4.11).
 */
test.describe.configure({ timeout: 240_000 });

async function open(page: Page, path: string) {
  await page.goto(path);
  await hideDevOverlay(page);
  await waitForHydration(page);
  await page.waitForLoadState('networkidle');
}

async function openSeededDocument(page: Page) {
  await open(page, '/documents?type=appraisal');
  await page.getByTestId('document-row').first().getByRole('link').first().click();
  await expect(page.getByTestId('document-body')).toBeVisible();
  await page.waitForLoadState('networkidle');
}

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
] as const;

test.describe('P14 accessibility sweep', () => {
  for (const viewport of VIEWPORTS) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`axe 0 serious/critical on shell overlays and document dialogs (${viewport.name}, ${scheme})`, async ({
        page,
      }) => {
        await signIn(page);
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        const check = (label: string) =>
          expectNoSeriousA11yViolations(page, `${label} ${viewport.name} ${scheme}`);

        await open(page, '/dashboard');
        if (viewport.name === 'desktop') {
          await page.keyboard.press('Control+k');
          await expect(page.getByPlaceholder('Search pages and actions')).toBeVisible();
          await check('command palette');
          await page.keyboard.press('Escape');
          await expect(page.getByRole('dialog')).toHaveCount(0);

          await page.keyboard.press('?');
          await expect(page.getByRole('dialog')).toBeVisible();
          await check('shortcuts');
          await page.keyboard.press('Escape');

          await page.getByRole('button', { name: 'New', exact: true }).click();
          await expect(page.getByRole('menu')).toBeVisible();
          await check('new menu');
          await page.keyboard.press('Escape');

          await page.getByRole('button', { name: /Dana Demo/ }).click();
          await expect(page.getByRole('menu')).toBeVisible();
          await check('user menu');
          await page.keyboard.press('Escape');

          await page
            .getByRole('button', { name: /^How is .* calculated\?/ })
            .first()
            .click();
          await expect(page.getByRole('dialog')).toBeVisible();
          await check('info popover');
          await page.keyboard.press('Escape');
        } else {
          await page.getByRole('button', { name: 'More navigation' }).click();
          await expect(page.getByRole('dialog')).toBeVisible();
          await check('more drawer');
          await page.keyboard.press('Escape');
        }
        await page.getByTestId('period-picker').click();
        await expect(page.getByRole('button', { name: /This month/ })).toBeVisible();
        await check('period picker');
        await page.keyboard.press('Escape');

        await openSeededDocument(page);
        await page.getByRole('button', { name: 'More actions' }).click();
        await expect(page.getByRole('menu')).toBeVisible();
        await check('document actions menu');
        await page.getByRole('menuitem', { name: 'Rename' }).click();
        await expect(page.getByRole('dialog', { name: 'Rename document' })).toBeVisible();
        await check('rename dialog');
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'More actions' }).click();
        await page.getByRole('menuitem', { name: 'Delete document' }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
        await check('delete document dialog');
        await page.keyboard.press('Escape');

        await page.goto('/no-such-page');
        await hideDevOverlay(page);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await check('404');
      });
    }
  }

  test('dialogs opened from state return focus to their opener on Escape', async ({ page }) => {
    await signIn(page);
    await open(page, '/achievements');
    const add = page.getByRole('button', { name: 'Add achievement' }).first();
    await add.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('achievement-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('achievement-dialog')).toHaveCount(0);
    await expect(add).toBeFocused();

    await open(page, '/dashboard');
    const newButton = page.getByRole('button', { name: 'New', exact: true });
    await newButton.focus();
    await page.keyboard.press('Control+k');
    await expect(page.getByPlaceholder('Search pages and actions')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(newButton).toBeFocused();

    await openSeededDocument(page);
    const more = page.getByRole('button', { name: 'More actions' });
    await more.click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    await expect(page.getByRole('dialog', { name: 'Rename document' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
  });

  test('390: the fixed bottom bar never hides the focused element', async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, '/activity');
    const covered: string[] = [];
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press('Tab');
      const hit = await page.evaluate(() => {
        const el = document.activeElement;
        const bar = document.querySelector('nav[aria-label="Primary"]');
        if (!el || el === document.body || !bar || bar.contains(el)) return null;
        const r = el.getBoundingClientRect();
        const top = bar.getBoundingClientRect().top;
        return r.top >= top ? (el.textContent ?? '').trim().slice(0, 40) : null;
      });
      if (hit !== null) covered.push(hit);
    }
    expect(covered).toEqual([]);
  });
});

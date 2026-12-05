#!/usr/bin/env node
/**
 * P14 Lighthouse sweep over the main pages of a production web build (`next start`).
 *
 * Usage: LH_COOKIE='<cookie header>' node scripts/lighthouse.mjs [baseUrl] [outDir] [docId]
 *
 * - LH_COOKIE: a session cookie for the seeded demo user (production cookie name
 *   `__Secure-better-auth.session_token`). Dev login is disabled in production builds, so take
 *   the signed value from a `next dev` dev login that shares BETTER_AUTH_SECRET.
 * - Runs every page twice: Lighthouse's default mobile profile and the desktop preset.
 * - Chromium: LH_CHROME_PATH, else the pre-installed /opt/pw-browsers/chromium.
 * - A run Lighthouse itself reports as failed (e.g. NO_NAVSTART) is retried up to twice, then
 *   recorded as an error row so one flaky page does not stop the sweep.
 * - JS budget (PERF-05): compressed script bytes on the wire per page load. Pages over budget are
 *   listed and the script exits 1. Budgets were set in P14 at ~10 % above the measured size
 *   (docs/v2/qa/PERF_REPORT.md): the chart pages load Recharts (~145 kB).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The API's CORS allows only WEB_URL (http://localhost:3000 locally): measure the build there.
const base = process.argv[2] ?? 'http://localhost:3000';
const out = process.argv[3] ?? 'lighthouse-out';
const docId = process.argv[4];
const cookie = process.env.LH_COOKIE;
if (!cookie) throw new Error('LH_COOKIE is required');
const chrome = process.env.LH_CHROME_PATH ?? '/opt/pw-browsers/chromium';

const pages = [
  ['sign-in', '/sign-in', false],
  ['dashboard', '/dashboard', true],
  ['activity', '/activity', true],
  ['achievements', '/achievements', true],
  ['kpis', '/kpis', true],
  ['impact', '/kpis/impact', true],
  ['goals', '/goals', true],
  ['career', '/career', true],
  ['documents', '/documents', true],
  ...(docId ? [['document', `/documents/${docId}`, true]] : []),
  ['documents-new', '/documents/new', true],
  ['settings-integrations', '/settings/integrations', true],
  ['settings-privacy', '/settings/privacy', true],
];

mkdirSync(out, { recursive: true });
const JS_BUDGET_KB = { default: 420, dashboard: 580, impact: 580 };

const rows = [];
for (const [name, path, auth] of pages) {
  for (const formFactor of ['mobile', 'desktop']) {
    const file = join(out, `${name}.${formFactor}.json`);
    const args = [
      'lighthouse',
      `${base}${path}`,
      '--quiet',
      '--output=json',
      `--output-path=${file}`,
      `--chrome-path=${chrome}`,
      '--chrome-flags=--headless=new --no-sandbox',
      '--only-categories=performance,accessibility,best-practices,seo',
      ...(formFactor === 'desktop' ? ['--preset=desktop'] : []),
      ...(auth ? [`--extra-headers=${JSON.stringify({ Cookie: cookie })}`] : []),
    ];
    const run = () =>
      execFileSync('npx', args, {
        stdio: ['ignore', 'ignore', 'inherit'],
        env: { ...process.env, CHROME_PATH: chrome },
      });
    let ok = false;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      try {
        run();
        ok = true;
      } catch {
        // retried below
      }
    }
    if (!ok) {
      rows.push({ page: name, formFactor, error: 'lighthouse run failed 3 times' });
      console.log(JSON.stringify(rows.at(-1)));
      continue;
    }
    const r = JSON.parse(readFileSync(file, 'utf8'));
    const score = (c) => Math.round((r.categories[c]?.score ?? 0) * 100);
    const ms = (a) => Math.round(r.audits[a]?.numericValue ?? NaN);
    rows.push({
      page: name,
      formFactor,
      finalUrl: r.finalDisplayedUrl,
      performance: score('performance'),
      accessibility: score('accessibility'),
      bestPractices: score('best-practices'),
      seo: score('seo'),
      lcpMs: ms('largest-contentful-paint'),
      ttiMs: ms('interactive'),
      tbtMs: ms('total-blocking-time'),
      cls: r.audits['cumulative-layout-shift']?.numericValue,
      consoleErrors: r.audits['errors-in-console']?.details?.items?.length ?? 0,
      scriptKb: Math.round(
        (r.audits['resource-summary']?.details?.items?.find((i) => i.resourceType === 'script')
          ?.transferSize ?? 0) / 1024,
      ),
    });
    console.log(JSON.stringify(rows.at(-1)));
  }
}
writeFileSync(join(out, 'summary.json'), JSON.stringify(rows, null, 2));

const over = rows.filter((row) => row.scriptKb > (JS_BUDGET_KB[row.page] ?? JS_BUDGET_KB.default));
for (const row of over) {
  console.error(
    `JS budget exceeded: ${row.page} (${row.formFactor}) ${row.scriptKb} kB > ${JS_BUDGET_KB[row.page] ?? JS_BUDGET_KB.default} kB`,
  );
}
if (over.length > 0) process.exitCode = 1;

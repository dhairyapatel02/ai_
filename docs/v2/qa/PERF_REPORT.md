# DevImpact v2.0 — Performance report (P14)

Targets from PRD §8 and [TEST_PLAN.md](TEST_PLAN.md) §5:
- Metrics endpoints: p95 < 150 ms server time; < 300 ms at 50 RPS.
- Dashboard LCP and TTI < 2.0 s for the seeded heavy user (production build, desktop Lighthouse).
- Lighthouse performance ≥ 90 on the main pages.
- Provider syncs stay inside each provider's rate limits.

**Result:** every target is met.
- Server: worst endpoint p95 is 128 ms (the activity feed); p99 ≤ 145 ms at 50 RPS.
- Desktop Lighthouse: performance 97–100 on every main page, demo and heavy user.
- Heavy dashboard: LCP 896 ms, TTI 1,424 ms.
- Mobile Lighthouse, a simulated low-end phone and not a PRD gate, scores 55–97. It is logged as
  PERF-08 for v2.1.

Environment for all numbers:
- 4-vCPU cloud container; Postgres 16 and Redis 7 local; Node 22.
- API built with `npm run build`; web from `next build` + `next start`.
- Seeds: `npm run db:seed` (demo user) and `npm run db:seed:heavy` (`heavy@devimpact.dev`, 12
  months: 5,661 commits, 2,926 PRs, 1,744 reviews, 361 snapshots).

Absolute numbers on production hardware will differ. The relative findings carry over: where the
time goes, which pages are heaviest, and the headroom.

## 1. API load test

`npx tsx apps/api/test/perf/load-test.ts --rate 50 --duration 30`:
- autocannon 9.0.0 drives a constant 50 RPS per endpoint for 30 s as the heavy user (1,500
  requests each).
- Server time is pino-http's `responseTime` from the API request log; client time includes
  localhost networking.
- 0 non-2xx responses.

| Endpoint | Server p50 / p95 / p99 (ms) | Client p50 / p97.5 / p99 (ms) |
|---|---|---|
| `GET /metrics/overview` | 19 / 29 / 42 | 13 / 39 / 70 |
| `GET /metrics/timeseries` (90 days, weekly) | 17 / 27 / 31 | 13 / 33 / 37 |
| `GET /activity/feed` (limit 40, first page with `meta.total`) | 100 / 128 / 143 | 56 / 120 / 130 |
| `GET /documents` | 10 / 16 / 18 | 7 / 18 / 20 |
| `GET /metrics/providers` | 11 / 17 / 22 | 8 / 20 / 23 |
| `GET /activity/issues` | 11 / 18 / 23 | 8 / 20 / 24 |
| Mixed (the six above, round-robin) | 19 / 128 / 145 | 23 / 127 / 139 |

**Capacity:** `overview` unthrottled with 20 connections sustains 495 RPS, p99 58 ms.

**Connection pool:** pool size is now `DATABASE_POOL_MAX`, default 20 (was the `pg` default of
10):

| Pool | Mixed server p95 | Capacity |
|---|---|---|
| 10 | 128 ms | 491 RPS |
| 20 | 92 ms | 558 RPS |

The feed stays at p95 128 ms either way: it is bound by CPU and per-source fan-out. An API plus a
worker use 40 connections against Postgres' default `max_connections` of 100. Size the pool down
when running more replicas.

**Where the database time goes** (`pg_stat_statements`, top by total time during the mixed run):
- The feed's per-source `count(*)` queries (reviews 4.8 ms mean, commits 3.6 ms) are the largest
  DB cost. They are the price of the exact `meta.total` added for GAP-14.
- Impact-score lookups average 0.21 ms and snapshot reads 0.15 ms.

Nothing else stood out in the top statements.

## 2. Data operations at scale

Measured with `npx tsx apps/api/test/perf/data-ops.ts` on the heavy user:

| Operation | Result |
|---|---|
| `GET /me/export` | 6.26 MB JSON in 402 ms. `/health/live` probed during the export: p50 13 ms, max 63 ms (no event-loop stall) |
| `POST /notifications/unsubscribe` (one-click, public) | Valid token median 4 ms, invalid 2 ms |
| `DELETE /me` | 202 in 107 ms; 0 commits, PRs, reviews or snapshots left afterwards |

## 3. Provider request budgets (OPS-19)

`apps/api/test/integration/provider-budgets.int-spec.ts` runs a 12-month backfill (13 slices) of
a large fake account and counts requests. The fake account:
- GitLab: 25 projects, 300 authored and 600 reviewed MRs (2 notes each), 1,500 commits.
- Jira: 2,000 issues.
- Linear: 1,500 issues.

| Provider | Backfill requests | Breakdown | Incremental sync | Provider limit | Share of limit |
|---|---|---|---|---|---|
| GitLab | 1,246 | 900 MR-notes calls (one per MR), 32 MR pages, 300 commit pages (25 projects × 12 slices), 14 fixed | 30 | 2,000 req/min authenticated (GitLab.com) | < 1 min of budget; a 429 moves the run to `WAITING_RATE_LIMIT` and resumes |
| Jira Cloud | 48 | 45 search pages (50 per page, changelog inline), 3 fixed | 4 | Cost-based | Trivial |
| Linear | 38 | GraphQL pages of 50 plus partial pages per slice | 2 | 1,500 req/h | 2.5 % |
| GitHub | P06 measurement: GraphQL search + contributions, batched (PERF-01) | — | — | 5,000 req/h | Unchanged in P14 |

**GAP-22 (MR line counts)** needs one `/merge_requests/:iid/diffs` call per authored MR (+300
heavy responses here). Deferred to v2.1.

## 4. Lighthouse (web)

Command: `LH_COOKIE=… npm run perf:lighthouse` ([`scripts/lighthouse.mjs`](../../../scripts/lighthouse.mjs)).
- Lighthouse 13.7.0 on the pre-installed Chromium.
- 13 pages, each with the mobile profile (simulated 4× CPU, slow 4G) and the desktop preset.
- Production build on :3000; the API's CORS allows only `WEB_URL`, so measure there.
- Final numbers from an idle machine. An earlier sweep that ran alongside gitleaks and ESLint was
  discarded as noisy.

### Desktop: the PRD gate

| Page | Demo perf | Heavy perf | Heavy LCP (ms) | Heavy TTI (ms) | Heavy CLS |
|---|---|---|---|---|---|
| sign-in | 100 | 100 | 301 | 775 | 0 |
| **dashboard** | 99 | **99** | **896** | **1,424** | 0 |
| activity | 98 | 99 | 1,022 | 1,029 | 0.012 |
| achievements | 100 | 99 | 920 | 1,003 | 0 |
| kpis | 98 | 98 | 1,049 | 1,049 | 0.030 |
| impact | 97 | 98 | 1,180 | 1,327 | 0.022 |
| goals | 100 | 99 | 938 | 938 | 0 |
| career | 98 | 100 | 181 | 1,016 | 0.001 |
| documents | 100 | 100 | 187 | 772 | 0 |
| document viewer | 100 | — | — | — | — |
| documents/new | 100 | 99 | 896 | 896 | 0 |
| settings/integrations | 98 | 99 (after fix) | ~1,000 | — | 0.000 |
| settings/privacy | 100 | 100 | 297 | 774 | 0 |

Accessibility, best practices and SEO are 100 on every page, mobile and desktop. There were 0
console errors.

### Fixed in P14 from the sweeps

- **Best practices 92 → 100 on every page.** Zod 4 probes `new Function('')` for its JIT. The
  strict CSP (SEC-08, no `unsafe-eval`) blocked it and logged a violation. Fix:
  `z.config({ jitless: true })` in `instrumentation-client.ts`. There was also a `favicon.ico` 404;
  added the brand `app/icon.svg`.
- **Integrations CLS 0.184 → 0.000 (heavy user, desktop).** "More sources" and the sync history
  were pushed down as the repository list and sync runs loaded. They now render once those
  queries settle. Three runs gave 99 / 99 / 99.

### Mobile: not a gate, logged as PERF-08 (🟡, v2.1)

Results:
- Demo user: 55–97. Heavy user: 60–91.
- ≥ 90 only on sign-in (97 demo, 91 heavy) and documents/new (90, heavy).
- LCP on data pages swings from 0.6 to 5.9 s between runs of the same page.

Causes, from traces and a main-thread profile:
- **Hydration cost.** Evaluating the React runtime takes about 360 ms of main thread and the
  Turbopack loader about 350 ms at 4× CPU slow-down. Recharts is already loaded with `dynamic()`.
- **The LCP element is streamed after data.** It is the page subtitle, painted after the client
  fetches the token and the API answers. That adds a CORS preflight and a token round trip to the
  critical chain, which Lighthouse's simulated slow 4G stretches.

This is not a P14 regression. On the same data and machine, the pre-P14 build (`origin/main`)
scored dashboard mobile 77 / 80 / 79 (TBT 843–1,020 ms); the P14 build scored 64–79 (TBT
777–932 ms). Mobile scores fell from P10's 96 as P11–P13 added the documents, career and
integrations code. v2.1 options:
- server-render each page's heading and subtitle before data so the LCP element is static;
- move the token fetch off the critical path (an RSC prefetch, as P09 did for `/me`);
- trim the shared client bundle (PERF-07: the zod schemas on every page).

### JS budget (PERF-05)

Next 16 no longer prints first-load sizes, so the budget is measured by Lighthouse. It counts
compressed script bytes on the wire per page load, and `npm run perf:lighthouse` exits 1 when a
page is over budget.

| Pages | Measured (P14, desktop) | Budget |
|---|---|---|
| sign-in, activity, achievements, kpis, goals, career, documents, document, documents/new, settings | 357–386 kB | **420 kB** |
| dashboard, impact (Recharts, ~145 kB) | 505–524 kB | **580 kB** |

Composition of the shared part, gzipped:
- `react-dom` ~73 kB;
- the Next runtime ~44 kB;
- zod and the shared schemas ~32 kB (PERF-07);
- the rest is UI libraries and app code.

Lighthouse marks ~25 kB as unused at load on data pages and ~80 kB on chart pages.

## 5. Other checks

- **Sync reliability:** retries (3 attempts, 30 s backoff), rate-limit pauses (delayed job, worker
  released), stalled-job checkpoint resume and graceful shutdown (`SHUTDOWN_GRACE_MS`) are covered
  by integration tests. The success-rate SLO is exposed as `devimpact_sync_runs_24h` on
  `/api/ops/metrics` ([runbook](../../runbooks/sync-failures.md)).
- **Caching of AI prompts (AI-11):** every system prompt clears the 512-token minimum cacheable
  prefix for the configured models, guarded by `cache-prefix.spec.ts`. Live cache hits are
  confirmed in the P15 live eval (AI-10).

## 6. How to re-run

```bash
npm run db:seed:heavy
npm run build --workspace=apps/api
npx tsx apps/api/test/perf/load-test.ts --rate 50 --duration 30
npx tsx apps/api/test/perf/data-ops.ts   # deletes the heavy user: re-seed after
cd apps/api && npx jest -c jest.int.config.ts --runInBand provider-budgets
LH_COOKIE='__Secure-better-auth.session_token=…' npm run perf:lighthouse -- http://localhost:3000 lighthouse-out <documentId>
```

Run Lighthouse on an otherwise idle machine; parallel builds or linters distort mobile scores by
20+ points.

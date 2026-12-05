# DevImpact v2.0 — Test plan (P14)

How v2.0 is tested before release: test layers, where each PRD journey and each SCREENS state is
covered, the non-functional checks, and the exit criteria for P15. Results are in
[QA_REPORT.md](QA_REPORT.md); security, accessibility and performance have their own reports.

## 1. Test layers

| Layer | Tool | Scope | Runs |
|---|---|---|---|
| Static | ESLint (type-aware), Prettier, `tsc --noEmit`, `check:tokens` (WCAG contrast of the design tokens) | Every workspace | `npm run check`, CI `quality` |
| Unit / component | Jest (API), Vitest + Testing Library (web, shared) | Pure logic, services with fakes, every view's states against fixtures (`apps/web/test/fixtures-p1x`) | `npm test`, CI `quality` |
| Integration | Jest `jest.int.config.ts` against real Postgres + Redis, fake providers (`installFakeProviders`), fake Anthropic | API contract, sync engine, metrics, security (user scope, JWT, webhooks, rate limits, log grep), data export/delete | `npm run test:int`, CI `integration` |
| End-to-end | Playwright (Chromium) against the built API, `next dev` (dev login) and `next start` (production checks), fake Anthropic and fake GitLab/Jira/Linear servers | PRD journeys, axe on every page and dialog in light/dark at 1440 and 390 | `npm run test:e2e`, CI `e2e` |
| Static guard tests | Jest | Every Prisma query on a user-owned model carries `userId` (or a reviewed `// user-scope:` comment); prompt cache prefix ≥ 512 tokens; export covers every user-data model | `npm test` |
| Non-functional | autocannon load test, `pg_stat_statements`, Lighthouse 13.7.0, gitleaks 8.30.1, `npm audit` | [PERF_REPORT.md](PERF_REPORT.md), [SECURITY_REPORT.md](SECURITY_REPORT.md), [A11Y_REPORT.md](A11Y_REPORT.md) | Manual in P14 (scripts in repo); audit and gitleaks also in CI |

**Never real third parties.** No test calls GitHub, GitLab, Atlassian, Linear, Anthropic or an
email provider: providers are fakes (in-process for integration tests, `npm run providers:mock`
for E2E), Anthropic is `npm run ai:mock`, email uses the in-memory transport. The live AI eval
(AI-10) runs only with a user-provided key and is scheduled for P15.

## 2. Environments and data

- **Local / CI:** Postgres 16, Redis 7, Node 22. `npm run db:deploy && npm run db:seed` gives the demo
  user (`demo@devimpact.dev`: 4 integrations, 12 months of activity, documents, achievements, goals,
  Linear in `needs_reauth`). `npm run db:seed:heavy` adds `heavy@devimpact.dev` (12 months, ~5.7k
  commits, ~2.9k PRs, ~1.7k reviews) for performance work.
- **Re-runs:** re-seed and flush Redis `rl:*` keys before an E2E re-run.
- **Browsers:** the container ships only Chromium (`/opt/pw-browsers`, pinned Playwright). Firefox
  and WebKit runs are not possible here: logged for P15 (BrowserStack or a CI matrix).
  Mobile is covered by Chromium device emulation at 390 × 844 (and 768 for tablet in the shell
  suite).

## 3. PRD journeys → tests

Every journey in PRD §4 is a P14 E2E test (PRD: "Each journey is a P14 E2E test").

| Journey | Priority | E2E | Integration / unit backing |
|---|---|---|---|
| UJ-1 First run → first insight (< 3 min) | Must | `onboarding.spec.ts` (connect → repositories → first sync → dashboard; resume; org approval pending; cancelled on GitHub) | `sync-engine` and backfill slicing int specs (recent 30 days first), onboarding component tests, P01 probe re-run (QA_REPORT §4) |
| UJ-2 Prepare an appraisal | Must | `documents.spec.ts` (appraisal and promotion: generate and export; citation popover and flagged claims), `career-os.spec.ts` (achievement cited as ACH-… in an appraisal), `integrations-p13.spec.ts` (issues/MRs cited) | documents int specs (metrics table filled by the engine, never the model), export renderers |
| UJ-3 Build a promotion case | Must | `documents.spec.ts` (appraisal and promotion) | promotion prompt and evidence tests |
| UJ-4 Update resume | Must | `documents.spec.ts` (resume: generate → stream → edit → version → restore → export → library → delete; leaving mid-stream) | resume studio component tests |
| UJ-5 Weekly reflection | Should (digest), Must (achievements) | **P14:** `journeys-p14.spec.ts` (digest "Capture this" → activity drawer → Turn into achievement → Career timeline); `career-os.spec.ts` (achievement → feed → career; unsubscribe signed out) | `email.spec.ts` (digest builder/template, one-click unsubscribe), digest scheduler fan-out by local weekday |
| UJ-6 Explain a metric | Must | `insights.spec.ts` (dashboard → KPI drawer → activity → career → integrations sync) | KPI methodology unit tests, `explain` endpoint int specs |
| UJ-7 Privacy controls | Must | `career-os.spec.ts` (data export downloads JSON; delete account with typed confirmation); **P14:** `journeys-p14.spec.ts` (exclude a repository persists; redaction toggle persists) | `me-export` / `me-delete` int specs (every user-data model exported and deleted), redaction in evidence builder |
| UJ-8 Reconnect | Must | `integrations-p13.spec.ts` (Linear needs reconnection → Reconnect; Jira reconnect); **P14:** `journeys-p14.spec.ts` (GitHub revoked → "Needs reconnection" in top bar, dashboard banner and integrations → Reconnect → cleared) | token refresh/revocation int specs (`markNeedsReauth`, refresh concurrency per provider) |

Supporting suites: `auth.spec.ts` (sign-in, account_not_linked, API rejects missing tokens, dev login
404 in production, Bearer JWT only, sign-out), `shell.spec.ts` (navigation at 1440/768/390, theme,
⌘K, period in URL, invalid period, 404, legacy redirects), `screenshots*.spec.ts` (design review
artifacts per phase).

## 4. SCREENS states → tests

Legend: **C** component test with fixtures (Vitest), **E** E2E, **A** axe run on that state, — not
applicable. Each screen's Loading / Empty / Partial / Error / Success rows come from SCREENS.md.

| Screen | Loading | Empty | Partial | Error | Success |
|---|---|---|---|---|---|
| S1 Sign-in | — (static) | C (notices) | C (`account_not_linked`, session ended) | E (`auth.spec`) | E, A |
| S2–S5 Onboarding | C | C | E (org approval pending) | E (cancelled on GitHub) | E, A |
| S6 Dashboard | C | C (no integration, syncing, no data in range) | C (backfilling, partial import) | C | E, A |
| S7 Activity | C | C (no integration, syncing, no match) | C (excluded repos note) | C | E, A |
| S8 KPIs | C | C | C | C | E, A |
| S9 Impact | C | C | C | C | E, A |
| S10 Career | C | C | C | C | E, A |
| S11 Documents library | C | C (no documents, no match) | C | C | E, A |
| S12–S15 New document / studios | C | C (no integration, no data in range) | C | C (quota, AI unavailable) | E, A |
| S16 Viewer / editor | C | C | E (streaming, leave and return) | C (failed generation, retry) | E, A |
| S17 Achievements | C | C (empty, filter) | C | C | E, A |
| S18 Goals | C | C | C | C | E, A |
| S19 Integrations | C | C (no integration) | C (partial run, inaccessible repo) | C | E, A |
| S20–S23 Settings (profile, notifications, privacy, plan) | C (`settings-p12.test.tsx`) | C | C | C | E, A |
| S24 Unsubscribe | — | — | — | C (invalid/expired token) | E, A |
| S25 404 / 500 | — | — | — | E (404 in shell), C (route and root 500 boundaries, `error-boundaries.test.tsx`) | — |

Dark theme and 390 px are covered by the axe loops (each P10–P13 page in light and dark at both
widths) plus the P14 dialog sweep (A11Y_REPORT).

## 5. Non-functional checks

| Area | Check | Target | Where |
|---|---|---|---|
| Security | User-scope static test, JWT verifier attacks, webhook signatures and caps, rate limits, CSP and headers, log grep for secrets, quota race, `npm audit --omit=dev` (0 high/critical), gitleaks full history | No open 🔴/🟠 | SECURITY_REPORT |
| Performance | Load test at 50 RPS on read endpoints; `pg_stat_statements`; provider request budgets; data export/delete on the heavy user; Lighthouse on every main page | Metrics p95 < 150 ms server, < 300 ms at 50 RPS; dashboard LCP/TTI < 2 s (desktop, heavy user); Lighthouse ≥ 90 | PERF_REPORT |
| Accessibility | axe on every page and dialog (light/dark, 1440/390), manual keyboard pass, screen-reader pass | WCAG 2.2 AA, 0 serious/critical | A11Y_REPORT |
| Reliability | Sync success ≥ 99 % (metric `devimpact_sync_runs_24h`), retries, rate-limit pauses, graceful shutdown | ≥ 99 % | QA_REPORT, runbooks |
| Operability | Backup/restore drill, key rotation drill, runbooks | Drilled | `docs/runbooks/` |

## 6. Entry and exit criteria

**Entry (per PR):** CI green — quality, integration, e2e, secret scan.

**Exit for v2.0 (P15 release gate):**
- All "Must" journeys pass E2E; no failing or skipped tests (no test is skipped or quarantined to
  get green).
- No open 🔴 or 🟠 issue in `docs/v2/audit/ISSUES.md` unless accepted by the owner in writing.
- Performance targets met; Lighthouse ≥ 90 on every main page (desktop, PRD §8).
- Accessibility: 0 serious/critical axe violations; manual pass findings fixed or logged.
- Live AI eval (AI-10) run with a real key and reviewed (P15).

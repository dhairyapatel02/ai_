# DevImpact v2.0 — QA report (P14)

Results of the [test plan](TEST_PLAN.md) on 2026-12-05. Branch `claude/vigilant-ritchie-u9ztkp`.
The environment is a 4-vCPU cloud container with Postgres 16, Redis 7, Node 22 and Chromium.
Other reports: [security](SECURITY_REPORT.md), [accessibility](A11Y_REPORT.md),
[performance](PERF_REPORT.md).

**Result:** every automated suite is green, and every PRD "Must" journey has a passing E2E test.
- No test is skipped or quarantined. The 20 screenshot generators run only with `SCREENSHOTS=1`:
  they produce design artifacts and assert nothing.
- The P01/P05 API probes confirm that every v1 🔴/🟠 behaviour stays closed.
- Gaps for P15: Firefox/Safari runs, a real screen-reader pass, and the live AI eval (AI-10).

## 1. Suites

| Suite | Command | Result |
|---|---|---|
| Static (lint, format, types, token contrast) | `npm run check` | Pass |
| API unit | `npm test -w apps/api` | 36 suites, **334 passed** |
| Shared unit | `npm test -w packages/shared` | 4 files, **83 passed** |
| Web unit and component | `npm test -w apps/web` | 46 files, **277 passed** |
| Integration (Postgres, Redis, fake providers, fake Anthropic) | `npm run test:int` | 26 suites, **238 passed** |
| End-to-end (Chromium) | `npm run test:e2e` | **57 passed**; 20 screenshot generators not run (opt-in) |

P14 added these tests:
- **E2E:** `journeys-p14.spec.ts` (UJ-5, UJ-7, UJ-8) and `a11y-p14.spec.ts` (dialog and overlay
  axe sweep, focus return, bottom bar).
- **Integration:** `security-p14` (log grep, webhook caps and bursts, refresh concurrency, quota
  race), `provider-budgets` (OPS-19), `token-rotation`, `retention` (OPS-18), `ops-p14`, and the
  SEC-21 webhook case.
- **Unit:** the JWT verifier edge cases, the cache-prefix guard (AI-11), observability, the PDF
  render pool, `security-headers`, error-report scrubbing, one-click unsubscribe, `return-focus`
  and `error-boundaries`.

## 2. PRD journeys

| Journey | Priority | E2E | Status |
|---|---|---|---|
| UJ-1 First run → first insight | Must | `onboarding.spec.ts` | ✅ |
| UJ-2 Prepare an appraisal | Must | `documents.spec.ts`, `career-os.spec.ts`, `integrations-p13.spec.ts` | ✅ |
| UJ-3 Build a promotion case | Must | `documents.spec.ts` | ✅ |
| UJ-4 Update resume | Must | `documents.spec.ts` | ✅ |
| UJ-5 Weekly reflection | Should / Must | **`journeys-p14.spec.ts`** (digest "Capture this" → drawer → Turn into achievement → Career), `career-os.spec.ts` | ✅ |
| UJ-6 Explain a metric | Must | `insights.spec.ts` | ✅ |
| UJ-7 Privacy controls | Must | `career-os.spec.ts` (export, delete account), **`journeys-p14.spec.ts`** (exclude repository and redaction toggle persist) | ✅ |
| UJ-8 Reconnect | Must | `integrations-p13.spec.ts` (Linear, Jira), **`journeys-p14.spec.ts`** (GitHub revoked → warnings in the top bar, dashboard and integrations → Reconnect → cleared) | ✅ |

**UJ-1 timing.** The PRD target is first insight in under 3 minutes. The onboarding E2E goes
from connect through the first sync to a dashboard with data against the fake GitHub. Backfill slicing syncs the
most recent 30 days first; the `sync-engine` integration spec covers this. The real-GitHub
timing is a P15 check on production infrastructure.

## 3. SCREENS states

Every Loading, Empty, Partial, Error and Success row in TEST_PLAN §4 is covered by a component
test, an E2E test or both. The one row TEST_PLAN marked "manual", the **S25 500 boundary**, now
has a component test. `error-boundaries.test.tsx` checks that:
- the route boundary shows a level-1 heading, Retry calls `retry`, and the dashboard link works;
- the root boundary renders its own document with the error id and no error message.

Next 16.4 passes both `reset` and `retry` to error boundaries; the code uses `retry`.

## 4. API probe re-run (P01 → P05 → P14)

Results are in [`audit/API_TEST_RESULTS.md`](../audit/API_TEST_RESULTS.md#v2-re-run-phase-14-2026-12-05)
(78 probes, raw log `audit/logs/api-probes-p14.jsonl`):
- 0 × 500.
- Every live route answers 401 without a valid JWT; forged-key JWTs are refused.
- `x-user-id` impersonation returns only the caller's data.
- Foreign-id deletes answer 404, and the foreign rows survive.
- Invalid input is a 400 with field details.

Differences from P05 are v1 routes replaced in later phases (now 404), and `role` becoming
required on `/activity/prs` (DATA-01).

## 5. Browsers and devices

| Target | Coverage | Status |
|---|---|---|
| Chromium desktop (1440 × 900) | Full E2E suite | ✅ |
| Mobile (390 × 844, Chromium emulation) | Every page in the P10–P13 axe loops and the P14 dialog sweep, light and dark, with a no-horizontal-overflow assertion. `shell.spec.ts` covers the bottom bar and More drawer. `a11y-p14` covers focus under the bottom bar | ✅ |
| Tablet (768) | `shell.spec.ts` navigation | ✅ |
| Firefox, Safari / WebKit, real iOS and Android | **Not run.** Only Chromium ships in this container, and `playwright install` is not allowed | → P15 (CI browser matrix or BrowserStack) |

Lighthouse mobile profiles (simulated low-end phone) are in PERF_REPORT; that is PERF-08, not a
functional defect.

## 6. Defects found by P14 QA

| Defect | Found by | Fix |
|---|---|---|
| Dialogs and sheets opened from state dropped focus to `<body>` on close, including those with `autoFocus` fields and those opened from menu items | Keyboard pass | Shared `useReturnFocus` (UX-15) |
| Fixed mobile bottom bar hid the focused element | Keyboard pass | `scroll-padding-bottom` (UX-16) |
| Modal menus aria-hid focusable content; duplicate landmark names; missing `region`; studio overflow at 320 px | axe sweep, reflow and spacing checks | UX-17 |
| Integrations CLS 0.184 (heavy user); a CSP violation from Zod's JIT probe; missing favicon | Lighthouse | PERF_REPORT §4 |
| The `@Optional()` parameter decorator (added for PERF-06) broke `tsx` scripts run from the repo root. The E2E delete-account helper failed: "Parameter decorators only work when experimental decorators are enabled" | Full E2E run | Decorator removed; the provider is always registered |
| The P13 connect journey asserted "By source" once, right after syncing. In the first days of a month the seed has no GitLab/Jira/Linear activity in the current period, so the section appears only after the 30 s debounced recompute | Full E2E run (calendar-dependent) | Test reloads until the recompute lands (≤ 90 s) |
| UJ-8 selector matched both the sidebar sync status and the top-bar chip | New spec | Select by test id |
| After the switch to non-modal menus (UX-17), a menu reopened during its exit animation was dismissed by its own closing layer. The trigger press counted as an "outside" interaction. Seen as Export → Download, then Export again right away | CI E2E on the PR (`documents.spec.ts`, 2 of 3 local runs) | Presses on, and focus moving to, a menu's own trigger are never "outside"; 4/4 repeats and the documents, a11y and shell specs pass |

Security defects (SEC-20…23) are in SECURITY_REPORT §1.

## 7. Exit criteria (TEST_PLAN §6)

| Criterion | Status |
|---|---|
| All Must journeys pass E2E; no failing, skipped or quarantined tests | ✅ (screenshot generators are opt-in tools, not tests) |
| No open 🔴/🟠 issue unless the owner accepts it in writing | ✅ none open (`audit/ISSUES.md`) |
| Performance targets; Lighthouse ≥ 90 on every main page (desktop) | ✅ 97–100 |
| Accessibility: 0 serious/critical axe violations; manual-pass findings fixed or logged | ✅ fixed (UX-15…17); real screen-reader pass logged (UX-18) |
| Live AI eval (AI-10) with a real key | ⏳ P15: needs `ANTHROPIC_API_KEY` set in the environment |

## 8. For P15

- Run the E2E suite on Firefox and WebKit (CI matrix); test on a real iPhone (Safari) and Android
  (Chrome).
- Do a screen-reader pass with VoiceOver and NVDA (A11Y_REPORT §4).
- Run the live AI eval (AI-10) and confirm prompt-cache hits (AI-11).
- Time UJ-1 against real GitHub on production infrastructure.
- Re-run Lighthouse and the load test on the production hosts and compare with PERF_REPORT.

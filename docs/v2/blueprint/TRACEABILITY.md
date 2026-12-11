# Traceability Matrix

*Phase 03 · 2026-11-09; issue statuses updated in P14 (2026-12-05) and P15 (release v2.0.0).* Maps every PRD feature to its methodology/ADR, data model, endpoints, UI
page and implementing phase(s), and maps every open `audit/ISSUES.md` row targeting P05 or later to
a feature (or marks it won't-fix for v2.0). UI routes were confirmed by P04 in
[`../design/IA.md`](../design/IA.md) (2026-11-09); `A-n` endpoints are P04 amendments in
[API_CONTRACT_V2 §22](API_CONTRACT_V2.md#22-amendments-from-phase-04-ux-design-2026-11-09). Screen
specs: [`../design/SCREENS.md`](../design/SCREENS.md).

Legend for tables/endpoints: see [DATA_MODEL_V2](DATA_MODEL_V2.md) and [API_CONTRACT_V2](API_CONTRACT_V2.md).

## 1. PRD features → implementation

| Feature | Pri | KPI / ADR | Data model | Endpoints | UI page | Phases |
|---|---|---|---|---|---|---|
| F-01 Sign in GitHub/Google, sign-out | M | ADR-0003 | User, Session, Account, Verification, Jwks | web `/api/auth/*`, `GET /me` | `/sign-in`, user menu | P05, P09 |
| F-02 Dev-only sign-in | M | ADR-0003 | Account (credential) | web `POST /api/dev-login` | `/sign-in` (dev button) | P05 |
| F-03 Account deletion | M | ADR-0003, DATA_MODEL §6 | cascade all | `DELETE /me` | `/settings/privacy` | P05 (API), P12 (UI) ✅ |
| F-04 Export my data | M | DATA_MODEL §6 | all user-owned | `GET /me/export` | `/settings/privacy` | P12 ✅ |
| F-05 User settings (tz, role, period) | M | KPI §2.4 | UserSettings | `GET/PATCH /me/settings` | `/settings/profile`, onboarding | P05 (tz), P12 ✅ |
| F-06 Plans & entitlements | M | PRD §6, ADR-0009 | User.plan, AiUsage | `/me/entitlements`, 402/403 errors | disabled states + upgrade copy | P08, P12 ✅ |
| F-07 Plan & usage page | M | PRD §6 | AiUsage | `GET /me/usage`, `GET /me/entitlements` | `/settings/plan` | P12 ✅ |
| F-10 Connect GitHub (App) | M | ADR-0004, ADR-0005 | Integration, GitHubInstallation | `POST /integrations/github/connect`, `/callback` | `/onboarding/connect`, `/onboarding/pending`, `/integrations/github/callback`, `/settings/integrations` | P05, P06, P09 |
| F-11 Repository selection | M | ADR-0007 | Repository.included | `GET/PATCH /repos` | `/onboarding/repositories`, `/settings/integrations` | P06, P09, P10 |
| F-12 Initial 12-month backfill | M | ADR-0007 | SyncRun, cursors | `POST /sync` (auto on connect), `SyncRunDto.recentWindowCompletedAt` (A-4) | `/onboarding/sync` | P06 |
| F-13 Incremental 24 h + manual sync | M | ADR-0007 | Integration.scheduleSlotMinute, SyncRun | `POST /sync` | sync indicator, ⌘K, `/settings/integrations` (Sync now) | P06, P09, P10 |
| F-14 Webhooks | M | ADR-0004, ADR-0007 | WebhookDelivery | `POST /webhooks/github` | — | P06 |
| F-15 Sync status/progress/history | M | ADR-0007 | SyncRun | `GET /sync/status`, `/sync/runs`, `/sync/stream` | `/settings/integrations`, top bar | P06, P10 |
| F-16 Needs-reconnection + reconnect | M | ADR-0004 | Integration.status | `POST /integrations/:id/reconnect`, `/sync/status` | banner, integrations | P06, P10 |
| F-17 Disconnect keep/purge | M | ADR-0004, DATA_MODEL §6 | Integration, activity | `DELETE /integrations/:id?purgeData=` | confirm dialog | P05, P06, P10 |
| F-18 Authored vs reviewed PRs | M | KPI §2.2, ADR-0007 | PullRequest.isAuthoredByUser, PullRequestReview | `/activity/prs?role=` (P06: optional, default `authored`) | activity explorer | P06 |
| F-20 Stat cards + deltas | M | KPI §3.7 | MetricSnapshot, fact tables | `GET /metrics/overview` | `/dashboard` | P07, P10 |
| F-21 30-day chart | M | KPI §4 | MetricSnapshot | `GET /metrics/heatmap` (per-day series for the period, bucketed client-side; API_CONTRACT §22) | `/dashboard` | P07, P10 |
| F-22 Heatmap | S | KPI §4 | MetricSnapshot | `GET /metrics/heatmap` | `/dashboard` | P07, P10 |
| F-23 Activity feed | M | — | PR, Review, Commit, Achievement | `GET /activity/feed` | `/dashboard` | P07, P10 |
| F-24 Next best action | S | — | (derived) | overview + feed + me | `/dashboard` | P10 |
| F-25 Activity explorer | M | — | PR, Review, Commit | `/activity/prs`, `/reviews`, `/commits` (+ detail) | `/activity` | P07, P10 |
| F-26 KPIs page | M | KPI §3, ADR-0008 | ImpactScore.inputs | `GET /metrics/kpis`, `/metrics/timeseries`, `/metrics/trends` (A-1) | `/kpis` | P07, P10 |
| F-27 Explain this metric | M | KPI §3, §7 | — | `GET /metrics/definitions`, `/metrics/evidence` (A-2) | drawer on every metric (`?metric=`) | P07, P10 |
| F-28 Impact score v2 | M | KPI §6, ADR-0008 | ImpactScore | `GET /impact`, `/impact/history` | `/dashboard`, `/kpis/impact` | P07, P10 |
| F-29 AI impact highlights | S | KPI §8, ADR-0009 | GeneratedDocument (IMPACT_NARRATIVE) | `POST /impact/highlights` | `/kpis/impact` | P08, P10 |
| F-30 Career timeline | M | KPI §3 (milestones) | PR, Review, Achievement | `GET /career/timeline` | `/career`, `/career/print` | P07, P10 |
| F-31 Global period + URL state | M | ADR-0006, ADR-0010 | UserSettings.defaultPeriodType | `period` param | top bar | P07 (utils), P09, P10 |
| F-40 Resume | M | ADR-0009 | GeneratedDocument, DocumentVersion | `POST /documents` (resume) | `/documents/new`, `/documents/new/resume` | P08, P11 ✅ |
| F-41 Appraisal | M | ADR-0009, KPI §8 | same | `POST /documents` (appraisal) | `/documents/new/appraisal` | P08, P11 ✅ |
| F-42 Promotion | M | ADR-0009 | same | `POST /documents` (promotion) | `/documents/new/promotion` | P08, P11 ✅ |
| F-43 Evidence preview | M | ADR-0009 | — | `POST /documents/preview-evidence` | creation flows | P08, P11 ✅ |
| F-44 Streaming, cancel, resume | M | ADR-0009 | GeneratedDocument.status | `GET /documents/:id/stream`, `/cancel` | viewer | P08, P11 ✅ |
| F-45 Citations + flags | M | ADR-0009 | evidenceRefs, citationCoverage | document content, `GET /documents/:id` `evidence` (A-3) | `/documents/:id` | P08, P11 ✅ |
| F-46 Edit, versions, restore | M | ADR-0009 | DocumentVersion | `PATCH /documents/:id`, `/versions`, `/restore` | `/documents/:id` | P08, P11 ✅ |
| F-47 Regenerate (doc / section) | M/S | ADR-0009 | DocumentVersion | `POST /documents/:id/regenerate` | viewer | P08, P11 ✅ |
| F-48 Documents library | M | — | GeneratedDocument | `GET /documents` (+ `flags`, A-5), `DELETE` | `/documents` | P11 ✅ |
| F-49 Exports | M | ADR-0012 | DocumentVersion | `GET /documents/:id/export` (+ client copy) | viewer | P11 ✅ |
| F-50 Result caching | M | ADR-0009 | inputHash | `POST /documents` (200 cached) | — | P08 |
| F-51 Achievement statement | S | ADR-0009 | (AiUsage) | `POST /ai/achievement-statement` | activity drawer, achievements | P08, P10, P12 |
| F-60 Achievements journal | M | — | Achievement, AchievementEvidence | `/achievements` CRUD | `/achievements`, ⌘K, `A`, dashboard | P12 ✅ |
| F-61 Achievements as evidence | M | ADR-0009 | AchievementEvidence | feed, timeline (A-7), documents (`ACH-` refs) | feed, career, documents | P12 (+P08 interface) ✅ |
| F-62 Goals | M | KPI keys | Goal, GoalAchievement | `/goals` CRUD | `/goals` (+ `?goal=` sheet) | P12 ✅ |
| F-63 Weekly digest | M | — | DigestDelivery, UserSettings | `PATCH /me/settings`, `/notifications/unsubscribe`, `/notifications/digest/preview` | email, `/settings/notifications`, `/unsubscribe` | P12 ✅ |
| F-64 AI digest summary | S | ADR-0009 | GeneratedDocument (DIGEST_SUMMARY) | (worker) | email | P08, P12 ✅ |
| F-65 Notification preferences | M | — | UserSettings | `PATCH /me/settings` (+ `email.send` worker jobs) | `/settings/notifications` | P12 ✅ |
| F-66 In-app notification centre | C | — | (v2.1) | — | — | v2.1 |
| F-67 Monthly digest | C | — | DigestDelivery | — | email | v2.1 (deferred in P12, D-028) |
| F-70 Responsive shell | M | — | — | — | all | P09 |
| F-71 Dark mode | M | — | — | — | all | P04, P09 |
| F-72 Command palette | S | — | — | various | all | P09 |
| F-73 Designed states | M | ADR-0010 | — | — | all | P09–P12 |
| F-74 Onboarding wizard | M | — | UserSettings.onboarding* | `/me`, connect, repos, sync | `/onboarding` | P09 |
| F-75 WCAG 2.2 AA | M | — | — | — | all | P04, P09–P14 |
| F-76 Redact private repos in AI | S | ADR-0009 | UserSettings.aiRedactPrivateRepos | `/me/settings` | `/settings/privacy` | P08, P12 |
| F-19 GitLab, Jira, Linear providers | W → in v2.0 (D-029) | ADR-0007, D-030 | Integration (+ base_url, config), Issue v2, ProviderIdentity, MetricSnapshot issue/provider counters | `/integrations/:provider/connect` · `/callback`, `/integrations/providers`, `/integrations/:id/identities`, `PATCH /integrations/:id`, `/webhooks/{gitlab,jira,linear}`, `/activity/issues`, `/metrics/providers` | `/settings/integrations`, `/activity`, `/kpis`, `/career`, `/integrations/:provider/callback` | P13 ✅ |
| F-08, F-52, F-77 | W | ADR-0014 | — | — | — | v2.1 |

**Must coverage check:** every **M** feature above has at least one implementing phase in P05–P12. ✅

## 2. Open issues (target ≥ P05) → feature / phase

Issues targeting only P02 are P02's responsibility and not repeated here. "WF" = won't fix in v2.0.

| Issue | Sev | Resolved by | Phase(s) | Note |
|---|---|---|---|---|
| SEC-01 | 🔴 | F-01, ADR-0003 | P05 | `x-user-id` removed |
| SEC-02 | 🔴 | F-02, ADR-0003 | P05 | dev-login gated, web-only |
| SEC-03 | 🔴 | F-10, ADR-0005 | P05 | plaintext columns dropped |
| BUG-14 | 🔴 | F-40 | P02 hotfix, P11 | ✅ P11: resume bullet cards in the designed viewer |
| DATA-01 | 🔴 | F-18, ADR-0007, DATA_MODEL §5 | P06 | stub migration + purge |
| UX-01 | 🔴 | F-70 | P09 | |
| SEC-04 | 🟠 | F-10, ADR-0004 | P05 | signed single-use state |
| SEC-05 | 🟠 | F-10, ADR-0004 | P05 (flow), P06 | GitHub App read-only permissions — decided |
| SEC-06 | 🟠 | ADR-0006 | P05 | cursor pagination, limit ≤ 100 |
| SEC-07 | 🟠 | ADR-0006 (rate classes), F-06 | P05, P08 | ✅ P05 rate classes + P08 monthly quotas |
| SEC-08 | 🟠 | ADR-0006 | P05, P14 (web CSP) | ✅ web CSP + security headers in P14 |
| SEC-09 | 🟠 | ADR-0002, ADR-0003 | P02 (patch), P09 (major) | next-auth removed in P05 |
| BUG-04 | 🟠 | ADR-0006 (Zod pipe + exception filter) | P05 | invalid query → 400, never 500 |
| DATA-02 | 🟠 | F-20, KPI §3.7 | P07, P10 | ✅ fixed in P07 |
| DATA-03 | 🟠 | F-11, F-12, ADR-0007 | P06 | |
| DATA-04 | 🟠 | F-15, ADR-0007 | P06 | |
| DATA-05 | 🟠 | ADR-0007 | P06 | non-default-branch commits not counted (documented caveat) |
| AI-01 | 🟠 | F-28, ADR-0008 | P07 | ✅ fixed in P07 |
| AI-02 | 🟠 | ADR-0009 | P08 | ✅ fixed in P08 (SDK 1.9.0, models from config) |
| AI-03 | 🟠 | F-44, F-50, ADR-0009 | P08 | ✅ fixed in P08 |
| API-01 | 🟠 | ADR-0006 | P05 | |
| API-02 | 🟠 | ADR-0006 | P05 | |
| PERF-01 | 🟠 | ADR-0007 (budget ≤ 250) | P06 | |
| UX-02 | 🟠 | F-70, F-20 | P09, P10 | ✅ fixed in P10 (0 px overflow at 390 on every insight page) |
| UX-03 | 🟠 | F-49 (documents), F-65/F-05 (settings) | P11, P12 | ✅ documents part P11; settings part P12 |
| UX-04 | 🟠 | F-46 | P11 | ✅ fixed in P11 (`DocumentRenderer`, legacy sections) |
| UX-05 | 🟠 | F-73 | P09 | |
| GAP-01 | 🟠 | F-13, F-14 | P06 | |
| GAP-02 | 🟠 | F-21, F-23 | P10 | ✅ fixed in P10 |
| GAP-03 | 🟠 | F-26, F-28, F-30, F-31 | P10 | ✅ fixed in P10 (`DateRangePicker` in P09) |
| GAP-04 | 🟠 | F-49 | P11 | ✅ fixed in P11 (`GET /documents/:id/export`) |
| GAP-05 | 🟠 | F-48 | P11 | ✅ fixed in P11 (`/documents`) |
| GAP-06 | 🟠 | F-01 | P05, P09 | |
| SEC-11 | 🟡 | ADR-0009 | P08 | ✅ fixed in P08 (evidence delimiting + injection eval) |
| SEC-12 | 🟡 | ADR-0006 | P05 | |
| SEC-13 | 🟡 | F-17, ADR-0004 | P05/P06 | token revoke on disconnect |
| SEC-14 | 🟡 | ADR-0013, ADR-0015 | P15 | non-root images; ✅ fixed in P15 (multi-stage, prod deps only, `USER node`, healthchecks, `migrate` release step) |
| BUG-05 | 🟡 | KPI §2.4, ADR-0006 | P05 (validation), P07 (periods) | inclusive end dates ✅ (P05 + P07 period grammar) |
| BUG-06 | 🟡 | F-05, KPI §2.4 | P07 | ✅ fixed in P07 |
| BUG-07 | 🟡 | ADR-0006, F-40–F-42 | P05, P08 | |
| BUG-08 | 🟡 | F-15 | P06, P10 | ✅ fixed (API P06, UI P10) |
| BUG-09 | 🟡 | F-15 | P06 | progress from planned units |
| BUG-10 | 🟡 | ADR-0010 | P10 | ✅ fixed in P10 |
| BUG-11 | 🟡 | ADR-0010 | P09 | |
| BUG-12 | 🟡 | ADR-0006 | P05 | |
| DATA-06 | 🟡 | F-15, ADR-0007 | P06 | |
| DATA-07 | 🟡 | F-17 | P06, P10 | ✅ fixed (API P05/P06, UI P10) |
| DATA-08 | 🟡 | ADR-0007, DATA_MODEL | P06 | |
| DATA-09 | 🟡 | ADR-0008 (recompute flow) | P07 | ✅ fixed in P07 |
| DATA-10 | ⚪ | DATA_MODEL_V2 (designed in P03) | P06 (implement) | |
| OPS-13 | 🟡 | ARCHITECTURE §11 | P14, P15 | ✅ fixed in P14 (trace ids, metrics, Sentry opt-in); dashboards with the deploy → P15; P15: Prometheus rules `deploy/monitoring/alerts.yml`, routing in OPERATIONS.md |
| AI-04 | 🟡 | ADR-0009 | P08 | ✅ fixed in P08 |
| AI-05 | 🟡 | ADR-0009 | P08 | ✅ fixed in P08 |
| AI-06 | 🟡 | F-45, ADR-0009 | P08 | ✅ fixed in P08 |
| AI-07 | 🟡 | KPI §8, ADR-0009 | P08 | ✅ fixed in P08 |
| AI-08 | 🟡 | F-06, F-07 | P08, P12 | ✅ fixed in P08 (usage + quotas; plan page P12) |
| API-03 | 🟡 | F-01 | P05 | stubs removed |
| API-04 | 🟡 | F-28 | P05 (contract), P07 | ✅ fixed in P07 |
| API-05 | 🟡 | ADR-0006 | P05 | |
| PERF-02 | 🟡 | ADR-0007 | P06 | batched writes |
| PERF-03 | 🟡 | ADR-0008 | P07, P10 | ✅ API fixed in P07; pages P10 |
| PERF-04 | 🟡 | ADR-0010 | P09 | |
| PERF-05 | ⚪ | ADR-0010 (RSC shells, code splitting) | P09 | added by P02; ✅ P14: JS budget in `perf:lighthouse` |
| UX-06 | 🟡 | F-26, F-27 | P07, P10 | ✅ current UI fixed in P07; drawers P10 |
| UX-07 | 🟡 | F-73 | P09 | |
| UX-08 | 🟡 | F-73, F-75, F-44 | P09, P11 | ✅ P09 forms + P11 streaming progress |
| UX-09 | 🟡 | F-74 | P09 | |
| UX-10 | 🟡 | F-30 | P10 | ✅ fixed in P10 |
| UX-11 | 🟡 | F-71 | P04, P09 | |
| UX-12 | 🟡 | F-44, F-48 | P11 | ✅ fixed in P11 (server-side generation, replay on return, E2E) |
| GAP-07 | 🟡 | F-05, F-06, F-07, F-65 | P12 | ✅ fixed in P12 |
| GAP-08 | 🟡 | F-40 | P08, P11 | ✅ API P08, UI P11 |
| GAP-09 | 🟡 | ADR-0006, ADR-0010 | P02, P05, P09 | |
| DEBT-06 | 🟡 | ADR-0010 | P09 | |
| DEBT-07 | ⚪ | ADR-0002 | P02, P09 | |
| DEBT-10 | ⚪ | ADR-0002 (end-state versions) | P05 (Prisma major with auth migrations), P06, P08 (SDK 1.x), P09 (Next/ESLint), P14 (TS 7 evaluation) | added by P02; P06 adopted Prisma 7.10.1 (D-022); P08 adopted `@anthropic-ai/sdk` 1.9.0 (D-024); ☑️ P14: NestJS 12 / TS 7 / ESLint 10 not adopted → v2.1 |
| SEC-15 | ⚪ | ADR-0003 | P05, P09 | NextAuth route removed |
| BUG-13 | ⚪ | F-20 (formatting helpers) | P10 | ✅ fixed in P10 |
| OPS-15 | ⚪ | ADR-0009 | P08 | ✅ fixed in P08 |
| AI-09 | ⚪ | F-51 | P08 | ✅ fixed in P08 (`POST /ai/achievement-statement`) |
| API-06 | ⚪ | ADR-0006 | P05 | `/health`, `/docs` |
| UX-13 | ⚪ | F-15, F-16 | P10 | ✅ fixed in P10 |
| GAP-10 | ⚪ | F-19 | P13 | ✅ fixed in P13 (D-029 amends D-018): live GitLab / Jira / Linear cards, sync, webhooks, issue metrics |
| GAP-22 · GAP-23 · GAP-24 | 🟡/⚪ | F-19 | v2.1 | added by P13: GitLab MR sizes, Jira sprint/changelog/webhooks, cross-provider PR dedup · ☑️ GAP-22 accepted in P14 → v2.1 |
| SEC-19 · OPS-19 · DEBT-15 | ⚪/🟡 | F-19 | P14 | added by P13: shared webhook secrets, provider budgets, "GitHub" copy · ✅ P14: OPS-19 budgets measured, DEBT-15 copy fixed; ☑️ SEC-19 accepted (mitigated) → v2.1 |
| SEC-16 | 🟡 | F-01, ADR-0003 | P09, P14 | added by P05: legacy-user linking policy; ✅ P14: operator-verified policy, `legacy:verify-email` |
| SEC-17 | ⚪ | ADR-0006 (rate classes), ADR-0013 | P15 | added by P05: `trust proxy` per host; ✅ fixed in P14 (`TRUST_PROXY_HOPS`) |
| OPS-17 | 🟡 | ADR-0007 | P06 | added by P05: per-environment queue prefix |
| DEBT-11 | ⚪ | ADR-0002, ADR-0011 | P09 | added by P05: vitest ≥ 5.1, drop `--omit=optional`; ✅ fixed in P14 |
| SEC-18 | 🟡 | ADR-0004, ADR-0013 | P15 | added by P06: require webhook secret / App credentials in production env; ✅ fixed in P14 |
| OPS-18 | 🟡 | DATA_MODEL §6, ARCHITECTURE §2 | P14 | added by P06: retention jobs for `sync_runs`, `webhook_deliveries`; ✅ fixed in P14 (daily `maintenance` job) |
| DATA-11 | ⚪ | F-15, F-16, DATA_MODEL §4 | P14 | added by P06: automatic `ERROR` / `SUSPENDED` integration status; ✅ fixed in P14 |
| GAP-11 | ⚪ | F-15, API_CONTRACT §8 | P14 | added by P06: optional `GET /sync/stream` SSE (polling contract exists); P10 kept polling; ☑️ accepted in P14 → v2.1 (polling meets the UX) |
| DEBT-12 | ⚪ | ADR-0002 | P09, P14 | added by P06: ESM `prisma-client` generator, drop root Prisma devDependencies; ☑️ accepted in P14 → v2.1 |
| DATA-12 | 🟡 | F-26, F-28, KPI §3.2 (revert rate) | P14 | added by P07: late reverts refresh the merge period’s cached score; ✅ fixed in P14 |
| PERF-06 | ⚪ | ADR-0008, ARCHITECTURE_V2 §9 | P14 | added by P07: per-user data version against the score cache-write race; ✅ fixed in P14 |
| AI-10 | 🟡 | F-40–F-42, ADR-0009 (model tier revisit) | P14 | added by P08: live eval + Opus/Sonnet comparison need a key; → P15: needs `ANTHROPIC_API_KEY` in the environment; ☑️ accepted in P15 (no key reached the session) → v2.1 |
| AI-11 | ⚪ | ADR-0009 (prompt caching) | P14 | added by P08: verify cache reads live; ✅ fixed in P14 (prefixes ≥ 512 tokens); live hits checked with AI-10 (not possible in P15, see AI-10) |
| AI-12 | ⚪ | F-47 | P14 | added by P08: section regenerate costs a full generation (unchanged in P11); ☑️ accepted in P14 → v2.1 |

| GAP-12 | ⚪ | F-10 | P14 | added by P09: name the organization on the approval-pending screen; ☑️ accepted in P14 → v2.1 |
| GAP-13 | ⚪ | F-72, IA §3.1 | P11 | ✅ fixed in P11: `GET /documents?status=pending,streaming` |
| DEBT-13 | ⚪ | DESIGN_SYSTEM §11 | P14 | added by P09: re-sync vendored shadcn sources with the CLI; ☑️ accepted in P14 → v2.1 |
| GAP-14 | ⚪ | F-25 | P14 | added by P10: `total` for `/activity/feed`; ✅ fixed in P14 (`meta.total`) |
| GAP-15 | ⚪ | F-27, F-25 | P14 | added by P10: PR id on review evidence items; ✅ fixed in P14 (`pullRequestId`) |
| GAP-16 | ⚪ | F-24, F-60, F-62 | P12 | ✅ fixed in P12: Next step rules 4 and 6 |
| PERF-07 | ⚪ | ADR-0010 | P14 | added by P10: shared ESM `exports` map (web already bundles the ESM source); ☑️ accepted in P14 → v2.1 |
| UX-14 | ⚪ | DESIGN_SYSTEM §5.1 | P11 | ✅ added + fixed in P11: tailwind-merge kept token font sizes |
| GAP-17 | ⚪ | F-48 | P14 | added by P11: durable (server) soft delete for library Undo; ☑️ accepted in P14 → v2.1 |
| GAP-18 | ⚪ | F-43, F-45, F-60 | P12 | ✅ fixed in P12: achievements in evidence packs, RefResolver, chip links |
| DEBT-14 | ⚪ | F-49, ADR-0012 | P14 | added by P11: render PDFs off the API event loop; ✅ fixed in P14 (`pdf-render-pool`) |
| GAP-19 | ⚪ | F-41, F-62 | P14 | added by P12: goals in the appraisal prompt (new prompt version); ☑️ accepted in P14 → v2.1 |
| GAP-20 | ⚪ | F-60 | v2.1 | added by P12: "Evidence removed" needs denormalised evidence refs · ☑️ P15 → ROADMAP_V2_1 |
| GAP-21 | ⚪ | F-63 | P14/P15 | added by P12: bounces, one-click unsubscribe POST, SPF/DKIM; 🟡 P14: one-click unsubscribe POST; bounces and SPF/DKIM → P15; ☑️ P15: DNS guide + operator procedure (OPERATIONS.md), webhooks → v2.1 |
| SEC-20 · SEC-21 · SEC-22 · SEC-23 | 🟡/🟠 | F-01, F-19, F-40, ADR-0003, ADR-0004 | P14 | added + ✅ fixed in P14: header allow-list in logs, push webhooks scoped to synced repos, no trusted-provider linking, quota advisory lock ([SECURITY_REPORT](../qa/SECURITY_REPORT.md)) |
| UX-15 · UX-16 · UX-17 | 🟡/⚪ | F-75 | P14 | added + ✅ fixed in P14: dialog focus return, focus under the bottom bar, axe moderate findings ([A11Y_REPORT](../qa/A11Y_REPORT.md)) |
| UX-18 | ⚪ | F-75 | P15 | added by P14: real screen-reader pass (VoiceOver, NVDA); ☑️ P15: Firefox/WebKit CI matrix + `qa/SCREEN_READER_CHECKLIST.md`; manual pass = owner task |
| OPS-14 | 🟡 | ADR-0013, ADR-0015 | P15 | registry pulls: ✅ fixed in P15 (digest-pinned base images, optional authenticated pulls, mirror arg, Dependabot) |
| SEC-24 | 🟡 | ADR-0015 | v2.1 | added by P15: public Postgres endpoint for Vercel; ☑️ mitigated (TLS, `devimpact_web` role) |
| PERF-08 | 🟡 | ADR-0010, F-20 | v2.1 | added by P14: mobile Lighthouse 55–97 on a simulated low-end phone (desktop gate met, [PERF_REPORT](../qa/PERF_REPORT.md)) |

Every open ISSUES row with a target of P05 or later is mapped above (GAP-10 was won't-fix for v2.0 until D-029; fixed in P13). After P14, 9 rows stay open, none 🔴/🟠: SEC-14, OPS-14, AI-10, GAP-21, UX-18 (P15) and GAP-20, GAP-23, GAP-24, PERF-08 (v2.1). ☑️ marks a row the P14 review accepted with a reason in ISSUES.md.

**After P15 (v2.0.0):** 0 rows open. SEC-14 and OPS-14 are fixed; AI-10, GAP-21, UX-18, GAP-20, GAP-23, GAP-24, PERF-08 and SEC-24 are accepted (☑️) and listed in [`../ROADMAP_V2_1.md`](../ROADMAP_V2_1.md) or as owner tasks in PROGRESS.

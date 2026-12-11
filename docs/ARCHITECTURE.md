# Architecture

DevImpact is a TypeScript monorepo: a Next.js web app, a NestJS API, a BullMQ worker that shares
the API's code, PostgreSQL and Redis. This page is the map. The design record behind it is
[`docs/v2/blueprint/ARCHITECTURE_V2.md`](v2/blueprint/ARCHITECTURE_V2.md) and the ADRs in
[`docs/v2/blueprint/adr/`](v2/blueprint/adr/README.md).

## Components

```
                    ┌──────────────────────── web (Next.js 16) ────────────────────────┐
Browser ──HTTPS──▶  │ pages (App Router) · Better Auth /api/auth/* · JWKS · /privacy     │──▶ PostgreSQL
   │                └────────────────────────────────────────────────────────────────────┘    (auth tables)
   │ Authorization: Bearer <15-min EdDSA JWT>
   ▼
┌──────── api (NestJS 11) ────────┐   enqueue    ┌──── Redis 7 ────┐   consume   ┌──────── worker ────────┐
│ REST /api/* · SSE stream ·      │ ───────────▶ │ BullMQ queues · │ ◀────────── │ sync · metrics · ai ·  │
│ webhooks · rate limits ·        │              │ rate limits ·   │             │ email · maintenance    │
│ OpenAPI (non-production)        │ ◀─ XREAD ─── │ event streams   │ ◀── XADD ── │ schedulers             │
└─────────────┬───────────────────┘              └─────────────────┘             └──────────┬─────────────┘
              └──────────────────────────────▶ PostgreSQL 16 ◀───────────────────────────────┘
                                                                              GitHub · GitLab · Jira · Linear
                                                                              Anthropic · email provider
```

| Layer | Technology (exact pins in `package-lock.json`, ADR-0002) |
| --- | --- |
| Web | Next.js 16.4.6 (App Router, Turbopack, `src/proxy.ts`), React 19, Tailwind CSS 4, shadcn/ui, TanStack Query 5, Recharts, Better Auth 1.7.25 |
| API + worker | NestJS 11, Prisma 7 (`pg` driver adapter, committed migrations), BullMQ, pino, Zod |
| Data | PostgreSQL 16, Redis 7 (`noeviction`) |
| AI | Anthropic Claude API: `claude-opus-5-5` for documents, `claude-haiku-5-5` for quick actions (config only) |
| Shared | `packages/shared`: Zod schemas, enums, period utilities, metric catalogue, export IR |
| Tooling | TypeScript strict, ESLint 9, Prettier, Jest, Vitest, Playwright, Docker |

## Repository layout

```
.
├── apps/
│   ├── api/                  # NestJS API (src/main.ts) and worker (src/worker.ts), one image
│   │   ├── prisma/           # schema.prisma, migrations/, seed.ts, dev scripts
│   │   ├── src/cli/          # operator scripts, compiled into the image (docs/OPERATIONS.md)
│   │   └── test/             # integration tests, evals, fakes, perf scripts
│   └── web/                  # Next.js app
├── packages/shared/          # Zod schemas and types shared by API and web
├── e2e/                      # Playwright suites (e2e/smoke = deployed-environment smoke)
├── deploy/                   # Caddyfile, Render staging Blueprint, web DB role, Prometheus rules
├── docs/                     # these guides; docs/v2 = plan, blueprint, audit, QA reports
├── docker-compose.yml        # development stack
├── docker-compose.prod.yml   # self-hosted production stack (Caddy, TLS)
└── render.yaml               # managed production (Render); apps/web/vercel.json (Vercel)
```

API modules (`apps/api/src/`): `auth` (JWT guard), `me`, `integrations` + `providers/*`
(GitHub, GitLab, Jira, Linear behind one `ActivityProvider` interface), `sync`, `webhooks`,
`repos`, `activity`, `metrics`, `evidence`, `prompts`, `ai`, `documents`, `exports`, `usage`,
`entitlements`, `achievements`, `goals`, `email`, `maintenance` (retention), `admin` (metrics
endpoint, queue dashboard), `throttle`, `observability`, `crypto` (token encryption), `health`.

## Authentication (ADR-0003, ADR-0004)

- Better Auth runs in the web app with sessions in Postgres. Sign-in: GitHub OAuth App and Google
  (identity scopes only). Accounts with the same verified email link.
- The browser gets a 15-minute EdDSA JWT from `GET /api/auth/token` and calls the API with
  `Authorization: Bearer`. The API verifies issuer, audience and signature against the web app's
  JWKS; it sets no cookies and has no session of its own. JWT signing keys rotate every 90 days
  with a 1-day grace period.
- Data sources are separate registrations: the GitHub **App** (read-only, per-repository) and
  OAuth apps for GitLab, Jira and Linear. Connect flows use an HMAC-signed, single-use, 10-minute
  `state` and PKCE where the provider supports it.
- Provider tokens are AES-256-GCM encrypted with associated data bound to the integration;
  keys are versioned (`TOKEN_ENCRYPTION_KEYS`, ADR-0005).
- Every query is scoped by the authenticated user id; `test/unit/user-scope.spec.ts` fails the
  build on an unscoped Prisma call.

## Sync (ADR-0007)

- **Queues** (prefix `QUEUE_PREFIX`): `sync` (`sync.backfill`, `sync.incremental`,
  `sync.targeted` from webhooks, hourly `sync.fanout`), `metrics`, `ai`, `email`, `maintenance`.
  Jobs carry ids only, never tokens.
- **Runs** are rows in `sync_runs`, so status survives a Redis restart. The UI polls
  `GET /api/sync/status`.
- **GitHub stages:** repositories → authored PRs (GraphQL search) → reviewed PRs (your reviews
  only) → default-branch commits → persist → rollups. Searches above 1,000 results split their
  window; writes are idempotent per page. The reference fixture (50 repos, 12 months) costs 119
  requests / ~680 GraphQL points.
- **Backfill** covers the plan's history window, newest 30 days first so the dashboard renders
  early, then month by month backwards. **Incremental** syncs start from stored cursors minus one
  hour.
- **Rate limits:** when the remaining budget drops below `SYNC_RATE_LIMIT_MIN_REMAINING` the run
  checkpoints, becomes `waiting_rate_limit` and resumes at the provider's reset.
- **Schedule:** each active integration syncs once a day at a slot derived from its id, plus on
  demand and on webhooks (bursts coalesce: one sync plus one trailing sync per cooldown).
- **Webhooks** are verified (HMAC or token, timing-safe) over the raw body, deduplicated by
  delivery id and answered 202 at once; the worker refetches only what changed.
- **GitLab, Jira, Linear** (P13): merge requests, reviews and commits; issues assigned to you
  (never descriptions or comments). A commit SHA is stored once, so mirrored repositories never
  count twice.

## Metrics and impact score (ADR-0008)

Spec: [`KPI_METHODOLOGY.md`](v2/blueprint/KPI_METHODOLOGY.md) (`metrics@2.0.0`, `impact@2.0.0`).

- **Deterministic, no AI.** Every number is a pure function of stored rows, the period and the
  user's time zone. Durations are business hours in that time zone.
- **What counts:** included repositories only; authored PRs; your reviews on others' PRs;
  default-branch commits without merge commits; issues assigned to you.
- **Storage:** `metric_snapshots` holds additive daily counters for charts; `impact_scores` caches
  per-period metrics and the score with all inputs and the explanation. Medians and ratios always
  come from the fact tables.
- **Recompute:** sync, webhooks, repository changes and time-zone changes enqueue a debounced
  per-user recompute; `metrics.nightly` (02:30 UTC) recomputes the last 35 days.

## AI generation (ADR-0009)

1. `POST /api/documents` validates options, resolves the period and builds a deterministic
   **evidence pack** (ranked PRs, reviews, commits, issues, engine metrics; private repository
   names redacted when the user asks). Its hash plus the prompt version is the cache key: a hit
   returns the existing document without using quota.
2. Otherwise an `ai.generate` job streams structured output (JSON schema from Zod) from Claude,
   validates it, makes at most one repair call, verifies every citation against the evidence pack
   (unknown references are removed and flagged), merges the engine's numbers (the model never
   writes metrics) and stores a `DocumentVersion` and an `AiUsage` row.
3. Events go to a Redis Stream; `GET /api/documents/:id/stream` relays them as server-sent events,
   resumable with `Last-Event-ID`.
4. Quick actions (impact highlights, achievement statements, digest summary) use the fast model and
   are awaited for at most 20 seconds.

Prompts are versioned files in `apps/api/src/prompts/`. The eval suite (`apps/api/test/evals/`,
7 personas × 6 generators) replays recordings through the real pipeline in every `npm test`;
`npm run eval:live` runs it against the real API ([`docs/v2/evals/REPORT.md`](v2/evals/REPORT.md)).
Quotas per UTC month: FREE 15 generations + 100 quick actions, PRO 150 + 1,000.

## Exports (ADR-0012)

One export IR (`packages/shared/src/documents/export.ts`) feeds four renderers in
`apps/api/src/exports/`: Markdown, plain text, PDF (`@react-pdf/renderer`, fonts bundled, no
network) and DOCX (`docx`). The web app's "Copy as Markdown" uses the same IR.

## Email

One `EmailTransport` (`console`, `smtp`, `resend`; `memory` in tests). An hourly scheduler queues
each opted-in user's weekly digest at their local day and hour, once per user and week. Every email
carries a signed one-click unsubscribe (RFC 8058). Deliverability: `docs/OPERATIONS.md`.

## Web app (`apps/web/src`)

```
app/
├── (auth)/sign-in                 # public
├── (onboarding)/onboarding        # connect, repositories, first sync
├── (system)/integrations/…/callback, (system)/unsubscribe
├── (app)/…                        # signed-in pages in the AppShell: dashboard, activity, kpis,
│                                  # impact, career, documents, achievements, goals, settings/*
├── (print)/career/print           # print view
├── privacy/                       # public privacy notice (rendered from docs/PRIVACY.md)
└── api/                           # auth, health, dev-login (dev only), unsubscribe one-click
components/  ui/ (shadcn, tokens only) · states/ · shell/ · charts/ · documents/
lib/api/     apiClient, query keys, hooks per domain, SSE reader
```

Rules: components never call `fetch` (use `apiClient` + TanStack Query); colours come only from
the design tokens (`src/styles/tokens.css`); every view has loading, empty, error and success
states; charts have an accessible summary and a table view. Details:
[`docs/v2/design/DESIGN_SYSTEM.md`](v2/design/DESIGN_SYSTEM.md).

## Data model

PostgreSQL schema: `apps/api/prisma/schema.prisma`, documented in
[`DATA_MODEL_V2.md`](v2/blueprint/DATA_MODEL_V2.md). Retention (daily `maintenance` job) follows
DATA_MODEL_V2 §6. A user's data export (`GET /api/me/export`) and account deletion
(`DELETE /api/me`) cover every table that holds their data; `account-data.int-spec.ts` fails when a
schema model is neither exported nor excluded with a reason, and checks deletion table by table.

## Observability

pino JSON logs with request and trace ids (W3C `traceparent` carried into jobs), Sentry for the
API, worker, web server and browser (scrubbed), Prometheus metrics at `/api/ops/metrics`, readiness
and liveness probes, graceful shutdown. See [`OPERATIONS.md`](OPERATIONS.md).

## Deployment

One API image with three roles (API, worker, `migrate`), a web image for self-hosting, and two
supported topologies: Vercel + Render, or Docker Compose with Caddy. See
[`DEPLOYMENT.md`](DEPLOYMENT.md) and ADR-0015.

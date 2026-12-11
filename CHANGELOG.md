# Changelog

All notable changes to DevImpact are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.0.0] — 2026-12

DevImpact v2.0 is a rebuild of v0.1.0 (the prototype audited in Phase 01). The plan, every decision
and the phase log are in [`docs/v2/`](docs/v2/README.md). Upgrading an existing v0.1 database:
see [Upgrading from v0.1.0](#upgrading-from-v010) below.

### Added

**Authentication and accounts**

- Real sign-in with GitHub (OAuth App) and Google through Better Auth, sessions in Postgres,
  account linking by verified email (ADR-0003). The v0.1 header-based identity is gone.
- 15-minute EdDSA JWTs for the API, verified against the web app's JWKS; signing keys rotate every
  90 days.
- Settings: profile, IANA time zone, role and level, notifications, privacy toggles, plan and AI
  usage.
- Data export (`GET /api/me/export`, every table that holds the user's data) and immediate account
  deletion with token revocation.

**Integrations and sync**

- GitHub App data source with read-only, per-repository permissions (ADR-0004), signed single-use
  connect state and PKCE.
- Sync engine v2 (ADR-0007): BullMQ worker, backfill newest-first then month by month, incremental
  cursors, rate-limit checkpoints, daily schedule slots, GraphQL batching (the reference account
  costs 119 requests instead of thousands), database-backed run status.
- Signed, idempotent webhooks for GitHub, GitLab, Jira and Linear with burst coalescing.
- GitLab (gitlab.com and self-managed instances), Jira Cloud and Linear integrations; issue metrics
  shown alongside the score (D-029, D-030).
- Repository include/exclude with recompute, and purge of a repository's activity.

**Metrics and impact score**

- Deterministic metrics engine `metrics@2.0.0` (issue metrics `metrics@2.1.0`): delivery, quality,
  collaboration, ownership and consistency KPIs, business hours in the user's time zone, minimum-data
  rules, evidence links for every number (ADR-0008, KPI_METHODOLOGY).
- Impact score `impact@2.0.0`: four weighted dimensions, fixed reference anchors, small-sample
  shrinkage, stored inputs and a plain-language explanation. No AI in any number.
- Periods: month, quarter, half, year and custom ranges in the user's time zone, with deltas against
  the same point of the previous period.

**AI documents**

- Résumé, self-appraisal and promotion case generated with Claude from a deterministic evidence
  pack; structured output, repair, citation verification and engine-owned numbers (ADR-0009).
- Streaming over server-sent events with resume, cancel, regenerate (document or section),
  per-claim editing with versions and restore.
- Quick actions: impact highlights and achievement statements on the fast model.
- Exports to Markdown, plain text, PDF and Word (ADR-0012).
- Monthly AI quotas per plan, usage and cost estimates; cache hits are free.
- Eval suite: 7 personas × 6 generators replayed in every test run; `npm run eval:live` for the
  real API.

**Career OS**

- Achievements journal with categories and linked evidence, goals with engine-measured metric
  targets, weekly email digest (opt-in), "Sync problems" and "Document ready" emails with one-click
  unsubscribe (RFC 8058).

**Web app**

- New Next.js 16 app: design system and tokens with WCAG-checked contrast, app shell with sidebar,
  bottom bar, command palette and shortcuts, global period picker, dashboard, activity, KPIs,
  impact, career timeline with print view, document studio, settings. Light and dark themes,
  responsive to 320 px, axe-clean.
- Public privacy notice at `/privacy`, linked from sign-in, the user menu and Settings → Privacy.
- The version is shown in the sign-in footer and the user menu.

**Operations and release**

- Production images: multi-stage, non-root, production dependencies only, Next standalone,
  healthchecks, base images pinned by digest; one API image with API, worker and `migrate` roles.
- `docker-compose.prod.yml` with Caddy (automatic HTTPS, SSE-safe proxying), Redis with AOF and a
  password, resource limits, opt-in nightly backups.
- Managed deployment on Vercel (web) and Render (API, worker, Postgres, Key Value) (ADR-0015):
  `render.yaml`, staging Blueprint, `apps/web/vercel.json`, least-privilege web database role.
- Release workflow on `v*` tags: GHCR images with SBOM and provenance, staging then production
  deploys, migrations as a pre-deploy step, smoke tests against the deployed URLs, promote, and
  redeploy-based rollback.
- Prometheus metrics endpoint, alert rules, queue dashboard, Sentry error tracking (scrubbed),
  request and trace ids, graceful shutdown, retention jobs, runbooks.
- Operator scripts compiled into the image (`node dist/cli/…`): plan assignment, legacy account
  linking, token re-encryption, metric recompute.
- Documentation: setup of every OAuth registration, deployment, operations, architecture, API,
  contributing, security policy, privacy notice and user guide.

### Changed

- Monorepo on npm workspaces with a shared Zod package; NestJS 11, Prisma 7 (driver adapter,
  committed migrations), Next.js 16, React 19, Tailwind CSS 4 (ADR-0001, ADR-0002).
- API conventions: `/api` prefix, response envelope, Zod validation, cursor pagination, error codes,
  per-class rate limits, OpenAPI from the same schemas (ADR-0006).
- The impact score is computed, not written by an LLM; v0.1 scores are not migrated.
- Documents are versioned and cite their evidence; v0.1 documents are imported read-only.

### Removed

- v0.1 public dev login that accepted any email (the development-only dev login is a 404 in
  production builds).
- `/api/auth/me` and the `x-user-id` header.
- Plaintext provider tokens: v0.1 OAuth tokens are dropped by migration; v2 tokens are AES-256-GCM
  encrypted with versioned keys (ADR-0005).
- The `impact_scores_legacy` table (v0.1 LLM-generated scores), dropped in `drop_legacy`.
- `KPI` document type (never used).

### Security

- Strict nonce-based CSP, HSTS, frame and referrer protections; CORS allow-list; helmet.
- Per-user query scoping enforced by a test; webhook signature checks with per-IP caps.
- Production refuses example or missing secrets; logs and error reports carry no tokens, emails,
  headers or bodies.
- `npm audit` and gitleaks in CI; Dependabot for npm, Actions and container images.
- Full review: [`docs/v2/qa/SECURITY_REPORT.md`](docs/v2/qa/SECURITY_REPORT.md).

### Upgrading from v0.1.0

v0.1 databases upgrade **in place** through the committed migrations
([DATA_MODEL_V2 §5](docs/v2/blueprint/DATA_MODEL_V2.md#5-migration-plan-from-v010)).

1. **Back up:** `pg_dump -Fc "$DATABASE_URL" > devimpact-v0.1.dump`.
2. **Baseline** a database created with v0.1's `prisma db push` once (from `apps/api`):
   `npx prisma migrate resolve --applied 20261109075145_init`.
3. **Configure** the new required variables (`.env.example`): `BETTER_AUTH_SECRET`,
   `TOKEN_ENCRYPTION_KEYS`, `TOKEN_ENCRYPTION_ACTIVE_KEY`, `OAUTH_STATE_SECRET`,
   `UNSUBSCRIBE_TOKEN_SECRET`, the sign-in providers and the GitHub App (`docs/SETUP_OAUTH.md`).
4. **Migrate:** deploy v2.0.0 (the `migrate` role / pre-deploy step) or run `npm run db:deploy`.
   What the migrations do to existing data:
   - users get settings rows (time zone UTC) and keep their ids; they sign in again with GitHub or
     Google;
   - v0.1 GitHub OAuth tokens are **deleted**; those integrations keep their data and show _Needs
     reconnection_ until the user connects the GitHub App;
   - commits, pull requests and reviews are kept and attached to repositories; v0.1 "stub" PRs are
     marked and replaced by the first v2 sync;
   - v0.1 documents become read-only version 1 of imported documents;
   - v0.1 impact scores are dropped (they were LLM-generated); v2 scores are computed on demand.
5. **Link legacy accounts:** v0.1 emails are unverified, so automatic linking is refused. After
   confirming ownership out of band, run `legacy:verify-email` (`docs/OPERATIONS.md` → Admin tasks).
6. **Verify:** `/api/health` is ready, sign in, reconnect GitHub, run a sync; the dashboard fills
   within minutes.

## [0.1.0]

The original prototype (untagged): Next.js 14 and NestJS with GitHub OAuth data access, a public
dev login, LLM-written impact scores and single-shot AI documents. Audited in Phase 01
([`docs/v2/audit/AUDIT_REPORT.md`](docs/v2/audit/AUDIT_REPORT.md)).

[Unreleased]: https://github.com/dhairyapatel02/ai_/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/dhairyapatel02/ai_/releases/tag/v2.0.0

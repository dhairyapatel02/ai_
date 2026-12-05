# DevImpact API

REST API served by `apps/api` (NestJS 11) under the `/api` prefix. The binding contract — every
request and response shape, error code, rate-limit class and pagination rule — is
[`docs/v2/blueprint/API_CONTRACT_V2.md`](v2/blueprint/API_CONTRACT_V2.md).

## OpenAPI

The API generates an OpenAPI 3.1 document from the same Zod schemas it validates with
(`apps/api/src/openapi/`). Outside production:

- Swagger UI: `http://localhost:4000/api/docs`
- JSON: `http://localhost:4000/api/docs/openapi.json`

Production does not serve `/api/docs`. To read the schema for a production version, run that
version locally (`npm run dev:api`) and open the URLs above.

## Conventions

- **Authentication.** Every route needs `Authorization: Bearer <jwt>` except the health checks,
  the signature-gated provider webhooks and `POST /notifications/unsubscribe`. The web app mints
  the JWT (`GET /api/auth/token` on the **web** origin, EdDSA, 15 minutes); the API verifies it
  against `${WEB_URL}/api/auth/jwks` (ADR-0003). The API sets no cookies.
- **Envelope.** `{ "success": true, "data": …, "meta"?: … }` or
  `{ "success": false, "error": { "code", "message", "details"?, "requestId" } }`, with real
  HTTP status codes. Error codes are listed in the OpenAPI `info.description`.
- **Validation.** Bodies, queries and params are parsed with the shared Zod schemas
  (`packages/shared/src/api/`). Invalid input → `400 VALIDATION_ERROR` with field details.
  Bodies are capped at 256 KB (webhooks: 25 MB raw).
- **Pagination.** Cursor based: `?limit=&cursor=`, `meta.nextCursor`. Some lists add `meta.total`.
- **Periods.** `?period=month:2026-10 | quarter:2026-Q4 | half:2026-H2 | year:2026 |
  custom:2026-10-01..2026-11-15`, resolved in the user's time zone. Invalid → `400 INVALID_PERIOD`.
- **Rate limits.** Fixed windows in Redis, per user (per IP for public routes)
  (`apps/api/src/throttle/rate-limit.ts`): `default` 300/min (`RATE_LIMIT_DEFAULT_PER_MINUTE`),
  `public` 60/min, `ai` 10/min + 60/day, `sync` 6/h, `destructive` 5/h, `export` 30/h,
  `data-export` 3/day. Webhooks are not throttled. Exceeded → `429 RATE_LIMITED` with
  `Retry-After`.
- **Tracing.** Every response carries `X-Request-Id` and `X-Trace-Id`; send a W3C `traceparent`
  to join an existing trace.
- **CORS.** Only the origins in `WEB_URL` (comma-separated) are allowed; no credentials.

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` · `/api/health/live` | Readiness (Postgres + Redis; 503 while draining) · liveness with `version` (public) |
| GET · PATCH · DELETE | `/api/me` | User, settings, entitlements, integrations · update name · delete the account (`{ confirmEmail }`) |
| GET · PATCH | `/api/me/settings` | Settings (IANA time zone, role, level, notifications, privacy) |
| GET | `/api/me/entitlements` | Plan limits |
| GET | `/api/me/usage?month=` | AI usage against the monthly quota, tokens, estimated cost |
| GET | `/api/me/export` | Every record you own as a JSON download (3 a day) |
| GET · POST | `/api/achievements` | Achievements journal (`period`, `category`, `q`; cursor, total) · add |
| GET · PATCH · DELETE | `/api/achievements/:id` | One achievement · update · delete |
| GET · POST | `/api/goals` | Goals with engine progress (`status`) · add |
| GET · PATCH · DELETE | `/api/goals/:id` | One goal with its achievements · update · delete |
| POST | `/api/notifications/unsubscribe` | Public: unsubscribe with a signed email token (RFC 8058 one-click) |
| POST | `/api/notifications/digest/preview` | Last week's digest (subject, HTML, text); nothing is sent |
| GET | `/api/integrations` · `/api/integrations/:id` | Integrations (tokens are never returned) |
| GET | `/api/integrations/providers` | Providers this server can connect (+ GitLab instances) |
| POST | `/api/integrations/github/connect` · `/callback` | GitHub App install/authorize URL (signed state, PKCE) · code exchange |
| POST | `/api/integrations/:provider/connect` · `/callback` | GitLab, Jira, Linear OAuth |
| POST | `/api/integrations/:id/reconnect` | Authorize again |
| PATCH | `/api/integrations/:id` | Jira story points field |
| DELETE | `/api/integrations/:id?purgeData=` | Disconnect (revoke where possible; keep or purge data) |
| GET · POST | `/api/integrations/:id/identities` | Linked identities · add a commit email |
| DELETE | `/api/integrations/:id/identities/:identityId` | Remove a linked identity |
| POST | `/api/sync` | Queue a sync (202; 409 while one runs or when reconnection is needed) |
| GET | `/api/sync/status` · `/api/sync/runs` · `/api/sync/runs/:id` | Current state and progress · history · one run |
| GET · PATCH | `/api/repos` | Repositories · bulk include/exclude |
| PATCH | `/api/repos/:id` | Include/exclude one repository (KPIs recompute) |
| POST | `/api/repos/:id/purge` | Delete a repository's synced activity |
| POST | `/api/webhooks/github` · `/gitlab` · `/jira` · `/linear` | Provider webhooks (public, HMAC/token, idempotent, 202) |
| GET | `/api/metrics/definitions` | Metric catalogue, versions and score bands |
| GET | `/api/metrics/overview?period=` | Stat cards with deltas, impact summary, freshness |
| GET | `/api/metrics/kpis?period=` | KPI sections (value, n, status, delta, evidence) |
| GET | `/api/metrics/timeseries?metric=&interval=` | One metric per day/week/month |
| GET | `/api/metrics/heatmap?from=&to=` | Daily activity counts (≤ 366 days) |
| GET | `/api/metrics/repos` · `/trends` · `/evidence` · `/providers` | Per repository · N-period trends · evidence records · per source |
| GET | `/api/impact?period=` · `/api/impact/history` | Deterministic impact score (`impact@2.0.0`) · monthly history |
| POST | `/api/impact/highlights` | AI narrative for a period's score (fast model, cached) |
| GET | `/api/career/timeline?year=` | The year by quarter: merged PRs, reviews, issues, milestones, achievements |
| GET | `/api/activity/feed` | Unified feed (first page carries `meta.total`) |
| GET | `/api/activity/prs?role=` · `/api/activity/prs/:id` | Authored or reviewed PRs · one PR with reviews |
| GET | `/api/activity/reviews` · `/commits` · `/commits/:id` | Your reviews · commits · one commit |
| GET | `/api/activity/issues` · `/api/activity/issues/:id` | Jira / Linear issues assigned to you |
| GET · POST | `/api/documents` | Library (`type`, `q`, `sort`, `status`; cursor) · create (200 cache hit, 201 pending + `streamUrl`) |
| POST | `/api/documents/preview-evidence` | Evidence and engine metrics a document would use (no AI) |
| GET · PATCH · DELETE | `/api/documents/:id` | Document + version + cited evidence (`?version=`) · edit (new version, 409 if stale) · delete |
| GET | `/api/documents/:id/stream` | Server-sent events: `status`, `section`, `delta`, `done` / `error` / `cancelled` (`Last-Event-ID` resume) |
| POST | `/api/documents/:id/regenerate` · `/cancel` | New version or one section · cancel a running generation |
| GET | `/api/documents/:id/versions` | Version history |
| POST | `/api/documents/:id/versions/:n/restore` | Restore a version |
| GET | `/api/documents/:id/export?format=md\|txt\|pdf\|docx&version=&citations=` | Download (export class, 30/h) |
| POST | `/api/ai/achievement-statement` | Statement for one of your PRs, commits or reviews (fast model) |
| GET | `/api/ops/metrics` | Prometheus metrics; `Authorization: Bearer $METRICS_TOKEN` (404 when unset) |
| POST | `/api/admin/session` | Single-use ticket for the queue dashboard (`ADMIN_USER_IDS` only) |
| GET | `/api/admin/queues` | Bull Board (cookie from the ticket; not mounted when `ADMIN_USER_IDS` is empty) |

Web-app routes (on the web origin, not the API): `/api/auth/*` (Better Auth, incl. `/api/auth/token`
and `/api/auth/jwks`), `GET /api/health` (liveness), `POST /api/unsubscribe/one-click` (RFC 8058, public)
and `POST /api/dev-login` (development only; 404 in production builds).

## Adding an endpoint

1. Define the request and response Zod schemas in `packages/shared/src/api/`.
2. Use them in the controller with `@ZodBody` / `@ZodQuery` / `@ZodParams` and document it with
   `@ApiDoc`.
3. Take the user from `@CurrentUser()` and scope every query by `userId` (the
   `test/unit/user-scope.spec.ts` guard fails otherwise).
4. Throw `AppException` with a code from `ERROR_CODES` for expected failures.
5. Pick a `@RateLimit()` class if `default` does not fit.
6. Add an integration test in `apps/api/test/integration/` (the generated auth test covers the 401).

# Runbooks

Operator procedures for DevImpact v2.0 (P14). Each runbook says how to **detect** the problem, how
to **diagnose** it, what to **do**, and how to **verify** recovery. They assume the production
topology in `docs/DEPLOYMENT.md` (web, API, worker, Postgres 16, Redis 7) and the P14 operations tooling:

| Tool | Where | Notes |
|---|---|---|
| Prometheus metrics | `GET /api/ops/metrics` with `Authorization: Bearer $METRICS_TOKEN` | Disabled (404) when `METRICS_TOKEN` is empty. Aggregates only: queue depth per state, sync runs in the last 24 h by status, integrations by status, Node process metrics. |
| Queue dashboard (Bull Board) | Web `/admin/queues` → API `/api/admin/queues` | Only user ids in `ADMIN_USER_IDS`; 404 for everyone else. Single-use ticket, 15-minute session cookie. Retry, clean and pause actions are same-origin only. |
| Health | `GET /api/health` (readiness: DB + Redis; 503 while shutting down), `GET /api/health/live` (liveness) | The worker writes a heartbeat file (`WORKER_HEARTBEAT_FILE`) every 10 s for its container healthcheck. |
| Error tracking | `SENTRY_DSN` (API, worker, web server), `NEXT_PUBLIC_SENTRY_DSN` (browser) | Scrubbed: no tokens, emails, headers, bodies or query strings. |
| Logs | pino JSON on stdout | Each request has a `requestId` (echoed as `X-Request-Id`). Tokens and secrets are redacted (P14 log-grep test). |

## Dashboard panels and alert rules

The PRD targets (§7) map to these panels. The source is `/api/ops/metrics` (Prometheus), the
pino request log (`responseTime`, `res.statusCode`, `traceId`), the error tracker, or a read-only
SQL query on a replica. Thresholds are starting points; tune them after two weeks of production
traffic.

| Panel | Source | Alert (page unless noted) | Runbook |
|---|---|---|---|
| Sync success rate (24 h) | `devimpact_sync_runs_24h{status}`: `SUCCEEDED / (SUCCEEDED + PARTIAL + FAILED)` | < 0.99 for 30 min | [sync-failures](sync-failures.md) |
| Sync queue backlog | `devimpact_queue_jobs{queue="sync",state="waiting"}` | Growing for 15 min while `active` is at worker concurrency | [sync-failures](sync-failures.md) |
| Job failures per queue | `devimpact_queue_jobs{state="failed"}` for sync, metrics, ai, email, maintenance | +50 in 1 h on any queue (ticket); `maintenance` failed at all (ticket) | per queue |
| Integrations needing reconnection | `devimpact_integrations{status="needs_reauth"}` | +20 within 1 h | [token-revocation-spike](token-revocation-spike.md) |
| Provider rate-limit headroom | `sync_runs.rate_limit_remaining` (last value per integration) and runs in `WAITING_RATE_LIMIT` | > 10 % of runs paused for rate limits in 1 h (ticket) | [sync-failures](sync-failures.md) |
| API request rate, latency, errors | Request log: count, p95 `responseTime` by route, share of 5xx | p95 > 300 ms for 15 min on `/api/metrics/*`; 5xx > 1 % for 5 min | logs + error tracker by `traceId` |
| Unexpected errors | Error tracker (API, worker, web server, browser), grouped by release | New issue in a release; > 20 events in 10 min | by `traceId` |
| AI tokens and cost per day | `ai_usage`: `sum(input_tokens + output_tokens)`, `sum(cost_micro_usd) / 1e6` per day and model | Daily cost > 150 % of the 7-day average (ticket) | [ai-outage](ai-outage.md) |
| AI failure rate | `ai_usage.status <> 'SUCCEEDED'` share per hour, `error_code` breakdown | > 10 % for 15 min | [ai-outage](ai-outage.md) |
| Liveness and readiness | `GET /api/health/live`, `GET /api/health`, worker heartbeat file | 3 failed probes in a row | restart; then [db-restore](db-restore.md) if the database is the cause |
| Process health | `devimpact_api_*` defaults: event-loop lag, heap, CPU | Event-loop lag p99 > 200 ms for 10 min (ticket) | — |

**Errors reach the tracker (verified in P14, 2026-12-05).** The API and worker reporters, using
the real `@sentry/node` 11.23.0 transport, sent one event each to a local fake ingest endpoint
(the DSN pointed at `127.0.0.1`). So did the browser reporter: `@sentry/browser` bundled with
`NEXT_PUBLIC_SENTRY_DSN`, run in Chromium. Each event carried the role tag, environment, release
and user id only. A GitHub-style token and an email address in the error message arrived as
`[GITHUB_TOKEN]` and `[EMAIL]`. There was no `request` object and no server name. The web server
hook (`instrumentation.ts`) uses the same `@sentry/node` SDK and the same scrubber
(`scrub.test.ts`). P15 repeats the check against the real project DSN on staging.

## Runbooks

| Runbook | Use when |
|---|---|
| [sync-failures.md](sync-failures.md) | Sync success rate below 99 %, runs stuck, users report stale data |
| [ai-outage.md](ai-outage.md) | Document generation fails, Anthropic outage or rate limits, quota complaints |
| [token-revocation-spike.md](token-revocation-spike.md) | Many integrations flip to `NEEDS_REAUTH` at once |
| [db-restore.md](db-restore.md) | Data loss or corruption; restoring a backup (drilled in P14) |
| [token-key-rotation.md](token-key-rotation.md) | Rotating `TOKEN_ENCRYPTION_KEYS` (scheduled or after a suspected leak) |

Hosting-specific steps (backups, alert routing, DNS, rollback) are in
[`docs/DEPLOYMENT.md`](../DEPLOYMENT.md) and [`docs/OPERATIONS.md`](../OPERATIONS.md); the alert
rules above ship as Prometheus rules in
[`deploy/monitoring/alerts.yml`](../../deploy/monitoring/alerts.yml).

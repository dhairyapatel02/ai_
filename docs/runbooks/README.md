# Runbooks

Operator procedures for DevImpact v2.0 (P14). Each runbook says how to **detect** the problem, how
to **diagnose** it, what to **do**, and how to **verify** recovery. They assume the production
topology in the README (web, API, worker, Postgres 16, Redis 7) and the P14 operations tooling:

| Tool | Where | Notes |
|---|---|---|
| Prometheus metrics | `GET /api/ops/metrics` with `Authorization: Bearer $METRICS_TOKEN` | Disabled (404) when `METRICS_TOKEN` is empty. Aggregates only: queue depth per state, sync runs in the last 24 h by status, integrations by status, Node process metrics. |
| Queue dashboard (Bull Board) | Web `/admin/queues` → API `/api/admin/queues` | Only user ids in `ADMIN_USER_IDS`; 404 for everyone else. Single-use ticket, 15-minute session cookie. Retry, clean and pause actions are same-origin only. |
| Health | `GET /api/health` (readiness: DB + Redis; 503 while shutting down), `GET /api/health/live` (liveness) | The worker writes a heartbeat file (`WORKER_HEARTBEAT_FILE`) every 10 s for its container healthcheck. |
| Error tracking | `SENTRY_DSN` (API, worker, web server), `NEXT_PUBLIC_SENTRY_DSN` (browser) | Scrubbed: no tokens, emails, headers, bodies or query strings. |
| Logs | pino JSON on stdout | Each request has a `requestId` (echoed as `X-Request-Id`). Tokens and secrets are redacted (P14 log-grep test). |

| Runbook | Use when |
|---|---|
| [sync-failures.md](sync-failures.md) | Sync success rate below 99 %, runs stuck, users report stale data |
| [ai-outage.md](ai-outage.md) | Document generation fails, Anthropic outage or rate limits, quota complaints |
| [token-revocation-spike.md](token-revocation-spike.md) | Many integrations flip to `NEEDS_REAUTH` at once |
| [db-restore.md](db-restore.md) | Data loss or corruption; restoring a backup (drilled in P14) |
| [token-key-rotation.md](token-key-rotation.md) | Rotating `TOKEN_ENCRYPTION_KEYS` (scheduled or after a suspected leak) |

Hosting-specific steps (backups schedule, alert routing, DNS) are P15 work; these runbooks name
what to check, not a vendor console.

# Operations

How to run DevImpact v2.0 day to day: monitoring, alerts, runbooks, email deliverability and the
admin tasks. Deployment, releases, rollback and the post-deploy checks are in
[`DEPLOYMENT.md`](DEPLOYMENT.md).

## Where to look

| Need | Where |
| --- | --- |
| Runbooks (detect → diagnose → act → verify) | [`docs/runbooks/`](runbooks/README.md) |
| Dashboard panels and their alert thresholds | [`docs/runbooks/README.md` → Dashboard panels and alert rules](runbooks/README.md#dashboard-panels-and-alert-rules) |
| Prometheus alert rules (`promtool check rules` passes) | [`deploy/monitoring/alerts.yml`](../deploy/monitoring/alerts.yml) |
| Prometheus scrape example | [`deploy/monitoring/prometheus.example.yml`](../deploy/monitoring/prometheus.example.yml) |
| Metrics endpoint | `GET /api/ops/metrics`, `Authorization: Bearer $METRICS_TOKEN` (404 when unset) |
| Queue dashboard (Bull Board) | web `/admin/queues` (user ids in `ADMIN_USER_IDS` only) |
| Health | `GET /api/health` (readiness: Postgres + Redis, 503 while draining), `GET /api/health/live` (liveness + version); web `GET /api/health` |
| Errors | Sentry (API, worker, web server, browser), grouped by release; scrubbed |
| Logs | JSON on stdout (pino): Render → service → Logs; Vercel → Logs; self-hosted → `docker compose -f docker-compose.prod.yml logs -f api worker` (rotated, 10 MB × 5) |
| Performance baseline | [`docs/v2/qa/PERF_REPORT.md`](v2/qa/PERF_REPORT.md) |
| Security review | [`docs/v2/qa/SECURITY_REPORT.md`](v2/qa/SECURITY_REPORT.md) |

Every request has a `requestId` (`X-Request-Id`) and a trace id (`X-Trace-Id`, from W3C
`traceparent`) that follows it into queued jobs. Both appear in every log line and error report.
Search by the request id the user sees on an error screen.

## Runbooks

| Runbook | Use when |
| --- | --- |
| [sync-failures](runbooks/sync-failures.md) | Sync success rate below 99 %, runs stuck, stale data |
| [ai-outage](runbooks/ai-outage.md) | Document generation fails, Anthropic outage or rate limits, quota complaints |
| [token-revocation-spike](runbooks/token-revocation-spike.md) | Many integrations flip to *Needs reconnection* |
| [db-restore](runbooks/db-restore.md) | Data loss or corruption; restore drill |
| [token-key-rotation](runbooks/token-key-rotation.md) | Rotating `TOKEN_ENCRYPTION_KEYS` |

## Alert routing

`deploy/monitoring/alerts.yml` labels each rule `severity: page` or `severity: ticket`:

| Severity | Route | Response |
| --- | --- | --- |
| `page` | On-call pager (Alertmanager receiver for PagerDuty, Opsgenie or similar) | Acknowledge within 15 minutes, open the linked runbook |
| `ticket` | Team queue or chat channel | Next working day |

Alerts that do not come from Prometheus (runbooks README table): request latency and 5xx share
from the platform's log-based alerts (Render / Vercel log drains or the self-hosted log stack);
new Sentry issues per release and error spikes (Sentry alert rules → the same two routes); AI cost
and failure rate from a scheduled read-only SQL query on `ai_usage`. Uptime: an external monitor on
`https://api.<domain>/api/health` and `https://<domain>/api/health` every minute, paging after 3
failures.

Send a test alert through each route after setting it up and after every change.

## Incidents

1. Acknowledge the alert; post in the incident channel what is affected.
2. Open the runbook; find the request or trace id of a failing request.
3. If the last release is the cause: roll back ([`DEPLOYMENT.md` → Rollback](DEPLOYMENT.md#rollback)).
4. Afterwards, write a short note (impact, timeline, cause, fix, follow-ups) and file the
   follow-ups in `docs/v2/audit/ISSUES.md`.

## Email deliverability (GAP-21)

Emails: weekly digest (opt-in), "Sync problems", "Document ready". The reference setup sends with
Resend from `digest@mail.devimpact.example.com`; any SMTP provider works (`EMAIL_TRANSPORT=smtp`).

### DNS for the sending domain

Use a subdomain (`mail.<domain>`) so the main domain's reputation and DMARC policy stay separate.

| Record | Purpose | Value |
| --- | --- | --- |
| SPF (`TXT` on the provider's bounce/`MAIL FROM` domain, e.g. `send.mail.<domain>`) | Authorizes the provider to send | The `v=spf1 include:… -all` value the provider shows. Only one SPF record per name |
| DKIM (`TXT` or `CNAME` under `._domainkey.mail.<domain>`) | Signs every message | Exactly the selector and key the provider shows |
| DMARC (`TXT` on `_dmarc.mail.<domain>`) | Policy + reports | Start with `v=DMARC1; p=none; rua=mailto:dmarc@<domain>; adkim=s; aspf=s`. After two weeks of clean reports, move to `p=quarantine`, then `p=reject` |
| MX on the bounce domain | Receives bounces | As the provider shows |

Verify the domain in the provider's dashboard before the first deploy. Gmail and Yahoo require SPF,
DKIM and DMARC alignment for bulk senders; DevImpact already sends RFC 8058 one-click unsubscribe
headers (`List-Unsubscribe` + `List-Unsubscribe-Post`, handled by the web route
`/api/unsubscribe/one-click`) on every email, and every email has an unsubscribe link that works
without signing in.

### Bounces and complaints (v2.0 plan)

DevImpact v2.0 does not receive provider events itself (automatic handling is v2.1,
[ROADMAP_V2_1](v2/ROADMAP_V2_1.md)). Until then:

1. **Provider suppression on.** Keep the provider's suppression list enabled, so hard bounces and
   spam complaints are never retried. A send to a suppressed address fails in the `email` queue
   and is retried at most 3 times (BullMQ `attempts: 3`).
2. **Weekly review** (operator, 10 minutes): in the provider dashboard, check the bounce rate
   (keep < 2 %) and the complaint rate (keep < 0.1 %; Gmail's limit is 0.3 %).
3. **Complaint → stop the digest.** For each complaint the provider reports, turn that user's
   digest off: `UPDATE user_settings SET digest_enabled = false WHERE user_id = (SELECT id FROM
   users WHERE email = '<address>');`. (One-click unsubscribe from the mailbox already does this
   automatically.)
4. **Hard bounce** of a sign-in address: the user can still sign in with GitHub/Google; leave the
   account, keep the address suppressed.
5. **Above the thresholds:** set `DIGEST_ENABLED=false` on the worker (stops all digests), find
   the cause (bad list, content, DNS), fix, re-enable.

## Admin tasks

The production API image contains compiled copies of the operator scripts. Run them where the
production environment variables already are:

- Render: `devimpact-worker` → **Shell** → `node dist/cli/<script>.js …`
- Self-hosted: `docker compose -f docker-compose.prod.yml run --rm --no-deps worker node dist/cli/<script>.js …`
- Development: `npm run <script> --workspace=apps/api -- …`

| Task | Script (`dist/cli/…` / npm) | Notes |
| --- | --- | --- |
| Assign a plan (no billing in v2.0, D-014) | `set-plan.js <email> PRO\|FREE` / `plan:set` | Immediate: quotas and history window are read per request |
| Link a legacy v0.1 account (SEC-16) | `verify-legacy-email.js <email> --confirm` / `legacy:verify-email` | Only after the user proved ownership of the address out of band (for example a reply from that mailbox). Refuses users who already have a social sign-in. Then the user signs in with GitHub or Google |
| Re-encrypt tokens after a key change | `reencrypt-tokens.js` / `tokens:reencrypt` | [token-key-rotation](runbooks/token-key-rotation.md) |
| Rebuild metric snapshots | `recompute-metrics.js [email]` / `metrics:recompute` | Idempotent; the nightly job does this for the last 35 days anyway |
| Retry, clean or pause queue jobs | web `/admin/queues` | `ADMIN_USER_IDS` only |
| Plan limits | `ENTITLEMENTS_JSON` | FREE: 12-month history, 15 generations + 100 quick actions a month, 2 sources; PRO: 36 months, 150, 1,000, 4 |

**Webhook redelivery:** a redelivered GitHub delivery keeps its `X-GitHub-Delivery` id and is
acknowledged as a duplicate (`webhook_deliveries`, kept 14 days). To process it again, delete its
row first. A daily sync catches up anything a lost webhook missed.

## Configuration reference (operations)

Every setting is optional; unset means off or the safe default. Full list: `.env.example` →
Operations.

| Setting | Default | What it does |
| --- | --- | --- |
| `METRICS_TOKEN` | unset (404) | Enables `/api/ops/metrics` for `Bearer <token>` (24+ characters) |
| `ADMIN_USER_IDS` | unset (not mounted) | Comma-separated user ids allowed to use the queue dashboard |
| `TRUST_PROXY_HOPS` | `0` (`1` in `render.yaml` and `docker-compose.prod.yml`) | Reverse proxies in front of the API; check it after deploy ([DEPLOYMENT.md](DEPLOYMENT.md#post-deploy-checks-p14-must-do-list)) |
| `SHUTDOWN_GRACE_MS` | `25000` | On SIGTERM: readiness 503, connections drain, jobs finish |
| `RETENTION_*`, `RETENTION_ENABLED` | DATA_MODEL_V2 §6 | Daily retention job (sync runs 90 days / 200 per integration, webhook deliveries 14 days, digest deliveries 365 days, AI usage and old scores 13 months, expired sessions + 7 days) |
| `WEBHOOK_INVALID_SIGNATURES_PER_MINUTE` | `30` | Per-IP cap on bad webhook signatures |
| `WEBHOOK_SYNC_COOLDOWN_SECONDS` | `300` | Webhook bursts → one sync + one trailing sync per integration |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` | off | Server-side error tracking |
| `NEXT_PUBLIC_SENTRY_DSN` (+ `_ENVIRONMENT`, `_RELEASE`) | off | Browser error tracking (build time) |
| `DATABASE_POOL_MAX` | `20` (`10` in the deploy configs) | Connections per API or worker process |
| `DIGEST_ENABLED` | `true` | `false` stops all weekly digests |
| `QUEUE_PREFIX` | `devimpact` | Use a distinct prefix per environment sharing one Redis |

## Performance checks

```bash
npm run db:seed:heavy
```

```bash
npx tsx apps/api/test/perf/load-test.ts --rate 50 --duration 30
```

```bash
LH_COOKIE='__Secure-better-auth.session_token=…' npm run perf:lighthouse -- http://localhost:3000 lighthouse-out
```

`perf:lighthouse` exits 1 when a page exceeds the JS budget (420 kB compressed; 580 kB on the
dashboard and impact pages).

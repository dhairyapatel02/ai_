# Runbook: sync failures

**Target:** ≥ 99 % of finished sync runs succeed over 24 hours (PRD §8). `PARTIAL` counts as a
failure for the target; `CANCELLED` (user disconnected mid-run) and `TARGETED` runs (one PR or
issue refreshed after a webhook) are excluded.

## Detect

- **Metric:** `devimpact_sync_runs_24h{status=...}` from `/api/ops/metrics`. Success rate =
  `SUCCEEDED / (SUCCEEDED + PARTIAL + FAILED)`. Alert below 0.99 for 30 minutes.
- **Queue depth:** `devimpact_queue_jobs{queue="sync",state="waiting"}` growing for 15 minutes
  while `active` stays at the worker concurrency means the worker is saturated or stuck.
- **Integrations:** a jump in `devimpact_integrations{status="needs_reauth"}` → use
  [token-revocation-spike.md](token-revocation-spike.md) instead.
- **Users:** "synced N hours ago" in the app header; the Integrations page lists each run with its
  stage, counts and errors.

## Diagnose

1. **Which provider?** Group recent failures:
   ```sql
   SELECT i.provider, r.status, r.error_code, count(*)
   FROM sync_runs r JOIN integrations i ON i.id = r.integration_id
   WHERE r.finished_at > now() - interval '24 hours' AND r.kind <> 'TARGETED'
   GROUP BY 1, 2, 3 ORDER BY 4 DESC;
   ```
2. **What failed?** `sync_runs.errors` holds `[{ stage, repo?, code, message, at }]` per run; the
   worker log has the same events with the run id (search `syncRunId`).
3. **Common causes:**

   | Symptom | Likely cause | Notes |
   |---|---|---|
   | Many runs in `WAITING_RATE_LIMIT` | Provider rate limit (GitHub 5,000 req/h per installation, GitLab.com 2,000 req/min, Linear 1,500 req/h) | Expected: runs resume at `resume_at` from their checkpoint. Only a problem if `resume_at` is in the past and the run did not resume. |
   | `PARTIAL` with per-repo errors | One repository archived, deleted or no longer accessible to the app | The rest of the data is saved. The user sees "No longer accessible to the app" with Manage on GitHub. |
   | `FAILED` with `UPSTREAM_UNAVAILABLE` | Provider outage or 5xx | Check the provider's status page. Requests retry `PROVIDER_REQUEST_RETRIES` times (default 2) with a `PROVIDER_REQUEST_TIMEOUT_MS` timeout. |
   | `FAILED` with `INTERNAL` | Bug, DB error or unexpected payload | Error tracking has the stack trace (tag `syncRunId`). |
   | Runs stuck in `RUNNING` | Worker crashed or was killed mid-job | BullMQ detects the stalled job (lost lock) and runs it again; the job resumes from the run's `checkpoint`. Transient failures retry 3 times with exponential backoff from 30 s. |
   | Integration status `error` | 3 consecutive `FAILED` runs | It keeps its schedule; the next successful run sets it back to `active`. |

4. **Worker healthy?** Check the worker container healthcheck (heartbeat file age < 30 s), its
   memory, and the Bull Board `sync` queue for failed jobs and their stack traces.

## Act

- **Provider outage:** nothing to do. Each integration syncs once per 24 hours at a jittered slot
  (plus webhooks and **Sync now**); each run fetches from the last successful cursor, so the next
  run after the outage catches up and no data is lost.
- **Rate limits:** rate limits are per account, and a limited run parks in `WAITING_RATE_LIMIT`
  without holding a worker slot, so other accounts proceed. If the `sync` queue still backs up,
  add worker replicas (each has its own concurrency).
- **Stuck jobs:** in Bull Board, retry the failed job (same-origin action) or remove a job whose
  integration is disconnected. Never delete `sync_runs` rows by hand: retention keeps the latest
  successful run per integration on purpose.
- **Bug (`INTERNAL`):** fix forward. After the deploy, users can press **Sync now** (rate-limited);
  the next scheduled run also retries.
- **Manual re-sync for one integration** (support case): the user's **Sync now** button, or as an
  admin retry the integration's last failed `sync` job in Bull Board.

## Verify

- Success rate back above 0.99 on the next scrape covering new runs.
- `sync` queue `waiting` back near 0; no runs in `WAITING_RATE_LIMIT` with `resume_at` in the past.
- For an affected user: Integrations page shows a new successful run; KPIs recompute within about
  a minute (the `metrics` queue drains).

# Runbook: database restore

Postgres 16 holds everything that matters (Redis holds only queues, caches, rate-limit counters and
short-lived sessions for the queue dashboard). Backups (target: **7 daily + 4 weekly**, encrypted
at rest, DATA_MODEL_V2 §6): on the managed setup, Render Postgres backups for the plan (restore into
a new database from the dashboard); self-hosted, the `backup` profile of `docker-compose.prod.yml`
(nightly `pg_dump -Fc` to `./backups`, `BACKUP_KEEP_DAYS`) plus an off-host copy
(`docs/DEPLOYMENT.md`). This runbook restores a
logical dump or a provider snapshot, and was drilled in P14.

## P14 drill (2026-12-04)

Heavy seed database (34 MB, 24 users, 17,367 commits, 14,599 PRs, 7,574 reviews, 556 snapshots,
10 migrations):

| Step | Result |
|---|---|
| `pg_dump --format=custom --no-owner --no-acl` | 2.0 MB in 0.43 s |
| `pg_restore -j 4 --exit-on-error` into a fresh database | 0.36 s, exit 0 |
| Row counts (users, commits, PRs, reviews, snapshots, migrations) | identical |
| `md5(string_agg(id || sha))` over commits | identical |
| `npx prisma migrate status` against the restore | up to date |

## Restore

1. **Decide the target time** and announce maintenance. Data written after the backup is lost;
   it is re-fetched from the providers by the next syncs (each sync starts from the restored
   cursor), but generated documents and settings changes after the backup are not recoverable.
2. **Stop writers:** scale the worker to 0, then the API (readiness turns 503 and connections drain
   within `SHUTDOWN_GRACE_MS`). The web app can stay up; it shows errors until the API returns.
3. **Restore into a new database** (never over the live one):
   ```bash
   createdb -h "$HOST" -U "$ADMIN" devimpact_restore
   pg_restore -h "$HOST" -U "$ADMIN" -d devimpact_restore -j 4 --no-owner --no-acl --exit-on-error backup.dump
   ```
   For a provider snapshot, restore it to a new instance instead.
4. **Check it:**
   ```bash
   DATABASE_URL=postgresql://…/devimpact_restore npx prisma migrate status --schema apps/api/prisma/schema.prisma
   psql … -c "SELECT count(*) FROM users; SELECT max(finished_at) FROM sync_runs WHERE status = 'SUCCEEDED';"
   ```
   If the backup predates the deployed release, run `npm run db:deploy` against it (migrations are
   forward-only and additive).
5. **Switch:** point `DATABASE_URL` of the API and the worker at the restored database (or rename
   databases), start the API, check `GET /api/health`, then start the worker.
6. **Flush derived Redis state** that refers to rows that may no longer exist:
   `metrics-pending:*`, `metrics-data-version:*` and the BullMQ `metrics` queue (recomputes are
   re-enqueued by the next syncs). Leave `rl:*` rate-limit keys alone.
7. **Keys:** the restore needs the same `TOKEN_ENCRYPTION_KEYS` that encrypted its tokens. If keys
   were rotated after the backup, keep the old version in the list until `tokens:reencrypt` reports
   0 remaining (see [token-key-rotation.md](token-key-rotation.md)).

## Verify

- `GET /api/health` 200; the worker heartbeat is fresh.
- A sample of users: dashboard loads, a manual **Sync now** succeeds, KPIs recompute.
- `devimpact_sync_runs_24h` success rate ≥ 0.99 over the next scheduled runs.
- Accounts deleted after the backup come back with it. Find them in the API request log
  (`DELETE /api/me` with status 202 since the backup time; each entry carries `userId`) and delete
  them again, so a restore never resurrects a deleted account. Do the same for disconnects with
  purged data (`DELETE /api/integrations/:id?purgeData=true`).

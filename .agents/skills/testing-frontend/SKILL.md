---
name: testing-devimpact-frontend
description: Run and test the DevImpact v2.0 stack locally (API, worker, web) with seeded demo data, the AI and provider fakes, the E2E suites and the production compose stack. Use when verifying UI pages, API wiring, or running the unit/integration/E2E/smoke suites.
---

# Testing DevImpact locally

All commands run from the repo root. Requires Node 22 (`.nvmrc`). The root `.env` is read
automatically by the API, worker, Prisma CLI, seed script and Next.js — never export it.
Contributor guide with the full test matrix: `docs/CONTRIBUTING.md`.

## One-time setup

```bash
npm ci                                  # also builds packages/shared + generates Prisma client
cp .env.example .env                    # defaults work; no GitHub/Anthropic keys needed
docker compose up -d postgres redis     # or native pg/redis in a cloud container (below)
npm run db:deploy                       # apply committed migrations
npm run db:seed                         # demo@devimpact.dev with ~9 months of data
```

Cloud-container notes: PostgreSQL 16 and `redis-server` are installed natively. After a container
restart they are stopped: `pg_ctlcluster 16 main start` and `redis-server --daemonize yes`. Create
role/db `devimpact` (password `devimpact_password`) plus `devimpact_test` once. Docker's daemon may
need `dockerd > /tmp/dockerd.log 2>&1 &`; Docker builds there need the agent proxy CA injected into
the build (sandbox-only; never commit that).

## Run the apps

```bash
npm run dev:api      # http://localhost:4000/api  (GET /api/health, OpenAPI at /api/docs)
npm run dev:web      # http://localhost:3000
```

Pages redirect to `/sign-in`. With `ENABLE_DEV_LOGIN=true` (default in `.env.example`, a 404 in
production builds) click **Sign in as demo@devimpact.dev**, or script it:
`POST http://localhost:3000/api/dev-login {"email":"demo@devimpact.dev"}` sets the session cookie
(Playwright: `page.request.post('/api/dev-login', { data: {} })`). The API needs
`Authorization: Bearer <jwt>`: get one with `GET /api/auth/token` using that cookie. In tests,
`bearer(userId)` from `apps/api/test/utils/auth.ts` mints API tokens. The version (2.0.0) shows in
the sign-in footer and the user menu.

Fakes (tests and manual runs never call real providers):

- AI: `npm run ai:mock --workspace=apps/api` (port 4010) +
  `ANTHROPIC_BASE_URL=http://127.0.0.1:4010 ANTHROPIC_API_KEY=mock`.
- GitLab / Jira / Linear: `npm run providers:mock --workspace=apps/api` (ports 4021–4025; env in
  `playwright.config.ts`).
- The only real-provider run is `npm run eval:live` with the owner's `ANTHROPIC_API_KEY`.

## Test suites

```bash
npm run check        # lint, format, tokens, docs-sync, typecheck, unit tests, build
npm run test:int     # API integration tests (Postgres + Redis, DATABASE_URL_TEST)
npm run test:e2e     # Playwright (Chromium); needs `npm run build`, migrated + seeded DB
```

- Chromium is pre-installed in the cloud container and `@playwright/test` is pinned to match it —
  **never run `playwright install` there**. Firefox/WebKit run in CI (`e2e-browsers`);
  `E2E_CROSS_BROWSER=1` adds those projects where their browsers exist.
- Before re-running E2E against reused servers: `npm run db:seed` and flush rate-limit keys
  (`redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del`).
- Call `waitForHydration(page)` (`e2e/helpers.ts`) before clicking.
- Don't edit web files while a `next dev` E2E run is going (hot reload breaks the run).
- Traces are off by default (`--trace on` to debug one test).

## Production stack and smoke suite

```bash
docker compose -f docker-compose.prod.yml --env-file <scratch env> up -d --build --wait
```

Production refuses `.env.example` secrets: generate scratch ones (`openssl rand`). Without TLS set
`PUBLIC_SCHEME=http APP_SITE=http://localhost:8080 API_SITE=http://api.localhost:8080
HTTP_PORT=8080` and add `127.0.0.1 api.localhost` to `/etc/hosts`. Then:

```bash
SMOKE_WEB_URL=http://localhost:8080 SMOKE_API_URL=http://api.localhost:8080/api SMOKE_EXPECT_HTTPS=false SMOKE_EXPECT_VERSION=2.0.0 npx playwright test -c playwright.smoke.config.ts
```

(Unset `HTTPS_PROXY` for local targets in the cloud container.) Tear down with `down -v`, then
restart native pg/redis if you stopped them.

## Expected UI with the seeded demo account

| Path                   | Expect                                                                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| /dashboard             | Non-zero Commits, PRs merged, PRs reviewed; impact score card with a band                                                                             |
| /kpis, /kpis/impact    | KPI sections with "How is this calculated?" drawers; score + history                                                                                  |
| /activity              | Feed of PRs, reviews, commits; item drawer on click                                                                                                   |
| /career                | Year by quarter; print view at /career/print                                                                                                          |
| /documents             | Seeded documents; generation needs the AI mock (or a key)                                                                                             |
| /achievements, /goals  | Seeded journal entries and goals with progress                                                                                                        |
| /settings/integrations | GitHub (+ GitLab/Jira/Linear when configured); seeded integrations have no tokens, so Sync fails with needs-reauth/upstream errors locally — expected |
| /privacy               | Public privacy notice (also linked from the sign-in footer and Settings → Privacy)                                                                    |

## Sync engine

- Integration tests never call GitHub: `installFakeGitHub()` (`apps/api/test/utils/fake-github.ts`)
  answers OAuth, REST and GraphQL from a dataset; `connectGitHub()` + `runSync()` in
  `test/utils/github-fixtures.ts` run a sync in-process.
- Tests use the BullMQ prefix `devimpact-test`, so a running dev worker never picks up their jobs.
  Inspect the live schedule with `npx tsx apps/api/prisma/scripts/inspect-sync-schedule.ts`.
- Operator scripts live in `apps/api/src/cli/` (`npm run plan:set|legacy:verify-email|tokens:reencrypt|metrics:recompute --workspace=apps/api`; `node dist/cli/*.js` in the image).

## Gotchas

- Never touch `apps/web/src/styles/tokens.css` casually: `npm run check:tokens` guards contrast
  and the docs copy.
- After editing `docs/PRIVACY.md` run `npm run sync:privacy` (CI checks it).
- Ports: API 4000 (`API_PORT`), web 3000 (`next dev --port`), production web build in E2E 3001.
  Kill leftovers with `pkill -f next-server; pkill -f dist/main.js`.
- `prisma migrate reset` asks AI agents for explicit user consent; drop/recreate the scratch
  database with `psql` and run `npm run db:deploy` instead when working autonomously.

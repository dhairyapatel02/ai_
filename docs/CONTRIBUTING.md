# Contributing

Thanks for helping. This guide covers the development setup, the checks every change must pass,
the tests, and the conventions. Architecture: [`ARCHITECTURE.md`](ARCHITECTURE.md). API rules:
[`API.md`](API.md).

## Development setup

Requirements: Node.js 22 (`nvm use` reads `.nvmrc`) and npm 10, Docker (or local PostgreSQL 16 and
Redis 7). No GitHub or Anthropic account is needed: the seed data and the dev login cover local
work.

```bash
git clone https://github.com/dhairyapatel02/ai_.git && cd ai_ && npm ci
```

```bash
cp .env.example .env
```

```bash
docker compose up -d postgres redis
```

```bash
npm run db:deploy && npm run db:seed
```

Then in two terminals:

```bash
npm run dev:api
```

```bash
npm run dev:web
```

Open http://localhost:3000 and click **Sign in as demo@devimpact.dev** (shown only in
development with `ENABLE_DEV_LOGIN=true`). The API's OpenAPI UI is at http://localhost:4000/api/docs.

- `npm ci` builds `packages/shared` and generates the Prisma client (`scripts/postinstall.mjs`).
- Every process reads the **root** `.env`. Both apps exit at startup with a readable message when a
  variable is missing or malformed.
- The API fetches the web app's JWKS to verify tokens, so run both.
- The API processes queue jobs itself by default (`RUN_WORKER_IN_API=true`). To run the worker
  separately like production, set it to `false` and run `npm run dev:worker`.
- `npm run db:reset` drops everything, re-applies migrations and re-seeds.
  `npm run db:seed:heavy` adds a 12-month heavy user for performance work.
- AI without a key: `npm run ai:mock --workspace=apps/api` (port 4010), then
  `ANTHROPIC_BASE_URL=http://127.0.0.1:4010 ANTHROPIC_API_KEY=mock`.
- GitLab / Jira / Linear without accounts: `npm run providers:mock --workspace=apps/api`
  (ports 4021–4025; `playwright.config.ts` shows the variables).

### Whole stack in Docker

```bash
docker compose up --build
```

Starts Postgres, Redis, a one-shot `migrate`, the API, the worker and a production web build.
Compose supplies public, local-only default secrets; never expose this stack. The production build
has no dev login, so configure GitHub or Google sign-in (`SETUP_OAUTH.md`) or use `npm run dev:web`.

### Changing the database schema

Edit `apps/api/prisma/schema.prisma`, then:

```bash
npm run db:migrate -- --name describe_your_change
```

Commit the generated migration. Migrations must stay backward compatible for one release
(expand → migrate → contract), because the previous API version runs while the new one migrates.
A new model that holds user data must be added to the data export (`apps/api/src/me/data-export.service.ts`)
and the account deletion path; `account-data.int-spec.ts` fails otherwise. If the web app needs a
new table, grant it in `deploy/sql/web-role.sql`.

### Webhooks locally

GitHub cannot reach `localhost`. Forward deliveries with smee:

```bash
npx smee-client --url https://smee.io/<your-channel> --target http://localhost:4000/api/webhooks/github
```

Or sign a fixture yourself:

```bash
BODY=$(cat apps/api/test/fixtures/github/webhooks/pull_request.edited.json)
SIG="sha256=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$GITHUB_WEBHOOK_SECRET" -hex | sed 's/^.* //')"
curl -i -X POST http://localhost:4000/api/webhooks/github -H 'content-type: application/json' -H 'x-github-event: pull_request' -H "x-github-delivery: $(uuidgen)" -H "x-hub-signature-256: $SIG" --data "$BODY"
```

## Checks

Run before every pull request:

```bash
npm run check
```

| Command | What it does |
| --- | --- |
| `npm run check` | Everything below except integration and E2E tests, plus the build |
| `npm run lint` | ESLint (flat config, type-aware) |
| `npm run format` / `format:check` | Prettier |
| `npm run check:tokens` | WCAG contrast of every design-token pair; app and docs `tokens.css` in sync |
| `npm run check:docs-sync` | The in-app privacy notice matches `docs/PRIVACY.md` (`npm run sync:privacy` fixes it); staging and production Render Blueprints match |
| `npm run typecheck` | `tsc --noEmit` for every workspace and the E2E files |
| `npm test` | Unit tests: API (Jest, incl. mocked AI evals), web (Vitest + Testing Library), shared (Vitest) |
| `npm run test:int` | API integration tests against real Postgres and Redis |
| `npm run test:e2e` | Playwright against the built apps |

## Tests

**Integration tests** use the database in `DATABASE_URL_TEST` (default `devimpact_test`, truncated
between tests, migrated automatically). Create it once:

```bash
docker compose exec postgres createdb -U devimpact devimpact_test
```

```bash
npm run test:int
```

Authenticated API tests use `bearer(userId)` from `apps/api/test/utils/auth.ts`; `createTestApp()`
starts a local JWKS server, so the real JWT verification runs.

**E2E tests** need built apps and a migrated, seeded database:

```bash
npm run build && npm run db:deploy && npm run db:seed
```

```bash
npx playwright install chromium
```

```bash
npm run test:e2e
```

Playwright starts the API, the fake Anthropic API (:4010), the web app in development mode (:3000)
and the production web build (:3001, to prove the dev login is a 404), or reuses running servers.
Before re-running against reused servers, re-seed (`npm run db:seed`) and flush the rate-limit keys
(`redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del`). Wait for hydration
(`waitForHydration(page)` in `e2e/helpers.ts`) before clicking. Re-run a failing test with
`--trace on`. Firefox and WebKit run in CI (`E2E_CROSS_BROWSER=1` adds those projects locally once
their browsers are installed).

**Smoke tests for a deployed environment** (`e2e/smoke/`, also run by the release workflow):

```bash
SMOKE_WEB_URL=https://staging.devimpact.example.com SMOKE_API_URL=https://api.staging.devimpact.example.com/api npx playwright test -c playwright.smoke.config.ts
```

**Never call real providers in tests.** GitHub calls go to `*.github.invalid` hosts answered by a
fake, AI calls to a fake Messages API (`npm run ai:mock`), GitLab/Jira/Linear to
`npm run providers:mock`, email to an in-memory transport. The only exception is
`npm run eval:live`, which needs a real `ANTHROPIC_API_KEY` and writes `docs/v2/evals/REPORT.md`.

**Screenshots** (2× DPR, light and dark, desktop and mobile):
`SCREENSHOTS=1 npm run test:e2e -- e2e/screenshots-p10.spec.ts` (and the `p11`–`p13` specs) write
to `docs/v2/screenshots/`.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and push to `main`:

| Job | What |
| --- | --- |
| quality | lint, format, tokens, docs sync, typecheck, unit tests, `npm audit` (no high/critical in production dependencies) |
| secrets | gitleaks over the full history (`.gitleaksignore` holds reviewed false positives) |
| integration | API integration tests with Postgres 16 and Redis 7 |
| e2e | Chromium E2E suite |
| e2e-browsers | Firefox and WebKit on the core journeys |
| docker | builds the images; checks non-root users, no npm in the runtime image, the `migrate` role, health and version |
| docker-prod | runs `docker-compose.prod.yml` and the deployed-environment smoke suite against it |

`.github/workflows/release.yml` runs on `v*` tags ([`DEPLOYMENT.md`](DEPLOYMENT.md#releasing)).

## Conventions

- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/) (`feat(api): …`,
  `fix(web): …`, `docs: …`, `ci: …`). One logical change per commit.
- **Pull requests:** describe the change and how you tested it; keep `npm run check` green; add
  tests with the change; update the docs the change affects (they are checked against the code at
  release).
- **Dependencies:** pin exact versions and record why in `docs/v2/DECISIONS.md`. Check that
  `npm audit fix` did not raise dev tools by a major version.
- **API:** shared Zod schemas, the response envelope, user-scoped queries, `AppException` codes
  ([`API.md` → Adding an endpoint](API.md#adding-an-endpoint)).
- **Web:** no `fetch` in components (`apiClient` + TanStack Query), design tokens only (no Tailwind
  palette colours), loading/empty/error/success states for every view, axe-clean pages
  ([`docs/v2/design/DESIGN_SYSTEM.md`](v2/design/DESIGN_SYSTEM.md)).
- **Secrets:** never in the repository, logs or fixtures. Tokens in test data must be obviously
  fake.
- **Prompts:** a prompt change is a new version file in `apps/api/src/prompts/` plus refreshed eval
  recordings; `npm test` fails while recordings are for an older version.

### View tests

Web view tests mock `@/lib/api/browser` with `apps/web/test/api-mock.tsx` (a route table feeding
the real hooks and Zod schemas) and use responses captured from the seeded demo user in
`apps/web/test/fixtures-p10/` … `fixtures-p13/`. Refresh fixtures after `npm run db:seed` and
`npm run build --workspace=apps/api`:

```bash
cd apps/api && npx tsx test/utils/capture-fixtures.ts ../web/test/fixtures-p13 "<name>=<api path>"
```

It starts the built API against a local JWKS and signs a demo-user token; `{gitlab}`, `{jira}`,
`{linear}` and `{issue}` in a path are replaced by the seeded ids.

### Adding a page

1. `src/app/(app)/<route>/page.tsx`: a Server Component exporting `metadata` that renders a client
   view. Register the route in `src/components/shell/nav-config.ts`.
2. A query key in `src/lib/api/query-keys.ts` and a hook calling
   `apiClient.get(path, { schema, query, signal })` with the shared Zod schema.
3. States: `PageSkeleton` / `ErrorState` (retry + request id) / `EmptyState`; period pages use
   `<PeriodGate>` and `<SyncBanner />`.
4. Vitest for logic and components; Playwright + axe for new critical flows.

## Reporting security issues

Do not open a public issue. Follow [`SECURITY.md`](SECURITY.md).

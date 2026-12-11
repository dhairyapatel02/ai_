# DevImpact

**Turn your engineering work into evidence.** DevImpact connects to GitHub (and optionally GitLab,
Jira and Linear), computes transparent KPIs and an impact score from your pull requests, reviews,
commits and issues, and uses Claude to draft a résumé, a self-appraisal or a promotion case in which
every claim cites its evidence.

Version **2.0.0** · [Changelog](CHANGELOG.md) · [User guide](docs/USER_GUIDE.md) ·
[Deployment](docs/DEPLOYMENT.md) · MIT licence

![Dashboard](docs/v2/screenshots/p10/dashboard-desktop-light.png)

| KPIs with "How is this calculated?"                                           | Impact score                                               | Document studio with citations                                           |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| ![KPI explain drawer](docs/v2/screenshots/p10/kpis-explain-desktop-light.png) | ![Impact](docs/v2/screenshots/p10/impact-desktop-dark.png) | ![Citations](docs/v2/screenshots/p11/citation-popover-desktop-light.png) |

## What it does

- **Read-only sync** from a GitHub App you install on the repositories you choose; GitLab, Jira
  Cloud and Linear are optional.
- **Deterministic metrics** — delivery, quality, collaboration, ownership and consistency, in
  business hours of your time zone. No AI in any number, no lines of code, no comparison with other
  people ([methodology](docs/v2/blueprint/KPI_METHODOLOGY.md)).
- **Impact score** (0–100) from four weighted dimensions with saturating reference ranges and
  small-sample shrinkage, explained in plain language.
- **AI documents** — résumé, appraisal, promotion case — streamed, editable, versioned, every claim
  linked to a PR, review or commit; export to PDF, Word, Markdown or text.
- **Career OS** — achievements journal, goals measured by the metrics engine, weekly digest.
- **Your data stays yours** — full JSON export, immediate account deletion, encrypted tokens,
  [privacy notice](docs/PRIVACY.md).

## Quick start (local, demo data)

Requirements: Node.js 22 and npm 10, Docker (or local PostgreSQL 16 and Redis 7). No GitHub or
Anthropic account is needed.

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

Start the API and the web app in two terminals:

```bash
npm run dev:api
```

```bash
npm run dev:web
```

Open http://localhost:3000 and click **Sign in as demo@devimpact.dev** (development only). The demo
account has about nine months of activity, documents, achievements and goals.

- Generate documents without a key: run `npm run ai:mock --workspace=apps/api` and set
  `ANTHROPIC_BASE_URL=http://127.0.0.1:4010` and `ANTHROPIC_API_KEY=mock` in `.env`; restart the API.
- Connect real accounts: [docs/SETUP_OAUTH.md](docs/SETUP_OAUTH.md).
- Whole stack in containers: `docker compose up --build` ([CONTRIBUTING](docs/CONTRIBUTING.md#whole-stack-in-docker)).

## Production

Two supported setups ([ADR-0015](docs/v2/blueprint/adr/ADR-0015-hosting-vercel-render.md)):

- **Managed:** Vercel (web) + Render (API, worker, Postgres, Key Value), released by tagging
  `v*` (`render.yaml`, `apps/web/vercel.json`, `.github/workflows/release.yml`).
- **Self-hosted:** `docker compose -f docker-compose.prod.yml up -d --build --wait` on one VM, with
  Caddy for automatic HTTPS.

Everything — environments, secrets per platform, first deploy, releases, rollback, sizing, backups
and the post-deploy checks — is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documentation

| Guide                                    | For                                                                                      |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| [User guide](docs/USER_GUIDE.md)         | Onboarding, KPIs, how scores are calculated, documents, achievements, goals, FAQ         |
| [OAuth setup](docs/SETUP_OAUTH.md)       | The GitHub OAuth App, GitHub App, Google, GitLab, Jira and Linear registrations          |
| [Deployment](docs/DEPLOYMENT.md)         | Vercel + Render, Docker Compose, releases and rollback                                   |
| [Operations](docs/OPERATIONS.md)         | Monitoring, alerts, runbooks, email deliverability, admin tasks                          |
| [Architecture](docs/ARCHITECTURE.md)     | Components, sync, metrics, AI pipeline, web app                                          |
| [API](docs/API.md)                       | Conventions and every endpoint (OpenAPI at `/api/docs` in development)                   |
| [Contributing](docs/CONTRIBUTING.md)     | Development setup, checks, tests, conventions                                            |
| [Security](docs/SECURITY.md)             | Reporting a vulnerability, security model, secret rotation                               |
| [Privacy](docs/PRIVACY.md)               | What is stored, why, for how long, and your controls                                     |
| [v2 plan and records](docs/v2/README.md) | Phases, decisions, audit, blueprint, QA reports, [v2.1 roadmap](docs/v2/ROADMAP_V2_1.md) |

## Tech stack

Next.js 16 · React 19 · Tailwind CSS 4 · shadcn/ui · TanStack Query · Better Auth · NestJS 11 ·
Prisma 7 · PostgreSQL 16 · Redis 7 + BullMQ · Anthropic Claude API · TypeScript strict · Jest ·
Vitest · Playwright · Docker.

## Contributing

Run `npm run check` before every pull request; see [CONTRIBUTING](docs/CONTRIBUTING.md). Report
security issues privately ([SECURITY](docs/SECURITY.md)).

## License

MIT

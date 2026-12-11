# ADR-0015: Hosting — Vercel (web) + Render (API, worker, Postgres, Key Value); Compose for self-hosting

**Status:** Accepted — **user decision (2026-12-05, P15): "Vercel web + Render API/worker"**.
Supersedes [ADR-0013](ADR-0013-hosting.md) (its six constraints stay binding).
**Date:** 2026-12-05
**Deciders:** Project owner; Phase 15

## Context
ADR-0013 fixed platform-neutral constraints and deferred the platform to P15:
Compose self-hosting always works; stateless `web`, `api`, `worker` images; only PostgreSQL 16 and
Redis 7; env-only config; web and API on different origins or behind one proxy; SSE responses of
at least 5 minutes without buffering (`GET /api/documents/:id/stream`, ADR-0009).

Facts that shaped the choice:
- The browser calls the API directly (`NEXT_PUBLIC_API_URL`, JWT bearer, CORS allow-list). SSE
  therefore runs on the **API host**, not the web host. The web app only serves pages, Better Auth
  and the JWKS.
- BullMQ needs a Redis-compatible store with `maxmemory-policy noeviction`; document events use
  Redis Streams (`XADD`/`XREAD`). Polling-priced serverless Redis is a poor fit for BullMQ.
- The worker is a long-running process (AI generation, PDF on worker threads, schedulers).
- The web app's Better Auth uses Prisma on the shared database (ADR-0003).

## Decision
| Component | Managed setup (v2.0) | Self-hosted (always supported) |
|---|---|---|
| Web (Next.js 16) | **Vercel** project, Root Directory `apps/web`, `apps/web/vercel.json` | `web` container (Next standalone) |
| API (NestJS) | **Render** web service, image `ghcr.io/<owner>/devimpact-api` | `api` container |
| Worker | **Render** background worker, same image, `node dist/worker.js` | `worker` container |
| Postgres 16 | **Render Postgres** (`basic-1gb`, daily backups + PITR on paid plans) | `postgres` container + opt-in nightly `pg_dump` |
| Redis 7 | **Render Key Value** (`noeviction`, private network only) | `redis` container (AOF, `noeviction`, password) |
| TLS / proxy | Vercel and Render edges | **Caddy** (automatic HTTPS, SSE flush) — `docker-compose.prod.yml` |
| Migrations | Render `preDeployCommand` (`docker-entrypoint.sh migrate`) | one-shot `migrate` service |
| Config | `render.yaml` (+ `deploy/render/render.staging.yaml`), Vercel env | host `.env` |

- **Environments:** development (local), staging (`staging.<domain>` on a Vercel custom
  environment + the staging Blueprint), production (`<domain>`, `api.<domain>`).
- **Release:** a `v*` tag runs `.github/workflows/release.yml`: build and push GHCR images → deploy
  staging (Render deploy hooks with the image digest, Vercel `--target=staging`) → smoke → deploy
  production (Render hooks; Vercel staged with `--skip-domain`) → smoke → `vercel promote`.
  Pushes to `main` never deploy (`autoDeploy: false`, Vercel `git.deploymentEnabled.main: false`).
- **PR previews:** Vercel preview deployments for every PR (UI review against the staging API). Sign-in
  does not work on preview URLs: the origin is not on the API CORS list or the OAuth callback list.
  Full-stack previews are v2.1 work (Better Auth OAuth proxy plugin + an origin pattern for CORS).
  Render previews are off (cost; stateful queues).
- **Database access from Vercel:** Vercel functions have dynamic egress IPs, so Render Postgres
  accepts external TLS connections. The web app connects as the least-privilege role
  `devimpact_web` (`deploy/sql/web-role.sql`: Better Auth tables + `user_settings` only).
- **Regions:** Render `virginia` and Vercel `iad1`, so web → Postgres stays in one metro.

## Options Considered
### Option A: Vercel (web) + Render (API, worker, data) — chosen by the owner
| Dimension | Assessment |
|---|---|
| Complexity | Medium: two platforms, two secret stores |
| Cost | Vercel Pro + Render (2 × standard services, basic-1gb Postgres, starter Key Value) |
| SSE | API on Render: long-lived HTTP responses are supported; no buffering on the API host |
| Redis | Render Key Value is Redis-compatible with a configurable eviction policy |
| PR previews | Native on Vercel (UI only, see above) |

**Pros:** best-in-class Next.js hosting and previews; managed Postgres backups; container-based
API/worker identical to Compose. **Cons:** cross-platform latency for Better Auth DB calls; Postgres
reachable from the internet (TLS + least-privilege role); two dashboards.

### Option B: Render for everything
Simpler (one bill, private networking for the web too), no native PR previews for the web. Not chosen.

### Option C: Single VM + Compose + Caddy
Cheapest, no SSE limits, owner operates backups and patching. Shipped anyway as the self-hosting path.

### Option D: Fly.io
Good SSE and regions; more moving parts for previews. Not chosen.

## Trade-off Analysis
The owner picked previews and managed Next.js hosting over single-platform simplicity. The cost is
a public database endpoint and two secret stores. The first is mitigated by TLS, a strong generated
password and the `devimpact_web` role; the second by documenting every variable per platform
(docs/DEPLOYMENT.md) and the boot-time env validation that refuses missing or example values.

## Consequences
- `apps/api/Dockerfile` publishes one image with three roles (API, worker, `migrate`); migrations
  are a release step, never part of container start (SEC-14).
- The GHCR web image exists for self-hosting only; Vercel builds the web app from source.
- `NEXT_PUBLIC_API_URL` is inlined at build time: Vercel sets it per environment.
- Unverified in session: the Render Blueprint keys were written without access to render.com
  (blocked by the session network); Render validates the file on the first Blueprint sync
  (DEPLOYMENT.md → First deploy, step 3).

## Action Items
1. [x] `render.yaml`, `deploy/render/render.staging.yaml`, `apps/web/vercel.json`, `deploy/sql/web-role.sql`.
2. [x] `docker-compose.prod.yml` + `deploy/caddy/Caddyfile`; release workflow.
3. [ ] Owner: create the Render Blueprints and the Vercel project, set secrets, run the first release
   (docs/DEPLOYMENT.md → First deploy).
4. [ ] v2.1: full-stack PR previews (ROADMAP_V2_1).

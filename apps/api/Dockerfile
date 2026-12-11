# syntax=docker/dockerfile:1
# API + worker image. Build from the repo root:  docker build -f apps/api/Dockerfile .
#
# One image, three roles (P15, SEC-14, ADR-0015):
#   (default)                 node dist/main.js     HTTP API on API_PORT (4000)
#   command: node dist/worker.js                    BullMQ worker (no HTTP)
#   command: migrate                                `prisma migrate deploy`, then exit (release step)
# Migrations no longer run on every container start: run the `migrate` role once per release
# (Compose `migrate` service, Render pre-deploy command, release workflow). RUN_MIGRATIONS=true
# still migrates before the main process, for single-container setups only.
#
# Base image pinned by version and digest (OPS-14); Dependabot (docker ecosystem) bumps both.
# Override NODE_IMAGE to build from a registry mirror, e.g.
#   --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22.23.5-alpine
ARG NODE_IMAGE=node:22.23.5-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694

FROM ${NODE_IMAGE} AS build
WORKDIR /app
# Prisma 7 queries through the pg driver adapter; only the migrate schema engine (libssl3, shipped
# by node:22-alpine) remains in @prisma/engines.
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# The root postinstall (scripts/postinstall.mjs) builds packages/shared from source.
COPY scripts/postinstall.mjs scripts/
COPY packages/shared packages/shared
RUN npm ci --workspace=apps/api --workspace=packages/shared --include-workspace-root
COPY apps/api apps/api
RUN npm run db:generate --workspace=apps/api && npm run build --workspace=apps/api

# Production dependencies only (no devDependencies, no lifecycle scripts).
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --omit=dev --ignore-scripts --workspace=apps/api && npm cache clean --force

FROM ${NODE_IMAGE} AS production
# The runtime never calls npm, npx, yarn or corepack: drop them (smaller image, fewer CVEs).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-* \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production \
    API_PORT=4000
# Files stay root-owned and read-only for the `node` user that runs the process.
# The whole tree: root node_modules plus workspace-nested ones (apps/api/node_modules holds the
# versions that differ from the hoisted copies).
COPY --from=deps /app ./
# Lifecycle scripts were skipped above: copy the generated Prisma client, the schema engine
# (migrations) and the built shared package from the build stage.
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma/engines ./node_modules/@prisma/engines
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/prisma.config.ts apps/api/docker-entrypoint.sh apps/api/docker-healthcheck.sh ./apps/api/

WORKDIR /app/apps/api
USER node
EXPOSE 4000
# API: readiness (Postgres + Redis). Worker (WORKER_HEARTBEAT_FILE set): heartbeat within 60 s.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD ["sh", "./docker-healthcheck.sh"]
ENTRYPOINT ["sh", "./docker-entrypoint.sh"]
CMD ["node", "dist/main.js"]

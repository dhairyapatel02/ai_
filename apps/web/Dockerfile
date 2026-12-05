# syntax=docker/dockerfile:1
# Web image (Next.js standalone server). Build from the repo root:  docker build -f apps/web/Dockerfile .
# Self-hosting / Compose only: on the managed setup Vercel builds the web app itself (ADR-0015).
#
# Base image pinned by version and digest (OPS-14); Dependabot (docker ecosystem) bumps both.
# Override NODE_IMAGE to build from a registry mirror, e.g.
#   --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22.23.5-alpine
ARG NODE_IMAGE=node:22.23.5-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
# The root postinstall (scripts/postinstall.mjs) builds packages/shared from source.
COPY scripts/postinstall.mjs scripts/
COPY packages/shared packages/shared
RUN npm ci --workspace=apps/web --workspace=packages/shared --include-workspace-root
# Better Auth uses Prisma on the shared database (ADR-0003): generate the client from the API's schema.
COPY apps/api/prisma/schema.prisma apps/api/prisma/schema.prisma
RUN npx prisma generate --schema apps/api/prisma/schema.prisma
COPY apps/web apps/web
# NEXT_PUBLIC_* values are inlined into the browser bundle at build time.
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api
# Browser error tracking (P14, OPS-13): empty = off and the SDK chunk is never loaded.
ARG NEXT_PUBLIC_SENTRY_DSN=
ARG NEXT_PUBLIC_SENTRY_ENVIRONMENT=
ARG NEXT_PUBLIC_SENTRY_RELEASE=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN \
    NEXT_PUBLIC_SENTRY_ENVIRONMENT=$NEXT_PUBLIC_SENTRY_ENVIRONMENT \
    NEXT_PUBLIC_SENTRY_RELEASE=$NEXT_PUBLIC_SENTRY_RELEASE \
    NEXT_OUTPUT_STANDALONE=true \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build --workspace=apps/web

FROM ${NODE_IMAGE} AS production
# The runtime never calls npm, npx, yarn or corepack: drop them (smaller image, fewer CVEs; SEC-14).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-* \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
# Generated Prisma client (Prisma 7: pg driver adapter, no query-engine binary); not always picked up by file tracing.
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
# Files stay root-owned and read-only for the `node` user that runs the server.
USER node
EXPOSE 3000
# /api/health is the web app's own liveness route (no database call).
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD ["wget", "-qO-", "http://127.0.0.1:3000/api/health"]
CMD ["node", "apps/web/server.js"]

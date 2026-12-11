#!/bin/sh
# Container entrypoint for the API and worker image (P15, SEC-14).
#
#   migrate        apply committed Prisma migrations, then exit. Run once per release, before
#                  the new API/worker containers start (Compose `migrate` service, Render
#                  pre-deploy command, release workflow). Never on every replica start.
#   anything else  exec'd as the main process (default: node dist/main.js).
#
# RUN_MIGRATIONS=true migrates before the main process; only for single-container setups.
set -e

migrate() {
  echo "Applying database migrations..."
  # The prisma CLI is a production dependency; npm/npx are not in the runtime image.
  node /app/node_modules/prisma/build/index.js migrate deploy
}

if [ "$1" = "migrate" ]; then
  migrate
  exit 0
fi

if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
  migrate
fi

exec "$@"

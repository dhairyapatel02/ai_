#!/bin/sh
# Docker HEALTHCHECK for the API and worker image (P15, SEC-14).
# Worker: WORKER_HEARTBEAT_FILE is set and the worker touches it every 10 s; healthy while it is
# newer than one minute. API: GET /api/health (Postgres + Redis; 503 while draining).
if [ -n "${WORKER_HEARTBEAT_FILE}" ]; then
  test -n "$(find "${WORKER_HEARTBEAT_FILE}" -mmin -1 2>/dev/null)"
else
  wget -qO- "http://127.0.0.1:${API_PORT:-4000}/api/health" > /dev/null
fi

#!/usr/bin/env bash
# Deploys one API/worker image to a Render environment (release workflow, P15, ADR-0015).
#
#   1. Resolve IMAGE (ghcr.io/<owner>/devimpact-api:<version>) to its digest, so Render runs
#      exactly the image the workflow built and smoke-tested.
#   2. Trigger the API deploy hook with that image. Render runs the pre-deploy command
#      (docker-entrypoint.sh migrate) before the new instance takes traffic.
#   3. Wait until ${API_URL}/health/live reports VERSION and ${API_URL}/health is ready.
#   4. Trigger the worker deploy hook (after the migration has run). With RENDER_API_KEY and
#      RENDER_WORKER_SERVICE_ID set, wait until that deploy is live.
#
# Env: API_HOOK, WORKER_HOOK (deploy hook URLs — secrets, never printed), API_URL, IMAGE, VERSION,
#      optional RENDER_API_KEY, RENDER_WORKER_SERVICE_ID, DEPLOY_TIMEOUT_SECONDS (default 900).
set -euo pipefail

: "${API_HOOK:?API_HOOK is required}"
: "${WORKER_HOOK:?WORKER_HOOK is required}"
: "${API_URL:?API_URL is required}"
: "${IMAGE:?IMAGE is required}"
: "${VERSION:?VERSION is required}"
timeout="${DEPLOY_TIMEOUT_SECONDS:-900}"

urlencode() { node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$1"; }
json_field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=process.argv[1].split(".").reduce((o,k)=>o?.[k],JSON.parse(s));process.stdout.write(String(v??""))}catch{}})' "$1"; }

digest="$(docker buildx imagetools inspect "$IMAGE" --format '{{.Manifest.Digest}}')"
ref="${IMAGE%:*}@${digest}"
echo "Deploying ${ref}"

hook() {
  # Hook URLs already carry ?key=…; curl's error output never includes the URL.
  curl --fail --silent --show-error -X POST "$1&imgURL=$(urlencode "$ref")" -o /dev/null
}

hook "$API_HOOK"
echo "API deploy triggered; waiting for version ${VERSION} at ${API_URL}/health/live"
deadline=$((SECONDS + timeout))
until [ "$(curl --silent --max-time 10 "${API_URL}/health/live" | json_field data.version)" = "$VERSION" ] &&
  curl --fail --silent --max-time 10 "${API_URL}/health" -o /dev/null; do
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "::error::API did not report version ${VERSION} within ${timeout}s (check the Render deploy log; a failed migration stops the deploy and keeps the old version live)"
    exit 1
  fi
  sleep 15
done
echo "API ${VERSION} is live and ready."

hook "$WORKER_HOOK"
echo "Worker deploy triggered."
if [ -n "${RENDER_API_KEY:-}" ] && [ -n "${RENDER_WORKER_SERVICE_ID:-}" ]; then
  until [ "$(curl --silent --max-time 10 -H "Authorization: Bearer ${RENDER_API_KEY}" \
    "https://api.render.com/v1/services/${RENDER_WORKER_SERVICE_ID}/deploys?limit=1" |
    json_field 0.deploy.status)" = "live" ]; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      echo "::error::worker deploy not live within ${timeout}s"
      exit 1
    fi
    sleep 15
  done
  echo "Worker is live."
fi

#!/usr/bin/env bash
# Container entrypoint for the single-host deploy (Render free tier: one web service, 512 MB).
# Runs migrations + seed, then 2 API instances, the Worker, the web server and Caddy.
# If any of them exits, the container exits and Render restarts it, so nothing runs half-up.
set -euo pipefail

# Same-origin deploy: the site's own URL is the allowed browser origin (CORS and WebSocket Origin check).
export WEB_ORIGIN="${WEB_ORIGIN:-${RENDER_EXTERNAL_URL:-http://localhost:10000}}"

cd /app/apps/api
export PATH="/app/node_modules/.bin:$PATH" # prisma, and tsx for the seed
prisma migrate deploy
prisma db seed

# Heap caps keep the five processes inside the free instance's 512 MB (measured: ~80 MB each when idle).
HEAP="--max-old-space-size=${NODE_HEAP_MB:-96}"
pids=()
PORT=3101 node "$HEAP" dist/main.js & pids+=($!)
PORT=3102 node "$HEAP" dist/main.js & pids+=($!)
node "$HEAP" dist/worker.js & pids+=($!)
(cd /app/web/apps/web && PORT=3000 HOSTNAME=127.0.0.1 exec node "$HEAP" server.js) & pids+=($!)
caddy run --config /app/deploy/render/Caddyfile --adapter caddyfile & pids+=($!)

# Render sends SIGTERM on deploy/restart: pass it on so the API and Worker shut down cleanly.
trap 'kill -TERM "${pids[@]}" 2>/dev/null; wait' TERM INT
set +e
wait -n
code=$?
echo "A process exited (code $code); stopping the container so Render restarts it" >&2
kill -TERM "${pids[@]}" 2>/dev/null
wait
exit "${code:-1}"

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

# Memory: the free instance has 512 MB for everything. Each Node process gets a capped heap, a small young
# generation, and glibc is kept from growing one malloc arena per thread (a big source of RSS in containers).
export MALLOC_ARENA_MAX=2
# Heap caps (MB) total 280; with ~40 MB of runtime per Node process and Caddy that stays near 450 MB at most.
node_flags() { echo "--max-old-space-size=$1 --max-semi-space-size=2"; }
pids=()
names=(api1+worker api2 web caddy)
# The Worker (simulator + AI jobs) runs inside API instance 1 (EMBED_WORKER): one Node runtime fewer.
PORT=3101 EMBED_WORKER=true node $(node_flags 112) dist/main.js & pids+=($!)
PORT=3102 node $(node_flags 72) dist/main.js & pids+=($!)
(cd /app/web/apps/web && PORT=3000 HOSTNAME=127.0.0.1 exec node $(node_flags 96) server.js) & pids+=($!)
caddy run --config /app/deploy/render/Caddyfile --adapter caddyfile & pids+=($!)

# One log line a minute with each process's resident memory, to see real usage in Render's logs.
(
  while sleep 60; do
    line="mem MB:"
    for i in "${!pids[@]}"; do
      rss=$(awk '/VmRSS/ {print int($2/1024)}' "/proc/${pids[$i]}/status" 2>/dev/null)
      line="$line ${names[$i]}=${rss:-?}"
    done
    echo "$line cgroup=$(( $(cat /sys/fs/cgroup/memory.current 2>/dev/null || echo 0) / 1048576 ))"
  done
) &

# Render sends SIGTERM on deploy/restart: pass it on so the API and Worker shut down cleanly.
trap 'kill -TERM "${pids[@]}" 2>/dev/null; wait' TERM INT
set +e
wait -n
code=$?
echo "A process exited (code $code); stopping the container so Render restarts it" >&2
kill -TERM "${pids[@]}" 2>/dev/null
wait
exit "${code:-1}"

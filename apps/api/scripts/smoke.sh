#!/usr/bin/env bash
# Boots the BUILT api + worker (dist/) and checks they serve: catches packaging problems unit/e2e tests can't see
# (e.g. module resolution of the compiled output), then runs the black-box contract test (scripts/contract-test.ts)
# against them. Always LLM_PROVIDER=fake: CI must not spend LLM quota. Usage: npm run smoke  (needs Postgres + Redis
# and a built dist/)
set -euo pipefail
PORT="${SMOKE_PORT:-3901}"
LOG_DIR="$(mktemp -d)"
cleanup() { kill "${API_PID:-}" "${WORKER_PID:-}" 2>/dev/null || true; }
trap cleanup EXIT

LLM_PROVIDER=fake PORT="$PORT" node dist/main.js >"$LOG_DIR/api.log" 2>&1 & API_PID=$!
LLM_PROVIDER=fake BALL_INTERVAL_MS=1500 node dist/worker.js >"$LOG_DIR/worker.log" 2>&1 & WORKER_PID=$!

for _ in $(seq 1 40); do
  if curl -fsS "http://localhost:$PORT/api/health" >/dev/null 2>&1; then break; fi
  sleep 0.25
done
curl -fsS "http://localhost:$PORT/api/health" | grep -q '"status":"ok"' || { cat "$LOG_DIR/api.log"; exit 1; }
curl -fsS "http://localhost:$PORT/api/health/ready" | grep -q '"redis":"ok"' || { cat "$LOG_DIR/api.log"; exit 1; }

# The worker must be bowling: lastSeq of the demo match increases.
seq_of() { curl -fsS "http://localhost:$PORT/api/matches/demo" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).lastSeq))'; }
sleep 2; A=$(seq_of); sleep 3.5; B=$(seq_of)
if [ "$B" -le "$A" ]; then echo "worker not bowling ($A -> $B)"; cat "$LOG_DIR/worker.log"; exit 1; fi
echo "smoke OK: API healthy, worker bowling (lastSeq $A -> $B)"

# The spec's required contract, over HTTP + WebSocket only (like the graders' tests).
npx tsx scripts/contract-test.ts --url "http://localhost:$PORT" || { tail -20 "$LOG_DIR/api.log"; exit 1; }

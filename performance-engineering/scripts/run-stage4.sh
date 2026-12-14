#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT_DIR/results/stage4"
mkdir -p "$OUT"
chmod -R 777 "$OUT"

NET="coin-manager-perf_default"
UID_GID="$(id -u):$(id -g)"

run_psql() {
  docker exec -i perf_postgres psql -U postgres -d coin_manager "$@"
}

boot_gateway() {
  local CACHE="$1"
  local STAMPEDE="$2"
  local INVAL="$3"
  local TTL="${4:-30}"
  GW_ENABLE_CACHE="$CACHE" GW_STAMPEDE_LOCK="$STAMPEDE" GW_INVALIDATE_ON_WRITE="$INVAL" GW_CACHE_TTL_SEC="$TTL" GW_ENABLE_RESILIENCE="false" GW_ENABLE_IDEMPOTENCY="false" \
    docker compose -f "$ROOT_DIR/docker-compose.baseline.yml" -f "$ROOT_DIR/docker-compose.optimized.yml" up -d --force-recreate redis gateway >/dev/null 2>&1
  sleep 3
  curl -sf http://localhost:18081/_gateway/reset-metrics >/dev/null
}

run_cache_test() {
  local NAME="$1"
  local MODE="$2"
  local VUS="${3:-50}"
  local DUR="${4:-20s}"
  local TEL_DIR="$OUT/telemetry_${NAME}"
  mkdir -p "$TEL_DIR"

  run_psql -c "SELECT pg_stat_statements_reset();" >/dev/null
  curl -sf http://localhost:18081/_gateway/reset-metrics >/dev/null

  "$ROOT_DIR/scripts/collect-telemetry.sh" "$TEL_DIR" "perf_node,perf_postgres,perf_redis,perf_gateway" &
  local TEL_PID=$!

  docker run --rm --name perf_k6 \
    -u "$UID_GID" \
    --network "$NET" \
    -v "$ROOT_DIR/k6:/scripts:ro" \
    -v "$OUT:/out" \
    -e BASE_URL=http://gateway:8081 \
    -e MODE="$MODE" \
    -e VUS="$VUS" \
    -e DURATION="$DUR" \
    grafana/k6:latest run \
    --summary-export="/out/${NAME}.json" \
    --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" \
    /scripts/cache-benchmark.js | tee "$OUT/${NAME}.txt"

  kill "$TEL_PID" 2>/dev/null || true
  wait "$TEL_PID" 2>/dev/null || true

  curl -s http://localhost:18081/_gateway/metrics > "$OUT/${NAME}_gw_metrics.json"
  run_psql -c "
    SELECT sum(calls) AS total_queries, round(sum(total_exec_time)::numeric, 2) AS total_db_ms
    FROM pg_stat_statements WHERE query NOT LIKE '%pg_stat%';
  " > "$OUT/${NAME}_pg_total.txt"
}

echo "=== [Stage 4] 1. No Cache (PostgreSQL direct via gateway bypass) ==="
boot_gateway "false" "false" "false" 30
run_cache_test "nocache_reads" "warm" 50 20s

echo "=== [Stage 4] 2. Redis Cache-Aside (Warm reads, TTL=30s) ==="
boot_gateway "true" "true" "true" 30
run_cache_test "cache_aside_warm" "warm" 50 20s

echo "=== [Stage 4] 3. Mixed 90% Reads / 10% Writes with TTL=30s + Write Invalidation ==="
boot_gateway "true" "true" "true" 30
run_cache_test "cache_mixed_invalidation" "mixed" 50 20s

echo "=== [Stage 4] 4. Cache Invalidation Freshness Verification ==="
TOKEN=$(curl -s -X POST http://localhost:18081/auth/sign-in \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@test.com","password":"qwerasdf"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")
BEFORE_CNT=$(curl -s -D "$OUT/inval_h1.txt" http://localhost:18081/transactions/historic -H "Authorization: Bearer $TOKEN" | python3 -c "import sys,json; print(len(json.load(sys.stdin)))")
CACHED_CNT=$(curl -s -D "$OUT/inval_h2.txt" http://localhost:18081/transactions/historic -H "Authorization: Bearer $TOKEN" | python3 -c "import sys,json; print(len(json.load(sys.stdin)))")
curl -s -X POST http://localhost:18081/transactions/store \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"entity":"FreshnessCheck","description":"Verify invalidation","amount":-9.99}' >/dev/null
AFTER_CNT=$(curl -s -D "$OUT/inval_h3.txt" http://localhost:18081/transactions/historic -H "Authorization: Bearer $TOKEN" | python3 -c "import sys,json; print(len(json.load(sys.stdin)))")
{
  echo "before_write_count=$BEFORE_CNT ($(grep -i x-cache "$OUT/inval_h1.txt" | tr -d '\r'))"
  echo "cached_read_count=$CACHED_CNT ($(grep -i x-cache "$OUT/inval_h2.txt" | tr -d '\r'))"
  echo "after_write_count=$AFTER_CNT ($(grep -i x-cache "$OUT/inval_h3.txt" | tr -d '\r'))"
} | tee "$OUT/invalidation_proof.txt"

echo "=== [Stage 4] 5A. Cache Stampede WITHOUT Lock (80 concurrent VUs on cold key) ==="
boot_gateway "true" "false" "true" 30
run_cache_test "stampede_unlocked" "stampede" 80 10s

echo "=== [Stage 4] 5B. Cache Stampede WITH Single-Flight Lock (80 concurrent VUs on cold key) ==="
boot_gateway "true" "true" "true" 30
run_cache_test "stampede_locked" "stampede" 80 10s

echo "=== ALL STAGE 4 EXPERIMENTS COMPLETED ==="

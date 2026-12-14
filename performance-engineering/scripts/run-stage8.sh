#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT_DIR/results/stage8"
mkdir -p "$OUT"
chmod -R 777 "$OUT"

NET="coin-manager-perf_default"
UID_GID="$(id -u):$(id -g)"

run_psql() {
  docker exec -i perf_postgres psql -U postgres -d coin_manager "$@"
}

run_final() {
  local NAME="$1"
  local URL="$2"
  local CONTAINERS="$3"
  local TEL_DIR="$OUT/telemetry_${NAME}"
  mkdir -p "$TEL_DIR"

  run_psql -c "SELECT pg_stat_statements_reset();" >/dev/null
  "$ROOT_DIR/scripts/collect-telemetry.sh" "$TEL_DIR" "$CONTAINERS" &
  local TEL_PID=$!

  docker run --rm --name perf_k6 \
    -u "$UID_GID" \
    --network "$NET" \
    -v "$ROOT_DIR/k6:/scripts:ro" \
    -v "$OUT:/out" \
    -e BASE_URL="$URL" \
    grafana/k6:latest run \
    --summary-export="/out/${NAME}.json" \
    --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" \
    /scripts/final-benchmark.js | tee "$OUT/${NAME}.txt"

  kill "$TEL_PID" 2>/dev/null || true
  wait "$TEL_PID" 2>/dev/null || true

  run_psql -c "
    SELECT sum(calls) AS total_queries, round(sum(total_exec_time)::numeric,2) AS total_db_ms,
           round(avg(mean_exec_time)::numeric,3) AS avg_query_ms
    FROM pg_stat_statements WHERE query NOT LIKE '%pg_stat%';
  " > "$OUT/${NAME}_pg_summary.txt"
}

echo "=== [Stage 8] 1. BEFORE — Original Architecture (No secondary indexes, default pool, stock Nginx, no Redis) ==="
run_psql < "$ROOT_DIR/scripts/drop-indexes.sql" >/dev/null
PERF_DATABASE_URL="postgresql://postgres:root@postgres:5432/coin_manager?schema=public" \
  docker compose -f "$ROOT_DIR/docker-compose.baseline.yml" up -d --no-deps --force-recreate node frontend >/dev/null 2>&1
sleep 4
curl -sf http://localhost:18080/api/health >/dev/null

run_final "before_original" "http://frontend/api" "perf_node,perf_postgres,perf_frontend,perf_k6"

echo "=== [Stage 8] 2. AFTER — Optimized Non-Invasive Architecture (Indexes + Pool=5 + Redis Cache/Stampede/Idem/Resilience + Optimized Nginx keepalive+gzip) ==="
run_psql < "$ROOT_DIR/scripts/create-indexes.sql" >/dev/null
PERF_DATABASE_URL="postgresql://postgres:root@postgres:5432/coin_manager?schema=public&connection_limit=5&pool_timeout=10" \
GW_ENABLE_CACHE="true" GW_CACHE_TTL_SEC="30" GW_STAMPEDE_LOCK="true" GW_INVALIDATE_ON_WRITE="true" \
GW_ENABLE_IDEMPOTENCY="true" GW_ENABLE_RESILIENCE="true" GW_TIMEOUT_MS="2500" \
  docker compose -f "$ROOT_DIR/docker-compose.baseline.yml" -f "$ROOT_DIR/docker-compose.optimized.yml" up -d --force-recreate node redis gateway nginx_opt >/dev/null 2>&1
sleep 5
curl -sf http://localhost:18081/_gateway/reset-metrics >/dev/null
curl -sf http://localhost:18082/api/health >/dev/null

run_final "after_optimized" "http://nginx_opt/api" "perf_node,perf_postgres,perf_redis,perf_gateway,perf_nginx_opt,perf_k6"
curl -s http://localhost:18081/_gateway/metrics > "$OUT/after_optimized_gw_metrics.json"

echo "=== ALL STAGE 8 BENCHMARKS COMPLETED ==="

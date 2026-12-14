#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT_DIR/results/stage1"
mkdir -p "$OUT"
chmod -R 777 "$OUT"

NET="coin-manager-perf_default"
UID_GID="$(id -u):$(id -g)"

run_k6() {
  local NAME="$1"
  local SCRIPT="$2"
  shift 2
  local ENV_ARGS=("$@")
  local TEL_DIR="$OUT/telemetry_${NAME}"
  mkdir -p "$TEL_DIR"

  echo "=== [Stage 1] Starting $NAME ==="
  docker exec perf_postgres psql -U postgres -d coin_manager -c "SELECT pg_stat_statements_reset();" >/dev/null 2>&1 || true

  "$ROOT_DIR/scripts/collect-telemetry.sh" "$TEL_DIR" "perf_node,perf_postgres,perf_frontend,perf_k6" &
  local TEL_PID=$!

  docker run --rm --name perf_k6 \
    -u "$UID_GID" \
    --network "$NET" \
    -v "$ROOT_DIR/k6:/scripts:ro" \
    -v "$OUT:/out" \
    "${ENV_ARGS[@]}" \
    grafana/k6:latest run \
    --summary-export="/out/${NAME}.json" \
    --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" \
    "/scripts/${SCRIPT}" | tee "$OUT/${NAME}.txt"

  kill "$TEL_PID" 2>/dev/null || true
  wait "$TEL_PID" 2>/dev/null || true

  docker exec perf_postgres psql -U postgres -d coin_manager -c "
    SELECT calls, round(total_exec_time::numeric,2) AS total_ms,
           round(mean_exec_time::numeric,3) AS mean_ms,
           round(max_exec_time::numeric,3) AS max_ms,
           rows, left(regexp_replace(query, '\s+', ' ', 'g'), 100) AS query
    FROM pg_stat_statements
    WHERE query NOT LIKE '%pg_stat%'
    ORDER BY total_exec_time DESC
    LIMIT 15;
  " > "$OUT/${NAME}_pg_statements.txt" 2>&1 || true

  echo "=== [Stage 1] Finished $NAME ==="
  sleep 2
}

# 1. Smoke test
run_k6 "smoke" "smoke.js" -e BASE_URL=http://frontend/api

# 2. Per-endpoint latency breakdown (p50, p95, p99 per endpoint)
run_k6 "endpoint_profile" "endpoint-profile.js" -e BASE_URL=http://frontend/api -e VUS=30 -e DURATION=10s

# 3. Stepped baseline ramp via Nginx (find latency inflection & max RPS)
run_k6 "baseline_ramp_nginx" "baseline-ramp.js" -e BASE_URL=http://frontend/api -e INCLUDE_AUTH=false

# 4. Stepped baseline ramp with 5% auth sign-in included (shows bcrypt impact)
run_k6 "baseline_ramp_with_auth" "baseline-ramp.js" -e BASE_URL=http://frontend/api -e INCLUDE_AUTH=true

# 5. Consistency / Repeatability: 3 identical runs via Nginx + 1 direct to Node (isolates Nginx)
run_k6 "steady_nginx_run1" "baseline-steady.js" -e BASE_URL=http://frontend/api -e VUS=50 -e DURATION=20s
run_k6 "steady_nginx_run2" "baseline-steady.js" -e BASE_URL=http://frontend/api -e VUS=50 -e DURATION=20s
run_k6 "steady_nginx_run3" "baseline-steady.js" -e BASE_URL=http://frontend/api -e VUS=50 -e DURATION=20s
run_k6 "steady_direct_node" "baseline-steady.js" -e BASE_URL=http://node:5000 -e VUS=50 -e DURATION=20s

# 6. Stress test (100 -> 400 VUs)
run_k6 "stress_nginx" "stress.js" -e BASE_URL=http://frontend/api

echo "=== ALL STAGE 1 TESTS COMPLETED ==="

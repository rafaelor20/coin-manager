#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT_DIR/results/stage7"
mkdir -p "$OUT"
chmod -R 777 "$OUT"

NET="coin-manager-perf_default"
UID_GID="$(id -u):$(id -g)"

TOKEN=$(curl -s -X POST http://localhost:15000/auth/sign-in \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@test.com","password":"qwerasdf"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")

# Ensure frontend has fresh DNS resolution of node
docker compose -f "$ROOT_DIR/docker-compose.baseline.yml" up -d --no-deps --force-recreate frontend >/dev/null 2>&1
sleep 2

echo "=== [Stage 7] 1. PostgreSQL Unavailability Test (Original Architecture — No Circuit Breaker) ==="
# Run k6 against /debts for 24s; pause postgres at t=5s for 8s, then unpause at t=13s
docker run --rm --name perf_k6 -u "$UID_GID" --network "$NET" \
  -v "$ROOT_DIR/k6:/scripts:ro" -v "$OUT:/out" \
  -e BASE_URL=http://frontend/api -e TOKEN="$TOKEN" -e ENDPOINT=/debts -e VUS=10 -e DURATION=24s -e REQ_TIMEOUT=12s \
  grafana/k6:latest run --summary-export=/out/db_outage_original.json \
  --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" \
  /scripts/resilience-test.js > "$OUT/db_outage_original.txt" &
K6_PID=$!

sleep 5
echo "[t=5s] Pausing perf_postgres..."
docker pause perf_postgres

sleep 2
# Check shallow /health bug AND /credits 400 bug while DB is paused!
HEALTH_CODE=$(curl -s -o /dev/null -w "%{http_code} %{time_total}s" --max-time 5 http://localhost:18080/api/health)
CREDITS_CODE=$(curl -s -o /dev/null -w "%{http_code} %{time_total}s" --max-time 12 -H "Authorization: Bearer $TOKEN" http://localhost:18080/api/credits)
echo "During DB pause -> GET /health: $HEALTH_CODE | GET /credits: $CREDITS_CODE" | tee "$OUT/db_outage_probes.txt"

sleep 4
echo "[t=13s] Unpausing perf_postgres..."
T_UNPAUSE=$(date +%s%3N)
docker unpause perf_postgres
# Measure time to first 200 OK after unpause (max 15s guard)
for _i in $(seq 1 75); do
  CODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 -H "Authorization: Bearer $TOKEN" http://localhost:18080/api/debts || echo "000")
  if [ "$CODE" = "200" ]; then
    T_RECOVER=$(date +%s%3N)
    echo "DB recovery time after unpause: $((T_RECOVER - T_UNPAUSE)) ms" | tee -a "$OUT/db_outage_probes.txt"
    break
  fi
  sleep 0.2
done

wait "$K6_PID" || true
sleep 2

echo "=== [Stage 7] 2. PostgreSQL Unavailability Test WITH Gateway Timeout + Retry + Circuit Breaker ==="
GW_ENABLE_CACHE="false" GW_ENABLE_IDEMPOTENCY="false" GW_ENABLE_RESILIENCE="true" GW_TIMEOUT_MS="1500" GW_MAX_RETRIES="1" GW_CB_THRESHOLD="5" GW_CB_RESET_MS="4000" \
  docker compose -f "$ROOT_DIR/docker-compose.baseline.yml" -f "$ROOT_DIR/docker-compose.optimized.yml" up -d --force-recreate redis gateway >/dev/null 2>&1
sleep 3
curl -sf http://localhost:18081/_gateway/reset-metrics >/dev/null

docker run --rm --name perf_k6 -u "$UID_GID" --network "$NET" \
  -v "$ROOT_DIR/k6:/scripts:ro" -v "$OUT:/out" \
  -e BASE_URL=http://gateway:8081 -e TOKEN="$TOKEN" -e ENDPOINT=/debts -e VUS=10 -e DURATION=24s -e REQ_TIMEOUT=10s \
  grafana/k6:latest run --summary-export=/out/db_outage_circuit_breaker.json \
  --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" \
  /scripts/resilience-test.js > "$OUT/db_outage_circuit_breaker.txt" &
K6_PID=$!

sleep 5
docker pause perf_postgres
sleep 8
docker unpause perf_postgres
wait "$K6_PID" || true
curl -s http://localhost:18081/_gateway/metrics > "$OUT/db_outage_cb_gw_metrics.json"
sleep 2

echo "=== [Stage 7] 3. Artificial DB Latency Injection (250ms per TCP write) ==="
docker rm -f perf_latency_proxy perf_node_slowdb 2>/dev/null || true
docker run -d --name perf_latency_proxy --network "$NET" \
  -v "$ROOT_DIR/experimental-gateway:/gw:ro" \
  -e MODE=proxy -e LISTEN_PORT=15433 -e TARGET_HOST=postgres -e TARGET_PORT=5432 -e DELAY_MS=250 \
  node:20-alpine node /gw/tcp-latency-proxy.js >/dev/null
sleep 1

docker run -d --name perf_node_slowdb --network "$NET" \
  --env-file "$ROOT_DIR/../back-end/.env.compose" \
  -e DATABASE_URL="postgresql://postgres:root@perf_latency_proxy:15433/coin_manager?schema=public&pool_timeout=5" \
  coin-manager-node:latest >/dev/null
sleep 4

docker run --rm --name perf_k6 -u "$UID_GID" --network "$NET" \
  -v "$ROOT_DIR/k6:/scripts:ro" -v "$OUT:/out" \
  -e BASE_URL=http://perf_node_slowdb:5000 -e TOKEN="$TOKEN" -e ENDPOINT=/debts -e VUS=30 -e DURATION=15s -e REQ_TIMEOUT=10s \
  grafana/k6:latest run --summary-export=/out/artificial_db_latency.json \
  --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" \
  /scripts/resilience-test.js > "$OUT/artificial_db_latency.txt" || true

docker rm -f perf_node_slowdb perf_latency_proxy >/dev/null 2>&1 || true

echo "=== [Stage 7] 4. Slow External Service (SMTP Tarpit 8s on POST /auth/forgot-password) ==="
docker rm -f perf_smtp_tarpit perf_node_smtp 2>/dev/null || true
docker run -d --name perf_smtp_tarpit --network "$NET" \
  -v "$ROOT_DIR/experimental-gateway:/gw:ro" \
  -e MODE=smtp-tarpit -e LISTEN_PORT=2525 -e DELAY_MS=8000 \
  node:20-alpine node /gw/tcp-latency-proxy.js >/dev/null
sleep 1

docker run -d --name perf_node_smtp --network "$NET" -p 15009:5000 \
  --env-file "$ROOT_DIR/../back-end/.env.compose" \
  -e MAIL_HOST=perf_smtp_tarpit -e MAIL_PORT=2525 -e MAIL_USER=test -e MAIL_PASSWORD=test -e MAIL_FROM=noreply@test.local -e FRONTEND_URL=http://localhost:8080 \
  coin-manager-node:latest >/dev/null
sleep 4

SMTP_OUT=$(curl -s -o "$OUT/smtp_body.txt" -w "http_code=%{http_code} total_time=%{time_total}s" \
  --max-time 20 -X POST http://localhost:15009/auth/forgot-password \
  -H 'Content-Type: application/json' -d '{"email":"user@test.com"}')
echo "Slow SMTP forgot-password result: $SMTP_OUT" | tee "$OUT/smtp_slow_result.txt"
docker rm -f perf_node_smtp perf_smtp_tarpit >/dev/null 2>&1 || true

echo "=== [Stage 7] 5. Backend Container Restart Under Live Traffic ==="
docker run --rm --name perf_k6 -u "$UID_GID" --network "$NET" \
  -v "$ROOT_DIR/k6:/scripts:ro" -v "$OUT:/out" \
  -e BASE_URL=http://frontend/api -e TOKEN="$TOKEN" -e ENDPOINT=/debts -e VUS=10 -e DURATION=25s -e REQ_TIMEOUT=10s \
  grafana/k6:latest run --summary-export=/out/container_restart.json \
  --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" \
  /scripts/resilience-test.js > "$OUT/container_restart.txt" &
K6_PID=$!

sleep 5
T_RESTART_START=$(date +%s%3N)
docker restart perf_node >/dev/null
for _i in $(seq 1 75); do
  CODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 2 -H "Authorization: Bearer $TOKEN" http://localhost:18080/api/debts || echo "000")
  if [ "$CODE" = "200" ]; then
    T_RESTART_DONE=$(date +%s%3N)
    echo "Backend container restart downtime window: $((T_RESTART_DONE - T_RESTART_START)) ms" | tee "$OUT/container_restart_timing.txt"
    break
  fi
  sleep 0.2
done
wait "$K6_PID" || true

echo "=== ALL STAGE 7 EXPERIMENTS COMPLETED ==="

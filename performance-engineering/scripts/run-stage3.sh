#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT_DIR/results/stage3"
mkdir -p "$OUT"
chmod 777 "$OUT"

NET="coin-manager-perf_default"
UID_GID="$(id -u):$(id -g)"

# Clean any root-owned files from previous run via alpine
docker run --rm -v "$OUT:/out" alpine:latest sh -c 'rm -f /out/*.cpuprofile /out/runtime_metrics*.jsonl'

echo "=== [Stage 3] 1. Booting perf_node with non-invasive runtime probe & V8 CPU profiler ==="
PERF_UV_POOL=4 docker compose -f "$ROOT_DIR/docker-compose.baseline.yml" -f "$ROOT_DIR/docker-compose.profile.yml" up -d --no-deps --force-recreate node
sleep 4
curl -sf http://localhost:15000/health && echo ""

echo "=== [Stage 3] 2. Profiling read/serialization workload (50 VUs, 20s) ==="
docker run --rm --name perf_k6 \
  -u "$UID_GID" \
  --network "$NET" \
  -v "$ROOT_DIR/k6:/scripts:ro" \
  -v "$OUT:/out" \
  -e BASE_URL=http://node:5000 \
  -e VUS=50 \
  -e DURATION=20s \
  grafana/k6:latest run \
  --summary-export=/out/profile_reads.json \
  --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" \
  /scripts/baseline-steady.js | tee "$OUT/profile_reads.txt"

docker exec perf_node sh -c 'cp /probe-out/runtime_metrics.jsonl /probe-out/runtime_metrics_reads.jsonl && : > /probe-out/runtime_metrics.jsonl'

echo "=== [Stage 3] 3. Profiling bcrypt auth workload with UV_THREADPOOL_SIZE=4 (20 VUs, 15s) ==="
docker run --rm --name perf_k6 \
  -u "$UID_GID" \
  --network "$NET" \
  -v "$ROOT_DIR/k6:/scripts:ro" \
  -v "$OUT:/out" \
  -e BASE_URL=http://node:5000 \
  -e VUS=20 \
  -e DURATION=15s \
  grafana/k6:latest run \
  --summary-export=/out/auth_uv4.json \
  --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" \
  /scripts/auth-load.js | tee "$OUT/auth_uv4.txt"

docker exec perf_node sh -c 'cp /probe-out/runtime_metrics.jsonl /probe-out/runtime_metrics_auth_uv4.jsonl && : > /probe-out/runtime_metrics.jsonl'

# Send SIGINT to node so V8 flushes .cpuprofile cleanly
echo "=== [Stage 3] 4. Flushing V8 CPU profile ==="
docker kill --signal=SIGINT perf_node 2>/dev/null || true
sleep 3

echo "=== [Stage 3] 5. Testing bcrypt auth workload with UV_THREADPOOL_SIZE=12 (20 VUs, 15s) ==="
PERF_UV_POOL=12 docker compose -f "$ROOT_DIR/docker-compose.baseline.yml" -f "$ROOT_DIR/docker-compose.profile.yml" up -d --no-deps --force-recreate node
sleep 4
curl -sf http://localhost:15000/health >/dev/null
docker exec perf_node sh -c ': > /probe-out/runtime_metrics.jsonl'

docker run --rm --name perf_k6 \
  -u "$UID_GID" \
  --network "$NET" \
  -v "$ROOT_DIR/k6:/scripts:ro" \
  -v "$OUT:/out" \
  -e BASE_URL=http://node:5000 \
  -e VUS=20 \
  -e DURATION=15s \
  grafana/k6:latest run \
  --summary-export=/out/auth_uv12.json \
  --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" \
  /scripts/auth-load.js | tee "$OUT/auth_uv12.txt"

docker exec perf_node sh -c 'cp /probe-out/runtime_metrics.jsonl /probe-out/runtime_metrics_auth_uv12.jsonl'

# Restore clean unprofiled perf_node
docker compose -f "$ROOT_DIR/docker-compose.baseline.yml" up -d --no-deps --force-recreate node >/dev/null 2>&1
sleep 3

echo "=== [Stage 3] 6. Running Node.js micro-benchmarks (Sync vs Async vs Worker Threads & JSON scaling) ==="
docker run --rm -e UV_THREADPOOL_SIZE=4 -v "$ROOT_DIR/runtime-probe:/probe:ro" node:20-alpine node /probe/microbench-node.js > "$OUT/microbench_uv4.json"
docker run --rm -e UV_THREADPOOL_SIZE=12 -v "$ROOT_DIR/runtime-probe:/probe:ro" node:20-alpine node /probe/microbench-node.js > "$OUT/microbench_uv12.json"

# Fix permissions on outputs
docker run --rm -v "$OUT:/out" alpine:latest chmod -R a+r /out

echo "=== ALL STAGE 3 EXPERIMENTS COMPLETED ==="

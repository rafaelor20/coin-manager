#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT_DIR/results/stage2"
mkdir -p "$OUT"
chmod -R 777 "$OUT"

NET="coin-manager-perf_default"
UID_GID="$(id -u):$(id -g)"

run_psql() {
  docker exec -i perf_postgres psql -U postgres -d coin_manager "$@"
}

echo "=== [Stage 2] Seeding realistic production-scale dataset ==="
run_psql < "$ROOT_DIR/scripts/seed-scale.sql" > "$OUT/seed_scale.log" 2>&1

run_psql -c '
SELECT
  (SELECT count(*) FROM "User") AS users,
  (SELECT count(*) FROM "Session") AS sessions,
  (SELECT count(*) FROM "Transaction") AS transactions,
  (SELECT count(*) FROM "Debt") AS debts,
  (SELECT count(*) FROM "Credit") AS credits;
' | tee "$OUT/table_counts.txt"

# Get a real session token for EXPLAIN queries
SAMPLE_TOKEN=$(curl -s -X POST http://localhost:15000/auth/sign-in \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@test.com","password":"qwerasdf"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")

run_explains() {
  local LABEL="$1"
  local FILE="$OUT/explain_${LABEL}.txt"
  echo "=== EXPLAIN (ANALYZE, BUFFERS) — $LABEL ===" > "$FILE"

  echo -e "\n--- Q1: Session lookup by token (authenticateToken) ---" >> "$FILE"
  run_psql -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id, \"userId\", token, \"createdAt\" FROM \"Session\" WHERE token = '$SAMPLE_TOKEN' LIMIT 1;" >> "$FILE"

  echo -e "\n--- Q2: Transaction historic by userId (GET /transactions/historic) ---" >> "$FILE"
  run_psql -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id, \"userId\", entity, description, amount, \"createdAt\" FROM \"Transaction\" WHERE \"userId\" = 1;" >> "$FILE"

  echo -e "\n--- Q3: Unpaid Debts by userId (GET /debts) ---" >> "$FILE"
  run_psql -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id, \"userId\", description, creditor, amount, \"createdAt\", paid, \"payDate\" FROM \"Debt\" WHERE \"userId\" = 1 AND paid = false;" >> "$FILE"

  echo -e "\n--- Q4: All Debts by userId (GET /debts/all) ---" >> "$FILE"
  run_psql -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id, \"userId\", description, creditor, amount, \"createdAt\", paid, \"payDate\" FROM \"Debt\" WHERE \"userId\" = 1;" >> "$FILE"

  echo -e "\n--- Q5: Unpaid Credits by userId (GET /credits) ---" >> "$FILE"
  run_psql -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id, \"userId\", description, debtor, amount, \"createdAt\", paid, \"payDate\" FROM \"Credit\" WHERE \"userId\" = 1 AND paid = false;" >> "$FILE"

  echo -e "\n--- Q6: User lookup by reset token (POST /auth/reset-password) ---" >> "$FILE"
  run_psql -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id, email, token FROM \"User\" WHERE token = '9999' LIMIT 1;" >> "$FILE"
}

run_k6_db() {
  local NAME="$1"
  local VUS="${2:-50}"
  local DUR="${3:-20s}"
  local TEL_DIR="$OUT/telemetry_${NAME}"
  mkdir -p "$TEL_DIR"

  run_psql -c "SELECT pg_stat_statements_reset();" >/dev/null
  "$ROOT_DIR/scripts/collect-telemetry.sh" "$TEL_DIR" "perf_node,perf_postgres" &
  local TEL_PID=$!

  docker run --rm --name perf_k6 \
    -u "$UID_GID" \
    --network "$NET" \
    -v "$ROOT_DIR/k6:/scripts:ro" \
    -v "$OUT:/out" \
    -e BASE_URL=http://node:5000 \
    -e VUS="$VUS" \
    -e DURATION="$DUR" \
    grafana/k6:latest run \
    --summary-export="/out/${NAME}.json" \
    --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" \
    /scripts/baseline-steady.js | tee "$OUT/${NAME}.txt"

  kill "$TEL_PID" 2>/dev/null || true
  wait "$TEL_PID" 2>/dev/null || true

  run_psql -c "
    SELECT calls, round(total_exec_time::numeric,2) AS total_ms,
           round(mean_exec_time::numeric,3) AS mean_ms,
           round(max_exec_time::numeric,3) AS max_ms,
           rows, shared_blks_hit, shared_blks_read,
           left(regexp_replace(query, '\s+', ' ', 'g'), 90) AS query
    FROM pg_stat_statements
    WHERE query NOT LIKE '%pg_stat%'
    ORDER BY total_exec_time DESC
    LIMIT 12;
  " > "$OUT/${NAME}_pg_statements.txt"
}

# Step 2A: WITHOUT indexes
echo "=== [Stage 2] Experiment A: WITHOUT secondary indexes ==="
run_psql < "$ROOT_DIR/scripts/drop-indexes.sql" >/dev/null
run_explains "without_indexes"
run_k6_db "db_without_indexes" 50 20s

# Step 2B: WITH indexes
echo "=== [Stage 2] Experiment B: WITH secondary indexes ==="
run_psql < "$ROOT_DIR/scripts/create-indexes.sql" >/dev/null
run_explains "with_indexes"
run_k6_db "db_with_indexes" 50 20s

# Step 2C: Connection Pool Sizing Experiment (connection_limit = 2, 5, 13, 25, 50)
echo "=== [Stage 2] Experiment C: Prisma Connection Pool Sizing ==="
for POOL in 2 5 13 25 50; do
  echo "--- Testing connection_limit=$POOL ---"
  PERF_DATABASE_URL="postgresql://postgres:root@postgres:5432/coin_manager?schema=public&connection_limit=${POOL}&pool_timeout=10" \
    docker compose -f "$ROOT_DIR/docker-compose.baseline.yml" up -d --no-deps --force-recreate node >/dev/null 2>&1
  sleep 4
  curl -sf http://localhost:15000/health >/dev/null
  run_k6_db "pool_${POOL}" 100 15s
done

# Restore default pool
PERF_DATABASE_URL="postgresql://postgres:root@postgres:5432/coin_manager?schema=public" \
  docker compose -f "$ROOT_DIR/docker-compose.baseline.yml" up -d --no-deps --force-recreate node >/dev/null 2>&1
sleep 4

# Step 2D: Lock Contention & Long Transaction Experiment
echo "=== [Stage 2] Experiment D: Lock Contention & Long Transaction ==="
# Hold a row lock for 4 seconds in background while another session tries to update the same row
(
  run_psql -c "BEGIN; UPDATE \"Debt\" SET amount = amount WHERE id = 1; SELECT pg_sleep(4); COMMIT;" >/dev/null 2>&1
) &
LOCKER_PID=$!
sleep 0.5
(
  run_psql -c "UPDATE \"Debt\" SET amount = amount WHERE id = 1;" >/dev/null 2>&1
) &
WAITER_PID=$!
sleep 0.5

run_psql -c "
SELECT
  a.pid,
  a.state,
  a.wait_event_type,
  a.wait_event,
  round(extract(epoch FROM (now() - a.xact_start))::numeric, 2) AS xact_sec,
  l.locktype,
  l.mode,
  l.granted,
  left(a.query, 70) AS query
FROM pg_stat_activity a
JOIN pg_locks l ON a.pid = l.pid
WHERE a.datname = 'coin_manager' AND a.pid <> pg_backend_pid()
ORDER BY l.granted ASC, a.pid;
" | tee "$OUT/lock_contention.txt"

wait "$LOCKER_PID" "$WAITER_PID" 2>/dev/null || true

# Index sizes & table stats
run_psql -c "
SELECT relname AS table_name,
       seq_scan, seq_tup_read, idx_scan, idx_tup_fetch,
       pg_size_pretty(pg_relation_size(relid)) AS table_size,
       pg_size_pretty(pg_indexes_size(relid)) AS index_size
FROM pg_stat_user_tables
ORDER BY pg_total_relation_size(relid) DESC;
" | tee "$OUT/table_stats.txt"

echo "=== ALL STAGE 2 EXPERIMENTS COMPLETED ==="

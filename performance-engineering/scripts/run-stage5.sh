#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT_DIR/results/stage5"
mkdir -p "$OUT"
chmod -R 777 "$OUT"

NET="coin-manager-perf_default"
UID_GID="$(id -u):$(id -g)"

run_psql() {
  docker exec -i perf_postgres psql -U postgres -d coin_manager "$@"
}

TOKEN=$(curl -s -X POST http://localhost:15000/auth/sign-in \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@test.com","password":"qwerasdf"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")

echo "=== [Stage 5] 1. Empirical Race #1: 10 Concurrent Partial Debt Payments (\$100 each on \$1000 debt) ==="
DEBT1_ID=$(curl -s -X POST http://localhost:15000/debts/store \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"creditor":"RaceBank1","description":"Partial race test","amount":1000,"payDate":null}' | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")

docker run --rm --name perf_k6 -u "$UID_GID" --network "$NET" \
  -v "$ROOT_DIR/k6:/scripts:ro" -v "$OUT:/out" \
  -e BASE_URL=http://node:5000 -e MODE=partial-debt -e TARGET_ID="$DEBT1_ID" \
  -e PAY_AMOUNT=100 -e VUS=10 -e TOKEN="$TOKEN" \
  grafana/k6:latest run --summary-export=/out/race_partial_debt.json /scripts/concurrency-race.js > "$OUT/race_partial_debt.txt"

run_psql -c "
SELECT 'PARTIAL_DEBT_RACE' AS test,
       d.id, d.amount AS actual_remaining_amount, d.paid,
       0 AS expected_remaining_amount,
       (SELECT count(*) FROM \"Transaction\" t WHERE t.description = 'Payment of debt ' || d.id) AS tx_count,
       (SELECT coalesce(sum(t.amount),0) FROM \"Transaction\" t WHERE t.description = 'Payment of debt ' || d.id) AS total_tx_amount
FROM \"Debt\" d WHERE d.id = $DEBT1_ID;
" | tee "$OUT/race_partial_debt_db.txt"

echo "=== [Stage 5] 2. Empirical Race #2: 10 Concurrent Full Debt Payments (\$500 each on \$500 debt) ==="
DEBT2_ID=$(curl -s -X POST http://localhost:15000/debts/store \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"creditor":"RaceBank2","description":"Full double-pay test","amount":500,"payDate":null}' | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")

docker run --rm --name perf_k6 -u "$UID_GID" --network "$NET" \
  -v "$ROOT_DIR/k6:/scripts:ro" -v "$OUT:/out" \
  -e BASE_URL=http://node:5000 -e MODE=full-debt -e TARGET_ID="$DEBT2_ID" \
  -e PAY_AMOUNT=500 -e VUS=10 -e TOKEN="$TOKEN" \
  grafana/k6:latest run --summary-export=/out/race_full_debt.json /scripts/concurrency-race.js > "$OUT/race_full_debt.txt"

run_psql -c "
SELECT 'FULL_DEBT_DOUBLE_PAY' AS test,
       d.id, d.amount, d.paid,
       (SELECT count(*) FROM \"Transaction\" t WHERE t.description = 'Payment of debt ' || d.id) AS actual_tx_count,
       1 AS expected_tx_count,
       (SELECT coalesce(sum(t.amount),0) FROM \"Transaction\" t WHERE t.description = 'Payment of debt ' || d.id) AS actual_total_debited,
       -500 AS expected_total_debited
FROM \"Debt\" d WHERE d.id = $DEBT2_ID;
" | tee "$OUT/race_full_debt_db.txt"

echo "=== [Stage 5] 3. Empirical Race #3: 10 Concurrent Full Credit Payments (\$500 each on \$500 credit) ==="
CREDIT1_ID=$(curl -s -X POST http://localhost:15000/credits/store \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"debtor":"RaceDebtor1","description":"Credit double-pay test","amount":500,"payDate":null}' | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")

docker run --rm --name perf_k6 -u "$UID_GID" --network "$NET" \
  -v "$ROOT_DIR/k6:/scripts:ro" -v "$OUT:/out" \
  -e BASE_URL=http://node:5000 -e MODE=full-credit -e TARGET_ID="$CREDIT1_ID" \
  -e PAY_AMOUNT=500 -e VUS=10 -e TOKEN="$TOKEN" \
  grafana/k6:latest run --summary-export=/out/race_full_credit.json /scripts/concurrency-race.js > "$OUT/race_full_credit.txt"

run_psql -c "
SELECT 'FULL_CREDIT_DOUBLE_PAY' AS test,
       c.id, c.amount, c.paid,
       (SELECT count(*) FROM \"Transaction\" t WHERE t.description = 'Payment of credit ' || c.id) AS actual_tx_count,
       1 AS expected_tx_count,
       (SELECT coalesce(sum(t.amount),0) FROM \"Transaction\" t WHERE t.description = 'Payment of credit ' || c.id) AS actual_total_credited,
       500 AS expected_total_credited
FROM \"Credit\" c WHERE c.id = $CREDIT1_ID;
" | tee "$OUT/race_full_credit_db.txt"

echo "=== [Stage 5] 4. Experimental Idempotency-Key Proof via Gateway (10 simultaneous retries with same key) ==="
GW_ENABLE_CACHE="false" GW_ENABLE_IDEMPOTENCY="true" GW_ENABLE_RESILIENCE="false" \
  docker compose -f "$ROOT_DIR/docker-compose.baseline.yml" -f "$ROOT_DIR/docker-compose.optimized.yml" up -d --force-recreate redis gateway >/dev/null 2>&1
sleep 3
curl -sf http://localhost:18081/_gateway/reset-metrics >/dev/null

DEBT3_ID=$(curl -s -X POST http://localhost:15000/debts/store \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"creditor":"IdemBank","description":"Idempotency test","amount":500,"payDate":null}' | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")

docker run --rm --name perf_k6 -u "$UID_GID" --network "$NET" \
  -v "$ROOT_DIR/k6:/scripts:ro" -v "$OUT:/out" \
  -e BASE_URL=http://gateway:8081 -e MODE=full-debt -e TARGET_ID="$DEBT3_ID" \
  -e PAY_AMOUNT=500 -e VUS=10 -e TOKEN="$TOKEN" -e IDEM_KEY="idem-debt-pay-001" \
  grafana/k6:latest run --summary-export=/out/idempotency_proof.json /scripts/concurrency-race.js > "$OUT/idempotency_proof.txt"

curl -s http://localhost:18081/_gateway/metrics > "$OUT/idempotency_gw_metrics.json"
run_psql -c "
SELECT 'IDEMPOTENCY_KEY_PROOF' AS test,
       d.id, d.amount, d.paid,
       (SELECT count(*) FROM \"Transaction\" t WHERE t.description = 'Payment of debt ' || d.id) AS actual_tx_count,
       1 AS expected_tx_count,
       (SELECT coalesce(sum(t.amount),0) FROM \"Transaction\" t WHERE t.description = 'Payment of debt ' || d.id) AS actual_total_debited,
       -500 AS expected_total_debited
FROM \"Debt\" d WHERE d.id = $DEBT3_ID;
" | tee "$OUT/idempotency_proof_db.txt"

echo "=== [Stage 5] 5. PostgreSQL Locking Strategies & Deadlock Integrity Benchmark ==="
# Run concurrent PostgreSQL transactions comparing:
# (a) SELECT FOR UPDATE (pessimistic lock) on 10 concurrent partial payments of $100 on $1000
# (b) Atomic conditional UPDATE WHERE (optimistic/atomic) on 10 concurrent full payments of $500 on $500
# (c) Deadlock reproduction vs deterministic lock ordering
DEBT_PESS=$(curl -s -X POST http://localhost:15000/debts/store \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"creditor":"PessBank","description":"Pessimistic lock test","amount":1000,"payDate":null}' | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")

for i in $(seq 1 10); do
  run_psql -c "
    BEGIN;
    WITH locked AS (
      SELECT id, amount, creditor FROM \"Debt\" WHERE id = $DEBT_PESS AND paid = false FOR UPDATE
    ), upd AS (
      UPDATE \"Debt\" d
      SET amount = CASE WHEN d.amount > 100 THEN d.amount - 100 ELSE 0 END,
          paid   = CASE WHEN d.amount <= 100 THEN true ELSE false END
      FROM locked l
      WHERE d.id = l.id
      RETURNING d.id, l.creditor
    )
    INSERT INTO \"Transaction\" (\"userId\", description, amount, entity)
    SELECT 1, 'Pess lock pay debt ' || id, -100, creditor FROM upd;
    COMMIT;
  " >/dev/null 2>&1 &
done
wait

DEBT_OPT=$(curl -s -X POST http://localhost:15000/debts/store \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"creditor":"OptBank","description":"Atomic conditional test","amount":500,"payDate":null}' | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")

for i in $(seq 1 10); do
  run_psql -c "
    BEGIN;
    WITH upd AS (
      UPDATE \"Debt\"
      SET paid = true, amount = 0
      WHERE id = $DEBT_OPT AND paid = false AND amount >= 500
      RETURNING id, creditor
    )
    INSERT INTO \"Transaction\" (\"userId\", description, amount, entity)
    SELECT 1, 'Atomic pay debt ' || id, -500, creditor FROM upd;
    COMMIT;
  " >/dev/null 2>&1 &
done
wait

run_psql -c "
SELECT 'PESSIMISTIC_FOR_UPDATE' AS strategy, d.id, d.amount, d.paid,
       (SELECT count(*) FROM \"Transaction\" t WHERE t.description = 'Pess lock pay debt ' || d.id) AS tx_count,
       (SELECT coalesce(sum(t.amount),0) FROM \"Transaction\" t WHERE t.description = 'Pess lock pay debt ' || d.id) AS total_tx
FROM \"Debt\" d WHERE d.id = $DEBT_PESS
UNION ALL
SELECT 'ATOMIC_CONDITIONAL_UPDATE' AS strategy, d.id, d.amount, d.paid,
       (SELECT count(*) FROM \"Transaction\" t WHERE t.description = 'Atomic pay debt ' || d.id) AS tx_count,
       (SELECT coalesce(sum(t.amount),0) FROM \"Transaction\" t WHERE t.description = 'Atomic pay debt ' || d.id) AS total_tx
FROM \"Debt\" d WHERE d.id = $DEBT_OPT;
" | tee "$OUT/locking_strategies_proof.txt"

# Deadlock reproduction test (inverted lock order on DEBT_PESS and DEBT_OPT)
(
  run_psql -c "BEGIN; SELECT id FROM \"Debt\" WHERE id = $DEBT_PESS FOR UPDATE; SELECT pg_sleep(0.5); SELECT id FROM \"Debt\" WHERE id = $DEBT_OPT FOR UPDATE; COMMIT;" 2>&1
) > "$OUT/deadlock_tx1.txt" &
P1=$!
(
  run_psql -c "BEGIN; SELECT id FROM \"Debt\" WHERE id = $DEBT_OPT FOR UPDATE; SELECT pg_sleep(0.5); SELECT id FROM \"Debt\" WHERE id = $DEBT_PESS FOR UPDATE; COMMIT;" 2>&1
) > "$OUT/deadlock_tx2.txt" &
P2=$!
wait "$P1" "$P2" || true
cat "$OUT/deadlock_tx1.txt" "$OUT/deadlock_tx2.txt" | tee "$OUT/deadlock_proof.txt"

echo "=== ALL STAGE 5 EXPERIMENTS COMPLETED ==="

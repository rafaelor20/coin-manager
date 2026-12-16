#!/usr/bin/env bash
set -euo pipefail

OUT_DIR="${1:?Usage: collect-telemetry.sh <output_dir> <containers_csv>}"
CONTAINERS="${2:-perf_node,perf_postgres,perf_frontend,perf_k6}"
mkdir -p "$OUT_DIR"

STATS_FILE="$OUT_DIR/docker_stats.csv"
PG_FILE="$OUT_DIR/pg_activity.csv"
HOST_FILE="$OUT_DIR/host_cpu.csv"

echo "timestamp,container,cpu_perc,mem_usage,mem_perc,net_io,block_io,pids" > "$STATS_FILE"
echo "timestamp,total_conns,active,idle,idle_in_tx,waiting_locks" > "$PG_FILE"
echo "timestamp,load1,mem_used_mb,mem_avail_mb" > "$HOST_FILE"

IFS=',' read -ra CONTAINER_ARR <<< "$CONTAINERS"

while true; do
  TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")

  # Collect docker stats for running containers in our list
  RUNNING=$(docker ps --format '{{.Names}}' | grep -E "^($(echo "$CONTAINERS" | tr ',' '|'))$" || true)
  if [ -n "$RUNNING" ]; then
    docker stats --no-stream --format "{{.Name}},{{.CPUPerc}},{{.MemUsage}},{{.MemPerc}},{{.NetIO}},{{.BlockIO}},{{.PIDs}}" $RUNNING 2>/dev/null | while IFS= read -r line; do
      echo "$TS,$line" >> "$STATS_FILE"
    done
  fi

  # Collect PostgreSQL activity if perf_postgres is running
  if docker ps --format '{{.Names}}' | grep -q '^perf_postgres$'; then
    PG_ROW=$(docker exec perf_postgres psql -U postgres -d coin_manager -t -A -F ',' -c "
      SELECT
        count(*) AS total,
        count(*) FILTER (WHERE state = 'active') AS active,
        count(*) FILTER (WHERE state = 'idle') AS idle,
        count(*) FILTER (WHERE state = 'idle in transaction') AS idle_in_tx,
        count(*) FILTER (WHERE wait_event_type = 'Lock') AS waiting_locks
      FROM pg_stat_activity
      WHERE datname = 'coin_manager' AND pid <> pg_backend_pid();
    " 2>/dev/null || echo "0,0,0,0,0")
    echo "$TS,$PG_ROW" >> "$PG_FILE"
  fi

  # Collect host load & memory
  LOAD1=$(awk '{print $1}' /proc/loadavg)
  MEM_USED=$(free -m | awk '/Mem:/ {print $3}')
  MEM_AVAIL=$(free -m | awk '/Mem:/ {print $7}')
  echo "$TS,$LOAD1,$MEM_USED,$MEM_AVAIL" >> "$HOST_FILE"

  sleep 1
done

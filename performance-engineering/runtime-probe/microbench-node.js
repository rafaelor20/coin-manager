'use strict';
// Stage 3 Micro-benchmark: Sync vs Async, Event Loop Delay under CPU-bound load,
// JSON serialization scaling, and Worker Threads evaluation (run inside node:20-alpine container).

const { performance, monitorEventLoopDelay } = require('perf_hooks');
const crypto = require('crypto');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

if (!isMainThread) {
  const { password, salt, iterations } = workerData;
  const hash = crypto.pbkdf2Sync(password, salt, iterations, 64, 'sha512').toString('hex');
  parentPort.postMessage(hash.slice(0, 16));
  process.exit(0);
}

async function measureEventLoopDuring(label, fn) {
  const h = monitorEventLoopDelay({ resolution: 5 });
  h.enable();
  let ticks = 0;
  const iv = setInterval(() => { ticks++; }, 10);
  const t0 = performance.now();
  await fn();
  const elapsed = performance.now() - t0;
  clearInterval(iv);
  h.disable();
  return {
    label,
    elapsedMs: Number(elapsed.toFixed(2)),
    expectedTicks: Math.floor(elapsed / 10),
    observedTicks: ticks,
    elDelayP50Ms: Number((h.percentile(50) / 1e6).toFixed(2)),
    elDelayP95Ms: Number((h.percentile(95) / 1e6).toFixed(2)),
    elDelayMaxMs: Number((h.max / 1e6).toFixed(2)),
  };
}

function runWorker(password, salt, iterations) {
  return new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { password, salt, iterations } });
    w.on('message', resolve);
    w.on('error', reject);
  });
}

function pbkdf2Async(password, salt, iterations) {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(password, salt, iterations, 64, 'sha512', (err, key) => {
      if (err) reject(err);
      else resolve(key.toString('hex').slice(0, 16));
    });
  });
}

async function main() {
  const results = {};

  // 1. Sync vs Async vs Worker Threads (20 concurrent CPU-heavy password hashes)
  const JOBS = 20;
  const ITER = 120000; // ~comparable to bcrypt cost 12 (~120-200ms per op)

  results.sync_blocking = await measureEventLoopDuring('Sync pbkdf2Sync x20 (main thread blocked)', async () => {
    for (let i = 0; i < JOBS; i++) {
      crypto.pbkdf2Sync('qwerasdf', 'salt_' + i, ITER, 64, 'sha512');
    }
  });

  results.async_libuv = await measureEventLoopDuring(
    `Async pbkdf2 x20 (UV_THREADPOOL_SIZE=${process.env.UV_THREADPOOL_SIZE || 4})`,
    async () => {
      await Promise.all(Array.from({ length: JOBS }, (_, i) => pbkdf2Async('qwerasdf', 'salt_' + i, ITER)));
    }
  );

  results.worker_threads = await measureEventLoopDuring('Worker Threads x20 (pool of 6 workers)', async () => {
    const poolSize = 6;
    let idx = 0;
    const runners = Array.from({ length: poolSize }, async () => {
      while (idx < JOBS) {
        const myIdx = idx++;
        await runWorker('qwerasdf', 'salt_' + myIdx, ITER);
      }
    });
    await Promise.all(runners);
  });

  // 2. JSON serialization scaling (simulating unbounded GET /transactions/historic)
  results.json_serialization = [];
  for (const count of [25, 500, 5000, 25000]) {
    const rows = Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      userId: 1,
      entity: `Merchant Store #${i % 100}`,
      description: `Historical transaction record description #${i}`,
      amount: -42.5,
      createdAt: new Date().toISOString(),
    }));
    const t0 = performance.now();
    let payloadBytes = 0;
    const REPS = count >= 25000 ? 10 : 50;
    for (let r = 0; r < REPS; r++) {
      const s = JSON.stringify(rows);
      payloadBytes = Buffer.byteLength(s);
    }
    const avgMs = (performance.now() - t0) / REPS;
    results.json_serialization.push({
      rowCount: count,
      payloadKb: Number((payloadBytes / 1024).toFixed(2)),
      avgStringifyMs: Number(avgMs.toFixed(3)),
      maxTheoreticalRpsSingleThread: Number((1000 / Math.max(avgMs, 0.001)).toFixed(1)),
    });
  }

  console.log(JSON.stringify(results, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

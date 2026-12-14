'use strict';
// Non-invasive Node.js runtime telemetry probe loaded via NODE_OPTIONS="--require /probe/probe.js"
// Collects Event Loop Delay, GC pauses, V8 Heap, RSS, and active handles without modifying project code.

const fs = require('fs');
const http = require('http');
const v8 = require('v8');
const { monitorEventLoopDelay, PerformanceObserver, constants } = require('perf_hooks');

const OUT_FILE = process.env.PROBE_OUT || '/probe-out/runtime_metrics.jsonl';
const PROBE_PORT = Number(process.env.PROBE_PORT || 9100);

const elMonitor = monitorEventLoopDelay({ resolution: 10 });
elMonitor.enable();

const gcStats = {
  count: 0,
  totalDurationMs: 0,
  maxDurationMs: 0,
  byKind: { minor: 0, major: 0, incremental: 0, weakcb: 0 },
};

const gcKindMap = {
  [constants.NODE_PERFORMANCE_GC_MINOR]: 'minor',
  [constants.NODE_PERFORMANCE_GC_MAJOR]: 'major',
  [constants.NODE_PERFORMANCE_GC_INCREMENTAL]: 'incremental',
  [constants.NODE_PERFORMANCE_GC_WEAKCB]: 'weakcb',
};

const obs = new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    gcStats.count += 1;
    gcStats.totalDurationMs += entry.duration;
    if (entry.duration > gcStats.maxDurationMs) gcStats.maxDurationMs = entry.duration;
    const kind = gcKindMap[entry.detail?.kind ?? entry.kind] || 'minor';
    gcStats.byKind[kind] = (gcStats.byKind[kind] || 0) + 1;
  }
});
obs.observe({ entryTypes: ['gc'] });

let latestSnapshot = null;

function sample() {
  const mem = process.memoryUsage();
  const heap = v8.getHeapStatistics();
  const snap = {
    ts: new Date().toISOString(),
    pid: process.pid,
    uptimeSec: Number(process.uptime().toFixed(2)),
    eventLoopDelayMs: {
      min: Number((elMonitor.min / 1e6).toFixed(3)),
      mean: Number((elMonitor.mean / 1e6).toFixed(3)),
      p50: Number((elMonitor.percentile(50) / 1e6).toFixed(3)),
      p95: Number((elMonitor.percentile(95) / 1e6).toFixed(3)),
      p99: Number((elMonitor.percentile(99) / 1e6).toFixed(3)),
      max: Number((elMonitor.max / 1e6).toFixed(3)),
    },
    memoryMb: {
      rss: Number((mem.rss / 1048576).toFixed(2)),
      heapUsed: Number((mem.heapUsed / 1048576).toFixed(2)),
      heapTotal: Number((mem.heapTotal / 1048576).toFixed(2)),
      external: Number((mem.external / 1048576).toFixed(2)),
      arrayBuffers: Number((mem.arrayBuffers / 1048576).toFixed(2)),
      heapLimit: Number((heap.heap_size_limit / 1048576).toFixed(2)),
    },
    gc: {
      count: gcStats.count,
      totalDurationMs: Number(gcStats.totalDurationMs.toFixed(3)),
      maxDurationMs: Number(gcStats.maxDurationMs.toFixed(3)),
      byKind: { ...gcStats.byKind },
    },
  };
  latestSnapshot = snap;
  elMonitor.reset();

  try {
    fs.appendFileSync(OUT_FILE, JSON.stringify(snap) + '\n');
  } catch (_) {}
}

const timer = setInterval(sample, 1000);
timer.unref();

const srv = http.createServer((req, res) => {
  if (req.url === '/metrics') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(latestSnapshot || { status: 'warming_up' }));
    return;
  }
  res.writeHead(404);
  res.end('Not Found');
});
srv.listen(PROBE_PORT, '0.0.0.0');
srv.unref();

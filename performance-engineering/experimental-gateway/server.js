'use strict';
// Experimental Non-Invasive Gateway for Stages 4, 5, 7, 8
// Zero external dependencies (runs on node:20-alpine + redis:7-alpine)
// Features:
//   - Stage 4: Redis Cache-Aside, TTL, Write Invalidation, Single-Flight Cache Stampede protection, Hit Ratio metrics
//   - Stage 5: Redis Idempotency-Key atomic lock & response replay
//   - Stage 7: Upstream Timeout, Exponential Backoff + Jitter Retry (GET), Circuit Breaker

const http = require('http');
const net = require('net');
const crypto = require('crypto');

const PORT = Number(process.env.GATEWAY_PORT || 8081);
const UPSTREAM_HOST = process.env.UPSTREAM_HOST || 'node';
const UPSTREAM_PORT = Number(process.env.UPSTREAM_PORT || 5000);
const REDIS_HOST = process.env.REDIS_HOST || 'redis';
const REDIS_PORT = Number(process.env.REDIS_PORT || 6379);

const ENABLE_CACHE = process.env.ENABLE_CACHE === 'true';
const CACHE_TTL_SEC = Number(process.env.CACHE_TTL_SEC || 30);
const STAMPEDE_LOCK = process.env.STAMPEDE_LOCK !== 'false';
const INVALIDATE_ON_WRITE = process.env.INVALIDATE_ON_WRITE !== 'false';

const ENABLE_IDEMPOTENCY = process.env.ENABLE_IDEMPOTENCY === 'true';
const ENABLE_RESILIENCE = process.env.ENABLE_RESILIENCE === 'true';
const UPSTREAM_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS || 2500);
const MAX_RETRIES = Number(process.env.MAX_RETRIES || 2);
const BASE_BACKOFF_MS = Number(process.env.BASE_BACKOFF_MS || 50);
const CB_FAILURE_THRESHOLD = Number(process.env.CB_FAILURE_THRESHOLD || 5);
const CB_RESET_MS = Number(process.env.CB_RESET_MS || 5000);

const upstreamAgent = new http.Agent({ keepAlive: true, maxSockets: 256, keepAliveMsecs: 30000 });

// --- Minimal zero-dependency Redis RESP client with auto-reconnect ---
class SimpleRedis {
  constructor(host, port) {
    this.host = host;
    this.port = port;
    this.socket = null;
    this.queue = [];
    this.buf = Buffer.alloc(0);
    this.connected = false;
    this.connect();
  }

  connect() {
    this.socket = net.createConnection({ host: this.host, port: this.port }, () => {
      this.connected = true;
    });
    this.socket.setNoDelay(true);
    this.socket.on('data', (chunk) => {
      this.buf = Buffer.concat([this.buf, chunk]);
      this.parse();
    });
    this.socket.on('error', () => {
      this.connected = false;
      this.flushErrors(new Error('Redis error'));
    });
    this.socket.on('close', () => {
      this.connected = false;
      this.flushErrors(new Error('Redis closed'));
      setTimeout(() => this.connect(), 500);
    });
  }

  flushErrors(err) {
    while (this.queue.length) {
      const item = this.queue.shift();
      item.reject(err);
    }
    this.buf = Buffer.alloc(0);
  }

  parse() {
    while (this.queue.length > 0 && this.buf.length > 0) {
      const res = this.tryParseOne(this.buf, 0);
      if (!res) break;
      this.buf = this.buf.subarray(res.nextOffset);
      const item = this.queue.shift();
      if (res.isError) item.reject(new Error(res.value));
      else item.resolve(res.value);
    }
  }

  tryParseOne(buf, offset) {
    if (offset >= buf.length) return null;
    const prefix = buf[offset];
    const crlf = buf.indexOf('\r\n', offset);
    if (crlf === -1) return null;

    if (prefix === 43) { // '+'
      return { value: buf.subarray(offset + 1, crlf).toString(), nextOffset: crlf + 2, isError: false };
    }
    if (prefix === 45) { // '-'
      return { value: buf.subarray(offset + 1, crlf).toString(), nextOffset: crlf + 2, isError: true };
    }
    if (prefix === 58) { // ':'
      return { value: Number(buf.subarray(offset + 1, crlf).toString()), nextOffset: crlf + 2, isError: false };
    }
    if (prefix === 36) { // '$'
      const len = Number(buf.subarray(offset + 1, crlf).toString());
      if (len === -1) return { value: null, nextOffset: crlf + 2, isError: false };
      const end = crlf + 2 + len;
      if (buf.length < end + 2) return null;
      return { value: buf.subarray(crlf + 2, end).toString('utf8'), nextOffset: end + 2, isError: false };
    }
    if (prefix === 42) { // '*'
      const count = Number(buf.subarray(offset + 1, crlf).toString());
      if (count === -1) return { value: null, nextOffset: crlf + 2, isError: false };
      let cur = crlf + 2;
      const arr = [];
      for (let i = 0; i < count; i++) {
        const elem = this.tryParseOne(buf, cur);
        if (!elem) return null;
        arr.push(elem.value);
        cur = elem.nextOffset;
      }
      return { value: arr, nextOffset: cur, isError: false };
    }
    return null;
  }

  cmd(...args) {
    return new Promise((resolve, reject) => {
      if (!this.connected) return reject(new Error('Redis disconnected'));
      let payload = `*${args.length}\r\n`;
      for (const a of args) {
        const s = String(a);
        payload += `$${Buffer.byteLength(s)}\r\n${s}\r\n`;
      }
      this.queue.push({ resolve, reject });
      this.socket.write(payload);
    });
  }
}

const redis = (ENABLE_CACHE || ENABLE_IDEMPOTENCY) ? new SimpleRedis(REDIS_HOST, REDIS_PORT) : null;

// --- Metrics & Circuit Breaker state ---
const metrics = {
  totalRequests: 0,
  cacheHits: 0,
  cacheMisses: 0,
  cacheBypass: 0,
  stampedeCoalesced: 0,
  invalidations: 0,
  idempotencyReplays: 0,
  idempotencyConflicts: 0,
  upstreamCalls: 0,
  upstreamErrors: 0,
  timeouts: 0,
  retries: 0,
  circuitTrips: 0,
  circuitRejects: 0,
};

const cb = {
  state: 'CLOSED', // CLOSED | OPEN | HALF_OPEN
  failures: 0,
  openedAt: 0,
};

const inFlight = new Map(); // Single-flight stampede coalescing map

const CACHEABLE_PATHS = new Set([
  '/transactions/historic',
  '/debts',
  '/debts/all',
  '/credits',
  '/credits/all',
]);

function extractUserScope(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length === 3) {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      const tokHash = crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);
      return { userId: payload.userId || 'unknown', tokHash };
    }
  } catch (_) {}
  return { userId: 'unknown', tokHash: crypto.createHash('sha256').update(token).digest('hex').slice(0, 16) };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function forwardOnce(method, path, headers, bodyBuf, timeoutMs) {
  return new Promise((resolve, reject) => {
    metrics.upstreamCalls++;
    const fwdHeaders = { ...headers };
    delete fwdHeaders.host;
    delete fwdHeaders['accept-encoding'];
    if (bodyBuf.length > 0) fwdHeaders['content-length'] = Buffer.byteLength(bodyBuf);

    const req = http.request(
      {
        hostname: UPSTREAM_HOST,
        port: UPSTREAM_PORT,
        path,
        method,
        headers: fwdHeaders,
        agent: upstreamAgent,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      }
    );

    if (timeoutMs > 0) {
      req.setTimeout(timeoutMs, () => {
        metrics.timeouts++;
        req.destroy(new Error('UPSTREAM_TIMEOUT'));
      });
    }

    req.on('error', (err) => reject(err));
    if (bodyBuf.length > 0) req.write(bodyBuf);
    req.end();
  });
}

async function forwardWithResilience(method, path, headers, bodyBuf) {
  if (!ENABLE_RESILIENCE) {
    return forwardOnce(method, path, headers, bodyBuf, 0);
  }

  // Circuit breaker check
  if (cb.state === 'OPEN') {
    if (Date.now() - cb.openedAt >= CB_RESET_MS) {
      cb.state = 'HALF_OPEN';
    } else {
      metrics.circuitRejects++;
      return {
        status: 503,
        headers: { 'content-type': 'application/json', 'x-circuit-state': 'OPEN' },
        body: Buffer.from(JSON.stringify({ error: 'CircuitOpen', message: 'Upstream circuit breaker is OPEN' })),
      };
    }
  }

  const maxAttempts = method === 'GET' ? 1 + MAX_RETRIES : 1;
  let lastErr = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await forwardOnce(method, path, headers, bodyBuf, UPSTREAM_TIMEOUT_MS);
      if (resp.status >= 500) {
        throw new Error(`UPSTREAM_5XX_${resp.status}`);
      }
      // Success resets circuit breaker
      cb.failures = 0;
      cb.state = 'CLOSED';
      return resp;
    } catch (err) {
      lastErr = err;
      metrics.upstreamErrors++;
      if (attempt < maxAttempts) {
        metrics.retries++;
        const jitter = Math.floor(Math.random() * 25);
        const delay = BASE_BACKOFF_MS * Math.pow(2, attempt - 1) + jitter;
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }

  cb.failures++;
  if (cb.failures >= CB_FAILURE_THRESHOLD || cb.state === 'HALF_OPEN') {
    if (cb.state !== 'OPEN') metrics.circuitTrips++;
    cb.state = 'OPEN';
    cb.openedAt = Date.now();
  }

  return {
    status: 503,
    headers: { 'content-type': 'application/json', 'x-circuit-state': cb.state },
    body: Buffer.from(JSON.stringify({ error: 'UpstreamUnavailable', detail: lastErr?.message || 'error' })),
  };
}

async function invalidateUserCache(userId) {
  if (!redis || !INVALIDATE_ON_WRITE || !userId) return;
  try {
    const setKey = `userkeys:${userId}`;
    const keys = await redis.cmd('SMEMBERS', setKey);
    if (Array.isArray(keys) && keys.length > 0) {
      await redis.cmd('DEL', ...keys, setKey);
      metrics.invalidations += keys.length;
    }
  } catch (_) {}
}

const server = http.createServer(async (req, res) => {
  const cleanPath = (req.url || '/').split('?')[0].replace(/^\/api/, '') || '/';

  if (cleanPath === '/_gateway/metrics') {
    const totalCacheOps = metrics.cacheHits + metrics.cacheMisses;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ...metrics,
        hitRatio: totalCacheOps > 0 ? Number((metrics.cacheHits / totalCacheOps).toFixed(4)) : 0,
        circuitState: cb.state,
        config: { ENABLE_CACHE, CACHE_TTL_SEC, STAMPEDE_LOCK, INVALIDATE_ON_WRITE, ENABLE_IDEMPOTENCY, ENABLE_RESILIENCE },
      })
    );
    return;
  }

  if (cleanPath === '/_gateway/reset-metrics') {
    for (const k of Object.keys(metrics)) metrics[k] = 0;
    cb.state = 'CLOSED';
    cb.failures = 0;
    if (redis) {
      try { await redis.cmd('FLUSHDB'); } catch (_) {}
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ reset: true }));
    return;
  }

  metrics.totalRequests++;
  const bodyBuf = await readBody(req);
  const scope = extractUserScope(req.headers.authorization);

  // 1. Idempotency-Key handling for mutating endpoints (Stage 5)
  const idemKey = ENABLE_IDEMPOTENCY && req.method !== 'GET' ? req.headers['idempotency-key'] : null;
  if (idemKey && redis) {
    const rKey = `idem:${scope ? scope.userId : 'anon'}:${req.method}:${cleanPath}:${idemKey}`;
    try {
      const cached = await redis.cmd('GET', `${rKey}:resp`);
      if (cached) {
        metrics.idempotencyReplays++;
        const parsed = JSON.parse(cached);
        res.writeHead(parsed.status, { 'content-type': 'application/json', 'x-idempotency-replayed': 'true' });
        res.end(parsed.body);
        return;
      }
      const acquired = await redis.cmd('SET', `${rKey}:lock`, '1', 'NX', 'EX', '30');
      if (!acquired) {
        // Wait briefly for in-flight request to complete, else return 409 Conflict
        for (let i = 0; i < 15; i++) {
          await new Promise((r) => setTimeout(r, 40));
          const ready = await redis.cmd('GET', `${rKey}:resp`);
          if (ready) {
            metrics.idempotencyReplays++;
            const parsed = JSON.parse(ready);
            res.writeHead(parsed.status, { 'content-type': 'application/json', 'x-idempotency-replayed': 'true' });
            res.end(parsed.body);
            return;
          }
        }
        metrics.idempotencyConflicts++;
        res.writeHead(409, { 'content-type': 'application/json', 'x-idempotency-conflict': 'true' });
        res.end(JSON.stringify({ error: 'IdempotencyConflict', message: 'Request with this Idempotency-Key is in progress' }));
        return;
      }

      const upstream = await forwardWithResilience(req.method, req.url.replace(/^\/api/, '') || '/', req.headers, bodyBuf);
      if (upstream.status >= 200 && upstream.status < 300) {
        await redis.cmd('SET', `${rKey}:resp`, JSON.stringify({ status: upstream.status, body: upstream.body.toString('utf8') }), 'EX', '300');
        if (scope) await invalidateUserCache(scope.userId);
      } else {
        await redis.cmd('DEL', `${rKey}:lock`);
      }
      res.writeHead(upstream.status, { ...upstream.headers, 'x-idempotency-replayed': 'false' });
      res.end(upstream.body);
      return;
    } catch (_) {
      // Fall through to upstream if Redis fails
    }
  }

  // 2. Cache-Aside for GET reads (Stage 4 & 8)
  if (ENABLE_CACHE && redis && req.method === 'GET' && scope && CACHEABLE_PATHS.has(cleanPath)) {
    const cacheKey = `cache:${scope.userId}:${scope.tokHash}:${cleanPath}`;
    try {
      const hit = await redis.cmd('GET', cacheKey);
      if (hit !== null) {
        metrics.cacheHits++;
        res.writeHead(200, { 'content-type': 'application/json', 'x-cache': 'HIT' });
        res.end(hit);
        return;
      }
    } catch (_) {}

    // Cache Miss: Single-flight stampede protection if enabled
    if (STAMPEDE_LOCK && inFlight.has(cacheKey)) {
      metrics.stampedeCoalesced++;
      try {
        const shared = await inFlight.get(cacheKey);
        res.writeHead(shared.status, { 'content-type': shared.contentType, 'x-cache': 'COALESCED' });
        res.end(shared.body);
        return;
      } catch (err) {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'BadGateway' }));
        return;
      }
    }

    metrics.cacheMisses++;
    const fetchPromise = (async () => {
      const upstream = await forwardWithResilience(req.method, req.url.replace(/^\/api/, '') || '/', req.headers, bodyBuf);
      const ct = upstream.headers['content-type'] || 'application/json';
      if (upstream.status === 200) {
        try {
          await redis.cmd('SET', cacheKey, upstream.body.toString('utf8'), 'EX', String(CACHE_TTL_SEC));
          await redis.cmd('SADD', `userkeys:${scope.userId}`, cacheKey);
          await redis.cmd('EXPIRE', `userkeys:${scope.userId}`, String(CACHE_TTL_SEC + 60));
        } catch (_) {}
      }
      return { status: upstream.status, contentType: ct, body: upstream.body };
    })();

    if (STAMPEDE_LOCK) inFlight.set(cacheKey, fetchPromise);
    try {
      const result = await fetchPromise;
      res.writeHead(result.status, { 'content-type': result.contentType, 'x-cache': 'MISS' });
      res.end(result.body);
    } finally {
      if (STAMPEDE_LOCK) inFlight.delete(cacheKey);
    }
    return;
  }

  // 3. Pass-through (writes, auth, health) + write invalidation
  metrics.cacheBypass++;
  try {
    const upstream = await forwardWithResilience(req.method, req.url.replace(/^\/api/, '') || '/', req.headers, bodyBuf);
    if (ENABLE_CACHE && req.method !== 'GET' && scope && upstream.status >= 200 && upstream.status < 300) {
      await invalidateUserCache(scope.userId);
    }
    res.writeHead(upstream.status, { ...upstream.headers, 'x-cache': 'BYPASS' });
    res.end(upstream.body);
  } catch (err) {
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'BadGateway', detail: err.message }));
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Experimental Gateway listening on :${PORT} -> ${UPSTREAM_HOST}:${UPSTREAM_PORT} (cache=${ENABLE_CACHE}, idem=${ENABLE_IDEMPOTENCY}, res=${ENABLE_RESILIENCE})`);
});

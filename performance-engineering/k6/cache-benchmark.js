import http from 'k6/http';
import { check } from 'k6';
import { Trend, Counter } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://gateway:8081';
const MODE = __ENV.MODE || 'mixed'; // 'cold' | 'warm' | 'mixed' | 'stampede'

const tHit = new Trend('cache_hit_ms', true);
const tMiss = new Trend('cache_miss_ms', true);
const tCoalesced = new Trend('cache_coalesced_ms', true);
const cHits = new Counter('x_cache_hits');
const cMisses = new Counter('x_cache_misses');
const cCoalesced = new Counter('x_cache_coalesced');
const cBypass = new Counter('x_cache_bypass');

export const options =
  MODE === 'stampede'
    ? {
        scenarios: {
          burst: {
            executor: 'per-vu-iterations',
            vus: 80,
            iterations: 1,
            maxDuration: '30s',
          },
        },
      }
    : {
        vus: Number(__ENV.VUS || 50),
        duration: __ENV.DURATION || '20s',
      };

export function setup() {
  const creds = [
    { email: 'user@test.com', password: 'qwerasdf' },
    { email: 'user1@example.com', password: 'user1Password123' },
    { email: 'user2@example.com', password: 'user2Password456' },
  ];
  const tokens = [];
  for (const c of creds) {
    const res = http.post(`${BASE_URL}/auth/sign-in`, JSON.stringify(c), {
      headers: { 'Content-Type': 'application/json' },
    });
    if (res.status === 200 && res.json('token')) {
      tokens.push(res.json('token'));
    }
  }
  return { tokens };
}

export default function (data) {
  if (MODE === 'stampede') {
    const res = http.get(`${BASE_URL}/transactions/historic`, {
      headers: { Authorization: `Bearer ${data.tokens[0]}` },
    });
    check(res, { 'stampede 200': (r) => r.status === 200 });
    const xc = res.headers['X-Cache'] || 'NONE';
    if (xc === 'HIT') { cHits.add(1); tHit.add(res.timings.duration); }
    else if (xc === 'COALESCED') { cCoalesced.add(1); tCoalesced.add(res.timings.duration); }
    else { cMisses.add(1); tMiss.add(res.timings.duration); }
    return;
  }

  const tok = data.tokens[(__VU + __ITER) % data.tokens.length];
  const params = {
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
  };

  const r = Math.random();
  let res;
  if (MODE === 'mixed' && r >= 0.90) {
    // 10% write triggers cache invalidation for that user
    res = http.post(
      `${BASE_URL}/transactions/store`,
      JSON.stringify({ entity: 'CacheStore', description: 'Invalidation write', amount: -10 }),
      params
    );
    check(res, { 'write 201': (x) => x.status === 201 });
  } else if (r < 0.35) {
    res = http.get(`${BASE_URL}/transactions/historic`, params);
    check(res, { 'read 200': (x) => x.status === 200 });
  } else if (r < 0.65) {
    res = http.get(`${BASE_URL}/debts`, params);
    check(res, { 'read 200': (x) => x.status === 200 });
  } else {
    res = http.get(`${BASE_URL}/credits`, params);
    check(res, { 'read 200': (x) => x.status === 200 });
  }

  const xc = res.headers['X-Cache'] || 'NONE';
  if (xc === 'HIT') { cHits.add(1); tHit.add(res.timings.duration); }
  else if (xc === 'MISS') { cMisses.add(1); tMiss.add(res.timings.duration); }
  else if (xc === 'COALESCED') { cCoalesced.add(1); tCoalesced.add(res.timings.duration); }
  else { cBypass.add(1); }
}

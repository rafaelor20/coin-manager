import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://frontend/api';
const INCLUDE_AUTH = (__ENV.INCLUDE_AUTH || 'false') === 'true';

// Per-stage latency trends so we get exact p50/p95/p99 and RPS at every VU tier!
const t10 = new Trend('vu10_ms', true);
const t25 = new Trend('vu25_ms', true);
const t50 = new Trend('vu50_ms', true);
const t100 = new Trend('vu100_ms', true);
const t150 = new Trend('vu150_ms', true);
const t200 = new Trend('vu200_ms', true);

export const options = {
  scenarios: {
    tier_10: { executor: 'constant-vus', vus: 10, duration: '15s', startTime: '0s', env: { TIER: '10' } },
    tier_25: { executor: 'constant-vus', vus: 25, duration: '15s', startTime: '17s', env: { TIER: '25' } },
    tier_50: { executor: 'constant-vus', vus: 50, duration: '15s', startTime: '34s', env: { TIER: '50' } },
    tier_100: { executor: 'constant-vus', vus: 100, duration: '15s', startTime: '51s', env: { TIER: '100' } },
    tier_150: { executor: 'constant-vus', vus: 150, duration: '15s', startTime: '68s', env: { TIER: '150' } },
    tier_200: { executor: 'constant-vus', vus: 200, duration: '15s', startTime: '85s', env: { TIER: '200' } },
  },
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

function recordTier(ms) {
  switch (__ENV.TIER) {
    case '10': t10.add(ms); break;
    case '25': t25.add(ms); break;
    case '50': t50.add(ms); break;
    case '100': t100.add(ms); break;
    case '150': t150.add(ms); break;
    case '200': t200.add(ms); break;
  }
}

export default function (data) {
  const tok = data.tokens[(__VU + __ITER) % data.tokens.length];
  const params = {
    headers: {
      Authorization: `Bearer ${tok}`,
      'Content-Type': 'application/json',
    },
  };

  const r = Math.random();
  let res;

  if (INCLUDE_AUTH && r < 0.05) {
    res = http.post(
      `${BASE_URL}/auth/sign-in`,
      JSON.stringify({ email: 'user@test.com', password: 'qwerasdf' }),
      { headers: { 'Content-Type': 'application/json' } }
    );
    check(res, { 'status 200': (x) => x.status === 200 });
  } else if (r < 0.30) {
    res = http.get(`${BASE_URL}/transactions/historic`, params);
    check(res, { 'status 200': (x) => x.status === 200 });
  } else if (r < 0.55) {
    res = http.get(`${BASE_URL}/debts`, params);
    check(res, { 'status 200': (x) => x.status === 200 });
  } else if (r < 0.75) {
    res = http.get(`${BASE_URL}/credits`, params);
    check(res, { 'status 200': (x) => x.status === 200 });
  } else if (r < 0.88) {
    res = http.get(`${BASE_URL}/debts/all`, params);
    check(res, { 'status 200': (x) => x.status === 200 });
  } else {
    res = http.post(
      `${BASE_URL}/transactions/store`,
      JSON.stringify({ entity: 'LoadStore', description: 'Load test item', amount: -25 }),
      params
    );
    check(res, { 'status 201': (x) => x.status === 201 });
  }

  recordTier(res.timings.duration);
}

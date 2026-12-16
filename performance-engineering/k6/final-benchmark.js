import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

// Stage 8: Apples-to-apples realistic workload for Before vs After comparison
// 85% reads (historic 35%, debts 25%, credits 25%), 15% writes (store tx)
const BASE_URL = __ENV.BASE_URL || 'http://frontend/api';

const tRead = new Trend('final_read_ms', true);
const tWrite = new Trend('final_write_ms', true);

export const options = {
  scenarios: {
    tier_50: { executor: 'constant-vus', vus: 50, duration: '20s', startTime: '0s' },
    tier_150: { executor: 'constant-vus', vus: 150, duration: '20s', startTime: '22s' },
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

export default function (data) {
  const tok = data.tokens[(__VU + __ITER) % data.tokens.length];
  const params = {
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
  };

  const r = Math.random();
  let res;
  if (r < 0.35) {
    res = http.get(`${BASE_URL}/transactions/historic`, params);
    tRead.add(res.timings.duration);
    check(res, { 'read 200': (x) => x.status === 200 });
  } else if (r < 0.60) {
    res = http.get(`${BASE_URL}/debts`, params);
    tRead.add(res.timings.duration);
    check(res, { 'read 200': (x) => x.status === 200 });
  } else if (r < 0.85) {
    res = http.get(`${BASE_URL}/credits`, params);
    tRead.add(res.timings.duration);
    check(res, { 'read 200': (x) => x.status === 200 });
  } else {
    res = http.post(
      `${BASE_URL}/transactions/store`,
      JSON.stringify({ entity: 'FinalStore', description: 'Benchmark tx', amount: -15 }),
      params
    );
    tWrite.add(res.timings.duration);
    check(res, { 'write 201': (x) => x.status === 201 });
  }
}

import http from 'k6/http';
import { check } from 'k6';
import { Trend, Counter } from 'k6/metrics';

// Clean read-only stepped VU ramp (no mid-test table growth) to measure true base capacity & inflection point
const BASE_URL = __ENV.BASE_URL || 'http://frontend/api';

const tiers = ['5', '10', '25', '50', '100', '150', '200'];
const trends = {};
const counts = {};
for (const t of tiers) {
  trends[t] = new Trend(`clean_vu${t}_ms`, true);
  counts[t] = new Counter(`clean_vu${t}_reqs`);
}

export const options = {
  scenarios: {
    t5: { executor: 'constant-vus', vus: 5, duration: '10s', startTime: '0s', env: { TIER: '5' } },
    t10: { executor: 'constant-vus', vus: 10, duration: '10s', startTime: '11s', env: { TIER: '10' } },
    t25: { executor: 'constant-vus', vus: 25, duration: '10s', startTime: '22s', env: { TIER: '25' } },
    t50: { executor: 'constant-vus', vus: 50, duration: '10s', startTime: '33s', env: { TIER: '50' } },
    t100: { executor: 'constant-vus', vus: 100, duration: '10s', startTime: '44s', env: { TIER: '100' } },
    t150: { executor: 'constant-vus', vus: 150, duration: '10s', startTime: '55s', env: { TIER: '150' } },
    t200: { executor: 'constant-vus', vus: 200, duration: '10s', startTime: '66s', env: { TIER: '200' } },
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
    if (res.status === 200 && res.json('token')) tokens.push(res.json('token'));
  }
  return { tokens };
}

export default function (data) {
  const tok = data.tokens[(__VU + __ITER) % data.tokens.length];
  const params = { headers: { Authorization: `Bearer ${tok}` } };
  const r = Math.random();
  let res;
  if (r < 0.35) res = http.get(`${BASE_URL}/transactions/historic`, params);
  else if (r < 0.65) res = http.get(`${BASE_URL}/debts`, params);
  else if (r < 0.85) res = http.get(`${BASE_URL}/credits`, params);
  else res = http.get(`${BASE_URL}/debts/all`, params);

  check(res, { '200 OK': (x) => x.status === 200 });
  const tier = __ENV.TIER;
  trends[tier].add(res.timings.duration);
  counts[tier].add(1);
}

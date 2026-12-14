import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://frontend/api';

const t100 = new Trend('stress_vu100_ms', true);
const t200 = new Trend('stress_vu200_ms', true);
const t300 = new Trend('stress_vu300_ms', true);
const t400 = new Trend('stress_vu400_ms', true);

export const options = {
  scenarios: {
    s100: { executor: 'constant-vus', vus: 100, duration: '15s', startTime: '0s', env: { TIER: '100' } },
    s200: { executor: 'constant-vus', vus: 200, duration: '15s', startTime: '16s', env: { TIER: '200' } },
    s300: { executor: 'constant-vus', vus: 300, duration: '15s', startTime: '32s', env: { TIER: '300' } },
    s400: { executor: 'constant-vus', vus: 400, duration: '15s', startTime: '48s', env: { TIER: '400' } },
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
    headers: {
      Authorization: `Bearer ${tok}`,
      'Content-Type': 'application/json',
    },
  };

  const r = Math.random();
  let res;
  if (r < 0.35) {
    res = http.get(`${BASE_URL}/transactions/historic`, params);
  } else if (r < 0.65) {
    res = http.get(`${BASE_URL}/debts`, params);
  } else if (r < 0.90) {
    res = http.get(`${BASE_URL}/credits`, params);
  } else {
    res = http.post(
      `${BASE_URL}/transactions/store`,
      JSON.stringify({ entity: 'StressStore', description: 'Stress item', amount: -5 }),
      params
    );
  }

  check(res, { 'status 2xx': (x) => x.status >= 200 && x.status < 300 });
  const ms = res.timings.duration;
  if (__ENV.TIER === '100') t100.add(ms);
  else if (__ENV.TIER === '200') t200.add(ms);
  else if (__ENV.TIER === '300') t300.add(ms);
  else if (__ENV.TIER === '400') t400.add(ms);
}

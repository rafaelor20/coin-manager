import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://frontend/api';
const VUS = Number(__ENV.VUS || 50);
const DURATION = __ENV.DURATION || '25s';

export const options = {
  vus: VUS,
  duration: DURATION,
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
  if (r < 0.30) {
    res = http.get(`${BASE_URL}/transactions/historic`, params);
    check(res, { 'ok': (x) => x.status === 200 });
  } else if (r < 0.55) {
    res = http.get(`${BASE_URL}/debts`, params);
    check(res, { 'ok': (x) => x.status === 200 });
  } else if (r < 0.80) {
    res = http.get(`${BASE_URL}/credits`, params);
    check(res, { 'ok': (x) => x.status === 200 });
  } else {
    res = http.get(`${BASE_URL}/debts/all`, params);
    check(res, { 'ok': (x) => x.status === 200 });
  }
}

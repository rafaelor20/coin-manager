import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

// Stage 5: Empirical reproduction of concurrency race conditions on unmodified backend
// Mode: 'partial-debt' | 'full-debt' | 'full-credit' | 'idem-payment'
const BASE_URL = __ENV.BASE_URL || 'http://node:5000';
const MODE = __ENV.MODE || 'partial-debt';
const TARGET_ID = __ENV.TARGET_ID || '1';
const PAY_AMOUNT = Number(__ENV.PAY_AMOUNT || 100);
const TOKEN = __ENV.TOKEN || '';
const IDEM_KEY = __ENV.IDEM_KEY || '';

const c200 = new Counter('status_200');
const c409 = new Counter('status_409');
const cOther = new Counter('status_other');
const cReplayed = new Counter('idem_replayed');

export const options = {
  scenarios: {
    race: {
      executor: 'per-vu-iterations',
      vus: Number(__ENV.VUS || 10),
      iterations: 1,
      maxDuration: '30s',
    },
  },
};

export default function () {
  const headers = {
    Authorization: `Bearer ${TOKEN}`,
    'Content-Type': 'application/json',
  };
  if (IDEM_KEY) {
    headers['Idempotency-Key'] = IDEM_KEY;
  }

  let url = `${BASE_URL}/debts/payment/${TARGET_ID}`;
  if (MODE === 'full-credit') {
    url = `${BASE_URL}/credits/payment/${TARGET_ID}`;
  }

  const res = http.post(url, JSON.stringify({ amount: PAY_AMOUNT }), { headers });

  if (res.status === 200) c200.add(1);
  else if (res.status === 409) c409.add(1);
  else cOther.add(1);

  if (res.headers['X-Idempotency-Replayed'] === 'true') {
    cReplayed.add(1);
  }

  check(res, { 'responded': (r) => r.status > 0 });
}

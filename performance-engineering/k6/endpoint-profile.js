import http from 'k6/http';
import { check } from 'k6';
import { Trend, Rate } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://frontend/api';
const VUS = Number(__ENV.VUS || 30);
const DURATION = __ENV.DURATION || '12s';

const tHealth = new Trend('ep_health_ms', true);
const tSignIn = new Trend('ep_signin_ms', true);
const tHistoric = new Trend('ep_historic_ms', true);
const tDebts = new Trend('ep_debts_ms', true);
const tDebtsAll = new Trend('ep_debts_all_ms', true);
const tCredits = new Trend('ep_credits_ms', true);
const tCreditsAll = new Trend('ep_credits_all_ms', true);
const tStoreTx = new Trend('ep_store_tx_ms', true);
const tDebtPay = new Trend('ep_debt_pay_ms', true);
const errRate = new Rate('ep_errors');

export const options = {
  scenarios: {
    s_health: { executor: 'constant-vus', vus: VUS, duration: DURATION, startTime: '0s', exec: 'runHealth' },
    s_historic: { executor: 'constant-vus', vus: VUS, duration: DURATION, startTime: '14s', exec: 'runHistoric' },
    s_debts: { executor: 'constant-vus', vus: VUS, duration: DURATION, startTime: '28s', exec: 'runDebts' },
    s_debts_all: { executor: 'constant-vus', vus: VUS, duration: DURATION, startTime: '42s', exec: 'runDebtsAll' },
    s_credits: { executor: 'constant-vus', vus: VUS, duration: DURATION, startTime: '56s', exec: 'runCredits' },
    s_credits_all: { executor: 'constant-vus', vus: VUS, duration: DURATION, startTime: '70s', exec: 'runCreditsAll' },
    s_store_tx: { executor: 'constant-vus', vus: VUS, duration: DURATION, startTime: '84s', exec: 'runStoreTx' },
    s_debt_pay: { executor: 'constant-vus', vus: VUS, duration: DURATION, startTime: '98s', exec: 'runDebtPay' },
    s_signin: { executor: 'constant-vus', vus: Math.min(VUS, 20), duration: DURATION, startTime: '112s', exec: 'runSignIn' },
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
  // Create a large debt for payment testing so partial payments succeed
  const dRes = http.post(
    `${BASE_URL}/debts/store`,
    JSON.stringify({ creditor: 'PerfBank', description: 'Benchmark debt', amount: 10000000, payDate: null }),
    { headers: { Authorization: `Bearer ${tokens[0]}`, 'Content-Type': 'application/json' } }
  );
  const debtId = dRes.status === 201 ? dRes.json('id') : 1;
  return { tokens, debtId };
}

function authHdr(data) {
  const tok = data.tokens[__VU % data.tokens.length];
  return { headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' } };
}

export function runHealth() {
  const res = http.get(`${BASE_URL}/health`);
  tHealth.add(res.timings.duration);
  errRate.add(res.status !== 200);
}

export function runHistoric(data) {
  const res = http.get(`${BASE_URL}/transactions/historic`, authHdr(data));
  tHistoric.add(res.timings.duration);
  errRate.add(res.status !== 200);
}

export function runDebts(data) {
  const res = http.get(`${BASE_URL}/debts`, authHdr(data));
  tDebts.add(res.timings.duration);
  errRate.add(res.status !== 200);
}

export function runDebtsAll(data) {
  const res = http.get(`${BASE_URL}/debts/all`, authHdr(data));
  tDebtsAll.add(res.timings.duration);
  errRate.add(res.status !== 200);
}

export function runCredits(data) {
  const res = http.get(`${BASE_URL}/credits`, authHdr(data));
  tCredits.add(res.timings.duration);
  errRate.add(res.status !== 200);
}

export function runCreditsAll(data) {
  const res = http.get(`${BASE_URL}/credits/all`, authHdr(data));
  tCreditsAll.add(res.timings.duration);
  errRate.add(res.status !== 200);
}

export function runStoreTx(data) {
  const res = http.post(
    `${BASE_URL}/transactions/store`,
    JSON.stringify({ entity: 'BenchStore', description: 'Bench tx', amount: -10 }),
    authHdr(data)
  );
  tStoreTx.add(res.timings.duration);
  errRate.add(res.status !== 201);
}

export function runDebtPay(data) {
  const res = http.post(
    `${BASE_URL}/debts/payment/${data.debtId}`,
    JSON.stringify({ amount: 1 }),
    { headers: { Authorization: `Bearer ${data.tokens[0]}`, 'Content-Type': 'application/json' } }
  );
  tDebtPay.add(res.timings.duration);
  errRate.add(res.status !== 200);
}

export function runSignIn() {
  const res = http.post(
    `${BASE_URL}/auth/sign-in`,
    JSON.stringify({ email: 'user@test.com', password: 'qwerasdf' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  tSignIn.add(res.timings.duration);
  errRate.add(res.status !== 200);
}

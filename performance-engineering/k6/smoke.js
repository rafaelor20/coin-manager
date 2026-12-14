import http from 'k6/http';
import { check, group } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://frontend/api';

export const options = {
  vus: 1,
  iterations: 5,
  thresholds: {
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
};

export default function () {
  let token = '';

  group('health', () => {
    const res = http.get(`${BASE_URL}/health`, { tags: { endpoint: 'GET /health' } });
    check(res, { 'health 200': (r) => r.status === 200 });
  });

  group('sign-in', () => {
    const res = http.post(
      `${BASE_URL}/auth/sign-in`,
      JSON.stringify({ email: 'user@test.com', password: 'qwerasdf' }),
      { headers: { 'Content-Type': 'application/json' }, tags: { endpoint: 'POST /auth/sign-in' } }
    );
    check(res, {
      'sign-in 200': (r) => r.status === 200,
      'has token': (r) => !!r.json('token'),
    });
    token = res.json('token');
  });

  const authHeaders = {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  };

  group('reads', () => {
    const r1 = http.get(`${BASE_URL}/transactions/historic`, { ...authHeaders, tags: { endpoint: 'GET /transactions/historic' } });
    check(r1, { 'historic 200': (r) => r.status === 200 });

    const r2 = http.get(`${BASE_URL}/debts`, { ...authHeaders, tags: { endpoint: 'GET /debts' } });
    check(r2, { 'debts 200': (r) => r.status === 200 });

    const r3 = http.get(`${BASE_URL}/debts/all`, { ...authHeaders, tags: { endpoint: 'GET /debts/all' } });
    check(r3, { 'debts/all 200': (r) => r.status === 200 });

    const r4 = http.get(`${BASE_URL}/credits`, { ...authHeaders, tags: { endpoint: 'GET /credits' } });
    check(r4, { 'credits 200': (r) => r.status === 200 });

    const r5 = http.get(`${BASE_URL}/credits/all`, { ...authHeaders, tags: { endpoint: 'GET /credits/all' } });
    check(r5, { 'credits/all 200': (r) => r.status === 200 });
  });

  group('writes', () => {
    const txRes = http.post(
      `${BASE_URL}/transactions/store`,
      JSON.stringify({ entity: 'SmokeStore', description: 'Smoke test tx', amount: -12.5 }),
      { ...authHeaders, tags: { endpoint: 'POST /transactions/store' } }
    );
    check(txRes, { 'store tx 201': (r) => r.status === 201 });
    const txId = txRes.json('id');

    if (txId) {
      const delTx = http.del(`${BASE_URL}/transactions/delete/${txId}`, null, {
        ...authHeaders,
        tags: { endpoint: 'DELETE /transactions/delete/:id' },
      });
      check(delTx, { 'delete tx 200': (r) => r.status === 200 });
    }

    const creditRes = http.post(
      `${BASE_URL}/credits/store`,
      JSON.stringify({ debtor: 'SmokeDebtor', description: 'Smoke credit', amount: 100, payDate: null }),
      { ...authHeaders, tags: { endpoint: 'POST /credits/store' } }
    );
    check(creditRes, { 'store credit 201': (r) => r.status === 201 });
    const creditId = creditRes.json('id');

    if (creditId) {
      const getCredit = http.get(`${BASE_URL}/credits/${creditId}`, {
        ...authHeaders,
        tags: { endpoint: 'GET /credits/:id' },
      });
      check(getCredit, { 'get credit 200': (r) => r.status === 200 });

      const delCredit = http.del(`${BASE_URL}/credits/delete/${creditId}`, null, {
        ...authHeaders,
        tags: { endpoint: 'DELETE /credits/delete/:id' },
      });
      check(delCredit, { 'delete credit 200': (r) => r.status === 200 });
    }
  });
}

import http from 'k6/http';
import { check } from 'k6';

export const options = {
  vus: Number(__ENV.VUS || 20),
  duration: __ENV.DURATION || '15s',
};

export default function () {
  const res = http.post(
    `${__ENV.BASE_URL || 'http://node:5000'}/auth/sign-in`,
    JSON.stringify({ email: 'user@test.com', password: 'qwerasdf' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  check(res, { '200': (r) => r.status === 200 });
}

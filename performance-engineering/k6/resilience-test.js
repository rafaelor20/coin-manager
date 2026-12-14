import http from 'k6/http';
import { sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

// Stage 7: Continuous resilience probe during fault injection
const BASE_URL = __ENV.BASE_URL || 'http://frontend/api';
const TOKEN = __ENV.TOKEN || '';
const ENDPOINT = __ENV.ENDPOINT || '/debts';

const c2xx = new Counter('res_2xx');
const c400 = new Counter('res_400');
const c5xx = new Counter('res_5xx');
const cNetErr = new Counter('res_net_err');
const cCircuitOpen = new Counter('res_circuit_open');
const tErrLatency = new Trend('res_err_latency_ms', true);
const tOkLatency = new Trend('res_ok_latency_ms', true);

export const options = {
  vus: Number(__ENV.VUS || 10),
  duration: __ENV.DURATION || '25s',
};

export default function () {
  const res = http.get(`${BASE_URL}${ENDPOINT}`, {
    headers: TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {},
    timeout: __ENV.REQ_TIMEOUT || '15s',
  });

  if (res.status === 0) {
    cNetErr.add(1);
    tErrLatency.add(res.timings.duration);
  } else if (res.status >= 200 && res.status < 300) {
    c2xx.add(1);
    tOkLatency.add(res.timings.duration);
  } else if (res.status === 400) {
    c400.add(1);
    tErrLatency.add(res.timings.duration);
  } else {
    c5xx.add(1);
    tErrLatency.add(res.timings.duration);
  }

  if (res.headers['X-Circuit-State'] === 'OPEN') {
    cCircuitOpen.add(1);
  }

  sleep(0.05);
}

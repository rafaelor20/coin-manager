'use strict';
// Lightweight TCP Latency Injector & SMTP Tarpit for Stage 7 Resilience Experiments
// Mode 1 (MODE=proxy): Proxies TCP traffic to TARGET_HOST:TARGET_PORT adding DELAY_MS per chunk
// Mode 2 (MODE=smtp-tarpit): Accepts TCP connections on SMTP port and stalls for DELAY_MS before responding

const net = require('net');

const LISTEN_PORT = Number(process.env.LISTEN_PORT || 15433);
const TARGET_HOST = process.env.TARGET_HOST || 'postgres';
const TARGET_PORT = Number(process.env.TARGET_PORT || 5432);
const DELAY_MS = Number(process.env.DELAY_MS || 200);
const MODE = process.env.MODE || 'proxy';

const server = net.createServer((clientSock) => {
  if (MODE === 'smtp-tarpit') {
    const timer = setTimeout(() => {
      try {
        clientSock.write('421 4.4.2 Service temporarily overloaded (simulated slow SMTP)\r\n');
        clientSock.end();
      } catch (_) {}
    }, DELAY_MS);
    clientSock.on('close', () => clearTimeout(timer));
    clientSock.on('error', () => clearTimeout(timer));
    return;
  }

  const upstream = net.createConnection({ host: TARGET_HOST, port: TARGET_PORT });
  clientSock.on('data', (chunk) => {
    setTimeout(() => {
      if (!upstream.destroyed) upstream.write(chunk);
    }, DELAY_MS);
  });
  upstream.on('data', (chunk) => {
    if (!clientSock.destroyed) clientSock.write(chunk);
  });
  clientSock.on('close', () => upstream.destroy());
  upstream.on('close', () => clientSock.destroy());
  clientSock.on('error', () => upstream.destroy());
  upstream.on('error', () => clientSock.destroy());
});

server.listen(LISTEN_PORT, '0.0.0.0', () => {
  console.log(`Fault injector (${MODE}) listening on :${LISTEN_PORT} delay=${DELAY_MS}ms -> ${TARGET_HOST}:${TARGET_PORT}`);
});

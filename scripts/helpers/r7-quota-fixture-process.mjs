import { createServer } from 'node:http';

// Loopback-only test adapter. Not imported by the application or deployed.
// Generated local credentials arrive over IPC and are never logged.
let server;
process.once('message', async config => {
  if (config?.type !== 'start' || config.api !== 'http://127.0.0.1:55721' ||
    !/^b5000000-0000-4000-8000-00000000000[12]$/.test(config.account)) process.exit(1);
  server = createServer(async (request, response) => {
    try {
      if (request.method !== 'POST' || request.url !== '/quota') {
        response.writeHead(404).end(); return;
      }
      let raw = '';
      for await (const part of request) {
        raw += part.toString();
        if (raw.length > 4096) { response.writeHead(413).end(); return; }
      }
      const input = JSON.parse(raw);
      const upstream = await fetch(config.api + '/rest/v1/rpc/r7_quota_fixture', {
        method: 'POST', signal: AbortSignal.timeout(6000),
        headers: { apikey: config.key, Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_operation_id: input.operationId, target_account: config.account,
          target_changed: input.changed === true, target_delay_seconds: input.hold === true ? 1 : input.longHold === true ? 3 : 0,
          target_fail: input.fail === true,
        }),
      });
      const data = await upstream.json();
      if (input.dropResponse && upstream.ok && data.allowed) { response.destroy(); return; }
      const status = upstream.ok ? data.allowed ? 200 : 429
        : data.code === '55P03' || data.code === '55000' ? 503 : upstream.status;
      response.writeHead(status, { 'Content-Type': 'application/json',
        ...(status === 429 ? { 'Retry-After': String(data.retry_after_seconds) } : {}) });
      response.end(JSON.stringify(upstream.ok ? data : { error: { code: data.code } }));
    } catch {
      if (!response.destroyed) response.writeHead(503, { 'Content-Type': 'application/json' }).end('{"error":{"code":"unavailable"}}');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  process.send({ type: 'ready', pid: process.pid, port: server.address().port });
});
process.on('message', message => {
  if (message?.type === 'stop') server?.close(() => process.exit(0));
});
process.on('disconnect', () => server ? server.close(() => process.exit(0)) : process.exit(0));

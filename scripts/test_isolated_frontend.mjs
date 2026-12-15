import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { startIsolatedFrontend } from './start-isolated-frontend.mjs';

test('isolated UI proxies to the selected synthetic backend over loopback', async () => {
  const api = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ path: req.url, origin: 'AUTOMATED_TEST' }));
  });
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
  let ui;
  try {
    ui = await startIsolatedFrontend({ backendPort: api.address().port, uiPort: 0 });
    const response = await fetch(`http://127.0.0.1:${ui.httpServer.address().port}/api/v1/concursos?status=ALL`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { path: '/api/v1/concursos?status=ALL', origin: 'AUTOMATED_TEST' });
    assert.equal(ui.config.server.host, '127.0.0.1');
    assert.equal(ui.config.server.strictPort, true);
  } finally {
    if (ui) await ui.close();
    await new Promise(resolve => api.close(resolve));
  }
});

test('invalid backend port is refused before listening', async () => {
  for (const backendPort of [NaN, -1, 0, 65536, 18080.5, 'http://remote']) {
    await assert.rejects(startIsolatedFrontend({ backendPort }), /backendPort/);
  }
});

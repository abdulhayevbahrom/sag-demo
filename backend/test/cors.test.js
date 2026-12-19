import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';

test('Vercel origin can preflight authenticated API requests without opening other origins', async () => {
  config.frontendOrigins = ['https://sag-store.vercel.app', 'https://sag-store-alias.vercel.app'];
  const { server, io } = createApp();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/attendance/employee-id/2026-12-09`;
    const allowed = await fetch(url, { method: 'OPTIONS', headers: { Origin: config.frontendOrigins[0],
      'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization,content-type' } });
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers.get('access-control-allow-origin'), config.frontendOrigins[0]);
    const alias = await fetch(url, { method: 'OPTIONS', headers: { Origin: config.frontendOrigins[1], 'Access-Control-Request-Method': 'PUT' } });
    assert.equal(alias.headers.get('access-control-allow-origin'), config.frontendOrigins[1]);
    assert.match(allowed.headers.get('access-control-allow-headers'), /Authorization/);
    assert.match(allowed.headers.get('access-control-allow-methods'), /\bPUT\b/);
    const blocked = await fetch(url, { method: 'OPTIONS', headers: { Origin: 'https://other.example' } });
    assert.equal(blocked.headers.get('access-control-allow-origin'), null);
  } finally {
    await io.close();
  }
});

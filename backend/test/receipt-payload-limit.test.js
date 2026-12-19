import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../src/app.js';

test('ko‘p rasmli kirim 2 MB umumiy JSON limitidan o‘tadi', async () => {
  const { server, io } = createApp();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/procurement/receipts`;
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ images: 'x'.repeat(3 * 1024 * 1024) }) });
    assert.equal(response.status, 401);
  } finally {
    await io.close();
  }
});

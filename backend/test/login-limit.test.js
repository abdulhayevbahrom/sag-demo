import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

process.env.JWT_SECRET ??= randomUUID() + randomUUID();
const { loginLimit } = await import('../src/middlewares/auth.js');

function attempt(limit, ip, username, status = 401) {
  const res = { statusCode: status, headers: {}, set(key, value) { this.headers[key] = value; }, once(_event, callback) { this.finish = callback; } };
  let passed = false;
  limit({ ip, body: { username } }, res, () => { passed = true; });
  res.finish?.();
  return { passed, res };
}

test('bitta loginga turli IP’lardan urinish hisob bo‘yicha to‘xtatiladi', () => {
  const limit = loginLimit({ perIp: 20, perAccount: 3 });
  for (let i = 0; i < 3; i += 1) assert.equal(attempt(limit, `10.0.0.${i}`, 'admin').passed, true);
  assert.throws(() => attempt(limit, '10.0.0.99', 'Admin'), { status: 429 });
  assert.equal(attempt(limit, '10.0.0.99', 'boshqa').passed, true);
});

test('IP bo‘yicha limit va muvaffaqiyatli kirish hisoblagichni qaytaradi', () => {
  const limit = loginLimit({ perIp: 2, perAccount: 5 });
  assert.equal(attempt(limit, '1.1.1.1', 'a', 200).passed, true);
  assert.equal(attempt(limit, '1.1.1.1', 'a', 200).passed, true);
  assert.equal(attempt(limit, '1.1.1.1', 'a', 200).passed, true);
  attempt(limit, '2.2.2.2', 'b'); attempt(limit, '2.2.2.2', 'c');
  assert.throws(() => attempt(limit, '2.2.2.2', 'd'), { status: 429 });
});

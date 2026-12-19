import assert from 'node:assert/strict';
import test from 'node:test';
import { payments } from '../src/controllers/procurement.js';
import { Supplier, SupplierPayment } from '../src/models/procurement.js';

test('payment history applies inclusive Tashkent dates, method and search on the server', async t => {
  const calls = {};
  const chain = {};
  for (const method of ['select', 'sort', 'skip', 'limit', 'populate']) chain[method] = value => { calls[method] = value; return chain; };
  chain.lean = async () => [];
  t.mock.method(SupplierPayment, 'find', filter => { calls.filter = filter; return chain; });
  t.mock.method(SupplierPayment, 'countDocuments', async filter => { calls.count = filter; return 56; });
  t.mock.method(Supplier, 'distinct', async () => []);
  let result;
  await payments({ query: { from: '2026-11-01', to: '2026-11-27', method: 'card', search: 'SAG', page: '2' } }, { json: value => { result = value; } });
  assert.equal(calls.filter.paidAt.$gte.toISOString(), '2026-10-31T19:00:00.000Z');
  assert.equal(calls.filter.paidAt.$lt.toISOString(), '2026-11-27T19:00:00.000Z');
  assert.equal(calls.filter.method, 'card');
  assert.equal(calls.filter.$or[0].supplierName.$regex, 'SAG');
  assert.deepEqual(calls.count, calls.filter);
  assert.deepEqual(calls.sort, { paidAt: -1, createdAt: -1, _id: -1 });
  assert.equal(calls.skip, 25);assert.equal(result.total, 56);
});

test('payment history rejects invalid dates and methods', async () => {
  for (const query of [{ from: '2026-02-30' }, { to: 'invalid' }, { from: '2026-11-28', to: '2026-11-27' }, { method: 'coin' }]) {
    await assert.rejects(payments({ query }, { json() {} }));
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { receipts } from '../src/controllers/procurement.js';
import { ReceiptDocument, Supplier } from '../src/models/procurement.js';
import { Product, StockMovement } from '../src/models/commerce.js';
import { PriceCatalogItem } from '../src/models/price-catalog.js';

function mockHistory(t, { categoryIds = [], categoryProductIds = [] } = {}) {
  const calls = { aggregates: [] };
  const chain = {};
  for (const method of ['select', 'sort', 'skip', 'limit', 'populate']) chain[method] = value => { calls[method] = value; return chain; };
  chain.lean = async () => [];
  t.mock.method(ReceiptDocument, 'find', filter => { calls.filter = filter; return chain; });
  t.mock.method(ReceiptDocument, 'countDocuments', async filter => { calls.countFilter = filter; return 120; });
  t.mock.method(Supplier, 'distinct', async () => []);
  t.mock.method(PriceCatalogItem, 'distinct', async () => categoryIds);
  t.mock.method(Product, 'distinct', async () => categoryProductIds);
  t.mock.method(ReceiptDocument, 'aggregate', async pipeline => {
    calls.aggregates.push(pipeline);
    return pipeline[1].$group._id === null ? [{ total: 7500000 }] : [{ _id: 'purchase', total: 7500000, outstanding: 2500000 }];
  });
  t.mock.method(StockMovement, 'countDocuments', async () => 0);
  return calls;
}

test('receipt history uses 50 records per page and stable newest-first sorting', async t => {
  const calls = mockHistory(t);
  let result;
  await receipts({ query: { page: '2' } }, { json: value => { result = value; } });
  assert.equal(calls.limit, 50);
  assert.equal(calls.skip, 50);
  assert.deepEqual(calls.sort, { receivedAt: -1, createdAt: -1, _id: -1 });
  assert.equal(result.pageSize, 50);
  assert.equal(result.total, 120);
  assert.equal(result.filteredTotal, 7500000);
});

test('receipt history search matches category through its products', async t => {
  const productId = '507f1f77bcf86cd799439011';
  const calls = mockHistory(t, { categoryIds: ['507f1f77bcf86cd799439012'], categoryProductIds: [productId] });
  await receipts({ query: { search: 'Ameliya' } }, { json() {} });
  assert.deepEqual(calls.filter.$or.at(-1), { 'lines.product': { $in: [productId] } });
  assert.deepEqual(calls.countFilter, calls.filter);
  assert.deepEqual(calls.aggregates[1][0].$match, calls.filter);
});

test('date range includes both selected Tashkent dates and combines with backend search and kind', async t => {
  const calls = mockHistory(t);
  await receipts({ query: { from: '2026-11-01', to: '2026-11-26', kind: 'purchase', search: 'SAG.+' } }, { json() {} });
  assert.equal(calls.filter.receivedAt.$gte.toISOString(), '2026-10-31T19:00:00.000Z');
  assert.equal(calls.filter.receivedAt.$lt.toISOString(), '2026-11-26T19:00:00.000Z');
  assert.equal(calls.filter.kind, 'purchase');
  assert.equal(calls.filter.$or[0].number.$regex, 'SAG\\.\\+');
  assert.deepEqual(calls.countFilter, calls.filter);
  assert.deepEqual(calls.aggregates[0][0].$match, { ...calls.filter, status: 'posted' });
  assert.deepEqual(calls.aggregates[1][0].$match, calls.filter);
});

test('same-day and open-ended receipt date filters work', async t => {
  const calls = mockHistory(t);
  await receipts({ query: { from: '2026-11-26', to: '2026-11-26' } }, { json() {} });
  assert.equal(calls.filter.receivedAt.$lt - calls.filter.receivedAt.$gte, 86400000);
  await receipts({ query: { from: '2026-11-26' } }, { json() {} });
  assert.equal(calls.filter.receivedAt.$lt, undefined);
  await receipts({ query: { to: '2026-11-26' } }, { json() {} });
  assert.equal(calls.filter.receivedAt.$gte, undefined);
});

test('invalid date ranges, filter types and pages are rejected', async t => {
  mockHistory(t);
  for (const query of [
    { from: '2026-02-30' }, { to: 'invalid' }, { from: ['2026-11-01'] },
    { from: '2026-11-27', to: '2026-11-26' }, { kind: 'invalid' }, { page: '0' }, { paymentStatus: 'invalid' },
  ]) await assert.rejects(receipts({ query }, { json() {} }));
});

test('payment states filter posted purchases and retain all other filters and totals', async t => {
  const calls = mockHistory(t);
  const settled = { $ifNull: ['$settled', 0] };
  const expected = {
    unpaid: { $and: [{ $eq: [settled, 0] }, { $gt: ['$total', 0] }] },
    partial: { $and: [{ $gt: [settled, 0] }, { $lt: [settled, '$total'] }] },
    paid: { $gte: [settled, '$total'] },
  };
  for (const paymentStatus of ['unpaid', 'partial', 'paid']) {
    calls.aggregates = [];
    await receipts({ query: { paymentStatus, kind: 'production', search: 'Atlas', from: '2026-11-01' } }, { json() {} });
    assert.equal(calls.filter.kind, 'production');
    assert.ok(calls.filter.receivedAt.$gte);
    assert.ok(calls.filter.$or);
    assert.deepEqual(calls.filter.$and, [{ kind: 'purchase' }, { status: 'posted' }, { $expr: expected[paymentStatus] }]);
    assert.deepEqual(calls.countFilter, calls.filter);
    assert.deepEqual(calls.aggregates[0][0].$match, { ...calls.filter, status: 'posted' });
    assert.deepEqual(calls.aggregates[1][0].$match, calls.filter);
  }
  await receipts({ query: {} }, { json() {} });
  assert.equal(calls.filter.$and, undefined);
});

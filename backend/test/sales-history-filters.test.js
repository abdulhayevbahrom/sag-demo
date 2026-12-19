import assert from 'node:assert/strict';
import test from 'node:test';
import { Sale } from '../src/models/commerce.js';
import { debtsPage, sales, salesPage } from '../src/controllers/commerce-sales.js';

const seller = 'a'.repeat(24);
const other = 'b'.repeat(24);
function request(role, query) { return { user: { role, _id: seller }, query }; }
function response() { return { json(value) { this.body = value; } }; }

test('admin sales can filter by employee and inclusive Tashkent date range', async t => {
  let filter;
  const chain = { sort() { return this; }, limit() { return this; }, populate() { return this; }, select() { return this; }, async lean() { return []; } };
  t.mock.method(Sale, 'find', value => { filter = value; return chain; });
  await sales(request('admin', { seller: other, from: '2026-11-26', to: '2026-11-27' }), response());
  assert.equal(filter.seller, other);
  assert.equal(filter.createdAt.$gte.toISOString(), '2026-11-25T19:00:00.000Z');
  assert.equal(filter.createdAt.$lt.toISOString(), '2026-11-27T19:00:00.000Z');
});

test('seller sales remain limited to own account even with a seller parameter', async t => {
  let filter;
  t.mock.method(Sale, 'find', value => { filter = value; return { sort() { return this; }, limit() { return this; }, populate() { return this; }, async lean() { return []; } }; });
  await sales(request('seller', { seller: other }), response());
  assert.equal(String(filter.seller), seller);
});

test('invalid admin employee filter is rejected', async () => {
  await assert.rejects(sales(request('admin', { seller: 'invalid' }), response()), error => error.status === 400);
});

test('sale history pages use 50 rows and total count', async t => {
  const calls = {};
  const chain = { sort() { return this; }, skip(value) { calls.skip = value; return this; }, limit(value) { calls.limit = value; return this; },
    populate() { return this; }, select() { return this; }, async lean() { return []; } };
  t.mock.method(Sale, 'find', filter => { calls.filter = filter; return chain; });
  t.mock.method(Sale, 'countDocuments', async () => 123);
  const res = response();
  await salesPage(request('admin', { page: '2' }), res);
  assert.equal(calls.skip, 50);
  assert.equal(calls.limit, 50);
  assert.equal(res.body.total, 123);
  assert.equal(res.body.pageSize, 50);
});

test('debt pages do not treat missing due dates as overdue', async t => {
  let filter;
  const chain = { sort() { return this; }, skip() { return this; }, limit() { return this; },
    populate() { return this; }, select() { return this; }, async lean() { return []; } };
  t.mock.method(Sale, 'find', value => { filter = value; return chain; });
  t.mock.method(Sale, 'countDocuments', async () => 0);
  t.mock.method(Sale, 'aggregate', async () => []);
  await debtsPage(request('admin', { party: 'overdue', page: '1' }), response());
  assert.equal(filter.dueDate.$type, 'date');
});

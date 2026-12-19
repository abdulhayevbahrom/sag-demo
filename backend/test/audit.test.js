import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Audit } from '../src/models/management.js';
import { Sale } from '../src/models/commerce.js';
import { auditLog } from '../src/controllers/management.js';
import { auditDiff } from '../src/utils/http.js';
import { auditChanges, auditRows, auditSummary } from '../../frontend/src/audit-format.js';
import * as commerce from '../src/controllers/commerce.js';
import * as procurement from '../src/controllers/procurement.js';
import * as management from '../src/controllers/management.js';
import * as settings from '../src/controllers/settings.js';

test('every active document mutation route records an audit event', () => {
  const routes = [['commerce', commerce], ['procurement', procurement], ['management', { ...management, ...settings }]];
  let checked = 0;
  for (const [name, handlers] of routes) {
    const source = readFileSync(new URL(`../src/routers/${name}.js`, import.meta.url), 'utf8');
    for (const line of source.split('\n')) {
      if (!/router\.(post|patch|put|delete)\(/.test(line) || line.includes('status(410)')) continue;
      const handler = line.match(/(?:controllers|controller|admin|setup)\.(\w+)\);/)?.[1];
      assert.ok(handler, `Audit tekshiruviga yangi marshrutni qo‘shing: ${line.trim()}`);
      const body = handlers[handler]?.toString() || '';
      assert.ok(body.includes('actorAudit(') || body.includes('audit(req,'), `${name}.${handler} audit yozmayapti`);
      checked += 1;
    }
  }
  assert.ok(checked >= 40);
});

test('audit differences contain only changed, safe values', () => {
  assert.deepEqual(auditDiff(
    { name: 'Eski nom', price: 120_000, password: 'old', image: 'old-image' },
    { name: 'Yangi nom', price: 90_000, password: 'new', image: 'new-image' },
    ['name', 'price', 'password', 'image']
  ), { before: { name: 'Eski nom', price: 120_000 }, after: { name: 'Yangi nom', price: 90_000 } });
  assert.deepEqual(auditDiff({ name: 'Bir xil' }, { name: 'Bir xil' }, ['name']),
    { before: {}, after: {}, unchanged: true });
});

test('audit history pages all records and escapes search text', async t => {
  let filter;
  let skip;
  let limit;
  t.mock.method(Audit, 'find', value => {
    filter = value;
    return {
      sort() { return this; },
      skip(value) { skip = value; return this; },
      limit(value) { limit = value; return this; },
      select() { return this; },
      async lean() { return []; },
    };
  });
  t.mock.method(Audit, 'countDocuments', async () => 75);
  t.mock.method(Audit, 'distinct', async () => ['product.update']);
  let body;
  await auditLog({ query: { page: '2', action: 'product.update', search: 'gilam.*' } }, { json(value) { body = value; } });
  assert.equal(skip, 50);
  assert.equal(limit, 50);
  assert.equal(filter.action, 'product.update');
  assert.equal(filter.$or[0].actorName.source, 'gilam\\.\\*');
  assert.deepEqual(body, { items: [], total: 75, page: 2, pageSize: 50, actions: ['product.update'] });
});

test('audit history filters employee and inclusive Tashkent date range', async t => {
  let filter;
  t.mock.method(Audit, 'find', value => {
    filter = value;
    return { sort() { return this; }, skip() { return this; }, limit() { return this; },
      select() { return this; }, async lean() { return []; } };
  });
  t.mock.method(Audit, 'countDocuments', async () => 0);
  t.mock.method(Audit, 'distinct', async () => []);
  const employee = '507f1f77bcf86cd799439011';
  await auditLog({ query: { employee, from: '2026-11-01', to: '2026-11-30' } }, { json() {} });
  assert.equal(String(filter.actor), employee);
  assert.equal(filter.createdAt.$gte.toISOString(), '2026-10-31T19:00:00.000Z');
  assert.equal(filter.createdAt.$lt.toISOString(), '2026-11-30T19:00:00.000Z');
  await assert.rejects(() => auditLog({ query: { from: '2026-02-30' } }, { json() {} }), /filtri noto‘g‘ri/);
  await assert.rejects(() => auditLog({ query: { from: '2026-12-01', to: '2026-11-30' } }, { json() {} }), /filtri noto‘g‘ri/);
});

test('old sale audit entries include product dimensions from the sale', async t => {
  const id = '507f1f77bcf86cd799439011';
  t.mock.method(Audit, 'find', () => ({ sort() { return this; }, skip() { return this; },
    limit() { return this; }, select() { return this; }, async lean() {
      return [{ action: 'sale.create', target: id, detail: { number: 'S-1', items: ['Azia — 1 dona'] } }];
    } }));
  t.mock.method(Audit, 'countDocuments', async () => 1);
  t.mock.method(Audit, 'distinct', async () => ['sale.create']);
  t.mock.method(Sale, 'find', () => ({ select() { return this; }, async lean() {
    return [{ _id: id, number: 'S-1', sellerName: 'Sotuvchi', lines: [{ name: 'Azia', width: 3, length: 5, unit: 'dona', quantity: 1, subtotal: 50000, total: 50000 }] }];
  } }));
  let response;
  await auditLog({ query: {} }, { json(value) { response = value; } });
  assert.equal(response.items[0].saleDetails.lines[0].width, 3);
  assert.equal(response.items[0].saleDetails.lines[0].length, 5);
});

test('audit details show Uzbek labels, payment methods and readable changes', () => {
  const sale = { number: 'S-1', customerName: 'Mijoz', payments: [{ amount: 5_000, method: 'cash' }],
    priceChanges: [{ name: 'Gilam', from: 120_000, to: 90_000 }] };
  assert.deepEqual(auditRows(sale).find(row => row.label === 'To‘lov 1'),
    { label: 'To‘lov 1', value: '5 000 so‘m · Naqd' });
  assert.deepEqual(auditChanges(sale), [{ label: 'Gilam', before: '120 000 so‘m', after: '90 000 so‘m' }]);
  const legacy = { detail: { fields: ['barcode', 'name', 'price', 'image'] } };
  assert.equal(auditRows(legacy.detail).length, 1);
  assert.match(auditSummary(legacy), /Shtrix kod, Nomi, Xodim narxi, Rasmi/);
});

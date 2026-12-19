import assert from 'node:assert/strict';
import test from 'node:test';
import { productPage } from '../src/controllers/commerce-stock.js';
import { Campaign, Product, Reservation } from '../src/models/commerce.js';
import { PriceCatalogItem } from '../src/models/price-catalog.js';

function setup(t) {
  const calls = {};
  const chain = {
    collation(value) { calls.collation = value; return Promise.resolve([]); },
  };
  const expired = { sort() { return this; }, limit() { return this; }, select() { return this; }, async lean() { return []; } };
  t.mock.method(Reservation, 'find', () => expired);
  t.mock.method(Product, 'aggregate', pipeline => { calls.pipeline = pipeline; calls.products = pipeline[0].$match; return chain; });
  t.mock.method(PriceCatalogItem, 'find', () => ({ async lean() { return []; } }));
  t.mock.method(Campaign, 'distinct', async (field, filter) => {
    calls.campaigns = { field, filter };
    return ['a'.repeat(24), 'b'.repeat(24)];
  });
  return calls;
}
const req = query => ({ query, user: { role: 'seller' } });
const res = { json() {} };

test('promotion catalog filters all matching products before pagination and combines with search', async t => {
  const calls = setup(t);
  await productPage(req({ promotion: 'active', search: 'Atlas', page: '2' }), res);
  assert.deepEqual(calls.products._id.$in.map(String), ['a'.repeat(24), 'b'.repeat(24)]);
  assert.equal(calls.products.active, true);
  assert.equal(calls.products.$and[0].$or[0].name.$regex, 'Atlas');
  assert.deepEqual(calls.pipeline.find(stage => stage.$sort).$sort, { searchRank: 1, name: 1, _id: 1 });
  assert.ok(!calls.pipeline.some(stage => stage.$lookup));
  assert.equal(calls.pipeline.find(stage => stage.$skip).$skip, 50);
  assert.equal(calls.pipeline.find(stage => stage.$limit).$limit, 51);
  assert.equal(calls.campaigns.field, 'products');
  assert.equal(calls.campaigns.filter.active, true);
  assert.ok(calls.campaigns.filter.startAt.$lte instanceof Date);
  assert.ok(calls.campaigns.filter.$or.some(clause => clause.endAt === null));
  assert.ok(calls.campaigns.filter.$or.some(clause => clause.endAt?.$gt instanceof Date));
});

test('all and bonus catalog tabs retain their filters without restricting products to campaigns', async t => {
  const calls = setup(t);
  for (const query of [{}, { promotion: 'all', bonus: 'yes' }]) {
    await productPage(req(query), res);
    assert.equal(calls.campaigns, undefined);
    assert.equal(calls.products._id, undefined);
    assert.equal(calls.products.bonusEligible, query.bonus === 'yes' ? true : undefined);
  }
});

test('promotion catalog rejects invalid filter values', async t => {
  const calls = setup(t);
  for (const promotion of ['expired', ['active'], { active: true }]) {
    await assert.rejects(productPage(req({ promotion }), res), { status: 422 });
  }
  assert.equal(calls.products, undefined);
  assert.equal(calls.campaigns, undefined);
});

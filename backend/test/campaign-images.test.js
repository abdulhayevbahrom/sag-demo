import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { saveCampaign, updateProduct } from '../src/controllers/commerce-stock.js';
import { productImage } from '../src/controllers/product-images.js';
import { Campaign, Product, ProductImage } from '../src/models/commerce.js';
import { Audit } from '../src/models/management.js';
import { schemas } from '../src/validations/commerce.js';
import { decodeProductImage, maxImageBytes } from '../src/utils/product-image.js';
import { serialize } from '../src/utils/commerce.js';
import { enterShop } from '../src/utils/tenant.js';

// Modellar so‘rovlari do‘kon kontekstini talab qiladi; bu sinov bazasiz ishlaydi, shuning uchun soxta do‘kon beriladi.
enterShop(new mongoose.Types.ObjectId());

const id = 'a'.repeat(24);
const oldImageId = 'b'.repeat(24);
const newImageId = 'c'.repeat(24);
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGN8AAAAASUVORK5CYII=';
const request = valid => ({ valid, params: { id }, user: { _id: id, role: 'admin', name: 'Admin' }, app: { get: () => null } });
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });

function mockTransaction(t) {
  const session = {};
  t.mock.method(mongoose.connection, 'transaction', async operation => operation(session));
  t.mock.method(Audit, 'create', async records => records);
  return session;
}

test('campaigns accept timed and indefinite durations, including clearing the deadline on edit', async () => {
  const body = { name: 'Atlas', products: [id], discountPercent: 20, kpiPerUnit: 0, startAt: '2026-11-01T00:00:00+05:00' };
  for (const endAt of [undefined, null, '2026-12-01T00:00:00+05:00']) {
    const parsed = schemas.campaign.parse({ ...body, endAt });
    await new Campaign(parsed).validate();
  }
  assert.deepEqual(schemas.campaignUpdate.parse({ endAt: null }), { endAt: null });
  for (const endAt of ['', 'invalid', false]) assert.equal(schemas.campaign.safeParse({ ...body, endAt }).success, false);
});

test('campaign edits switch duration both ways and allow manual disabling without losing products', async t => {
  mockTransaction(t);
  const campaign = new Campaign({ _id: id, name: 'Atlas', products: [id], discountPercent: 20, startAt: new Date('2026-11-01'), endAt: new Date('2026-12-01') });
  t.mock.method(Campaign, 'findById', () => ({ session: async () => campaign }));
  t.mock.method(Campaign.prototype, 'save', async function () { await this.validate(); return this; });
  t.mock.method(Campaign.prototype, 'populate', async function () { return this; });
  await saveCampaign(request(schemas.campaignUpdate.parse({ endAt: null })), response());
  assert.equal(campaign.endAt, null);
  await saveCampaign(request(schemas.campaignUpdate.parse({ endAt: '2026-12-05T12:00:00+05:00' })), response());
  assert.equal(campaign.endAt.toISOString(), '2026-12-05T07:00:00.000Z');
  await saveCampaign(request({ active: false }), response());
  assert.equal(campaign.active, false);
  assert.equal(campaign.discountPercent, 20);
  assert.equal(String(campaign.products[0]), id);
  await assert.rejects(saveCampaign(request({ startAt: new Date('2026-12-06') }), response()), { status: 422 });
});

test('image validation rejects unsupported, mismatched, corrupt and oversized uploads', () => {
  const decoded = decodeProductImage(png);
  assert.equal(decoded.contentType, 'image/png');
  assert.equal(decoded.data.length, 68);
  for (const imageData of [
    'data:image/svg+xml;base64,PHN2Zz4=', png.replace('image/png', 'image/jpeg'),
    'data:image/png;base64,AAAA', 'https://example.com/image.png',
    `data:image/png;base64,${Buffer.alloc(maxImageBytes + 1).toString('base64')}`,
  ]) {
    assert.throws(() => decodeProductImage(imageData), { status: 422 });
    assert.equal(schemas.productUpdate.safeParse({ imageData }).success, false);
  }
  assert.equal(schemas.productUpdate.safeParse({ imageData: png }).success, true);
  assert.equal(schemas.productUpdate.safeParse({ imageData: null }).success, true);
});

test('product edits replace, retain and remove photos while keeping image bytes out of catalog responses', async t => {
  const session = mockTransaction(t);
  const product = new Product({ _id: id, name: 'Atlas', barcode: '0001', price: 1000, cost: 500, image: `product-images/${oldImageId}` });
  const created = [];
  const deleted = [];
  t.mock.method(Product, 'findById', () => ({ select() { return this; }, session: async () => product }));
  t.mock.method(Product.prototype, 'save', async function () { await this.validate(); return this; });
  t.mock.method(ProductImage, 'create', async (records, options) => {
    assert.equal(options.session, session);
    created.push(...records);
    return [{ _id: newImageId }];
  });
  t.mock.method(ProductImage, 'deleteOne', filter => ({ session: async usedSession => {
    assert.equal(usedSession, session);
    deleted.push(filter._id);
  } }));
  const res = response();
  await updateProduct(request({ imageData: png }), res);
  assert.equal(res.body.image, `product-images/${newImageId}`);
  assert.equal(Object.hasOwn(res.body, 'imageData'), false);
  assert.equal(created[0].contentType, 'image/png');
  assert.deepEqual(deleted, [oldImageId]);
  const sellerView = serialize(product, { user: { role: 'seller' } }, 'product');
  assert.equal(sellerView.image, res.body.image);
  assert.equal(Object.hasOwn(sellerView, 'cost'), false);
  await updateProduct(request({ name: 'Atlas yangi' }), response());
  assert.equal(created.length, 1);
  assert.equal(deleted.length, 1);
  assert.equal(product.image, `product-images/${newImageId}`);
  await updateProduct(request({ imageData: null }), response());
  assert.equal(product.image, '');
  assert.deepEqual(deleted, [oldImageId, newImageId]);
});

test('catalog images return the correct bytes, MIME type and caching and reject missing images', async t => {
  t.mock.method(ProductImage, 'findById', async imageId => imageId === id ? decodeProductImage(png) : null);
  const res = { set(key, value) { this[key] = value; return this; }, type(value) { this.contentType = value; return this; }, send(value) { this.body = value; return this; } };
  await productImage({ params: { id } }, res);
  assert.equal(res.contentType, 'image/png');
  assert.match(res['Cache-Control'], /immutable/);
  assert.deepEqual(res.body, decodeProductImage(png).data);
  await assert.rejects(productImage({ params: { id: oldImageId } }, res), { status: 404 });
});

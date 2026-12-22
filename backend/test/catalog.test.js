import test from 'node:test';
import { createTestShop } from './helpers/shop.js';
import { enterShop } from '../src/utils/tenant.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { catalogCreate, catalogUpdate } from '../src/validations/catalog.js';

const image = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082', 'hex');
const imageData = `data:image/png;base64,${image.toString('base64')}`;

test('katalog faqat nom, m² va rasmni qabul qiladi', () => {
  assert.equal(catalogCreate.safeParse({ name: 'Sinov', area: 3.25, imageData }).success, true);
  assert.equal(catalogCreate.safeParse({ name: 'Sinov', area: 3.25 }).success, false);
  assert.equal(catalogCreate.safeParse({ name: 'Sinov', area: 0, imageData }).success, false);
  assert.equal(catalogUpdate.safeParse({ name: 'Sinov', area: 3.25 }).success, true);
});

test('mustaqil katalog yozuvi rasm bilan yaratiladi, tahrirlanadi va o‘chiriladi', { skip: !process.env.TEST_MONGODB_URI, timeout: 60_000 }, async t => {
  process.env.JWT_SECRET ??= randomUUID() + randomUUID();
  const dbName = `sag_cat_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const uri = process.env.TEST_MONGODB_URI.replace(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?/, `$1/${dbName}`);
  assert.notEqual(uri, process.env.TEST_MONGODB_URI);
  const { default: mongoose } = await import('mongoose');
  const { connectDatabase } = await import('../src/utils/database.js');
  const { createApp } = await import('../src/app.js');
  const { Employee } = await import('../src/models/management.js');
  const { CatalogItem } = await import('../src/models/catalog.js');
  const { Product, ProductImage } = await import('../src/models/commerce.js');
  const { issueToken } = await import('../src/middlewares/auth.js');
  try { await connectDatabase(uri); } catch (error) { await mongoose.disconnect(); throw error; }
  enterShop((await createTestShop('Sinov', { primary: true }))._id);
  assert.equal(mongoose.connection.name, dbName);
  t.after(async () => { try { await mongoose.connection.dropDatabase(); } finally { await mongoose.disconnect(); } });
  const { server, io } = createApp();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => io.close());
  const actor = await Employee.create({ name: 'Admin', username: 'admin', role: 'admin', passwordHash: 'fixture', tokenVersion: 0 });
  const origin = `http://127.0.0.1:${server.address().port}/api`;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${issueToken(actor)}` };
  const request = async (path, method, body) => {
    const response = await fetch(origin + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  };
  const created = await request('/catalog', 'POST', { name: 'Sinov gilami', area: 6.5, imageData });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.area, 6.5);
  assert.equal(await Product.countDocuments({}), 0);
  assert.equal(await ProductImage.countDocuments({}), 1);
  const imageResponse = await fetch(`${origin}/${created.body.image}`);
  assert.equal(imageResponse.status, 200);
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), image);
  const listed = await request('/catalog', 'GET');
  assert.equal(listed.body.length, 1);
  assert.equal(listed.body[0].name, 'Sinov gilami');
  const updated = await request(`/catalog/${created.body._id}`, 'PATCH', { name: 'Yangi nom', area: 7, imageData });
  assert.equal(updated.status, 200);
  assert.notEqual(updated.body.image, created.body.image);
  assert.equal(updated.body.area, 7);
  assert.equal(await ProductImage.countDocuments({}), 1);
  assert.equal((await fetch(`${origin}/${created.body.image}`)).status, 404);
  assert.equal((await request(`/catalog/${created.body._id}`, 'DELETE')).status, 204);
  assert.equal(await CatalogItem.countDocuments({}), 0);
  assert.equal(await ProductImage.countDocuments({}), 0);
});

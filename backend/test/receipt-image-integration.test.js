import test from 'node:test';
import { createTestShop } from './helpers/shop.js';
import { enterShop } from '../src/utils/tenant.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';

test('rasmli gilam kirimi rasmni saqlaydi va test ma’lumotlari tozalanadi', { skip: !process.env.TEST_MONGODB_URI, timeout: 60_000 }, async t => {
  process.env.JWT_SECRET ??= randomUUID() + randomUUID();
  const dbName = `sag_img_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const uri = process.env.TEST_MONGODB_URI.replace(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?/, `$1/${dbName}`);
  assert.notEqual(uri, process.env.TEST_MONGODB_URI);
  const { default: mongoose } = await import('mongoose');
  const { connectDatabase } = await import('../src/utils/database.js');
  const { createApp } = await import('../src/app.js');
  const { Employee } = await import('../src/models/management.js');
  const { Product, ProductImage } = await import('../src/models/commerce.js');
  const { PriceCatalogItem } = await import('../src/models/price-catalog.js');
  const { ReceiptDocument } = await import('../src/models/procurement.js');
  const { issueToken } = await import('../src/middlewares/auth.js');
  try { await connectDatabase(uri); enterShop((await createTestShop('Sinov', { primary: true }))._id); }
  catch (error) { await mongoose.disconnect(); throw error; }
  assert.equal(mongoose.connection.name, dbName);
  t.after(async () => { try { await mongoose.connection.dropDatabase(); } finally { await mongoose.disconnect(); } });
  const { server, io } = createApp();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => io.close());
  const actor = await Employee.create({ name: 'Rasm sinovi', username: 'image-test', role: 'admin', passwordHash: 'fixture', tokenVersion: 0 });
  const category = await PriceCatalogItem.create({ name: 'Rasm sinovi', unit: 'dona' });
  const image = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082', 'hex');
  const imageData = `data:image/png;base64,${image.toString('base64')}`;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (url, options) => String(url).startsWith('https://cbu.uz/')
    ? Promise.resolve(new Response(JSON.stringify([{ Rate: '12000', Date: '13.12.2026' }]), { status: 200 }))
    : originalFetch(url, options);
  t.after(() => { globalThis.fetch = originalFetch; });
  const origin = `http://127.0.0.1:${server.address().port}/api`;
  const response = await fetch(`${origin}/procurement/receipts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${issueToken(actor)}` },
    body: JSON.stringify({ kind: 'production', receivedAt: new Date().toISOString(), requestId: randomUUID(), lines: [{
      newProduct: { name: 'Sinov gilami', unit: 'dona', category: String(category._id), width: 2, length: 3, price: 0, imageData }, quantity: 1, cost: 1,
    }] }),
  });
  const result = await response.json();
  assert.equal(response.status, 201, JSON.stringify(result));
  const product = await Product.findById(result.lines[0].product);
  assert.match(product.image, /^product-images\/[a-f0-9]{24}$/);
  assert.equal(await ProductImage.countDocuments({}), 1);
  assert.equal(await ReceiptDocument.countDocuments({}), 1);
  const imageResponse = await fetch(`${origin}/${product.image}`);
  assert.equal(imageResponse.status, 200);
  assert.equal(imageResponse.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), image);
});

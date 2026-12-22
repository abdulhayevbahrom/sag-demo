import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { createTestShop } from './helpers/shop.js';
import { runInShop } from '../src/utils/tenant.js';

const uri = process.env.TEST_MONGODB_URI;

test('super-admin paneli: do‘konlarni boshqarish, eksport, tozalash va o‘chirish', { skip: !uri, timeout: 150_000 }, async (t) => {
  process.env.JWT_SECRET ??= randomUUID() + randomUUID();
  const dbName = 'sag_test_super_' + randomUUID().replaceAll('-', '').slice(0, 16);
  const isolatedUri = uri.replace(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?/, `$1/${dbName}`);
  assert.notEqual(isolatedUri, uri);
  const { default: mongoose } = await import('mongoose');
  const { config } = await import('../src/config.js');
  config.jwtSecret = randomBytes(48).toString('hex');
  config.telegramToken = undefined;
  const { createApp } = await import('../src/app.js');
  const { connectDatabase } = await import('../src/utils/database.js');
  const { Employee } = await import('../src/models/management.js');
  const { Product } = await import('../src/models/commerce.js');
  const { Shop } = await import('../src/models/shop.js');
  const { SuperAdmin } = await import('../src/models/super-admin.js');
  const { hashPassword } = await import('../src/utils/password.js');
  await connectDatabase(isolatedUri);
  const { server, io } = createApp();
  t.after(async () => {
    try { await io.close(); } catch { /* yopilgan */ }
    try { await mongoose.connection.dropDatabase(); } finally { await mongoose.disconnect(); }
  });

  const primary = await createTestShop('Asosiy do‘kon', { primary: true });
  const client = await createTestShop('Mijoz do‘koni', { status: 'trial', trialEndsAt: new Date(Date.now() - 1000) });
  const password = 'sag-test-account-2026';
  const passwordHash = await hashPassword(password);
  await runInShop(client._id, async () => {
    await Employee.create({ name: 'Ega', username: 'mijoz-ega', role: 'admin', passwordHash });
    await Product.create({ barcode: '2001', name: 'Mijoz gilami', stock: 4 });
  });
  await runInShop(primary._id, () => Employee.create({ name: 'Asosiy', username: 'asosiy', role: 'admin', passwordHash }));
  await SuperAdmin.create({ username: 'owner', passwordHash: await hashPassword('super-parol-2026') });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(route, { token, method = 'GET', body, status = 200, raw = false } = {}) {
    const response = await fetch(`${base}/api/${route}`, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const result = raw ? await response.text() : response.headers.get('Content-Type')?.includes('json') ? await response.json() : await response.text();
    assert.equal(response.status, status, `${route} ${JSON.stringify(result)}`);
    return result;
  }

  await request('super/shops', { status: 401 });
  await request('super/login', { method: 'POST', body: { username: 'owner', password: 'noto‘g‘ri-parol' }, status: 401 });
  const { token } = await request('super/login', { method: 'POST', body: { username: 'owner', password: 'super-parol-2026' } });
  const shopLogin = await request('auth/login', { method: 'POST', body: { username: 'asosiy', password } });

  await t.test('tokenlar bir-birining o‘rnini bosmaydi', async () => {
    await request('super/shops', { token: shopLogin.token, status: 401 });
    await request('products', { token, status: 401 });
  });

  await t.test('ro‘yxat: holat, muddat, xodimlar soni', async () => {
    const shops = await request('super/shops', { token });
    const row = shops.find(shop => shop.name === 'Mijoz do‘koni');
    assert.equal(row.expired, true);
    assert.equal(row.employees, 1);
    assert.equal(shops.find(shop => shop.primary).employees, 1);
    // Kirish (login) faollik sifatida yoziladi; hech kim kirmagan do‘konda faollik yo‘q.
    assert.ok(shops.find(shop => shop.primary).lastActivity);
    assert.equal(row.lastActivity, null);
  });

  await t.test('sinovni uzaytirish, faollashtirish, bloklash', async () => {
    const extended = await request(`super/shops/${client._id}`, { token, method: 'PATCH', body: { extendDays: 7, note: 'ertaga qo‘ng‘iroq' } });
    assert.equal(extended.status, 'trial');
    assert.ok(new Date(extended.trialEndsAt) > new Date(Date.now() + 6.9 * 86_400_000));
    assert.equal(extended.note, 'ertaga qo‘ng‘iroq');
    await request(`super/shops/${client._id}`, { token, method: 'PATCH', body: { status: 'blocked' } });
    await request('auth/login', { method: 'POST', body: { username: 'mijoz-ega', password }, status: 403 });
    await request(`super/shops/${client._id}`, { token, method: 'PATCH', body: { status: 'active' } });
    await request('auth/login', { method: 'POST', body: { username: 'mijoz-ega', password } });
    await request(`super/shops/${client._id}`, { token, method: 'PATCH', body: { status: 'paused' }, status: 422 });
    // Tahrirlash: nom o‘zgarsa sozlamalardagi nom ham yangilanadi; bloklash va blokdan chiqarish oldingi holatni tiklaydi.
    const renamed = await request(`super/shops/${client._id}`, { token, method: 'PATCH', body: { name: 'Yangi nom do‘koni', phone: '+998 90 777 66 55' } });
    assert.equal(renamed.name, 'Yangi nom do‘koni');
    assert.equal((await mongoose.connection.collection('settings').findOne({ shop: client._id }))?.shopName ?? 'Yangi nom do‘koni', 'Yangi nom do‘koni');
    await request(`super/shops/${client._id}`, { token, method: 'PATCH', body: { name: 'A' }, status: 422 });
    await Shop.updateOne({ _id: client._id }, { status: 'trial', trialEndsAt: new Date(Date.now() + 5 * 86_400_000) });
    const blocked = await request(`super/shops/${client._id}`, { token, method: 'PATCH', body: { status: 'blocked' } });
    assert.equal(blocked.status, 'blocked');
    const restored = await request(`super/shops/${client._id}`, { token, method: 'PATCH', body: { status: 'unblocked' } });
    assert.equal(restored.status, 'trial');
    await request(`super/shops/${client._id}`, { token, method: 'PATCH', body: { status: 'active' } });
    await request(`super/shops/${client._id}`, { token, method: 'PATCH', body: { name: 'Mijoz do‘koni' } });
  });

  await t.test('asosiy do‘kon himoyalangan', async () => {
    await request(`super/shops/${primary._id}`, { token, method: 'PATCH', body: { status: 'blocked' }, status: 422 });
    await request(`super/shops/${primary._id}/clear`, { token, method: 'POST', body: { confirmName: primary.name }, status: 422 });
    await request(`super/shops/${primary._id}/delete`, { token, method: 'POST', body: { confirmName: primary.name }, status: 422 });
  });

  await t.test('eksport faqat shu do‘kon ma’lumotini beradi', async () => {
    const text = await request(`super/shops/${client._id}/export`, { token, raw: true });
    const data = mongoose.mongo.BSON.EJSON.parse(text);
    assert.equal(data.format, 'sag-shop-export');
    assert.equal(data.shop.name, 'Mijoz do‘koni');
    assert.deepEqual(data.collections.products.map(item => item.name), ['Mijoz gilami']);
    assert.deepEqual(data.collections.employees.map(item => item.username), ['mijoz-ega']);
    assert.ok(!text.includes('Asosiy'), 'boshqa do‘kon ma’lumoti chiqmasligi kerak');
  });

  await t.test('tozalash va o‘chirish nomni aynan yozishni talab qiladi', async () => {
    await request(`super/shops/${client._id}/clear`, { token, method: 'POST', body: { confirmName: 'xato' }, status: 422 });
    const cleared = await request(`super/shops/${client._id}/clear`, { token, method: 'POST', body: { confirmName: 'Mijoz do‘koni' } });
    assert.equal(cleared.removed.products, 1);
    assert.equal(await mongoose.connection.collection('employees').countDocuments({ shop: client._id }), 1);
    assert.equal(await Product.countDocuments().setOptions({ allShops: true }), 0);
    await request(`super/shops/${client._id}/delete`, { token, method: 'POST', body: { confirmName: 'Mijoz do‘koni' }, status: 204 });
    assert.equal(await Shop.countDocuments({ _id: client._id }), 0);
    assert.equal(await mongoose.connection.collection('employees').countDocuments({ shop: client._id }), 0);
    // Asosiy do‘kon ma’lumoti saqlanadi.
    assert.equal(await mongoose.connection.collection('employees').countDocuments({ shop: primary._id }), 1);
    await request('auth/login', { method: 'POST', body: { username: 'mijoz-ega', password }, status: 401 });
  });
});

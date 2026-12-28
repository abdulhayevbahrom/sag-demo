import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { io as socketClient } from 'socket.io-client';
import { createTestShop } from './helpers/shop.js';
import { runInShop } from '../src/utils/tenant.js';

const uri = process.env.TEST_MONGODB_URI;

test('Do‘konlar ma’lumoti bir-biridan to‘liq ajratilgan', { skip: !uri, timeout: 90_000 }, async (t) => {
  process.env.JWT_SECRET ??= randomUUID() + randomUUID();
  const dbName = 'sag_test_shops_' + randomUUID().replaceAll('-', '').slice(0, 16);
  const isolatedUri = uri.replace(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?/, `$1/${dbName}`);
  assert.notEqual(isolatedUri, uri);
  const { default: mongoose } = await import('mongoose');
  const { config } = await import('../src/config.js');
  config.jwtSecret = randomBytes(48).toString('hex');
  config.telegramToken = undefined;
  const { createApp } = await import('../src/app.js');
  const { connectDatabase } = await import('../src/utils/database.js');
  const { Employee, Settings, Audit } = await import('../src/models/management.js');
  const { Product, Customer } = await import('../src/models/commerce.js');
  const { hashPassword } = await import('../src/utils/password.js');
  await connectDatabase(isolatedUri);
  const { server, io } = createApp();
  t.after(async () => {
    try { await io.close(); } catch { /* yopilgan */ }
    try { await mongoose.connection.dropDatabase(); } finally { await mongoose.disconnect(); }
  });

  const shopA = await createTestShop('A do‘kon');
  const shopB = await createTestShop('B do‘kon');
  const password = 'sag-test-account-2026';
  const passwordHash = await hashPassword(password);
  await runInShop(shopA._id, () => Employee.create({ name: 'Admin A', username: 'admin-a', role: 'admin', passwordHash }));
  await runInShop(shopB._id, () => Employee.create({ name: 'Admin B', username: 'admin-b', role: 'admin', passwordHash }));

  await t.test('kontekstsiz so‘rov rad etiladi', async () => {
    await assert.rejects(() => Product.find(), /Do‘kon konteksti yo‘q/);
    await assert.rejects(() => Product.countDocuments(), /Do‘kon konteksti yo‘q/);
    await assert.rejects(() => Product.aggregate([{ $match: {} }]), /Do‘kon konteksti yo‘q/);
    await assert.rejects(() => Product.create({ barcode: '1000', name: 'X' }), /Do‘kon konteksti yo‘q/);
    assert.equal(await Product.countDocuments().setOptions({ allShops: true }), 0);
  });

  const productA = await runInShop(shopA._id, () => Product.create({ barcode: '1001', name: 'A gilami', stock: 5, unit: 'dona' }));
  await runInShop(shopA._id, () => Customer.create({ name: 'Mijoz', phone: '+998901112233' }));

  await t.test('modellar faqat o‘z do‘konini ko‘radi', async () => {
    assert.equal(String(productA.shop), String(shopA._id));
    await runInShop(shopB._id, async () => {
      assert.equal(await Product.countDocuments(), 0);
      assert.equal((await Product.find()).length, 0);
      assert.equal(await Product.findById(productA._id), null);
      assert.equal((await Product.aggregate([{ $group: { _id: null, n: { $sum: 1 } } }])).length, 0);
      assert.deepEqual(await Product.distinct('name'), []);
      assert.equal((await Product.updateOne({ _id: productA._id }, { $set: { name: 'buzildi' } })).matchedCount, 0);
      assert.equal((await Product.deleteMany({})).deletedCount, 0);
      assert.equal((await Product.bulkWrite([{ updateOne: { filter: { _id: productA._id }, update: { $set: { stock: 0 } } } }])).matchedCount, 0);
      assert.equal(await Product.findOneAndUpdate({ _id: productA._id }, { $set: { stock: 0 } }), null);
    });
    await runInShop(shopA._id, async () => {
      const fresh = await Product.findById(productA._id);
      assert.equal(fresh.name, 'A gilami');
      assert.equal(fresh.stock, 5);
    });
  });

  await t.test('unikal qoidalar do‘kon ichida', async () => {
    // Bir xil shtrix-kod va telefon boshqa do‘konda ruxsat etiladi.
    await runInShop(shopB._id, async () => {
      await Product.create({ barcode: '1001', name: 'B gilami' });
      await Customer.create({ name: 'Mijoz', phone: '+998901112233' });
    });
    // Do‘kon ichida esa takrorlanmaydi.
    await runInShop(shopA._id, async () => {
      await assert.rejects(() => Product.create({ barcode: '1001', name: 'Takror' }), { code: 11000 });
      await assert.rejects(() => Customer.create({ name: 'Takror', phone: '+998901112233' }), { code: 11000 });
      // Telefon/shtrix-kodsiz yozuvlar bir nechta bo‘la oladi.
      await Customer.create({ name: 'Telefonsiz 1' });
      await Customer.create({ name: 'Telefonsiz 2' });
    });
    // Har do‘konda bittadan administrator.
    await runInShop(shopA._id, () => assert.rejects(() => Employee.create({ name: 'Ikkinchi', username: 'admin-a2', role: 'admin', passwordHash }), { code: 11000 }));
  });

  await t.test('sozlamalar va audit do‘konga tegishli', async () => {
    await runInShop(shopA._id, () => Settings.create({ shopName: 'A' }));
    await runInShop(shopB._id, () => Settings.create({ shopName: 'B' }));
    await runInShop(shopA._id, async () => assert.equal((await Settings.findOne()).shopName, 'A'));
    await runInShop(shopB._id, async () => assert.equal((await Settings.findOne()).shopName, 'B'));
    await runInShop(shopA._id, () => Audit.create({ actorName: 'Tizim', action: 'test' }));
    await runInShop(shopB._id, async () => assert.equal(await Audit.countDocuments({ action: 'test' }), 0));
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(route, { token, method = 'GET', body, status = 200 } = {}) {
    const response = await fetch(`${base}/api/${route}`, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const result = response.headers.get('Content-Type')?.includes('json') ? await response.json() : await response.text();
    assert.equal(response.status, status, `${route} ${JSON.stringify(result)}`);
    return result;
  }

  await t.test('xodim (sotuvchi) tizimga kira oladi: kirish vaqti sozlamalari do‘kon ichida o‘qiladi', async () => {
    const { checkEmployeeAccess } = await import('../src/middlewares/auth.js');
    await runInShop(shopA._id, () => Employee.create({ name: 'Sotuvchi', username: 'sotuvchi-a', role: 'seller', passwordHash }));
    await runInShop(shopA._id, () => Settings.updateOne({}, { $set: { employeeAccessStart: '00:00', employeeAccessEnd: '23:59' } }, { upsert: true }));
    // Kontekstsiz (login paytidagidek) chaqiruv ham ishlashi kerak.
    await checkEmployeeAccess({ role: 'seller', shop: shopA._id });
    const login = await request('auth/login', { method: 'POST', body: { username: 'sotuvchi-a', password } });
    assert.equal(login.user.role, 'seller');
    assert.deepEqual((await request('products', { token: login.token })).map(item => item.name), ['A gilami']);
  });

  await t.test('API: do‘kon administratori faqat o‘z ma’lumotini ko‘radi', async () => {
    const a = await request('auth/login', { method: 'POST', body: { username: 'admin-a', password } });
    const b = await request('auth/login', { method: 'POST', body: { username: 'admin-b', password } });
    assert.equal(a.user.shop, String(shopA._id));
    const listA = await request('products', { token: a.token });
    const listB = await request('products', { token: b.token });
    assert.deepEqual(listA.map(item => item.name), ['A gilami']);
    assert.deepEqual(listB.map(item => item.name), ['B gilami']);
    const employeesA = await request('employees', { token: a.token });
    assert.deepEqual(employeesA.map(item => item.username).sort(), ['admin-a', 'sotuvchi-a']);
    // Boshqa do‘kon hujjatiga to‘g‘ridan-to‘g‘ri murojaat topilmaydi.
    await request(`products/${productA._id}/rolls`, { token: b.token, status: 404 });
    const settingsA = await request('settings', { token: a.token });
    const settingsB = await request('settings', { token: b.token });
    assert.equal(settingsA.shopName, 'A');
    assert.equal(settingsB.shopName, 'B');
  });

  await t.test('Socket.IO: o‘zgarish xabari faqat o‘z do‘koniga yetadi', async () => {
    const a = await request('auth/login', { method: 'POST', body: { username: 'admin-a', password } });
    const b = await request('auth/login', { method: 'POST', body: { username: 'admin-b', password } });
    const connect = token => new Promise((resolve, reject) => {
      const socket = socketClient(base, { auth: { token }, reconnection: false, timeout: 2500 });
      socket.once('connect', () => resolve(socket)); socket.once('connect_error', reject);
    });
    const [socketA, socketB] = await Promise.all([connect(a.token), connect(b.token)]);
    try {
      let leaked = false;
      socketB.on('data:changed', () => { leaked = true; });
      const received = new Promise(resolve => socketA.once('data:changed', resolve));
      await request('settings', { token: a.token, method: 'PATCH', body: { shopPhone: '+998 90 000 00 00' } });
      assert.ok((await received).includes('Settings'));
      await new Promise(resolve => setTimeout(resolve, 300));
      assert.equal(leaked, false);
    } finally { socketA.close(); socketB.close(); }
  });

  await t.test('ro‘yxatdan o‘tish va sinov muddati', async () => {
    const { Shop } = await import('../src/models/shop.js');
    const body = { shopName: 'Yangi do‘kon', phone: '+998 90 111 22 33', name: 'Ega', username: 'yangi-ega', password: 'parol-12345' };
    const registered = await request('auth/register', { method: 'POST', body, status: 201 });
    assert.equal(registered.user.role, 'admin');
    assert.equal(registered.user.trial.expired, false);
    const shop = await Shop.findById(registered.user.shop).lean();
    assert.equal(shop.status, 'trial');
    assert.ok(shop.trialEndsAt > new Date(Date.now() + 9 * 86_400_000));
    // Yangi do‘kon bo‘sh, boshqa do‘konlar ma’lumotini ko‘rmaydi.
    assert.deepEqual(await request('products', { token: registered.token }), []);
    assert.equal((await request('settings', { token: registered.token })).shopName, 'Yangi do‘kon');
    assert.deepEqual((await request('employees', { token: registered.token })).map(item => item.username), ['yangi-ega']);
    // Login band bo‘lsa, parol qisqa bo‘lsa yoki maydon ortiqcha bo‘lsa rad etiladi.
    await request('auth/register', { method: 'POST', body, status: 409 });
    await request('auth/register', { method: 'POST', body: { ...body, username: 'admin-a' }, status: 409 });
    await request('auth/register', { method: 'POST', body: { ...body, username: 'boshqa', password: '123' }, status: 422 });
    // Sinov muddati tugagach: o‘qish mumkin, yozish yopiladi.
    await Shop.updateOne({ _id: registered.user.shop }, { trialEndsAt: new Date(Date.now() - 1000) });
    await new Promise(resolve => setTimeout(resolve, 5200));
    assert.equal((await request('auth/me', { token: registered.token })).trial.expired, true);
    assert.deepEqual(await request('products', { token: registered.token }), []);
    await request('employees', { token: registered.token, method: 'POST', status: 403,
      body: { name: 'Sotuvchi', username: 'sotuvchi-1', password: 'parol-12345', role: 'seller' } });
    await request('auth/logout', { token: registered.token, method: 'POST', status: 204 });
    // Faol (to‘langan) do‘konda muddat ta’sir qilmaydi.
    await Shop.updateOne({ _id: registered.user.shop }, { status: 'active' });
  });

  await t.test('bloklangan do‘kon kira olmaydi', async () => {
    const { Shop } = await import('../src/models/shop.js');
    const a = await request('auth/login', { method: 'POST', body: { username: 'admin-a', password } });
    await Shop.updateOne({ _id: shopA._id }, { status: 'blocked' });
    // Holat 5 soniya keshlanadi: yangi kirish (login) darhol rad etiladi.
    const { assertShopActive } = await import('../src/middlewares/auth.js');
    await new Promise(resolve => setTimeout(resolve, 5200));
    await assert.rejects(() => assertShopActive(shopA._id), { status: 403 });
    await request('products', { token: a.token, status: 403 });
    await request('auth/login', { method: 'POST', body: { username: 'admin-a', password }, status: 403 });
    await request('auth/login', { method: 'POST', body: { username: 'admin-b', password } });
  });
});

import assert from 'node:assert/strict';
import { createTestShop } from './helpers/shop.js';
import { enterShop } from '../src/utils/tenant.js';
import test from 'node:test';
import mongoose from 'mongoose';
import { randomBytes, randomUUID } from 'node:crypto';
import { io as socketClient } from 'socket.io-client';
import { dateRange, localDate, monthRange } from '../src/utils/dates.js';
import { settings as settingsSchema } from '../src/validations/management.js';

test('receipt print setting accepts only a boolean', () => {
  assert.equal(settingsSchema.safeParse({ autoPrintReceipt: false }).success, true);
  assert.equal(settingsSchema.safeParse({ autoPrintReceipt: 'false' }).success, false);
  assert.equal(settingsSchema.safeParse({ shopPhone: '+998 90 123 45 67', shopAddress: 'Toshkent, Chilonzor' }).success, true);
  assert.equal(settingsSchema.safeParse({ campaignBonusPerSquareMeter: 500 }).success, true);
  assert.equal(settingsSchema.safeParse({ campaignBonusPerSquareMeter: -1 }).success, false);
  assert.equal(settingsSchema.safeParse({ campaignBonusPerSquareMeter: 1.5 }).success, false);
});

test('Tashkent reports use local days and reject invalid dates', () => {
  const { start, end } = dateRange({ from: '2024-02-29', to: '2024-02-29' });
  assert.equal(start.toISOString(), '2024-02-28T19:00:00.000Z');
  assert.equal(end.toISOString(), '2024-02-29T19:00:00.000Z');
  assert.equal(localDate(new Date('2024-12-31T19:00:00Z')), '2025-01-01');
  assert.equal(monthRange('2024-12').end.toISOString(), '2024-12-31T19:00:00.000Z');
  assert.throws(() => dateRange({ from: '2026-02-30', to: '2026-03-02' }), { status: 422 });
});

test('admin, scoped reports, payroll retries, Socket.IO and settings', {
  skip: !process.env.TEST_MONGODB_URI, timeout: 150_000
}, async () => {
  const suffix = randomUUID().slice(0, 12).replaceAll('-', '');
  const uri = new URL(process.env.TEST_MONGODB_URI);
  uri.pathname = `/sag_management_${suffix}`;
  const { config } = await import('../src/config.js');
  config.jwtSecret = randomBytes(48).toString('hex');
  config.telegramToken = undefined;
  config.telegramChat = undefined;
  const { createApp } = await import('../src/app.js');
  const { ensureSettings } = await import('../src/controllers/settings.js');
  const { Employee } = await import('../src/models/management.js');
  const { Sale, Return, Expense, Product, CashEntry } = await import('../src/models/commerce.js');
  const { hashPassword } = await import('../src/utils/password.js');
  const { connectDatabase } = await import('../src/utils/database.js');
  const { server, io } = createApp();
  const password = 'sag-test-account-2026';
  let socket;
  let rejected;
  try {
    await connectDatabase(uri.href);
    enterShop((await createTestShop('Sinov', { primary: true }))._id);
    await ensureSettings();
    await Employee.create({ name: 'Admin', username: 'admin', role: 'admin', passwordHash: await hashPassword(password) });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    async function request(route, { token, method = 'GET', body, status = 200, key } = {}) {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (key) headers['Idempotency-Key'] = key;
      const response = await fetch(base + '/api/' + route, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body)
      });
      const result = response.headers.get('Content-Type')?.includes('json') ? await response.json() : await response.text();
      assert.equal(response.status, status, `${route} ${JSON.stringify(result)}`);
      return result;
    }

    await request('reports', { status: 401 });
    const { token } = await request('auth/login', { method: 'POST', body: { username: 'admin', password } });
    rejected = socketClient(base, { reconnection: false, timeout: 2500 });
    await new Promise((resolve, reject) => {
      rejected.once('connect', () => reject(new Error('Unauthenticated socket connected')));
      rejected.once('connect_error', resolve);
    });
    socket = socketClient(base, { auth: { token }, reconnection: false, timeout: 2500 });
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
    const change = new Promise(resolve => socket.once('data:changed', resolve));
    const seller = await request('employees', {
      token, method: 'POST', status: 201, body: { username: 'sotuvchi', name: 'Sotuvchi', password, role: 'seller', baseSalary: 1_000_000 }
    });
    assert.ok((await change).includes('Employees'));
    assert.ok(!('passwordHash' in seller));
    const tashkentTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    const minute = Number(tashkentTime.slice(0, 2)) * 60 + Number(tashkentTime.slice(3));
    const clock = value => `${String(Math.floor((value + 1440) % 1440 / 60)).padStart(2, '0')}:${String((value + 1440) % 60).padStart(2, '0')}`;
    await request('settings', { token, method: 'PATCH', body: { employeeAccessStart: clock(minute - 1), employeeAccessEnd: clock(minute + 5) } });
    const sellerSession = await request('auth/login', { method: 'POST', body: { username: 'sotuvchi', password } });
    await request('employees', { token: sellerSession.token, status: 403 });

    const product = await Product.create({ barcode: '9000', name: 'Gilam', cost: 50_000, price: 100_000, stock: 2, lowStock: 2 });
    const sale = await Sale.create({
      number: 'TEST-SALE', seller: seller._id, sellerName: seller.name,
      lines: [{ product: product._id, name: product.name, quantity: 2, total: 200_000, costTotal: 100_000 }],
      total: 200_000, paid: 180_000, debt: 20_000, costTotal: 100_000, kpiTotal: 30_000
    });
    const today = localDate();
    await Return.create({
      sale: sale._id, seller: seller._id, sellerName: seller.name, actor: seller._id,
      lines: [{ product: product._id, name: product.name, quantity: 1, total: 100_000 }],
      amount: 100_000, costTotal: 50_000, kpiTotal: 15_000
    });
    await Expense.create({ seller: seller._id, actor: seller._id, title: 'Qog‘oz', category: 'Do‘kon', method: 'cash', amount: 5_000 });
    await CashEntry.create({ seller: seller._id, type: 'sale', method: 'card', amount: 180_000 });
    const query = `from=${today}&to=${today}`;
    const report = await request('reports?' + query, { token });
    assert.equal(report.summary.netSales, 100_000);
    assert.equal(report.summary.profit, 45_000);
    assert.equal(report.summary.collections, 180_000);
    assert.equal(report.topProducts[0].quantity, 1);
    assert.equal(report.bySeller[0].kpi, 15_000);
    const personal = await request('reports?' + query, { token: sellerSession.token });
    assert.ok(!('cost' in personal.summary) && !('profit' in personal.summary) && !('cost' in personal.series[0]));
    assert.equal(personal.summary.netSales, 100_000);
    assert.ok((await request('reports/export?' + query, { token })).includes('Tan narxi'));
    assert.ok(!(await request('reports/export?' + query, { token: sellerSession.token })).includes('Tan narxi'));

    const month = today.slice(0, 7);
    const pay = { token, method: 'POST', status: 201, key: randomUUID(), body: { month, amount: 500_000, method: 'cash' } };
    const route = `payroll/${seller._id}/payments`;
    const [first, second] = await Promise.all([request(route, pay), request(route, pay)]);
    assert.equal(first.paid, 500_000);
    assert.equal(second.payments.length, 1);
    assert.equal(second.remaining, 515_000);
    await request(route, { ...pay, status: 409, body: { ...pay.body, amount: 600_000 } });
    await request('settings', { token, method: 'PATCH', body: { telegramEnabled: true }, status: 422 });
    assert.equal((await request('receipt-settings', { token: sellerSession.token })).autoPrintReceipt, true);
    await request('settings', { token, method: 'PATCH', body: { autoPrintReceipt: false, shopPhone: '+998 90 123 45 67', shopAddress: 'Toshkent, Chilonzor' } });
    const receiptConfig = await request('receipt-settings', { token: sellerSession.token });
    assert.equal(receiptConfig.autoPrintReceipt, false);
    assert.equal(receiptConfig.shopPhone, '+998 90 123 45 67');
    assert.equal(receiptConfig.shopAddress, 'Toshkent, Chilonzor');

    await request('employees/' + seller._id, { token, method: 'PATCH', body: { active: false } });
    await request('auth/me', { token: sellerSession.token, status: 401 });

  } finally {
    socket?.close();
    rejected?.close();
    await io.close();
    if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

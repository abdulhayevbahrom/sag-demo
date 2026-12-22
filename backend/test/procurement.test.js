import test from 'node:test';
import { createTestShop } from './helpers/shop.js';
import { enterShop } from '../src/utils/tenant.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { appendUnpaidPurchase, calculateSettlement } from '../src/services/supplier-settlement.js';

test('to‘lovsiz yetkazib beruvchining yangi kirimi hisobga bevosita qo‘shiladi', () => {
  const supplier = { openingBalance: 2000, totalPayments: 0, advance: 0, balance: 12000, outstanding: 12000, totalPurchases: 10000 };
  assert.deepEqual(appendUnpaidPurchase(supplier, 287500), { balance: 299500, outstanding: 299500, totalPurchases: 297500 });
  assert.equal(appendUnpaidPurchase({ ...supplier, totalPayments: 1 }, 287500), null);
  assert.equal(appendUnpaidPurchase({ ...supplier, openingBalance: -1 }, 287500), null);
  assert.equal(appendUnpaidPurchase({ ...supplier, advance: 1 }, 287500), null);
});
import { procurementSchemas } from '../src/validations/procurement.js';
import { receiptPricing } from '../src/services/receipt-pricing.js';

test('donali va rulonli xarid jadvalidagi birlik narxi avval yaxlitlanadi', () => {
  assert.deepEqual(receiptPricing(2.5 * 3.5, 8, 3.35), { unitPrice: 29.31, originalTotal: 234.48, total: 234 });
  assert.deepEqual(receiptPricing(1.2, 25.1, 10), { unitPrice: 12, originalTotal: 301.2, total: 301 });
  assert.deepEqual(receiptPricing(3.5, 29.7, 24.15), { unitPrice: 84.53, originalTotal: 2510.54, total: 2511 });
});

test('paxta to‘yi kg bo‘yicha qabul qilinadi va xarid summasi hisoblanadi', () => {
  const input = { kind: 'production', currency: 'UZS', receivedAt: new Date().toISOString(), requestId: randomUUID(), lines: [{
    newProduct: { name: 'Oq paxta', unit: 'kg', price: 25000 }, quantity: 75, baleWeight: 25, cost: 11500,
  }] };
  assert.equal(procurementSchemas.receipt.safeParse(input).success, true);
  assert.equal(procurementSchemas.receipt.safeParse({ ...input, lines: [{ ...input.lines[0], newProduct: { ...input.lines[0].newProduct, price: 0 } }] }).success, false);
  assert.deepEqual(receiptPricing(1, 75, 11500), { unitPrice: 11500, originalTotal: 862500, total: 862500 });
  assert.equal(procurementSchemas.receipt.safeParse({ ...input, lines: [{ ...input.lines[0], quantity: 74 }] }).success, false);
  assert.equal(procurementSchemas.receipt.safeParse({ ...input, lines: [{ ...input.lines[0], cost: 11500.5 }] }).success, false);
  assert.equal(procurementSchemas.receipt.safeParse({ ...input, lines: [{ ...input.lines[0], quantity: 24.7501 }] }).success, false);
});

const document = (id, total) => ({ _id: id, total });
const payment = (id, amount, preferredAllocations = []) => ({ _id: id, amount, preferredAllocations });
test('saqlangan kirim tahriri qator ID va musbat miqdorni talab qiladi', () => {
  const base = { expectedUpdatedAt: new Date().toISOString(), receivedAt: new Date().toISOString(),
    lines: [{ id: '507f1f77bcf86cd799439011', quantity: 3, cost: 50000 }] };
  assert.equal(procurementSchemas.receiptUpdate.safeParse(base).success, true);
  assert.equal(procurementSchemas.receiptUpdate.safeParse({ ...base, lines: [{ ...base.lines[0], quantity: 0 }] }).success, false);
  assert.equal(procurementSchemas.receiptUpdate.safeParse({ ...base, lines: [{ ...base.lines[0], id: 'bad' }] }).success, false);
  assert.equal(procurementSchemas.receiptUpdate.safeParse({ ...base, lines: [{ ...base.lines[0], name: 'Yangi nom' }] }).success, true);
  assert.equal(procurementSchemas.receiptUpdate.safeParse({ ...base, lines: [{ ...base.lines[0], name: ' ' }] }).success, false);
  assert.equal(procurementSchemas.receiptUpdate.safeParse({ ...base, supplier: '507f1f77bcf86cd799439012' }).success, true);
  assert.equal(procurementSchemas.receiptUpdate.safeParse({ ...base, supplier: 'noto‘g‘ri' }).success, false);
  assert.equal(procurementSchemas.receiptUpdate.safeParse({ ...base, kind: 'production' }).success, true);
  assert.equal(procurementSchemas.receiptUpdate.safeParse({ ...base, kind: 'noto‘g‘ri' }).success, false);
});
test('yangi mahsulot kirimi hujjat, muddat va xodim narxi tanlovisiz qabul qilinadi', () => {
  const input = { kind: 'production', receivedAt: new Date().toISOString(), requestId: randomUUID(), lines: [{
    newProduct: { name: 'Yangi gilam', unit: 'dona', width: 2, length: 3, price: 0 }, quantity: 1, cost: 50000,
  }] };
  const parsed = procurementSchemas.receipt.parse(input);
  assert.equal(parsed.currency, 'USD');
  assert.equal(procurementSchemas.receipt.safeParse({ ...input, currency: 'UZS', lines: [{ ...input.lines[0], cost: 50000.5 }] }).success, false);
  assert.equal(parsed.dueAt, undefined);
  assert.equal(parsed.reference, undefined);
  assert.equal(parsed.lines[0].newProduct.price, 0);
});
test('yangi gilam kirimi rasm ma’lumotini saqlash uchun qabul qiladi', () => {
  const imageData = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082', 'hex').toString('base64')}`;
  const input = { kind: 'production', receivedAt: new Date().toISOString(), requestId: randomUUID(), lines: [{
    newProduct: { name: 'Rasmli gilam', unit: 'dona', width: 2, length: 3, price: 0, imageData }, quantity: 1, cost: 100,
  }] };
  assert.equal(procurementSchemas.receipt.parse(input).lines[0].newProduct.imageData, imageData);
  assert.equal(procurementSchemas.receipt.safeParse({ ...input, lines: [{ ...input.lines[0], newProduct: { ...input.lines[0].newProduct, imageData: 'invalid' } }] }).success, false);
});
test('yetkazib beruvchi to‘lovi so‘m va dollar summalarini tekshiradi', () => {
  const base = { supplier: '507f1f77bcf86cd799439011', method: 'cash', paidAt: new Date().toISOString(), requestId: randomUUID() };
  assert.equal(procurementSchemas.payment.safeParse({ ...base, amount: 1000 }).success, true);
  assert.equal(procurementSchemas.payment.safeParse({ ...base, amount: 12.5, currency: 'USD' }).success, true);
  assert.equal(procurementSchemas.payment.safeParse({ ...base, amount: 12.5, currency: 'UZS' }).success, false);
  assert.equal(procurementSchemas.payment.safeParse({ ...base, amount: 12.501, currency: 'USD' }).success, false);
});
test('bitta to‘lov boshlang‘ich qarz va bir nechta xaridni yopadi', () => {
  const result = calculateSettlement(200, [document('a', 1000), document('b', 600)], [payment('p', 1500)]);
  assert.equal(result.balance, 300);
  assert.deepEqual(result.obligations.map(entry => entry.settled), [200, 1000, 300]);
  assert.deepEqual(result.credits[0].allocations, [{ opening: true, amount: 200 }, { document: 'a', amount: 1000 }, { document: 'b', amount: 300 }]);
});
test('avans va boshlang‘ich avans keyingi xaridni avtomatik qoplaydi', () => {
  const before = calculateSettlement(-200, [], [payment('p', 500)]);
  assert.equal(before.advance, 700);
  const after = calculateSettlement(-200, [document('a', 600)], [payment('p', 500)]);
  assert.equal(after.advance, 100);
  assert.equal(after.outstanding, 0);
  assert.equal(after.balance, -100);
});
test('kirim boshqa yetkazib beruvchiga o‘tganda qarzlar alohida qayta hisoblanadi', () => {
  const oldSupplier = calculateSettlement(0, [], [payment('p', 400)]);
  const newSupplier = calculateSettlement(0, [document('kirim', 600)], []);
  assert.equal(oldSupplier.advance, 400);
  assert.equal(oldSupplier.outstanding, 0);
  assert.equal(newSupplier.outstanding, 600);
  assert.equal(newSupplier.advance, 0);
});
test('tanlangan xarid oldin qoplanadi, ortiqcha summa eski qarz va avansga o‘tadi', () => {
  const result = calculateSettlement(0, [document('a', 1000), document('b', 500)], [payment('p', 1800, [{ document: 'b', amount: 500 }])]);
  assert.deepEqual(result.credits[0].allocations, [{ document: 'b', amount: 500 }, { document: 'a', amount: 1000 }]);
  assert.equal(result.advance, 300);
});
test('xarid yoki to‘lov bekor qilinganda hisob asl hujjatlardan tiklanadi', () => {
  const purchases = [document('a', 1000)];
  assert.equal(calculateSettlement(0, purchases, [payment('p', 2000)]).advance, 1000);
  assert.equal(calculateSettlement(0, [], [payment('p', 2000)]).advance, 2000);
  assert.equal(calculateSettlement(0, purchases, []).outstanding, 1000);
});
test('minglab taqsimlashlarda pul saqlanadi va qarz bilan avans birga qolmaydi', () => {
  let seed = 123;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let i = 0; i < 1000; i++) {
    const opening = random() % 2000 - 1000;
    const docs = Array.from({ length: random() % 8 }, (_, id) => document(`d${id}`, random() % 10000));
    const pays = Array.from({ length: random() % 8 }, (_, id) => payment(`p${id}`, random() % 10000));
    const result = calculateSettlement(opening, docs, pays);
    assert.equal(result.balance, opening + docs.reduce((s, d) => s + d.total, 0) - pays.reduce((s, p) => s + p.amount, 0));
    assert.equal(result.outstanding * result.advance, 0);
    for (const credit of result.credits) assert.equal(credit.amount, credit.remaining + credit.allocations.reduce((s, a) => s + a.amount, 0));
    for (const doc of result.obligations) assert.ok(doc.settled >= 0 && doc.settled <= doc.total);
  }
});
test('xarid va ishlab chiqarish validatsiyasi manbalarni aralashtirmaydi', () => {
  const base = { receivedAt: new Date().toISOString(), lines: [{ product: 'a'.repeat(24), quantity: 1, cost: 1000 }], requestId: randomUUID() };
  assert.equal(procurementSchemas.receipt.safeParse({ ...base, kind: 'purchase' }).success, false);
  assert.equal(procurementSchemas.receipt.safeParse({ ...base, kind: 'purchase', supplier: 'b'.repeat(24) }).success, true);
  assert.equal(procurementSchemas.receipt.safeParse({ ...base, kind: 'production' }).success, true);
  assert.equal(procurementSchemas.receipt.safeParse({ ...base, kind: 'production', supplier: 'b'.repeat(24) }).success, false);
  assert.equal(procurementSchemas.receipt.safeParse({ ...base, kind: 'production', receivedAt: '2026-02-30' }).success, false);
});

test('kirim qatori mavjud yoki yangi mahsulotdan aynan bittasini qabul qiladi', () => {
  const base = { kind: 'production', receivedAt: new Date().toISOString(), requestId: randomUUID() };
  const line = { quantity: 2, cost: 1000, newProduct: { name: 'Yangi gilam', unit: 'dona', price: 2000 } };
  assert.equal(procurementSchemas.receipt.safeParse({ ...base, lines: [line] }).success, true);
  for (const invalid of [{ ...line, product: 'a'.repeat(24) }, { quantity: 1, cost: 1000 }, { ...line, newProduct: { name: '', price: 2000 } }, { ...line, newProduct: { name: 'Gilam' } }]) {
    assert.equal(procurementSchemas.receipt.safeParse({ ...base, lines: [invalid] }).success, false);
  }
});

test('Xarid, ishlab chiqarish, yetkazib beruvchi, avans va kassa: to‘liq API', { skip: !process.env.TEST_MONGODB_URI, timeout: 300_000 }, async t => {
  process.env.JWT_SECRET ??= randomUUID() + randomUUID();
  const dbName = 'sag_test_procurement_' + randomUUID().replaceAll('-', '').slice(0, 16);
  const isolatedUri = process.env.TEST_MONGODB_URI.replace(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?/, `$1/${dbName}`);
  assert.notEqual(isolatedUri, process.env.TEST_MONGODB_URI);
  const { default: mongoose } = await import('mongoose');
  const { createApp } = await import('../src/app.js');
  const { connectDatabase } = await import('../src/utils/database.js');
  const { Employee } = await import('../src/models/management.js');
  const { Product, StockMovement, Expense, StockPayment } = await import('../src/models/commerce.js');
  const { MoneyEntry, ReceiptDocument, SupplierPayment, Supplier } = await import('../src/models/procurement.js');
  const { issueToken } = await import('../src/middlewares/auth.js');
  try {
    await connectDatabase(isolatedUri);
    enterShop((await createTestShop('Sinov', { primary: true }))._id);
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
  assert.equal(mongoose.connection.name, dbName);
  t.after(async () => { try { await mongoose.connection.dropDatabase(); } finally { await mongoose.disconnect(); } });
  const { server, io } = createApp();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => io.close());
  const origin = `http://127.0.0.1:${server.address().port}/api`;
  const actors = {};
  for (const role of ['admin', 'seller', 'warehouse']) {
    const actor = await Employee.create({ name: role, username: role, role, passwordHash: 'fixture', tokenVersion: 0 });
    actors[role] = issueToken(actor);
  }
  async function api(path, body, expected = body === undefined ? 200 : 201, method, role = 'admin') {
    const response = await fetch(origin + path, { method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${actors[role]}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await response.json();
    assert.ok((Array.isArray(expected) ? expected : [expected]).includes(response.status), `${path}: ${response.status} // ${JSON.stringify(data)}`);
    return data;
  }
  const now = new Date().toISOString();
  const p = '/procurement';
  const supplier = await api(`${p}/suppliers`, { name: 'Doimiy hamkor', openingBalance: 2000, preferred: true, requestId: randomUUID() });
  const other = await api(`${p}/suppliers`, { name: 'Boshqa hamkor', requestId: randomUUID() });
  const account = await api(`${p}/accounts`, { name: 'Asosiy bank', kind: 'bank', openingBalance: 100000, requestId: randomUUID() });
  const first = await api('/products', { name: 'Atlas', unit: 'dona', price: 1000 });
  const second = await api('/products', { name: 'Buxoro', unit: 'dona', price: 2000 });
  const own = await api('/products', { name: 'O‘z mahsulotimiz', unit: 'dona', price: 1000 });
  const receiptInput = lines => ({ kind: 'purchase', supplier: supplier._id, receivedAt: now, lines, requestId: randomUUID() });
  const receiptPayload = receiptInput([{ product: first._id, quantity: 10, cost: 500 }, { product: second._id, quantity: 5, cost: 1000 }]);
  const r1 = await api(`${p}/receipts`, receiptPayload);
  assert.equal(r1.total, 10000);
  assert.equal((await api(`${p}/receipts`, receiptPayload, 200))._id, r1._id);
  await api(`${p}/receipts`, { ...receiptPayload, reference: 'Changed' }, 409);
  assert.equal((await Product.findById(first._id)).stock, 10);
  assert.equal((await api(`${p}/suppliers/${supplier._id}`)).outstanding, 12000);
  const pay = (amount, extra = {}) => ({ supplier: supplier._id, sourceType: 'account', account: account._id, method: 'transfer', amount, paidAt: now, requestId: randomUUID(), ...extra });
  const paymentPayload = pay(7000);
  const pay1 = await api(`${p}/payments`, paymentPayload);
  assert.deepEqual(pay1.allocations.map(entry => entry.amount), [2000, 5000]);
  await api(`${p}/payments`, paymentPayload, 200);
  assert.equal((await api(`${p}/receipts/${r1._id}`)).settled, 5000);
  const r2 = await api(`${p}/receipts`, receiptInput([{ product: first._id, quantity: 2, cost: 500 }]));
  const pay2 = await api(`${p}/payments`, pay(10000));
  assert.equal((await api(`${p}/suppliers/${supplier._id}`)).advance, 4000);
  const r3 = await api(`${p}/receipts`, receiptInput([{ product: first._id, quantity: 4, cost: 500 }]));
  assert.equal(r3.settled, 2000);
  assert.equal((await api(`${p}/suppliers/${supplier._id}`)).advance, 2000);
  const production = await api(`${p}/receipts`, { kind: 'production', receivedAt: now, lines: [{ product: own._id, quantity: 3, cost: 200 }], requestId: randomUUID() });
  assert.equal(production.total, 600);
  assert.equal(production.supplier, undefined);
  assert.equal((await api(`${p}/suppliers/${supplier._id}`)).advance, 2000);
  assert.equal((await api(`${p}/accounts`)).find(a => a._id === account._id).balance, 83000);
  assert.equal(await Expense.countDocuments({}), 0, 'Xarid to‘lovlari foydadan takroran xarajatga olinmaydi.');
  const cancelPayload = { reason: 'Miqdor xato', requestId: randomUUID() };
  await api(`${p}/receipts/${r3._id}/cancel`, cancelPayload, 200);
  await api(`${p}/receipts/${r3._id}/cancel`, cancelPayload, 200);
  assert.equal((await api(`${p}/suppliers/${supplier._id}`)).advance, 4000);
  assert.equal((await Product.findById(first._id)).stock, 12);
  await api(`${p}/receipts/${r1._id}/cancel`, { reason: 'Keyingi harakat bor', requestId: randomUUID() }, 409);
  const reversePayload = { reason: 'Pul qaytgan', requestId: randomUUID() };
  await api(`${p}/payments/${pay2._id}/reverse`, reversePayload, 200);
  await api(`${p}/payments/${pay2._id}/reverse`, reversePayload, 200);
  assert.equal((await api(`${p}/suppliers/${supplier._id}`)).outstanding, 6000);
  assert.equal((await api(`${p}/accounts`)).find(a => a._id === account._id).balance, 93000);
  await api(`${p}/payments/${pay2._id}/reverse`, { reason: 'Qayta', requestId: randomUUID() }, 409);
  await Promise.all([api(`${p}/payments`, pay(500)), api(`${p}/payments`, pay(500))]);
  assert.equal((await api(`${p}/suppliers/${supplier._id}`)).outstanding, 5000);
  const concurrent = pay(100);
  const duplicates = await Promise.all([api(`${p}/payments`, concurrent, [200, 201]), api(`${p}/payments`, concurrent, [200, 201])]);
  assert.equal(duplicates[0]._id, duplicates[1]._id);
  const before = (await api(`${p}/accounts`)).find(a => a._id === account._id).balance;
  await api(`${p}/payments`, pay(1000000), 409);
  assert.equal((await api(`${p}/accounts`)).find(a => a._id === account._id).balance, before);
  const currentSupplier = await api(`${p}/suppliers/${supplier._id}`);
  await api(`${p}/payments`, pay(1, { expectedSupplierRevision: currentSupplier.revision - 1 }), 409);
  assert.equal((await api(`${p}/accounts`)).find(a => a._id === account._id).balance, before);
  await api(`${p}/payments`, pay(10, { supplier: other._id, allocations: [{ document: r1._id, amount: 10 }] }), 409);
  await api(`${p}/payments`, pay(10, { method: 'cash' }), 422);
  const stockBefore = (await Product.findById(first._id)).stock;
  const countBefore = await ReceiptDocument.countDocuments({});
  await api(`${p}/receipts`, receiptInput([{ product: first._id, quantity: 1, cost: 500 }, { product: 'f'.repeat(24), quantity: 1, cost: 100 }]), 404);
  assert.equal((await Product.findById(first._id)).stock, stockBefore);
  assert.equal(await ReceiptDocument.countDocuments({}), countBefore);
  await api(`${p}/receipts`, receiptInput([{ product: first._id, quantity: .5, cost: 500 }]), 422);
  const cashAccount = await api(`${p}/accounts`, { name: 'Asosiy naqd', kind: 'cash', openingBalance: 0, requestId: randomUUID() });
  const funding = { amount: 250, note: 'Mablag‘ kiritish', requestId: randomUUID() };
  await api(`${p}/accounts/${cashAccount._id}/fund`, funding);
  await api(`${p}/accounts/${cashAccount._id}/fund`, funding, 200);
  assert.equal((await api(`${p}/accounts`)).find(a => a._id === cashAccount._id).balance, 250);
  await api(`/products/${second._id}/receive`, { quantity: 1, cost: 1000 }, 410);
  const adminActor = await Employee.findOne({ username: 'admin' });
  const legacy = await StockMovement.create({ product: second._id, type: 'receipt', quantity: 1, unitCost: 1000, totalCost: 1000, paidAmount: 500, actor: adminActor._id, receivedAt: now });
  await Product.updateOne({ _id: second._id }, { $inc: { stock: 1 } });
  await StockPayment.create({ receipt: legacy._id, amount: 500, method: 'cash', actor: adminActor._id });
  const legacyStock = (await Product.findById(second._id)).stock;
  const legacyInput = { kind: 'purchase', supplier: supplier._id, requestId: randomUUID() };
  const imported = await api(`${p}/legacy/${legacy._id}/import`, legacyInput);
  await api(`${p}/legacy/${legacy._id}/import`, legacyInput, 200);
  assert.equal((await Product.findById(second._id)).stock, legacyStock);
  assert.equal((await api(`${p}/accounts`)).find(a => a._id === account._id).balance, before);
  await api(`/stock/payables/${legacy._id}/payments`, { amount: 1, method: 'cash' }, 410);
  assert.equal((await StockMovement.findById(legacy._id)).procurement.toString(), imported._id);
  assert.equal(await StockPayment.countDocuments({ receipt: legacy._id }), 1);
  const ledger = await api(`${p}/suppliers/${supplier._id}/statement`);
  assert.equal(ledger.items[0].balance, (await api(`${p}/suppliers/${supplier._id}`)).balance);
  assert.equal(await MoneyEntry.countDocuments({ account: cashAccount._id, type: 'funding' }), 1);
  const roll = await api('/products', { name: 'Rulon', unit: 'metr', price: 1500 });
  const rollInput = { kind: 'production', receivedAt: now, requestId: randomUUID(), lines: [
    { product: roll._id, quantity: 2.5, cost: 500, rollLabel: 'R-1' }, { product: roll._id, quantity: 1.25, cost: 1000, rollLabel: 'R-2' },
  ] };
  const rollReceipt = await api(`${p}/receipts`, rollInput);
  assert.equal((await Product.findById(roll._id).select('+cost')).cost, 667);
  await api(`${p}/receipts/${rollReceipt._id}/cancel`, { reason: 'Sinovdagi xato kirim', requestId: randomUUID() }, 200);
  const restored = await Product.findById(roll._id).select('+cost');
  assert.equal(restored.stock, 0);
  assert.equal(restored.cost, 0);
  assert.equal(restored.rolls.length, 0);
  const advancePayment = await api(`${p}/payments`, pay(500, { supplier: other._id }));
  assert.equal((await api(`${p}/suppliers/${other._id}`)).advance, 500);
  const advanceReceipt = await api(`${p}/receipts`, { ...receiptInput([{ product: own._id, quantity: 1, cost: 200 }]), supplier: other._id });
  assert.equal(advanceReceipt.settled, 200);
  assert.equal((await api(`${p}/suppliers/${other._id}`)).advance, 300);
  await api(`${p}/payments/${advancePayment._id}/reverse`, { reason: 'Avans qaytdi', requestId: randomUUID() }, 200);
  assert.equal((await api(`${p}/suppliers/${other._id}`)).outstanding, 200);
  const reportDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' }).format(new Date());
  const inline = { kind: 'production', receivedAt: now, requestId: randomUUID(), lines: [
    { newProduct: { name: 'Kirimda yaratilgan', unit: 'dona', price: 2500, employeePriceMode: 'percent', employeePriceValue: 20 }, quantity: 3, cost: 1000 },
    { product: own._id, quantity: 1, cost: 200 },
  ] };
  const inlineReceipt = await api(`${p}/receipts`, inline);
  const inlineProduct = await Product.findById(inlineReceipt.lines[0].product).select('+cost');
  assert.equal(inlineProduct.stock, 3);
  assert.equal(inlineProduct.cost, 1000);
  assert.equal(inlineProduct.employeePrice, 1200);
  assert.match(inlineProduct.barcode, /^\d{4}$/);
  await api(`${p}/receipts`, inline, 200);
  assert.equal(await Product.countDocuments({ name: 'Kirimda yaratilgan' }), 1);
  await api(`${p}/receipts`, { ...inline, requestId: randomUUID(), lines: [
    { newProduct: { name: 'Saqlanmasligi kerak', price: 2000 }, quantity: 1, cost: 1000 },
    { product: 'f'.repeat(24), quantity: 1, cost: 1000 },
  ] }, 404);
  assert.equal(await Product.countDocuments({ name: 'Saqlanmasligi kerak' }), 0);
  await api(`${p}/receipts`, { ...inline, requestId: randomUUID(), lines: [
    { newProduct: { name: 'Band kod', barcode: inlineProduct.barcode, price: 2000 }, quantity: 1, cost: 1000 },
  ] }, 409);
  assert.equal(await Product.countDocuments({ name: 'Band kod' }), 0);
  const report = await api(`/reports?from=${reportDay}&to=${reportDay}`);
  assert.equal(report.summary.netSupplierPayments, undefined);
  assert.equal(report.summary.supplierOutstanding, undefined);
  assert.equal(report.summary.expenses, 0);
  assert.equal(report.summary.profit, 0);
  await api(`${p}/suppliers/${supplier._id}`, { name: 'Yangilangan hamkor' }, 200, 'PATCH');
  const renamedReceipt = (await api(`${p}/receipts`)).items.find(item => item._id === r2._id);
  assert.equal(renamedReceipt.supplier.name, 'Yangilangan hamkor');
  assert.equal(renamedReceipt.supplierName, 'Doimiy hamkor');
  assert.equal((await api(`${p}/receipts/${r2._id}`)).supplier.name, 'Yangilangan hamkor');
  const renamedPayment = (await api(`${p}/payments`)).items.find(item => item._id === pay1._id);
  assert.equal(renamedPayment.supplier.name, 'Yangilangan hamkor');
  assert.equal(renamedPayment.supplierName, 'Doimiy hamkor');
  assert.ok((await api(`${p}/receipts?search=Yangilangan`)).items.some(item => item._id === r2._id));
  assert.ok((await api(`${p}/payments?search=Yangilangan`)).items.some(item => item._id === pay1._id));
  for (const role of ['seller', 'warehouse']) {
    for (const route of ['/suppliers', '/receipts', '/payments', '/accounts', '/legacy']) await api(p + route, undefined, 403, undefined, role);
    await api(`${p}/receipts`, { kind: 'production' }, 403, undefined, role);
  }
  await api(`${p}/suppliers/${supplier._id}`, { active: false }, 200, 'PATCH');
  await api(`${p}/payments`, pay(1), 404);
  await api(`${p}/receipts`, receiptInput([{ product: first._id, quantity: 1, cost: 1 }]), 404);
});

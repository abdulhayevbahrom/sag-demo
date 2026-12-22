import { once } from 'node:events';
import { createTestShop } from './helpers/shop.js';
import { enterShop } from '../src/utils/tenant.js';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';

const uri = process.env.TEST_MONGODB_URI;

test('Ombor, ikki sotuvchi, qarz, bonus va qaytarish', { skip: !uri, timeout: 600_000 }, async (t) => {
  process.env.JWT_SECRET ??= randomUUID() + randomUUID();
  const dbName = 'sag_test_commerce_' + randomUUID().replaceAll('-', '').slice(0, 16);
  const isolatedUri = uri.replace(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?/, `$1/${dbName}`);
  assert.notEqual(isolatedUri, uri, 'Sinov uchun izolyatsiyalangan MongoDB ishlatilishi kerak.');
  // Gilam kirimi dollarda: CBU kursi 1 so‘m deb soxtalashtiriladi, sotuv kursi 200 so‘m bo‘ladi (narx USD = so‘m / 200).
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, options) => String(url).startsWith('https://cbu.uz/')
    ? Promise.resolve(new Response(JSON.stringify([{ Rate: '1', Date: '18.12.2026' }])))
    : realFetch(url, options);
  t.after(() => { globalThis.fetch = realFetch; });
  const { default: mongoose } = await import('mongoose');
  const { createApp } = await import('../src/app.js');
  const { connectDatabase } = await import('../src/utils/database.js');
  const { Employee } = await import('../src/models/management.js');
  const { issueToken } = await import('../src/middlewares/auth.js');
  try {
    await connectDatabase(isolatedUri);
    enterShop((await createTestShop('Sinov', { primary: true }))._id);
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
  assert.equal(mongoose.connection.name, dbName);
  // Xodimlar kirish soati (07:00–17:00) testni kun vaqtiga bog‘lab qo‘ymasligi uchun kun bo‘yi ochiq qilinadi.
  const { Settings } = await import('../src/models/management.js');
  await Settings.updateOne({}, { $set: { employeeAccessStart: '00:00', employeeAccessEnd: '23:59' } }, { upsert: true });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  const { server, io } = createApp();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => io.close());
  const origin = `http://127.0.0.1:${server.address().port}/api`;

  async function actor(username, role) {
    const employee = await Employee.create({ name: username, username, role, passwordHash: 'fixture', tokenVersion: 0 });
    return { id: String(employee._id), token: issueToken(employee) };
  }

  async function api(user, path, body, expected = body === undefined ? 200 : 201, method) {
    const response = await fetch(origin + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    const statuses = Array.isArray(expected) ? expected : [expected];
    assert.ok(statuses.includes(response.status), `${path}: ${response.status} // ${JSON.stringify(data)}`);
    return data;
  }

  const [admin, first, second, warehouse] = await Promise.all([
    actor('admin', 'admin'), actor('first', 'seller'), actor('second', 'seller'), actor('warehouse', 'warehouse'),
  ]);

  const product = await api(admin, '/products', { name: 'Atlas', price: 1000, unit: 'dona', width: 2, length: 3, bonusEligible: true });
  assert.ok(!Object.hasOwn(product, 'sku') && !Object.hasOwn(product, 'collection'));
  const empty = await api(admin, '/products', { name: 'Samarqand', price: 1000, unit: 'dona' });
  const receive = (product, line) => api(admin, '/procurement/receipts', {
    kind: 'production', receivedAt: new Date().toISOString(), lines: [{ product, ...line }], requestId: randomUUID(),
  });
  const receipt = { kind: 'production', receivedAt: new Date().toISOString(), lines: [{ product: product._id, quantity: 10, cost: 2.5 }], requestId: randomUUID() };
  await api(admin, '/procurement/receipts', receipt);
  await api(admin, '/procurement/receipts', receipt, 200);
  await api(first, '/procurement/receipts', receipt, 403);
  assert.equal((await api(admin, '/products')).find((item) => item._id === product._id).cost, 500);
  for (const user of [first, warehouse]) {
    const products = await api(user, '/products');
    assert.equal(products.find((item) => item._id === product._id).stock, 10);
    assert.ok(products.every((item) => !Object.hasOwn(item, 'cost')));
  }
  assert.ok((await api(warehouse, '/stock/movements')).every((item) => !Object.hasOwn(item, 'unitCost')));

  const customer = await api(first, '/customers', { name: 'Mijoz', phone: '+998 90 123 45 67' });
  await api(admin, '/campaigns', {
    name: 'Atlas aksiyasi', products: [product._id], discountPercent: 10, kpiPerUnit: 40,
    startAt: new Date(Date.now() - 86_400_000).toISOString(), endAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  assert.ok((await api(first, '/campaigns')).every(({ products }) => products.every((item) => !Object.hasOwn(item, 'cost'))));

  const failedSale = await api(first, '/sales', {
    items: [{ product: product._id, quantity: 1 }, { product: empty._id, quantity: 1 }],
    payments: [{ method: 'cash', amount: 1900 }], requestId: randomUUID(),
  }, 409);
  assert.match(failedSale.message, /qoldig‘i/);
  assert.equal((await api(first, '/products')).find((item) => item._id === product._id).stock, 10);

  await api(first, '/sales', {
    items: [{ product: product._id, quantity: 1 }], expectedTotal: 901,
    payments: [{ method: 'cash', amount: 900 }],
  }, 409);
  assert.equal((await api(first, '/products')).find((item) => item._id === product._id).stock, 10);

  const payload = {
    items: [{ product: product._id, quantity: 2 }], customer: customer._id,
    payments: [{ method: 'cash', amount: 600 }, { method: 'card', amount: 400 }],
    discount: 50, dueDate: new Date(Date.now() + 86_400_000).toISOString(), requestId: randomUUID(),
  };
  const sale = await api(first, '/sales', payload);
  assert.equal(sale.total, 1750);
  assert.equal(sale.debt, 750);
  assert.equal(sale.bonusEarned, 0);
  assert.equal(sale.kpiTotal, 6000);
  assert.equal(sale.campaignAreaTotal, 12);
  assert.equal(sale.campaignAreaBonusTotal, 6000);
  assert.equal(sale.lines[0].campaignBonusRate, 500);
  assert.equal(sale.lines[0].price, 900);
  assert.ok(!Object.hasOwn(sale, 'costTotal') && !Object.hasOwn(sale.lines[0], 'costTotal'));
  const adminSale = await api(admin, `/sales/${sale._id}`);
  assert.equal(adminSale.lines[0].costTotal, 1000);
  assert.equal(adminSale.costTotal, 1000);
  const duplicate = await api(first, '/sales', payload, 200);
  assert.equal(duplicate._id, sale._id);
  await api(first, '/sales', { ...payload, discount: 51 }, 409);
  assert.equal((await api(first, '/products')).find((item) => item._id === product._id).stock, 8);
  await api(second, `/sales/${sale._id}`, undefined, 404);

  await api(first, `/customers/${customer._id}`, { name: 'Yangi mijoz ismi' }, 200, 'PATCH');
  const renamedDebt = (await api(first, '/debts')).find((item) => item._id === sale._id);
  assert.equal(renamedDebt.customer.name, 'Yangi mijoz ismi');
  assert.equal(renamedDebt.customerName, 'Mijoz');
  assert.equal((await api(first, `/sales/${sale._id}`)).customerName, 'Mijoz');
  await api(first, `/customers/${customer._id}`, { name: customer.name }, 200, 'PATCH');

  const collection = { amount: 500, method: 'transfer', requestId: randomUUID() };
  const entry = await api(second, `/debts/${sale._id}/payments`, collection);
  assert.equal(entry.seller, second.id);
  assert.equal(entry.shift, undefined);
  assert.equal((await api(second, `/debts/${sale._id}/payments`, collection, 200))._id, entry._id);
  assert.equal((await api(second, '/debts')).find((item) => item._id === sale._id).debt, 250);
  const debtHistory = await api(second, `/debts/${sale._id}/payments`);
  assert.deepEqual(debtHistory.map((payment) => payment.amount).sort((a, b) => a - b), [400, 500, 600]);

  const returnPayload = {
    items: [{ line: sale.lines[0]._id, quantity: 1 }], reason: 'Mijoz qaytardi',
    refundMethod: 'cash', requestId: randomUUID(),
  };
  const returned = await api(first, `/sales/${sale._id}/returns`, returnPayload);
  assert.equal(returned.amount, 875);
  assert.equal(returned.refund, 625);
  assert.equal(returned.kpiTotal, 3000);
  assert.equal(returned.campaignAreaTotal, 6);
  assert.equal(returned.campaignAreaBonusTotal, 3000);
  assert.equal(returned.bonusReversed, 0);
  assert.ok(!Object.hasOwn(returned, 'costTotal') && !Object.hasOwn(returned.lines[0], 'costTotal'));
  assert.equal((await api(first, `/sales/${sale._id}/returns`, returnPayload, 200))._id, returned._id);
  assert.equal((await api(admin, `/sales/${sale._id}/returns`))[0].costTotal, 500);
  assert.equal((await api(first, '/debts')).length, 0);
  assert.equal((await api(first, '/customers'))[0].bonusBalance, 0);
  assert.equal((await api(first, '/products')).find((item) => item._id === product._id).stock, 9);

  const exchangeBody = {
    items: [{ product: product._id, quantity: 1 }], exchangeFor: returned._id,
    payments: [{ method: 'card', amount: 900 }], requestId: randomUUID(),
  };
  const exchange = await api(first, '/sales', exchangeBody);
  assert.equal(exchange.exchangeFor, returned._id);
  assert.equal(exchange.customer, customer._id);
  assert.equal(exchange.paid, 900);
  await api(first, '/sales', { ...exchangeBody, requestId: randomUUID() }, 409);

  const expense = await api(first, '/expenses', { title: 'Qadoqlash', category: 'Material', amount: 25, method: 'cash', requestId: randomUUID() });
  assert.equal(expense.actorName, 'first');

  const rollProduct = await api(admin, '/products', { name: 'Yo‘lak gilami', price: 1000, unit: 'metr' });
  await receive(rollProduct._id, { quantity: 8.125, cost: 1.5, rollLabel: 'R-01' });
  const receivedProduct = (await api(admin, '/products')).find((item) => item._id === rollProduct._id);
  assert.equal(receivedProduct.rolls[0].cost, 300);
  await receive(rollProduct._id, { quantity: 2, cost: 4.5, rollLabel: 'R-02' });
  const receivedRolls = (await api(second, '/products')).find((item) => item._id === rollProduct._id);
  assert.equal(receivedRolls.rolls[0].stock, 8.125);
  assert.ok(receivedRolls.rolls.every((item) => !Object.hasOwn(item, 'cost')));
  const adminRolls = (await api(admin, '/products')).find((item) => item._id === rollProduct._id).rolls;
  assert.deepEqual(adminRolls.map((item) => item.cost), [300, 900]);
  const roll = receivedRolls.rolls[0]._id;
  const reservedBody = {
    customer: customer._id, lines: [{ product: rollProduct._id, quantity: 5.125, roll }],
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    deposit: { method: 'card', amount: 2000 }, requestId: randomUUID(),
  };
  const reservation = await api(second, '/reservations', reservedBody);
  assert.equal(reservation.deposit.amount, 2000);
  assert.equal((await api(second, '/reservations', reservedBody, 200))._id, reservation._id);
  assert.equal((await api(second, '/products')).find((item) => item._id === rollProduct._id).rolls[0].available, 3);
  const editedReservation = await api(second, `/reservations/${reservation._id}`, {
    customer: customer._id, lines: [{ product: rollProduct._id, quantity: 4.125, roll }],
    expiresAt: reservedBody.expiresAt, note: 'Mijoz bilan kelishildi',
  }, 200, 'PATCH');
  assert.equal(editedReservation.sellerName, 'second');
  assert.equal(editedReservation.lines[0].quantity, 4.125);
  assert.equal(editedReservation.deposit.amount, 2000);
  assert.equal((await api(second, '/products')).find((item) => item._id === rollProduct._id).rolls[0].available, 4);
  await api(first, `/reservations/${reservation._id}`, {
    customer: customer._id, lines: [{ product: rollProduct._id, quantity: 1, roll }],
    expiresAt: reservedBody.expiresAt, note: '',
  }, 404, 'PATCH');
  await api(first, `/reservations/${reservation._id}/cancel`, { reason: 'Ruxsatni tekshirish' }, 404);
  await api(second, `/reservations/${reservation._id}`, {
    customer: customer._id, lines: [{ product: rollProduct._id, quantity: 5.125, roll }],
    expiresAt: reservedBody.expiresAt, note: '',
  }, 200, 'PATCH');
  assert.equal((await api(second, '/products')).find((item) => item._id === rollProduct._id).rolls[0].available, 3);
  await api(second, '/sales', {
    items: [{ product: rollProduct._id, quantity: 3.001, roll }], payments: [{ method: 'cash', amount: 3001 }],
  }, 409);
  const reservedSale = await api(second, '/sales', {
    reservation: reservation._id, payments: [{ method: 'cash', amount: 3125 }],
  });
  assert.equal(reservedSale.lines[0].quantity, 5.125);
  assert.equal(reservedSale.paid, 5125);
  assert.equal((await api(admin, `/sales/${reservedSale._id}`)).costTotal, 1538);
  assert.equal(reservedSale.deposit, 2000);
  const saleEntries = await api(second, `/sales/${reservedSale._id}/payments`);
  assert.equal(saleEntries.length, 2);
  assert.ok(saleEntries.some((item) => item.type === 'reservation_deposit' && item.amount === 2000));
  assert.ok(saleEntries.some((item) => item.type === 'sale' && item.amount === 3125));
  assert.equal((await api(second, '/reservations'))[0].status, 'sold');

  const refundReservation = await api(second, '/reservations', {
    ...reservedBody, requestId: randomUUID(), deposit: { method: 'cash', amount: 200 },
    lines: [{ product: rollProduct._id, quantity: 0.5, roll }],
  });
  await api(second, `/reservations/${refundReservation._id}/cancel`, { reason: 'Mijoz bekor qildi' }, 200);
  const refundRequest = { requestId: randomUUID() };
  const depositRefund = await api(second, `/reservations/${refundReservation._id}/deposit-refund`, refundRequest);
  assert.equal(depositRefund.amount, -200);
  assert.equal(depositRefund.type, 'reservation_refund');
  assert.equal((await api(second, `/reservations/${refundReservation._id}/deposit-refund`, refundRequest, 200))._id, depositRefund._id);

  const count = await api(warehouse, '/stock/counts', { lines: [{ product: rollProduct._id, roll, quantity: 2.5 }], note: 'Yarim metr shikastlangan' });
  await api(warehouse, `/stock/counts/${count._id}/approve`, {}, 403);
  const approved = await api(admin, `/stock/counts/${count._id}/approve`, {}, 200);
  assert.equal(approved.lines[0].difference, -0.5);
  assert.equal((await api(second, '/products')).find((item) => item._id === rollProduct._id).rolls[0].available, 2.5);

  const limited = await api(admin, '/products', { name: 'So‘nggi gilam', price: 2000 });
  await receive(limited._id, { quantity: 1, cost: 5 });
  const concurrent = {
    items: [{ product: limited._id, quantity: 1 }], payments: [{ method: 'card', amount: 2000 }],
  };
  const decisions = await Promise.all([
    api(first, '/sales', { ...concurrent, requestId: randomUUID() }, [201, 409]),
    api(second, '/sales', { ...concurrent, requestId: randomUUID() }, [201, 409]),
  ]);
  assert.equal(decisions.filter((decision) => decision._id).length, 1);
  assert.equal((await api(second, '/products')).find((item) => item._id === limited._id).available, 0);

  const creditProduct = await api(admin, '/products', { name: 'Qarz sinovi', price: 1000 });
  await receive(creditProduct._id, { quantity: 5, cost: 2 });
  const organization = await api(first, '/organizations', { name: 'ISHONCH', phone: '+998901112233' });
  assert.ok((await api(first, '/organizations')).some((item) => item._id === organization._id));
  const organizationSale = await api(first, '/sales', {
    items: [{ product: creditProduct._id, quantity: 1 }], payments: [{ method: 'cash', amount: 250 }],
    debtParty: 'organization', organization: organization._id, customer: customer._id,
  });
  assert.equal(organizationSale.debt, 750);
  assert.equal(organizationSale.organizationName, 'ISHONCH');
  assert.equal(organizationSale.customerName, customer.name);
  assert.equal(organizationSale.dueDate, undefined);
  assert.ok((await api(first, '/debts')).some((item) => item._id === organizationSale._id && item.organizationName === 'ISHONCH'));
  await api(first, `/debts/${organizationSale._id}/payments`, { method: 'card', amount: 750 });
  assert.equal((await api(first, `/debts/${organizationSale._id}/payments`)).length, 2);
  const namelessCustomer = await api(first, '/customers', { name: 'Telefonsiz mijoz' });
  const phoneFreeSale = await api(first, '/sales', {
    items: [{ product: creditProduct._id, quantity: 1 }], customer: namelessCustomer._id,
    debtParty: 'customer', payments: [{ method: 'cash', amount: 100 }],
  });
  assert.equal(phoneFreeSale.debt, 900);
  assert.equal(phoneFreeSale.customerPhone, undefined);
  const anonymousSale = await api(first, '/sales', {
    items: [{ product: creditProduct._id, quantity: 1 }],
    payments: [{ method: 'cash', amount: 100 }],
  });
  assert.equal(anonymousSale.debt, 900);
  assert.equal(anonymousSale.customer, undefined);
  assert.ok((await api(first, '/debts')).some((item) => item._id === anonymousSale._id));
  const personalSale = await api(first, '/sales', {
    items: [{ product: creditProduct._id, quantity: 1 }], customer: customer._id,
    debtParty: 'customer', payments: [{ method: 'cash', amount: 100 }],
  });
  assert.equal(personalSale.debt, 900);
  assert.equal(personalSale.customerPhone, customer.phone);

  const repricedSale = await api(first, '/sales', {
    items: [{ product: creditProduct._id, quantity: 1, price: 1300 }],
    payments: [{ method: 'card', amount: 1300 }],
  });
  assert.equal(repricedSale.lines[0].price, 1300);
  assert.equal(repricedSale.lines[0].originalPrice, 1000);
  assert.equal(repricedSale.total, 1300);
  const employeePricedProduct = await api(admin, '/products', { name: 'Sotuv narxi sinovi', price: 1000, employeePriceValue: 800 });
  await receive(employeePricedProduct._id, { quantity: 1, cost: 2 });
  const defaultPriceSale = await api(first, '/sales', {
    items: [{ product: employeePricedProduct._id, quantity: 1 }], payments: [{ method: 'cash', amount: 800 }],
  });
  // Mahsulot narxi xodim narxiga tenglashtiriladi (syncEmployeePrice), shuning uchun standart sotuv narxi 800.
  assert.equal(defaultPriceSale.lines[0].price, 800);

  // An indefinite promotion participates in the same pricing path as a timed one.
  const promotionProduct = await api(admin, '/products', { name: 'Aksiya muddatlari', price: 1000, width: 1, length: 2 });
  await receive(promotionProduct._id, { quantity: 5, cost: 2 });
  const campaignBody = { name: 'Doimiy aksiya', products: [promotionProduct._id], discountPercent: 20, kpiPerUnit: 15, startAt: new Date(Date.now() - 60_000).toISOString() };
  const promotion = await api(admin, '/campaigns', campaignBody);
  assert.equal(promotion.endAt, null);
  assert.ok((await api(first, '/campaigns')).some(item => item._id === promotion._id));
  assert.ok((await api(first, '/products/page?promotion=active')).items.some(item => item._id === promotionProduct._id));
  const promotionSale = amount => api(first, '/sales', { items: [{ product: promotionProduct._id, quantity: 1 }], payments: [{ method: 'cash', amount }] });
  assert.equal((await promotionSale(800)).lines[0].price, 800);
  await api(admin, `/campaigns/${promotion._id}`, { active: false }, 200, 'PATCH');
  assert.ok(!(await api(first, '/campaigns')).some(item => item._id === promotion._id));
  assert.ok(!(await api(first, '/products/page?promotion=active')).items.some(item => item._id === promotionProduct._id));
  assert.equal((await promotionSale(1000)).lines[0].price, 1000);
  await api(admin, `/campaigns/${promotion._id}`, { active: true, endAt: new Date(Date.now() - 1000).toISOString() }, 200, 'PATCH');
  assert.ok(!(await api(first, '/products/page?promotion=active')).items.some(item => item._id === promotionProduct._id));
  assert.equal((await promotionSale(1000)).lines[0].price, 1000);
  await api(admin, `/campaigns/${promotion._id}`, { endAt: null }, 200, 'PATCH');
  assert.equal((await promotionSale(800)).lines[0].price, 800);
  await api(admin, `/campaigns/${promotion._id}`, { startAt: new Date(Date.now() + 60_000).toISOString() }, 200, 'PATCH');
  assert.equal((await promotionSale(1000)).lines[0].price, 1000);
  const totalPriceProduct = await api(admin, '/products', { name: 'Yakuniy summa sinovi', price: 1000, unit: 'dona', width: 2, length: 3 });
  await receive(totalPriceProduct._id, { quantity: 2, cost: 2 });
  const totalPriceSale = await api(first, '/sales', {
    items: [{ product: totalPriceProduct._id, quantity: 2, total: 1001 }],
    payments: [{ method: 'cash', amount: 1001 }], expectedTotal: 1001,
  });
  assert.equal(totalPriceSale.total, 1001);
  assert.equal(totalPriceSale.lines[0].subtotal, 1001);
  assert.equal(totalPriceSale.lines[0].price, 500.5);

  // Rulon kartochkasi: nom, kirim/sotuv/qaytarish jurnali va qoldiq bir-biriga mos bo‘lishi kerak.
  const ledgerProduct = await api(admin, '/products', { name: 'Rulon jurnali sinovi', price: 1000, unit: 'metr', width: 2 });
  await receive(ledgerProduct._id, { quantity: 20, cost: 2, rollLabel: 'A-1' });
  await receive(ledgerProduct._id, { quantity: 2, cost: 2 });
  await receive(ledgerProduct._id, { quantity: 10, cost: 2 });
  let ledger = await api(admin, `/products/${ledgerProduct._id}/rolls`);
  assert.deepEqual(ledger.rolls.map((item) => item.label).sort(), ['A-1', 'R-001', 'R-002']);
  const rollA = ledger.rolls.find((item) => item.label === 'A-1');
  const rollSmall = ledger.rolls.find((item) => item.label === 'R-001');
  assert.equal(rollSmall.state, 'remnant');
  assert.equal(rollA.state, 'active');
  assert.ok(ledger.rolls.every((item) => item.mismatch === false && item.cost === 400));
  assert.ok((await api(second, `/products/${ledgerProduct._id}/rolls`)).rolls.every((item) => !Object.hasOwn(item, 'cost')));
  const rollSale = await api(first, '/sales', {
    items: [{ product: ledgerProduct._id, roll: rollA._id, quantity: 7.5 }], payments: [{ method: 'cash', amount: 7500 }],
  });
  assert.equal(rollSale.lines[0].rollLabel, 'A-1');
  await api(first, `/sales/${rollSale._id}/returns`, { items: [{ line: rollSale.lines[0]._id, quantity: 2 }], reason: 'Rulon sinovi', refundMethod: 'cash', requestId: randomUUID() });
  ledger = await api(admin, `/products/${ledgerProduct._id}/rolls`);
  const afterA = ledger.rolls.find((item) => item.label === 'A-1');
  assert.deepEqual([afterA.received, afterA.sold, afterA.returned, afterA.stock, afterA.mismatch], [20, 7.5, 2, 14.5, false]);
  const history = await api(admin, `/products/${ledgerProduct._id}/rolls/${rollA._id}/movements`);
  assert.deepEqual(history.map((item) => item.type).sort(), ['receipt', 'return', 'sale']);
  assert.ok((await api(admin, '/stock/movements')).filter((item) => String(item.roll) === rollA._id).every((item) => item.rollLabel === 'A-1'));
});

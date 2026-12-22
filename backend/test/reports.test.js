import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { makeReport } from '../src/services/reports.js';
import { exportReport } from '../src/controllers/management.js';
import { CashEntry, Expense, Product, Return, Sale } from '../src/models/commerce.js';
import { MoneyAccount, ReceiptDocument, Supplier, SupplierPayment } from '../src/models/procurement.js';
import { Employee, Payroll } from '../src/models/management.js';

const seller = 'a'.repeat(24);
const other = 'b'.repeat(24);
const period = { from: '2026-11-26', to: '2026-11-28' };
const days = [
  { _id: '2026-11-26', grossSales: 200000, sales: 200000, salesCount: 2, returns: 0, returnCount: 0, cost: 100000 },
  // A return for a sale from a previous period must reduce this day's sales and cost.
  { _id: '2026-11-28', grossSales: 0, sales: -50000, salesCount: 0, returns: 50000, returnCount: 1, cost: -25000 },
];

function fixture(t, { empty = false } = {}) {
  const calls = { ledger: [], debt: [], expense: [], cash: [], payrollMonths: [], stock: 0, slow: 0, recent: 0, procurement: 0 };
  t.mock.method(Sale, 'aggregate', async pipeline => {
    if (pipeline[1]?.$group?.periodSales) return [{ sales: 1000000, cost: 500000, periodSales: 200000, periodCost: 100000 }];
    if (pipeline[1]?.$group?._id === '$seller') return [];
    if (!pipeline.some(stage => stage.$unionWith)) { calls.debt.push(pipeline); return empty ? [] : [{ amount: 32000, customerDebt: 20000, organizationDebt: 12000 }]; }
    calls.ledger.push(pipeline);
    const admin = Boolean(pipeline[1].$project.cost);
    const selectedDays = days.map(({ cost, ...row }) => ({ ...row, ...(admin ? { cost } : {}) }));
    return empty ? [] : [{ days: selectedDays, sellers: [{ seller, name: 'Sotuvchi', sales: 2, grossSales: 200000, returns: 50000, netSales: 150000, kpi: 6000 }],
      products: [{ unit: 'm2', byRevenue: [{ product: other, name: 'Gilam', unit: 'm2', quantity: 1.5, total: 150000 }], byQuantity: [{ product: other, name: 'Gilam', unit: 'm2', quantity: 1.5, total: 150000 }] }] }];
  });
  t.mock.method(Return, 'aggregate', pipeline => {
    if (pipeline[1]?.$group?.periodReturns) return [{ returns: 100000, cost: 50000, periodReturns: 50000, periodCost: 25000 }];
    if (pipeline[1]?.$group?._id === '$seller') return [];
    assert.fail('Returns must be included in the sales aggregation');
  });
  t.mock.method(Expense, 'aggregate', async pipeline => {
    if (pipeline[1]?.$group?.periodExpenses) return [{ expenses: 30000, periodExpenses: 5000 }];
    calls.expense.push(pipeline);
    return empty ? [] : [{ days: [{ _id: '2026-11-27', expenses: 5000 }], categories: [{ _id: 'Ijara', amount: 5000, count: 1 }] }];
  });
  t.mock.method(CashEntry, 'aggregate', async pipeline => {
    calls.cash.push(pipeline);
    return empty ? [] : [
      { _id: { date: '2026-11-26', method: 'cash' }, amount: 180000, received: 180000, refunded: 0 },
      { _id: { date: '2026-11-28', method: 'cash' }, amount: -50000, received: 0, refunded: 50000 },
      { _id: { date: '2026-11-28', method: 'card' }, amount: 10000, received: 10000, refunded: 0 },
    ];
  });
  // Admin to‘liq hisobotida qoldiq ro‘yxati uchun Product.find chaqiriladi; bu testlar uni tekshirmaydi.
  t.mock.method(Product, 'find', () => ({ select: () => ({ populate: () => ({ lean: async () => [] }) }) }));
  t.mock.method(Product, 'aggregate', async pipeline => {
    if (pipeline.some(stage => stage.$lookup)) { calls.slow++; return []; }
    calls.stock++;
    const withCost = 'stockCost' in pipeline.at(-1).$facet.counts[0].$group;
    return [{ counts: [{ stockCount: 40, lowStockCount: 31, outOfStockCount: 4, reservedProductCount: 2,
      ...(withCost ? { stockCost: 12500000.125 } : {}) }], lowStock: [] }];
  });
  t.mock.method(Sale, 'find', () => {
    calls.recent++;
    return { sort() { return this; }, limit() { return this; }, select() { return this; }, async lean() { return []; } };
  });
  t.mock.method(Employee, 'find', () => ({ select() { return this; }, async lean() { return [{ _id: seller, baseSalary: 50000, createdAt: new Date('2026-01-01'), salaryHistory: [] }]; } }));
  t.mock.method(Payroll, 'find', filter => { calls.payrollMonths.push(filter.month); return { async lean() { return [{ employee: seller, month: filter.month, baseSalary: 50000, paid: 20000, adjustments: [] }]; } }; });
  t.mock.method(Payroll, 'aggregate', async pipeline => pipeline.at(-1)?.$facet?.days
    ? [{ days: [{ _id: '2026-11-27', amount: 3000 }], items: [] }] : [{ paid: 100000, periodPaid: 10000 }]);
  for (const Model of [Supplier, MoneyAccount, SupplierPayment, ReceiptDocument]) {
    t.mock.method(Model, 'aggregate', async () => { calls.procurement++; return []; });
  }
  return calls;
}

test('reports reconcile sales, later returns, refunds, expenses and daily totals in Tashkent time', async t => {
  const calls = fixture(t);
  const report = await makeReport({ role: 'admin' }, period);
  assert.equal(calls.stock + calls.slow + calls.procurement, 0);
  // Admin to‘liq hisobotida 'lowStock' bo‘limi bo‘ladi (ombor ro‘yxati bu testda bo‘sh); hisob-kitob raqamlari quyida tekshiriladi.
  assert.equal(report.summary.grossSales, 200000);
  assert.equal(report.summary.netSales, 150000);
  assert.equal(report.summary.returns, 50000);
  assert.equal(report.summary.cost, 75000);
  assert.equal(report.summary.grossProfit, 75000);
  assert.equal(report.summary.profit, 70000);
  assert.equal(report.summary.salesCount, 2);
  assert.equal(report.summary.returnCount, 1);
  assert.equal(report.summary.debtCreated, 0);
  assert.equal(report.summary.averageCheck, 100000);
  assert.equal(report.summary.marginPercent, 46.7);
  assert.equal(report.summary.paidSalaryPeriod, 3000);
  assert.equal(report.summary.received, 190000);
  assert.equal(report.summary.refunded, 50000);
  assert.equal(report.summary.collections, 140000);
  assert.equal(report.summary.outstanding, 32000);
  assert.equal(report.summary.customerDebt, 20000);
  assert.equal(report.summary.organizationDebt, 12000);
  assert.deepEqual(report.series.map(row => row.date), ['2026-11-26', '2026-11-27', '2026-11-28']);
  assert.equal(report.series[1].sales, 0);
  assert.equal(report.series[1].profit, -5000);
  assert.equal(report.series[1].paidSalary, 3000);
  assert.equal(report.series.reduce((sum, row) => sum + row.paidSalary, 0), report.summary.paidSalaryPeriod);
  assert.equal(report.series[2].profit, -25000);
  assert.equal(report.byPayment.find(row => row.method === 'cash').amount, 130000);
  for (const field of ['received', 'refunded']) {
    assert.equal(report.byPayment.reduce((sum, row) => sum + row[field], 0), report.summary[field]);
  }
  assert.equal(report.series.reduce((sum, row) => sum + row.profit, 0), report.summary.profit);
  assert.equal(calls.ledger.length, 1);
  const filter = calls.ledger[0][0].$match;
  assert.equal(filter.createdAt.$gte.toISOString(), '2026-11-25T19:00:00.000Z');
  assert.equal(filter.createdAt.$lt.toISOString(), '2026-11-28T19:00:00.000Z');
  assert.deepEqual(calls.expense[0][0].$match.deletedAt, { $exists: false });
  assert.ok(calls.ledger[0][1].$project.debtCreated);
  assert.ok(calls.ledger[0].at(-1).$facet.days[0].$group.debtCreated);
  assert.ok(calls.expense[0].at(-1).$facet.items);
  const products = calls.ledger[0].at(-1).$facet.products;
  const ranking = products.find(stage => stage.$group?.byQuantity).$group;
  assert.equal(ranking.byRevenue.$topN.n, 10);
  assert.equal(ranking.byQuantity.$topN.n, 10);
  assert.deepEqual(ranking.byQuantity.$topN.sortBy, { quantity: -1, total: -1, product: 1 });
  assert.equal(ranking._id, '$unit');
  assert.deepEqual(report.bestSellingProducts.dona, []);
  assert.equal(report.bestSellingProducts.m2[0].quantity, 1.5);
  assert.equal(report.topProducts[0].total, 150000);
});

test('admin employee filter applies to sales, returns, expenses, cash and current debt without mixing store procurement', async t => {
  const calls = fixture(t);
  const report = await makeReport({ role: 'admin' }, { ...period, seller: other });
  const ledger = calls.ledger[0];
  for (const filter of [ledger[0].$match, ledger.find(stage => stage.$unionWith).$unionWith.pipeline[0].$match,
    calls.expense[0][0].$match, calls.cash[0][0].$match, calls.debt[0][0].$match]) {
    assert.ok(filter.seller instanceof mongoose.Types.ObjectId);
    assert.equal(String(filter.seller), other);
  }
  assert.equal(report.scope.seller, other);
  assert.equal(calls.procurement, 0);
  assert.equal(calls.slow, 0);
  assert.equal(report.summary.supplierOutstanding, undefined);
  assert.equal(calls.debt[0][0].$match.createdAt, undefined);
});

test('seller reports ignore forged employee filters and omit all cost and profit fields', async t => {
  const calls = fixture(t);
  const report = await makeReport({ role: 'seller', _id: seller }, { ...period, seller: other });
  assert.equal(String(calls.ledger[0][0].$match.seller), seller);
  assert.equal(String(calls.cash[0][0].$match.seller), seller);
  assert.equal(report.scope.seller, seller);
  for (const field of ['cost', 'stockCost', 'profit', 'grossProfit', 'marginPercent', 'supplierOutstanding']) assert.equal(field in report.summary, false);
  assert.ok(report.series.every(row => !('cost' in row) && !('profit' in row)));
  assert.equal(report.expenseCategories, undefined);
  assert.equal(calls.procurement, 0);
  assert.equal(calls.slow, 0);
  assert.equal(calls.ledger[0][1].$project.cost, undefined);
  assert.equal(calls.ledger[0].find(stage => stage.$unionWith).$unionWith.pipeline[1].$project.cost, undefined);
});

test('CSV export report profile performs only four database queries and skips product, employee and inventory details', async t => {
  const calls = fixture(t);
  await makeReport({ role: 'admin' }, period, { view: 'export' });
  assert.equal(calls.ledger.length + calls.debt.length + calls.expense.length + calls.cash.length, 4);
  assert.deepEqual(Object.keys(calls.ledger[0].at(-1).$facet), ['days']);
  assert.equal(calls.ledger[0][1].$project.lines, undefined);
  assert.equal(calls.stock + calls.slow + calls.recent + calls.procurement, 0);
});

test('Telegram report matches dashboard sales, payments and period debt without loading dashboard extras', async t => {
  const calls = fixture(t);
  const report = await makeReport({ role: 'admin' }, period, { view: 'telegram' });
  assert.equal(calls.debt[0][0].$match.createdAt.$gte.toISOString(), '2026-11-25T19:00:00.000Z');
  assert.equal(report.summary.grossProfit, 75000);
  assert.equal(report.summary.received, 190000);
  assert.equal(report.summary.outstanding, 32000);
  assert.equal(report.summary.customerDebt, 20000);
  assert.equal(report.summary.organizationDebt, 12000);
  assert.equal(calls.stock + calls.slow + calls.recent + calls.procurement, 0);
});

test('dashboard profile retains recent sales while skipping report-only product ranking and procurement', async t => {
  const calls = fixture(t);
  const report = await makeReport({ role: 'admin' }, period, { view: 'dashboard' });
  assert.equal(calls.recent, 1);
  assert.equal(calls.stock, 1);
  assert.equal(calls.slow + calls.procurement, 0);
  assert.equal(calls.ledger[0].at(-1).$facet.products, undefined);
  assert.equal(report.summary.grossProfit, 75000);
  assert.equal(report.summary.paidSalary, 20000);
  assert.equal(report.summary.salaryRemaining, 30000);
  assert.equal(report.summary.salaryMonth, '2026-11');
  assert.deepEqual(calls.payrollMonths, ['2026-11']);
  assert.equal(report.summary.balance, 320000);
  assert.equal(report.summary.balanceChange, 60000);
  assert.equal(report.summary.customerDebt, 20000);
  assert.equal(report.summary.organizationDebt, 12000);
  assert.deepEqual(calls.debt[0][0].$match.createdAt, { $gte: new Date('2026-11-25T19:00:00.000Z'), $lt: new Date('2026-11-28T19:00:00.000Z') });
  const stockPipeline = Product.aggregate.mock.calls[0].arguments[0];
  const lowCondition = stockPipeline.at(-1).$facet.lowStock[0].$match.$expr;
  assert.deepEqual(lowCondition.$and[0], { $gt: ['$available', 0] });
  assert.deepEqual(stockPipeline.at(-1).$facet.counts[0].$group.lowStockCount.$sum.$cond[0], lowCondition);
});

test('empty periods include zero days and never produce NaN averages or margins', async t => {
  fixture(t, { empty: true });
  const report = await makeReport({ role: 'admin' }, period, { view: 'export' });
  assert.equal(report.series.length, 3);
  assert.equal(report.summary.averageCheck, 0);
  assert.equal(report.summary.marginPercent, null);
  assert.equal(report.summary.profit, 0);
  assert.equal(report.summary.collections, 0);
  assert.deepEqual(report.byPayment, []);
});

test('invalid dates, overlong ranges and invalid admin employee filters fail before database access', async () => {
  for (const query of [{ ...period, seller: 'bad' }, { from: '2026-02-30', to: '2026-03-01' }, { from: '2024-01-01', to: '2025-01-01' }, { ...period, seller: { $ne: null } }]) {
    await assert.rejects(makeReport({ role: 'admin' }, query), error => error.status === 422);
  }
});

test('CSV includes gross and net cash, daily rows and a matching totals row, while hiding admin columns from sellers', async t => {
  fixture(t);
  for (const role of ['admin', 'seller']) {
    const res = { type(value) { this.contentType = value; return this; }, attachment(value) { this.filename = value; return this; }, send(value) { this.body = value; } };
    await exportReport({ user: { role, _id: seller }, query: { ...period, seller: other } }, res);
    assert.equal(res.contentType, 'text/csv');
    assert.equal(res.filename, 'Gilam-2026-11-26-2026-11-28.csv');
    assert.ok(res.body.startsWith('\uFEFF'));
    const rows = res.body.slice(1).split('\r\n').map(line => line.split(',').map(cell => cell.slice(1, -1)));
    assert.equal(rows.length, 5);
    assert.equal(rows.at(-1)[0], 'Jami');
    assert.equal(rows.at(-1)[5], '190000');
    assert.equal(rows.at(-1)[6], '50000');
    assert.equal(rows.at(-1)[7], '140000');
    assert.equal(rows[0].includes('Tan narxi'), role === 'admin');
    assert.equal(rows[0].includes('Operatsion foyda'), role === 'admin');
    if (role === 'admin') assert.equal(rows.at(-1).at(-1), '70000');
  }
});

test('product charts retain quantity winners outside revenue ranking and keep units separate', async t => {
  fixture(t);
  const baseAggregate = Sale.aggregate;
  const revenueRows = (unit, start) => Array.from({ length: 10 }, (_, index) => ({
    product: `${unit}-${index}`, name: `${unit} ${index}`, unit, quantity: 1, total: start - index * 2,
  }));
  const volumeWinner = { product: 'volume-winner', name: 'Ko‘p sotilgan', unit: 'dona', quantity: 1000, total: 100 };
  const areaWinner = { product: 'area-winner', name: 'Maydon bo‘yicha', unit: 'm2', quantity: 25.75, total: 200 };
  t.mock.method(Sale, 'aggregate', async pipeline => {
    if (!pipeline.some(stage => stage.$unionWith)) return baseAggregate(pipeline);
    return [{ days: [], sellers: [], products: [
      { unit: 'dona', byRevenue: revenueRows('dona', 1000), byQuantity: [volumeWinner] },
      { unit: 'm2', byRevenue: revenueRows('m2', 999), byQuantity: [areaWinner] },
    ] }];
  });
  const report = await makeReport({ role: 'admin' }, period);
  assert.equal(report.topProducts.length, 10);
  assert.deepEqual(report.topProducts.map(row => row.total), Array.from({ length: 10 }, (_, index) => 1000 - index));
  assert.deepEqual(report.bestSellingProducts.dona, [volumeWinner]);
  assert.deepEqual(report.bestSellingProducts.m2, [areaWinner]);
  assert.deepEqual(report.bestSellingProducts.metr, []);
  assert.ok(!report.topProducts.some(row => row.product === volumeWinner.product));
});

test('category ranking groups net product sales and keeps product quantities by unit', async t => {
  fixture(t);
  const original = Sale.aggregate;
  t.mock.method(Sale, 'aggregate', async pipeline => {
    const rows = await original(pipeline);
    if (!pipeline.some(stage => stage.$unionWith)) return rows;
    rows[0].categoryProducts = [
      { category: 'category-a', categoryName: 'Atlas', product: 'product-a', name: 'Gilam A', unit: 'dona', width: 2, length: 3, color: 'Qizil', quantity: 3, area: 18, total: 120000 },
      { category: 'category-b', categoryName: 'Buxoro', product: 'product-b', name: 'Gilam B', unit: 'metr', width: 2, length: 0, color: 'Ko‘k', quantity: 2.5, area: 5, total: 90000 },
      { category: 'category-a', categoryName: 'Atlas', product: 'product-c', name: 'Gilam C', unit: 'dona', width: 1, length: 3, color: 'Oq', quantity: 1, area: 3, total: 30000 },
    ];
    return rows;
  });
  const report = await makeReport({ role: 'admin' }, period);
  assert.deepEqual(report.categorySales.map(row => [row.name, row.total]), [['Atlas', 150000], ['Buxoro', 90000]]);
  assert.deepEqual(report.categorySales.map(row => row.area), [21, 5]);
  assert.deepEqual(report.categorySales[0].products.map(row => row.name), ['Gilam A', 'Gilam C']);
  assert.deepEqual([report.categorySales[0].products[0].width, report.categorySales[0].products[0].length, report.categorySales[0].products[0].color], [2, 3, 'Qizil']);
  assert.equal(report.categorySales[1].products[0].quantity, 2.5);
  const pipeline = Sale.aggregate.mock.calls.find(call => call.arguments[0].some(stage => stage.$unionWith)).arguments[0];
  const categoryFacet = pipeline.at(-1).$facet.categoryProducts;
  assert.ok(categoryFacet.some(stage => stage.$lookup?.from === Product.collection.name));
  assert.ok(categoryFacet.some(stage => stage.$lookup?.from === Sale.collection.name));
  assert.ok(categoryFacet.some(stage => stage.$lookup?.from === 'pricecatalogitems'));
  assert.deepEqual(categoryFacet.find(stage => stage.$group).$group.total.$sum.$multiply.at(-1), '$direction');
  assert.deepEqual(categoryFacet.find(stage => stage.$group).$group.area.$sum.$multiply.at(-1), '$direction');
});


test('dashboard inventory counts include all matching products beyond the fifteen displayed rows', async t => {
  fixture(t);
  const lowStock = Array.from({ length: 15 }, (_, index) => ({ _id: String(index), name: `Gilam ${index}`, available: 0, unit: 'dona' }));
  let pipeline;
  t.mock.method(Product, 'aggregate', async input => {
    pipeline = input;
    return [{ counts: [{ stockCount: 40, lowStockCount: 31, outOfStockCount: 4, reservedProductCount: 2 }], lowStock }];
  });
  const report = await makeReport({ role: 'admin' }, period, { view: 'dashboard' });
  assert.equal(report.summary.stockCount, 40);
  assert.equal(report.summary.lowStockCount, 31);
  assert.equal(report.summary.outOfStockCount, 4);
  assert.equal(report.summary.reservedProductCount, 2);
  assert.equal(report.lowStock.length, 15);
  assert.deepEqual(pipeline[0].$match, { active: { $ne: false } });
  assert.deepEqual(pipeline.at(-1).$facet.lowStock.find(stage => stage.$limit), { $limit: 15 });
  assert.ok(pipeline.at(-1).$facet.counts.every(stage => !stage.$limit));
});

test('warehouse dashboard returns inventory only and handles an empty catalog', async t => {
  const calls = fixture(t);
  t.mock.method(Product, 'aggregate', async () => []);
  const report = await makeReport({ role: 'warehouse', _id: seller }, period, { view: 'dashboard' });
  assert.deepEqual(report.summary, { stockCount: 0, lowStockCount: 0, outOfStockCount: 0, reservedProductCount: 0 });
  assert.deepEqual(report.lowStock, []);
  assert.equal(calls.ledger.length + calls.debt.length + calls.expense.length + calls.cash.length, 0);
  assert.equal(calls.procurement + calls.recent, 0);
  assert.ok(!('profit' in report.summary));
});

test('admin dashboard includes current inventory cost and defaults to zero for an empty catalog', async t => {
  fixture(t);
  const report = await makeReport({ role: 'admin' }, period, { view: 'dashboard' });
  assert.equal(report.summary.stockCost, 12500000.13);
  t.mock.method(Product, 'aggregate', async () => []);
  const empty = await makeReport({ role: 'admin' }, period, { view: 'dashboard' });
  assert.equal(empty.summary.stockCost, 0);
});

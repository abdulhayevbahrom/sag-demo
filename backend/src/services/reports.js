import mongoose from 'mongoose';
import { CashEntry, Expense, Product, Return, Sale } from '../models/commerce.js';
import { Employee, Payroll } from '../models/management.js';
import { PriceCatalogItem } from '../models/price-catalog.js';
import { dateRange, monthRange, shiftDay } from '../utils/dates.js';
import { HttpError } from '../utils/http.js';
import { currentShop } from '../utils/tenant.js';

const zone = 'Asia/Tashkent';
const dateKey = { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: zone } };
const plus = (rows, field) => rows.reduce((sum, row) => sum + (row[field] || 0), 0);
const negative = field => ({ $multiply: [{ $ifNull: [field, 0] }, -1] });

async function stock(includeCost = false) {
  const isLow = { $and: [
    { $gt: ['$available', 0] },
    { $lte: ['$available', { $ifNull: ['$lowStock', 0] }] },
  ] };
  const [result] = await Product.aggregate([
    { $match: { active: { $ne: false } } },
    { $set: { available: { $round: [{ $subtract: ['$stock', { $ifNull: ['$reserved', 0] }] }, 3] } } },
    { $facet: {
      counts: [{ $group: { _id: null, stockCount: { $sum: 1 },
        lowStockCount: { $sum: { $cond: [isLow, 1, 0] } },
        outOfStockCount: { $sum: { $cond: [{ $lte: ['$available', 0] }, 1, 0] } },
        reservedProductCount: { $sum: { $cond: [{ $gt: [{ $ifNull: ['$reserved', 0] }, 0] }, 1, 0] } },
        ...(includeCost ? { stockCost: { $sum: { $cond: [
          { $and: [{ $eq: ['$unit', 'metr'] }, { $gt: [{ $size: { $ifNull: ['$rolls', []] } }, 0] }] },
          { $sum: { $map: { input: '$rolls', as: 'roll', in: { $multiply: [
            { $max: [{ $ifNull: ['$$roll.stock', 0] }, 0] }, { $ifNull: ['$$roll.cost', { $ifNull: ['$cost', 0] }] }
          ] } } } },
          { $multiply: [{ $max: [{ $ifNull: ['$stock', 0] }, 0] }, { $ifNull: ['$cost', 0] }] }
        ] } } } : {})
      } }],
      lowStock: [
        { $match: { $expr: isLow } }, { $sort: { available: 1, name: 1, _id: 1 } }, { $limit: 15 },
        { $project: { name: 1, available: 1, unit: 1 } }
      ]
    } }
  ]);
  const { _id, ...counts } = result?.counts?.[0] || { stockCount: 0, lowStockCount: 0, outOfStockCount: 0, reservedProductCount: 0 };
  if (includeCost) counts.stockCost = Math.round((counts.stockCost || 0) * 100) / 100;
  return [counts.stockCount, result?.lowStock || [], counts];
}

// Merge sales and returns before grouping so top products are ranked on net sales in MongoDB.
function salesLedger(filter, admin, view) {
  const detailed = view === 'full';
  const projection = isSale => ({
    createdAt: 1, seller: 1, sellerName: 1,
    grossSales: isSale ? { $ifNull: ['$total', 0] } : { $literal: 0 },
    returns: isSale ? { $literal: 0 } : { $ifNull: ['$amount', 0] },
    sales: isSale ? { $ifNull: ['$total', 0] } : negative('$amount'),
    debtCreated: isSale ? { $max: [0, { $subtract: [
      { $ifNull: ['$total', 0] },
      { $add: [{ $ifNull: ['$deposit', 0] }, { $sum: { $map: { input: { $ifNull: ['$payments', []] }, as: 'payment', in: '$$payment.amount' } } }] },
    ] }] } : { $literal: 0 },
    salesCount: { $literal: isSale ? 1 : 0 }, returnCount: { $literal: isSale ? 0 : 1 },
    ...(admin ? { cost: isSale ? { $ifNull: ['$costTotal', 0] } : negative('$costTotal') } : {}),
    ...(view !== 'export' ? { kpi: isSale ? { $ifNull: ['$kpiTotal', 0] } : negative('$kpiTotal') } : {}),
    ...(detailed ? { lines: 1, sourceSale: isSale ? { $literal: null } : '$sale', direction: { $literal: isSale ? 1 : -1 } } : {})
  });
  const facets = {
    days: [{ $group: {
      _id: dateKey, grossSales: { $sum: '$grossSales' }, sales: { $sum: '$sales' },
      returns: { $sum: '$returns' }, debtCreated: { $sum: '$debtCreated' }, salesCount: { $sum: '$salesCount' }, returnCount: { $sum: '$returnCount' },
      ...(admin ? { cost: { $sum: '$cost' } } : {})
    } }]
  };
  if (view !== 'export') facets.sellers = [
    { $group: { _id: '$seller', name: { $max: '$sellerName' }, sales: { $sum: '$salesCount' },
      grossSales: { $sum: '$grossSales' }, returns: { $sum: '$returns' }, netSales: { $sum: '$sales' }, kpi: { $sum: '$kpi' } } },
    { $sort: { netSales: -1, _id: 1 } },
    { $project: { _id: 0, seller: { $toString: '$_id' }, name: 1, sales: 1, grossSales: 1, returns: 1, netSales: 1, kpi: 1 } }
  ];
  if (detailed) facets.products = [
    { $unwind: '$lines' },
    { $group: { _id: '$lines.product', name: { $max: '$lines.name' }, unit: { $max: '$lines.unit' },
      quantity: { $sum: { $multiply: ['$lines.quantity', '$direction'] } },
      total: { $sum: { $multiply: [{ $ifNull: ['$lines.total', '$lines.amount'] }, '$direction'] } } } },
    { $match: { $or: [{ quantity: { $ne: 0 } }, { total: { $ne: 0 } }] } },
    { $lookup: { from: Product.collection.name, localField: '_id', foreignField: '_id',
      pipeline: [{ $project: { unit: 1, color: 1, category: 1 } }], as: 'productInfo' } },
    { $set: { productInfo: { $first: '$productInfo' } } },
    { $lookup: { from: PriceCatalogItem.collection.name, localField: 'productInfo.category', foreignField: '_id',
      pipeline: [{ $project: { name: 1 } }], as: 'categoryInfo' } },
    { $project: { _id: 0, product: { $toString: '$_id' }, name: 1, quantity: { $round: ['$quantity', 3] }, total: 1,
      color: { $ifNull: ['$productInfo.color', ''] }, category: { $ifNull: [{ $first: '$categoryInfo.name' }, 'Kategoriyasiz'] },
      unit: { $ifNull: ['$unit', '$productInfo.unit'] } } },
    { $set: { unit: { $switch: { branches: [
      { case: { $in: ['$unit', ['dona', 'piece']] }, then: 'dona' },
      { case: { $in: ['$unit', ['metr', 'meter', 'm']] }, then: 'metr' },
      { case: { $in: ['$unit', ['m2', 'sqm', 'm²']] }, then: 'm2' },
    ], default: null } } } },
    { $group: { _id: '$unit',
      byRevenue: { $topN: { n: 10, sortBy: { total: -1, product: 1 }, output: '$$ROOT' } },
      byQuantity: { $topN: { n: 10, sortBy: { quantity: -1, total: -1, product: 1 }, output: '$$ROOT' } }
    } },
    { $project: { _id: 0, unit: '$_id', byRevenue: 1,
      byQuantity: { $filter: { input: '$byQuantity', as: 'product', cond: { $gt: ['$$product.quantity', 0] } } } } }
  ];
  if (detailed) facets.categoryProducts = [
    { $unwind: '$lines' },
    { $lookup: { from: Product.collection.name, localField: 'lines.product', foreignField: '_id', as: 'productInfo' } },
    { $lookup: { from: Sale.collection.name, localField: 'sourceSale', foreignField: '_id', as: 'originalSale' } },
    { $set: { sourceLine: { $cond: [{ $eq: ['$direction', 1] }, '$lines', { $first: { $filter: {
      input: { $ifNull: [{ $first: '$originalSale.lines' }, []] }, as: 'line', cond: { $eq: ['$$line._id', '$lines.line'] },
    } } }] } } },
    { $set: { lineUnit: { $ifNull: ['$lines.unit', '$sourceLine.unit'] },
      lineColor: { $cond: [{ $ne: [{ $ifNull: ['$sourceLine.color', ''] }, ''] }, '$sourceLine.color', { $first: '$productInfo.color' }] },
      campaignName: { $ifNull: ['$sourceLine.campaignName', '$lines.campaignName'] },
      area: { $switch: { branches: [
      { case: { $eq: ['$sourceLine.unit', 'm2'] }, then: '$lines.quantity' },
      { case: { $eq: ['$sourceLine.unit', 'metr'] }, then: { $multiply: ['$lines.quantity', { $cond: [
        { $and: [{ $gt: [{ $ifNull: ['$sourceLine.quantity', 0] }, 0] }, { $gt: [{ $ifNull: ['$sourceLine.areaQuantity', 0] }, 0] }] },
        { $divide: ['$sourceLine.areaQuantity', '$sourceLine.quantity'] }, { $ifNull: ['$sourceLine.width', 0] },
      ] }] } },
      { case: { $eq: ['$sourceLine.unit', 'dona'] }, then: { $multiply: ['$lines.quantity', { $ifNull: ['$sourceLine.width', 0] }, { $ifNull: ['$sourceLine.length', 0] }] } },
    ], default: 0 } } } },
    { $set: { category: { $first: '$productInfo.category' } } },
    { $lookup: { from: PriceCatalogItem.collection.name, localField: 'category', foreignField: '_id', as: 'categoryInfo' } },
    { $group: { _id: { category: '$category', product: '$lines.product', unit: '$lineUnit', campaignName: '$campaignName',
      width: { $ifNull: ['$sourceLine.width', 0] }, length: { $ifNull: ['$sourceLine.length', 0] }, color: { $ifNull: ['$lineColor', ''] } },
      categoryName: { $max: { $first: '$categoryInfo.name' } }, name: { $max: '$lines.name' },
      quantity: { $sum: { $multiply: ['$lines.quantity', '$direction'] } },
      area: { $sum: { $multiply: ['$area', '$direction'] } },
      total: { $sum: { $multiply: [{ $ifNull: ['$lines.total', '$lines.amount'] }, '$direction'] } } } },
    { $match: { $or: [{ quantity: { $ne: 0 } }, { total: { $ne: 0 } }] } },
    { $project: { _id: 0, category: { $toString: '$_id.category' }, categoryName: { $ifNull: ['$categoryName', 'Kategoriyasiz'] }, campaignName: '$_id.campaignName',
      product: { $toString: '$_id.product' }, name: 1, unit: '$_id.unit', width: '$_id.width', length: '$_id.length', color: '$_id.color',
      quantity: { $round: ['$quantity', 3] }, area: { $round: ['$area', 3] }, total: 1 } },
    { $sort: { total: -1, name: 1, product: 1 } },
  ];
  return Sale.aggregate([
    { $match: filter }, { $project: projection(true) },
    { $unionWith: { coll: Return.collection.name, pipeline: [{ $match: { ...filter, shop: new mongoose.Types.ObjectId(currentShop()) } }, { $project: projection(false) }] } },
    { $facet: facets }
  ]);
}

function expenseLedger(filter, detailed) {
  return Expense.aggregate([
    { $match: { ...filter, deletedAt: { $exists: false } } },
    { $facet: {
      days: [{ $group: { _id: dateKey, expenses: { $sum: '$amount' } } }],
      ...(detailed ? { categories: [
        { $group: { _id: '$category', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
        { $sort: { amount: -1, _id: 1 } }
      ], items: [
        { $sort: { createdAt: -1, _id: -1 } }, { $limit: 1001 },
        { $project: { title: 1, category: 1, amount: 1, note: 1, actorName: 1, sellerName: 1, createdAt: 1 } },
      ] } : {})
    } }
  ]);
}

async function dashboardPayroll(month) {
  const { start, end } = monthRange(month);
  const kpiPipeline = [
    { $match: { createdAt: { $gte: start, $lt: end } } },
    { $group: { _id: '$seller', amount: { $sum: '$kpiTotal' } } }
  ];
  const [staff, ledgers, salesKpi, returnsKpi] = await Promise.all([
    Employee.find().select('+salaryHistory').lean(), Payroll.find({ month }).lean(),
    Sale.aggregate(kpiPipeline), Return.aggregate(kpiPipeline),
  ]);
  const ledgerByKey = new Map(ledgers.map(row => [String(row.employee), row]));
  const kpiByKey = new Map();
  for (const row of salesKpi) kpiByKey.set(String(row._id), row.amount);
  for (const row of returnsKpi) {
    const key = String(row._id);
    kpiByKey.set(key, (kpiByKey.get(key) || 0) - row.amount);
  }
  let salaryRemaining = 0;
  for (const employee of staff) {
    if (employee.createdAt >= end || employee.archivedAt && employee.archivedAt < start) continue;
    const key = String(employee._id);
    const ledger = ledgerByKey.get(key);
    const rates = employee.salaryHistory || [];
    const base = ledger?.baseSalary ?? (rates.filter(rate => rate.month <= month).at(-1)?.amount ?? employee.baseSalary ?? 0);
    const adjustments = ledger?.adjustments || [];
    const adjustment = adjustments.reduce((sum, row) => sum + (row.type === 'bonus' ? row.amount : -row.amount), 0);
    const total = Math.max(0, base + (kpiByKey.get(key) || 0) + adjustment);
    salaryRemaining += Math.max(0, total - (ledger?.paid || 0));
  }
  return { salaryMonth: month, paidSalary: plus(ledgers, 'paid'), salaryRemaining };
}

async function dashboardBalance(start, end) {
  const period = (field) => ({ $sum: { $cond: [{ $gte: ['$createdAt', start] }, field, 0] } });
  const [sales, returns, expenses, salaries] = await Promise.all([
    Sale.aggregate([{ $match: { createdAt: { $lt: end } } }, { $group: { _id: null,
      sales: { $sum: '$total' }, cost: { $sum: '$costTotal' }, periodSales: period('$total'), periodCost: period('$costTotal') } }]),
    Return.aggregate([{ $match: { createdAt: { $lt: end } } }, { $group: { _id: null,
      returns: { $sum: '$amount' }, cost: { $sum: '$costTotal' }, periodReturns: period('$amount'), periodCost: period('$costTotal') } }]),
    Expense.aggregate([{ $match: { createdAt: { $lt: end }, deletedAt: { $exists: false } } }, { $group: { _id: null,
      expenses: { $sum: '$amount' }, periodExpenses: period('$amount') } }]),
    Payroll.aggregate([{ $unwind: '$payments' }, { $match: { 'payments.createdAt': { $lt: end } } }, { $group: { _id: null,
      paid: { $sum: '$payments.amount' }, periodPaid: { $sum: { $cond: [{ $gte: ['$payments.createdAt', start] }, '$payments.amount', 0] } } } }]),
  ]);
  const row = (items) => items[0] || {};
  const s = row(sales); const r = row(returns); const e = row(expenses); const p = row(salaries);
  return {
    balance: (s.sales || 0) - (s.cost || 0) - (r.returns || 0) + (r.cost || 0) - (e.expenses || 0) - (p.paid || 0),
    balanceChange: (s.periodSales || 0) - (s.periodCost || 0) - (r.periodReturns || 0) + (r.periodCost || 0) - (e.periodExpenses || 0) - (p.periodPaid || 0),
  };
}

export async function makeReport(user, query = {}, { view = 'full' } = {}) {
  const { from, to, start, end } = dateRange(query);
  const period = { from, to };
  if (user.role === 'warehouse' && !user.sections?.includes('/hisobotlar')) {
    const [, lowStock, counts] = await stock();
    return { summary: counts, lowStock, series: [], byPayment: [], bySeller: [], topProducts: [], recentSales: [], period };
  }
  const admin = user.role === 'admin';
  const selectedSeller = admin ? query.seller : user._id;
  if (selectedSeller != null && selectedSeller !== '' && !mongoose.isObjectIdOrHexString(selectedSeller)) {
    throw new HttpError(422, 'Hisobot uchun xodimni to‘g‘ri tanlang.');
  }
  const owner = selectedSeller ? { seller: new mongoose.Types.ObjectId(String(selectedSeller)) } : {};
  const filter = { ...owner, createdAt: { $gte: start, $lt: end } };
  const [ledgerRows, expenseRows, paymentDays, debt, inventory, recentSales, payroll, balance, salaryPayments, debtItems, productInventory] = await Promise.all([
    salesLedger(filter, admin, view),
    expenseLedger(filter, admin && view === 'full'),
    CashEntry.aggregate([
      { $match: { ...filter, type: { $in: ['sale', 'debt_payment', 'refund', 'reservation_deposit', 'reservation_refund'] } } },
      { $group: { _id: { date: dateKey, method: '$method' }, amount: { $sum: '$amount' },
        received: { $sum: { $cond: [{ $gt: ['$amount', 0] }, '$amount', 0] } },
        refunded: { $sum: { $cond: [{ $lt: ['$amount', 0] }, { $multiply: ['$amount', -1] }, 0] } } } }
    ]),
    Sale.aggregate([{ $match: { ...(['dashboard', 'telegram'].includes(view) ? filter : owner), debt: { $gt: 0 } } }, { $group: { _id: null, amount: { $sum: '$debt' },
      customerDebt: { $sum: { $cond: [{ $eq: ['$debtParty', 'organization'] }, 0, '$debt'] } },
      organizationDebt: { $sum: { $cond: [{ $eq: ['$debtParty', 'organization'] }, '$debt', 0] } }
    } }]),
    view === 'dashboard' ? stock(admin) : [0, [], {}],
    view === 'dashboard' ? Sale.find(filter).sort({ createdAt: -1, _id: -1 }).limit(8).select('number sellerName total returnedTotal debt createdAt status').lean() : [],
    admin && view === 'dashboard' ? dashboardPayroll(to.slice(0, 7)) : {},
    admin && view === 'dashboard' ? dashboardBalance(start, end) : {},
    admin && view === 'full' ? Payroll.aggregate([
      { $unwind: '$payments' },
      { $match: { 'payments.createdAt': { $gte: start, $lt: end }, ...(selectedSeller ? { employee: new mongoose.Types.ObjectId(String(selectedSeller)) } : {}) } },
      { $facet: {
        days: [{ $group: { _id: { $dateToString: { date: '$payments.createdAt', format: '%Y-%m-%d', timezone: zone } }, amount: { $sum: '$payments.amount' } } }],
        items: [{ $sort: { 'payments.createdAt': -1, _id: -1 } }, { $limit: 1001 },
          { $lookup: { from: Employee.collection.name, localField: 'employee', foreignField: '_id', as: 'staff' } },
          { $project: { ledger: '$_id', payment: '$payments._id', createdAt: '$payments.createdAt', amount: '$payments.amount',
            method: '$payments.method', note: '$payments.note', month: 1, employeeName: { $first: '$staff.name' } } }],
      } },
    ]) : [],
    admin && view === 'full' ? Sale.find({ ...owner, debt: { $gt: 0 } }).sort({ dueDate: 1, createdAt: 1 }).limit(1001)
      .select('number sellerName customerName customerPhone debtParty organizationName organizationPhone debt dueDate createdAt lines').lean() : [],
    admin && view === 'full' ? Product.find({ active: { $ne: false } }).select('name color category width length unit stock reserved lowStock').populate('category', 'name').lean() : [],
  ]);
  const ledger = ledgerRows[0] || {};
  const expense = expenseRows[0] || {};
  const salesByDay = new Map((ledger.days || []).map(row => [row._id, row]));
  const expensesByDay = new Map((expense.days || []).map(row => [row._id, row.expenses]));
  const salaryByDay = new Map((salaryPayments[0]?.days || []).map(row => [row._id, row.amount]));
  const cashByDay = new Map();
  const payments = new Map();
  for (const row of paymentDays) {
    const day = cashByDay.get(row._id.date) || { collections: 0, received: 0, refunded: 0 };
    day.collections += row.amount; day.received += row.received; day.refunded += row.refunded;
    cashByDay.set(row._id.date, day);
    const payment = payments.get(row._id.method) || { method: row._id.method, amount: 0, received: 0, refunded: 0 };
    payment.amount += row.amount; payment.received += row.received; payment.refunded += row.refunded;
    payments.set(row._id.method, payment);
  }
  const series = [];
  for (let date = from; date <= to; date = shiftDay(date, 1)) {
    const sale = salesByDay.get(date) || {};
    const cash = cashByDay.get(date) || {};
    const row = { date, grossSales: sale.grossSales || 0, sales: sale.sales || 0, salesCount: sale.salesCount || 0,
      returnCount: sale.returnCount || 0, returns: sale.returns || 0, debtCreated: sale.debtCreated || 0, expenses: expensesByDay.get(date) || 0,
      collections: cash.collections || 0, received: cash.received || 0, refunded: cash.refunded || 0 };
    if (admin) {
      row.cost = sale.cost || 0;
      row.grossProfit = row.sales - row.cost;
      row.profit = row.grossProfit - row.expenses;
      if (view === 'full') row.paidSalary = salaryByDay.get(date) || 0;
    }
    series.push(row);
  }
  const summary = Object.fromEntries(['grossSales', 'salesCount', 'returnCount', 'returns', 'debtCreated', 'expenses', 'collections', 'received', 'refunded']
    .map(field => [field, plus(series, field)]));
  summary.netSales = plus(series, 'sales');
  summary.averageCheck = summary.salesCount ? Math.round(summary.grossSales / summary.salesCount) : 0;
  summary.outstanding = debt[0]?.amount || 0;
  if (view !== 'export') {
    summary.customerDebt = debt[0]?.customerDebt || 0;
    summary.organizationDebt = debt[0]?.organizationDebt || 0;
  }
  if (view === 'dashboard') {
    summary.stockCount = inventory[0];
    Object.assign(summary, inventory[2]);
  }
  if (admin) {
    summary.cost = plus(series, 'cost');
    summary.grossProfit = summary.netSales - summary.cost;
    summary.profit = summary.grossProfit - summary.expenses;
    if (view === 'full') summary.paidSalaryPeriod = plus(series, 'paidSalary');
    if (view === 'dashboard') {
      Object.assign(summary, payroll);
      Object.assign(summary, balance);
    }
    summary.marginPercent = summary.netSales > 0 ? Math.round(summary.profit / summary.netSales * 1000) / 10 : null;
  }
  const productGroups = ledger.products || [];
  // Each global top-ten item must also be in its own unit's top ten.
  const topProducts = productGroups.flatMap(group => group.byRevenue || [])
    .sort((a, b) => b.total - a.total || a.product.localeCompare(b.product)).slice(0, 10);
  const bestSellingProducts = Object.fromEntries(['dona', 'metr', 'm2'].map(unit => [unit,
    productGroups.find(group => group.unit === unit)?.byQuantity || []]));
  const categoryMap = new Map();
  for (const product of ledger.categoryProducts || []) {
    const key = product.category || 'uncategorized';
    if (!categoryMap.has(key)) categoryMap.set(key, { category: key, name: product.categoryName, total: 0, area: 0, products: [] });
    const category = categoryMap.get(key);
    category.total += product.total;
    category.area = Math.round((category.area + (product.area || 0)) * 1000) / 1000;
    category.products.push(product);
  }
  const categorySales = [...categoryMap.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const campaignMap = new Map();
  for (const item of ledger.categoryProducts || []) {
    if (!item.campaignName) continue;
    const campaign = campaignMap.get(item.campaignName) || { name: item.campaignName, netSales: 0, area: 0, products: new Set() };
    campaign.netSales += item.total || 0;
    campaign.area = Math.round((campaign.area + (item.area || 0)) * 1000) / 1000;
    campaign.products.add(item.product);
    campaignMap.set(item.campaignName, campaign);
  }
  const campaignPerformance = [...campaignMap.values()].map(({ products, ...item }) => ({ ...item, productCount: products.size }))
    .sort((a, b) => b.netSales - a.netSales || a.name.localeCompare(b.name));
  const inventoryByProduct = new Map(productInventory.map(item => [String(item._id), item]));
  const lowStock = productInventory.map(item => ({ ...item, available: Math.max(0, (item.stock || 0) - (item.reserved || 0)) }))
    .filter(item => item.available <= (item.lowStock || 0)).sort((a, b) => a.available - b.available || a.name.localeCompare(b.name))
    .slice(0, 100).map(({ _id, name, color, category, width, length, unit, available, lowStock: threshold }) => ({ product: String(_id), name, color: color || '', category: category?.name || 'Kategoriyasiz', width, length, unit, available, threshold: threshold || 0 }));
  const unitsInPeriod = Math.max(1, Math.ceil((end - start) / 86_400_000));
  const turnoverMap = new Map();
  for (const item of ledger.categoryProducts || []) {
    const current = turnoverMap.get(item.product) || { product: item.product, name: item.name, unit: item.unit, sold: 0, area: 0 };
    current.sold += item.quantity || 0;
    current.area += item.area || 0;
    turnoverMap.set(item.product, current);
  }
  const productTurnover = [...turnoverMap.values()].map(item => {
    const stockItem = inventoryByProduct.get(item.product);
    const available = Math.max(0, (stockItem?.stock || 0) - (stockItem?.reserved || 0));
    const soldPerDay = Math.max(0, item.sold / unitsInPeriod);
    return { ...item, category: stockItem?.category?.name || 'Kategoriyasiz', color: stockItem?.color || '', area: Math.round(item.area * 1000) / 1000, available,
      daysRemaining: soldPerDay > 0 ? Math.round(available / soldPerDay) : null };
  }).sort((a, b) => b.sold - a.sold || a.name.localeCompare(b.name)).slice(0, 100);
  return { summary, series, byPayment: [...payments.values()].sort((a, b) => a.method.localeCompare(b.method)),
    bySeller: ledger.sellers || [], topProducts, bestSellingProducts, ...(view === 'full' ? { categorySales } : {}), ...(view === 'dashboard' ? { lowStock: inventory[1] } : {}), recentSales, period,
    scope: { seller: selectedSeller ? String(selectedSeller) : null, timezone: zone },
    ...(admin ? { expenseCategories: expense.categories || [] } : {}),
    ...(admin && view === 'full' ? { expenseItems: (expense.items || []).slice(0, 1000), expenseItemsTruncated: (expense.items || []).length > 1000,
      salaryItems: (salaryPayments[0]?.items || []).slice(0, 1000), salaryItemsTruncated: (salaryPayments[0]?.items || []).length > 1000,
      debtItems: debtItems.slice(0, 1000), debtItemsTruncated: debtItems.length > 1000, lowStock, productTurnover, campaignPerformance } : {}) };
}

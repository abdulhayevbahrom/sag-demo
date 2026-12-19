import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { BonusEntry, Campaign, CashEntry, Customer, Organization, Reservation, Return, Sale, StockMovement } from '../models/commerce.js';
import { Settings } from '../models/management.js';
import { changed } from '../utils/http.js';
import {
  actorAudit, allocate, changeStock, checkAvailability, command, dateRange, fail,
  finish, isAdmin, isOwner, keyOf, listLimit, proportional, recordCash, releaseExpiredReservations,
  releaseHold, returnCosts, roundQty, safeMoney, saleCosts, serialize, stockLine,
  searchPattern, tablePage, tablePageSize,
} from '../utils/commerce.js';
import { activeCampaignFilter, campaignPriority } from './commerce-stock.js';
import { salesWorkbook, soldProductsWorkbook } from '../services/sales-excel.js';
import { summarizeSoldProducts } from '../services/sold-products.js';
import { PriceCatalogItem } from '../models/price-catalog.js';

const saleTags = ['Products', 'Stock', 'Sales', 'Debts', 'Cash', 'Customers', 'Dashboard', 'Reports', 'Payroll', 'Reservations'];
const debtTags = ['Sales', 'Debts', 'Cash', 'Dashboard', 'Reports'];
const teamFilter = (req) => isAdmin(req) ? {} : { seller: req.user._id };

async function findSale(req, session, allowOtherSellers = false) {
  const filter = { _id: req.params.id, ...(allowOtherSellers ? {} : teamFilter(req)) };
  const query = Sale.findOne(filter).select(saleCosts);
  if (session) query.session(session);
  const sale = await query;
  if (!sale) fail(404, 'Savdo topilmadi.');
  return sale;
}

export async function sales(req, res) {
  const filter = { ...teamFilter(req), ...dateRange(req) };
  if (isAdmin(req) && req.query.seller) {
    const seller = req.query.seller;
    if (typeof seller !== 'string' || !/^[a-f0-9]{24}$/i.test(seller)) fail(400, 'Xodim ID noto‘g‘ri.');
    filter.seller = seller;
  }
  const query = Sale.find(filter).sort({ createdAt: -1 }).limit(listLimit(req))
    .populate('customer', 'name phone').populate('organization', 'name phone')
    .populate({ path: 'lines.product', select: 'name barcode color unit width length category', populate: { path: 'category', select: 'name' } });
  if (isAdmin(req)) query.select(saleCosts);
  res.json((await query.lean()).map((sale) => serialize(sale, req)));
}

async function saleSearch(req) {
  const search = searchPattern(req);
  if (!search) return {};
  const [customers, organizations] = await Promise.all([
    Customer.distinct('_id', { $or: [{ name: search }, { phone: search }] }),
    Organization.distinct('_id', { $or: [{ name: search }, { phone: search }] }),
  ]);
  return { $or: [
    { number: search }, { customerName: search }, { customerPhone: search },
    { organizationName: search }, { organizationPhone: search }, { sellerName: search },
    { customer: { $in: customers } }, { organization: { $in: organizations } },
  ] };
}

export async function salesPage(req, res) {
  const page = tablePage(req);
  const filter = { ...teamFilter(req), ...dateRange(req), ...await saleSearch(req) };
  if (isAdmin(req) && req.query.seller) {
    if (typeof req.query.seller !== 'string' || !/^[a-f0-9]{24}$/i.test(req.query.seller)) fail(400, 'Xodim ID noto‘g‘ri.');
    filter.seller = req.query.seller;
  }
  const query = Sale.find(filter).sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * tablePageSize).limit(tablePageSize)
    .populate('customer', 'name phone').populate('organization', 'name phone')
    .populate({ path: 'lines.product', select: 'name barcode color unit width length category', populate: { path: 'category', select: 'name' } });
  if (isAdmin(req)) query.select(saleCosts);
  const [items, total] = await Promise.all([query.lean(), Sale.countDocuments(filter)]);
  res.json({ items: items.map(item => serialize(item, req)), total, page, pageSize: tablePageSize });
}

export async function soldItemsPage(req, res) {
  const page = tablePage(req);
  const { category = '', seller = '', unit = '', width = '', length = '' } = req.query;
  if (![category, seller, unit, width, length].every(value => typeof value === 'string')) fail(422, 'Filtr qiymati noto‘g‘ri.');
  if (category && !mongoose.isValidObjectId(category)) fail(422, 'Kategoriya noto‘g‘ri.');
  if (seller && (!isAdmin(req) || !mongoose.isValidObjectId(seller))) fail(403, 'Xodim filtri mavjud emas.');
  if (unit && !['dona', 'metr'].includes(unit)) fail(422, 'Mahsulot turi noto‘g‘ri.');
  for (const value of [width, length]) if (value && (!Number.isFinite(Number(value)) || Number(value) <= 0)) fail(422, 'O‘lcham noto‘g‘ri.');
  searchPattern(req);
  const searchTerms = String(req.query.search ?? '').trim().replace(/(\d+(?:[.,]\d+)?)\s*[x×х]\s*(\d+(?:[.,]\d+)?)/gi, '$1x$2')
    .split(/\s+/).filter(Boolean).map(term => new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  const match = { ...teamFilter(req), ...dateRange(req) };
  if (seller) match.seller = new mongoose.Types.ObjectId(seller);
  const lineMatch = {};
  if (unit) lineMatch['lines.unit'] = unit;
  if (width) lineMatch['lines.width'] = Number(width);
  if (length) lineMatch['lines.length'] = Number(length);
  const pipeline = [
    { $match: match }, { $unwind: '$lines' },
    ...(Object.keys(lineMatch).length ? [{ $match: lineMatch }] : []),
    { $lookup: { from: 'products', localField: 'lines.product', foreignField: '_id', as: 'productInfo' } },
    { $unwind: { path: '$productInfo', preserveNullAndEmptyArrays: true } },
    ...(category ? [{ $match: { 'productInfo.category': new mongoose.Types.ObjectId(category) } }] : []),
    { $lookup: { from: PriceCatalogItem.collection.name, localField: 'productInfo.category', foreignField: '_id', as: 'categoryInfo' } },
    ...(searchTerms.length ? [
      { $addFields: { searchSize: { $concat: [
        { $toString: { $ifNull: ['$lines.width', 0] } }, 'x', { $toString: { $ifNull: ['$lines.length', 0] } },
      ] } } },
      { $match: { $and: searchTerms.map(term => ({ $or: [
        { 'lines.name': term }, { 'productInfo.name': term }, { 'productInfo.color': term },
        { 'productInfo.barcode': term }, { 'categoryInfo.name': term }, { searchSize: term }, { number: term },
      ] })) } },
    ] : []),
    { $sort: { createdAt: -1, _id: -1, 'lines._id': -1 } },
    { $facet: {
      items: [{ $skip: (page - 1) * tablePageSize }, { $limit: tablePageSize }, { $project: {
        _id: 0, saleId: '$_id', lineId: '$lines._id', number: 1, createdAt: 1, sellerName: 1,
        categoryName: { $ifNull: [{ $first: '$categoryInfo.name' }, ''] }, name: '$lines.name',
        width: '$lines.width', length: '$lines.length', unit: '$lines.unit', quantity: '$lines.quantity',
        returnedQuantity: '$lines.returnedQuantity', areaQuantity: '$lines.areaQuantity', total: '$lines.total',
      } }],
      count: [{ $count: 'total' }],
    } },
  ];
  const [result] = await Sale.aggregate(pipeline);
  res.json({ items: result.items, total: result.count[0]?.total ?? 0, page, pageSize: tablePageSize });
}

export async function exportSales(req, res) {
  const filter = { ...teamFilter(req), ...dateRange(req), ...await saleSearch(req) };
  if (isAdmin(req) && req.query.seller) {
    if (typeof req.query.seller !== 'string' || !/^[a-f0-9]{24}$/i.test(req.query.seller)) fail(400, 'Xodim ID noto‘g‘ri.');
    filter.seller = req.query.seller;
  }
  const sales = await Sale.find(filter).sort({ createdAt: 1, _id: 1 })
    .populate('customer', 'name phone').populate('organization', 'name phone').populate('lines.product', 'name barcode color unit width length').lean();
  const sources = sales.flatMap(sale => [sale._id, sale.reservation].filter(Boolean));
  const payments = sources.length ? await CashEntry.find({ source: { $in: sources }, type: { $in: ['sale', 'debt_payment', 'refund', 'reservation_deposit'] } }).sort({ createdAt: 1 }).lean() : [];
  const from = req.query.from || 'boshi', to = req.query.to || 'hozir';
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(`SAG-savdolar-${from}-${to}.xlsx`)
    .send(salesWorkbook(sales.map(sale => serialize(sale, req)), payments, `Savdo tarixi · ${from} — ${to}`));
}

async function soldProductsFor(req) {
  if (!req.query.from || !req.query.to) fail(422, 'Boshlanish va tugash sanalarini tanlang.');
  const filter = { ...teamFilter(req), ...dateRange(req) };
  if (isAdmin(req) && req.query.seller) {
    if (typeof req.query.seller !== 'string' || !/^[a-f0-9]{24}$/i.test(req.query.seller)) fail(400, 'Xodim ID noto‘g‘ri.');
    filter.seller = req.query.seller;
  }
  const sales = await Sale.find(filter).select('lines createdAt')
    .populate({ path: 'lines.product', select: 'category', populate: { path: 'category', select: 'name' } }).lean();
  return summarizeSoldProducts(sales);
}

export async function soldProducts(req, res) {
  res.json({ items: await soldProductsFor(req) });
}

export async function exportSoldProducts(req, res) {
  const products = await soldProductsFor(req);
  const from = req.query.from, to = req.query.to;
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(`SAG-sotilgan-gilamlar-${from}-${to}.xlsx`)
    .send(soldProductsWorkbook(products, from, to));
}

export async function exportSale(req, res) {
  const sale = await findSale(req);
  await sale.populate([{ path: 'customer', select: 'name phone' }, { path: 'organization', select: 'name phone' }, { path: 'lines.product', select: 'name barcode color unit width length category', populate: { path: 'category', select: 'name' } }]);
  const payments = await paymentHistory(sale);
  const number = String(sale.number || sale._id).replace(/[^a-zA-Z0-9-]/g, '');
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(`SAG-savdo-${number}.xlsx`)
    .send(salesWorkbook([serialize(sale, req)], payments, `Savdo · ${sale.number || number}`));
}

export async function saleDetail(req, res) {
  const sale = await findSale(req);
  await sale.populate([{ path: 'customer', select: 'name phone' }, { path: 'organization', select: 'name phone' }, { path: 'lines.product', select: 'name barcode color unit width length category', populate: { path: 'category', select: 'name' } }]);
  res.json(serialize(sale, req));
}

function paymentHistory(sale) {
  const paths = [{ source: sale._id, type: { $in: ['sale', 'debt_payment', 'refund'] } }];
  if (sale.reservation) paths.push({ source: sale.reservation, type: 'reservation_deposit' });
  return CashEntry.find({ $or: paths }).sort({ createdAt: 1 }).lean();
}

export async function salePayments(req, res) {
  res.json(await paymentHistory(await findSale(req)));
}

export async function debtPayments(req, res) {
  const sale = await findSale(req, undefined, true);
  res.json(await paymentHistory(sale));
}

export async function saleReturns(req, res) {
  const sale = await findSale(req);
  const query = Return.find({ sale: sale._id }).sort({ createdAt: -1 });
  if (isAdmin(req)) query.select(returnCosts);
  res.json((await query.lean()).map((item) => serialize(item, req)));
}

export async function debts(req, res) {
  const query = Sale.find({ debt: { $gt: 0 } }).sort({ dueDate: 1, createdAt: -1 }).limit(listLimit(req))
    .populate('customer', 'name phone').populate('organization', 'name phone');
  if (isAdmin(req)) query.select(saleCosts);
  res.json((await query.lean()).map((sale) => serialize(sale, req)));
}

export async function debtsPage(req, res) {
  const page = tablePage(req);
  const party = req.query.party ?? 'all';
  if (!['all', 'customer', 'organization', 'overdue'].includes(party)) fail(422, 'Qarz turi noto‘g‘ri.');
  const today = new Date(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' }).format(new Date()) + 'T00:00:00+05:00');
  const filter = { debt: { $gt: 0 }, ...await saleSearch(req) };
  if (party === 'customer') filter.debtParty = { $ne: 'organization' };
  if (party === 'organization') filter.debtParty = 'organization';
  if (party === 'overdue') filter.dueDate = { $type: 'date', $lt: today };
  const query = Sale.find(filter).sort({ dueDate: 1, createdAt: -1, _id: -1 })
    .skip((page - 1) * tablePageSize).limit(tablePageSize)
    .populate('customer', 'name phone').populate('organization', 'name phone').populate('lines.product', 'name barcode color unit width length');
  if (isAdmin(req)) query.select(saleCosts);
  const [items, total, totals] = await Promise.all([
    query.lean(), Sale.countDocuments(filter),
    Sale.aggregate([{ $match: { debt: { $gt: 0 } } }, { $group: {
      _id: null, count: { $sum: 1 }, amount: { $sum: '$debt' },
      customerCount: { $sum: { $cond: [{ $eq: ['$debtParty', 'organization'] }, 0, 1] } },
      customerAmount: { $sum: { $cond: [{ $eq: ['$debtParty', 'organization'] }, 0, '$debt'] } },
      organizationCount: { $sum: { $cond: [{ $eq: ['$debtParty', 'organization'] }, 1, 0] } },
      organizationAmount: { $sum: { $cond: [{ $eq: ['$debtParty', 'organization'] }, '$debt', 0] } },
      overdueCount: { $sum: { $cond: [{ $and: [{ $eq: [{ $type: '$dueDate' }, 'date'] }, { $lt: ['$dueDate', today] }] }, 1, 0] } },
      overdueAmount: { $sum: { $cond: [{ $and: [{ $eq: [{ $type: '$dueDate' }, 'date'] }, { $lt: ['$dueDate', today] }] }, '$debt', 0] } },
    } }]),
  ]);
  res.json({ items: items.map(item => serialize(item, req)), total, page, pageSize: tablePageSize,
    summary: totals[0] ?? { count: 0, amount: 0, customerCount: 0, customerAmount: 0, organizationCount: 0, organizationAmount: 0, overdueCount: 0, overdueAmount: 0 } });
}

async function changeBonus(customer, sale, actor, movements, session) {
  const entries = movements.filter((item) => item.amount !== 0);
  if (!entries.length) return;
  const amount = entries.reduce((balance, item) => balance + item.amount, 0);
  await Customer.updateOne({ _id: customer._id }, { $inc: { bonusBalance: amount } }, { session });
  await BonusEntry.insertMany(entries.map((entry) => ({
    ...entry, sale, actor, customer: customer._id,
  })), { session });
}

async function resolveReservation(req, session) {
  const reservation = await Reservation.findById(req.valid.reservation).session(session);
  if (!reservation || (!isAdmin(req) && !isOwner(req, reservation.seller))) fail(404, 'Bron topilmadi.');
  if (reservation.status !== 'active' || reservation.expiresAt <= new Date()) fail(409, 'Bron faol emas.');
  if (req.valid.customer && req.valid.customer !== String(reservation.customer)) fail(422, 'Bron boshqa mijozga tegishli.');
  if (req.valid.items.length) {
    const reserved = new Map(reservation.lines.map((line) => [keyOf(line.product, line.roll), line.quantity]));
    if (req.valid.items.length !== reserved.size || req.valid.items.some((item) => {
      const key = keyOf(item.product, item.roll);
      const match = reserved.get(key) === item.quantity;
      reserved.delete(key);
      return !match;
    })) fail(422, 'Savdo tarkibi bron tarkibiga mos kelishi kerak.');
  }
  await releaseHold(reservation, 'sold', session);
  return reservation;
}

async function exchangeCustomer(req, session) {
  const record = await Return.findById(req.valid.exchangeFor).session(session);
  if (!record || (!isAdmin(req) && !isOwner(req, record.actor) && !isOwner(req, record.seller))) fail(404, 'Almashtirish uchun qaytarish topilmadi.');
  if (await Sale.exists({ exchangeFor: record._id }).session(session)) fail(409, 'Bu qaytarish bo‘yicha almashtirish yozilgan.');
  const origin = await Sale.findById(record.sale).select('customer').session(session);
  if (!origin) fail(404, 'Dastlabki savdo topilmadi.');
  return origin.customer;
}

function priceLines(lines, discount, bonusUsed, hasCustomer) {
  const discounts = allocate(discount, lines.map((line) => line.subtotal));
  const bonusShares = allocate(bonusUsed, lines.map((line, index) => line.bonusEligible ? line.subtotal - discounts[index] : 0));
  for (const [index, line] of lines.entries()) {
    line.discount = discounts[index];
    line.bonusUsed = bonusShares[index];
    line.total = line.subtotal - line.discount - line.bonusUsed;
    if (!hasCustomer) line.bonusEarn = 0;
  }
}

export function areaForCampaignSale(product, quantity) {
  const area = product.unit === 'm2' ? quantity
    : product.unit === 'metr' ? Number(product.width) * quantity
      : Number(product.width) * Number(product.length) * quantity;
  return Number.isFinite(area) && area > 0 ? roundQty(area) : 0;
}

// Avtomatik sotuv summasi: narxlar katalogidagi kategoriya narxi (aksiya chegirmasi bilan) × o'lcham.
// Bir xil formula frontend/src/pages/commerceSales.jsx dagi autoSaleTotal ichida ham bor.
export function autoSaleTotal(product, category, item, campaign) {
  if (product.unit === 'kg' || !category) return null;
  const discounted = (price) => typeof price === 'number' && Number.isFinite(price) && price >= 0
    ? Math.round(price * (100 - (campaign?.discountPercent ?? 0)) / 100) : null;
  const width = Number(item.saleWidth ?? product.width);
  if (product.promotionPiece) {
    const price = category.promotionSquareMeterPrice;
    const area = areaForCampaignSale({ unit: product.unit, width, length: product.length }, item.quantity);
    return typeof price === 'number' && area > 0 ? Math.round(price * area) : null;
  }
  if (product.unit === 'metr' && category.meterPrice != null) {
    const price = discounted(category.meterPrice);
    return price == null || !(width > 0) || !(Number(product.width) > 0) ? null : Math.round(price * item.quantity * (width / Number(product.width)));
  }
  const price = discounted(category.squareMeterPrice);
  const area = product.unit === 'metr' ? Number(item.areaQuantity ?? width * item.quantity)
    : Number(product.width) * Number(product.length) * item.quantity;
  return price == null || !(area > 0) ? null : Math.round(price * area);
}

async function deductSaleStock(req, inputs, campaigns, bonusRate, session, priceMode = 'manual') {
  const lines = [];
  const movements = [];
  const seen = new Set();
  for (const item of inputs) {
    const { product, roll } = await stockLine(item, session, { resolveRoll: true });
    const key = keyOf(product._id, roll?._id);
    if (seen.has(key)) fail(422, 'Mahsulot yoki rulon ikki marta kiritilgan.');
    seen.add(key);
    checkAvailability(product, roll, item.quantity);
    if (product.unit === 'kg' && Math.abs(item.quantity / (roll?.baleWeight || 25) - Math.round(item.quantity / (roll?.baleWeight || 25))) > 0.000001) fail(422, 'Paxta faqat butun to‘y bilan sotiladi.');
    if (item.saleWidth != null && (product.unit !== 'metr' || item.saleWidth > Number(product.width))) fail(422, 'Eni mahsulot enidan oshmasligi kerak.');
    if (item.areaQuantity != null && (product.unit !== 'metr' || Math.abs(item.areaQuantity - Number(item.saleWidth ?? product.width) * item.quantity) > Number(item.saleWidth ?? product.width) * 0.0005 + 0.001)) fail(422, 'Maydon va o‘lchamlar mos kelmadi.');
    const campaign = campaigns.get(String(product._id));
    const promotionCategory = product.promotionPiece ? await PriceCatalogItem.findById(product.category).session(session) : null;
    const promotionPrice = product.promotionPiece ? promotionCategory?.promotionSquareMeterPrice : null;
    if (product.promotionPiece && promotionPrice == null) fail(422, `${product.name} kategoriyasi uchun aksiya narxi kiritilmagan.`);
    const originalPrice = product.promotionPiece ? promotionPrice : Math.round((product.employeePrice ?? product.price) * (100 - (campaign?.discountPercent ?? 0)) / 100);
    if (product.unit === 'kg' && item.total != null && item.total !== Math.round(originalPrice * item.quantity)) fail(422, 'Paxta sotuv summasi to‘y vazni va 1 kg narxiga mos bo‘lsin.');
    const billedQuantity = item.areaQuantity ?? (product.promotionPiece ? areaForCampaignSale({ unit: product.unit, width: item.saleWidth ?? product.width, length: product.length }, item.quantity) : item.quantity);
    if (product.promotionPiece && billedQuantity <= 0) fail(422, `${product.name} uchun en va bo‘y kiritilmagan.`);
    // 'auto' rejimida summani faqat server hisoblaydi: xodim yuborgan narx yoki summa e'tiborga olinmaydi.
    let lineTotal = item.total;
    if (priceMode === 'auto' && product.unit !== 'kg') {
      const category = promotionCategory ?? (product.category ? await PriceCatalogItem.findById(product.category).session(session) : null);
      lineTotal = autoSaleTotal(product, category, item, campaign);
      if (lineTotal == null) fail(422, `${product.name} uchun narxlar katalogida narx topilmadi. Summani avtomatik hisoblab bo‘lmaydi.`);
    }
    const price = lineTotal == null ? item.price ?? originalPrice : lineTotal / billedQuantity;
    const unitCost = roll?.cost ?? product.cost;
    const campaignArea = campaign ? item.areaQuantity ?? areaForCampaignSale(product, item.quantity) : 0;
    if (campaign && campaignArea === 0) fail(422, `${product.name} uchun aksiya bonusini hisoblashga o‘lcham yetishmaydi. Mahsulot enini va bo‘yini kiriting.`);
    const campaignAreaBonus = safeMoney(Math.round(campaignArea * bonusRate));
    lines.push({
      product: product._id, name: product.name, barcode: product.barcode, color: product.color, width: item.saleWidth ?? product.width, length: product.length, roll: roll?._id, rollLabel: roll?.label, unit: product.unit,
      quantity: item.quantity, areaQuantity: item.areaQuantity, price, originalPrice, subtotal: safeMoney(lineTotal ?? Math.round(price * billedQuantity)),
      costTotal: safeMoney(Math.round(unitCost * item.quantity)),
      bonusEarn: 0, bonusEligible: product.bonusEligible,
      campaign: campaign?._id, campaignName: campaign?.name, kpi: campaignAreaBonus,
      campaignArea, campaignBonusRate: campaign ? bonusRate : 0, campaignAreaBonus,
    });
    changeStock(product, roll, -item.quantity);
    await product.save({ session });
    movements.push({
      product: product._id, roll: roll?._id, rollLabel: roll?.label, type: 'sale', quantity: -item.quantity, stockAfter: product.stock,
      unitCost, actor: req.user._id, actorName: req.user.name,
    });
  }
  return { lines, movements };
}

export async function createSale(req, res) {
  if (await releaseExpiredReservations()) changed(req, ['Products', 'Stock', 'Reservations', 'Audit']);
  const outcome = await command(req, Sale, 'seller', async (session, token) => {
    const { discount, bonusUsed, payments, dueDate, expectedTotal, expectedPaid } = req.valid;
    const now = new Date();
    const reservation = req.valid.reservation ? await resolveReservation(req, session) : null;
    let items = req.valid.items;
    if (reservation) {
      if (items.length) {
        const requested = new Map(items.map((item) => [keyOf(item.product, item.roll), item]));
        if (requested.size !== items.length || requested.size !== reservation.lines.length || reservation.lines.some((line) => {
          const item = requested.get(keyOf(line.product, line.roll));
          return !item || item.quantity !== line.quantity;
        })) fail(422, 'Bron mahsulotlari va miqdorini o‘zgartirib bo‘lmaydi.');
        items = reservation.lines.map((line) => ({ product: line.product, roll: line.roll, quantity: line.quantity, price: requested.get(keyOf(line.product, line.roll)).price, total: requested.get(keyOf(line.product, line.roll)).total }));
      } else items = reservation.lines;
    }
    const originCustomer = req.valid.exchangeFor ? await exchangeCustomer(req, session) : null;
    const pickedCustomer = reservation?.customer ?? req.valid.customer;
    if (originCustomer && pickedCustomer && String(originCustomer) !== String(pickedCustomer)) fail(422, 'Almashtirish dastlabki mijozga tegishli.');
    const customerId = pickedCustomer ?? originCustomer;
    const customer = customerId ? await Customer.findById(customerId).session(session) : null;
    if (customerId && !customer) fail(404, 'Mijoz topilmadi.');
    if (bonusUsed > 0 && (!customer || customer.bonusBalance < bonusUsed)) fail(409, 'Mijozda yetarli bonus yo‘q.');

    const campaigns = await Campaign.find({
      ...activeCampaignFilter(now), products: { $in: items.map((item) => item.product) },
    }).sort(campaignPriority).session(session);
    const campaignByProduct = new Map();
    for (const campaign of campaigns) {
      for (const id of campaign.products) {
        if (!campaignByProduct.has(String(id))) campaignByProduct.set(String(id), campaign);
      }
    }
    const bonusSettings = await Settings.findById('shop').session(session);
    const bonusRate = bonusSettings?.campaignBonusPerSquareMeter ?? 500;
    const { lines, movements } = await deductSaleStock(req, items, campaignByProduct, bonusRate, session, bonusSettings?.salePriceMode ?? 'manual');
    const subtotal = safeMoney(lines.reduce((sum, line) => sum + line.subtotal, 0));
    if (!isAdmin(req) && discount > Math.floor(subtotal * 0.05)) fail(403, 'Sotuvchi sotuv summasidan 5% gacha chegirma bera oladi.');
    priceLines(lines, discount, bonusUsed, Boolean(customer));
    const total = subtotal - discount - bonusUsed;
    const deposit = reservation?.deposit?.amount ?? 0;
    if (deposit > total) fail(422, 'Savdo summasi bron avansidan kam. Avansni qaytarib, yangi savdo yarating.');
    const paid = safeMoney(payments.reduce((sum, payment) => sum + payment.amount, deposit));
    if ((expectedTotal !== undefined && expectedTotal !== total) || (expectedPaid !== undefined && expectedPaid !== paid)) {
      fail(409, 'Savdo summasi yoki avans o‘zgardi. Narx va to‘lovni qayta tekshiring.');
    }
    if (paid > total) fail(422, 'Avans va to‘lovlar savdo summasidan ortiq.');
    const debt = total - paid;
    const debtParty = debt > 0 ? req.valid.debtParty ?? 'customer' : undefined;
    if (debtParty === 'organization' && !req.valid.organization) fail(422, 'Qarz uchun tashkilotni tanlang.');
    const organization = debtParty === 'organization' ? await Organization.findOne({ _id: req.valid.organization, active: true }).session(session) : null;
    if (debtParty === 'organization' && !organization) fail(404, 'Tashkilot topilmadi.');
    const today = new Date(now.getTime() + 18_000_000).toISOString().slice(0, 10);
    if (debt > 0 && dueDate && dueDate < new Date(`${today}T00:00:00+05:00`)) fail(422, 'Qarz to‘lov muddati o‘tgan sana bo‘lishi mumkin emas.');

    const bonusEarned = safeMoney(lines.reduce((sum, line) => sum + line.bonusEarn, 0));
    const costTotal = safeMoney(lines.reduce((sum, line) => sum + line.costTotal, 0));
    const kpiTotal = safeMoney(lines.reduce((sum, line) => sum + line.kpi, 0));
    const campaignAreaTotal = roundQty(lines.reduce((sum, line) => sum + line.campaignArea, 0));
    const campaignAreaBonusTotal = safeMoney(lines.reduce((sum, line) => sum + line.campaignAreaBonus, 0));
    const [sale] = await Sale.create([{
      ...token, number: `S-${today.replace(/-/g, '')}-${randomBytes(4).toString('hex').toUpperCase()}`,
      seller: req.user._id, sellerName: req.user.name, customer: customer?._id, customerName: customer?.name, customerPhone: customer?.phone,
      debtParty, organization: organization?._id, organizationName: organization?.name, organizationPhone: organization?.phone,
      reservation: reservation?._id, exchangeFor: req.valid.exchangeFor,
      deposit, depositMethod: reservation?.deposit?.method, lines, subtotal, discount, bonusUsed, bonusEarned,
      total, paid, debt, dueDate: debt ? dueDate : undefined, payments, costTotal, kpiTotal, campaignAreaTotal, campaignAreaBonusTotal,
    }], { session });
    await StockMovement.insertMany(movements.map((item) => ({ ...item, source: sale._id })), { session });
    if (reservation) {
      reservation.sale = sale._id;
      await reservation.save({ session });
    }
    if (customer) {
      await changeBonus(customer, sale._id, req.user._id, [
        { type: 'redeem', amount: -bonusUsed }, { type: 'earn', amount: bonusEarned },
      ], session);
    }
    await recordCash(req, payments.map((payment) => ({ ...payment, type: 'sale', source: sale._id })), session);
    await actorAudit(req, 'sale.create', sale._id, { number: sale.number, customerName: customer?.name,
      organizationName: organization?.name, items: lines.map(line => `${line.name} — ${line.quantity} ${line.unit}`),
      saleDetails: { sellerName: sale.sellerName, customerPhone: sale.customerPhone,
        organizationPhone: sale.organizationPhone, dueDate: sale.dueDate,
        lines: lines.map(line => ({ name: line.name, width: line.width, length: line.length,
          unit: line.unit, quantity: line.quantity, areaQuantity: line.areaQuantity,
          price: line.price, originalPrice: line.originalPrice, subtotal: line.subtotal,
          discount: line.discount, bonusUsed: line.bonusUsed, total: line.total })) },
      subtotal, discount, total, paid, debt, payments, deposit, bonusUsed, kpiTotal,
      priceChanges: lines.filter((line) => line.price !== line.originalPrice).map((line) => ({ name: line.name, from: line.originalPrice, to: line.price })),
    }, session);
    return sale;
  }, saleCosts);
  await outcome.result.populate({ path: 'lines.product', select: 'name barcode color unit width length category', populate: { path: 'category', select: 'name' } });
  return finish(req, res, outcome, saleTags);
}

function returnedShare(line, before, quantity, field) {
  const end = roundQty(before + quantity);
  return proportional(line[field], end, line.quantity) - proportional(line[field], before, line.quantity);
}

async function restoreSaleStock(req, sale, items, session) {
  const lines = [];
  const movements = [];
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.line)) fail(422, 'Savdo qatori ikki marta kiritilgan.');
    seen.add(item.line);
    const line = sale.lines.id(item.line);
    if (!line) fail(404, 'Savdo qatori topilmadi.');
    const before = line.returnedQuantity;
    const quantity = item.quantity;
    const remaining = roundQty(line.quantity - before);
    if (quantity > remaining) fail(422, `${line.name} uchun ${remaining} ${line.unit} qaytarish mumkin.`);
    const { product, roll } = await stockLine({ product: line.product, roll: line.roll, quantity }, session, { active: false });
    const costTotal = returnedShare(line, before, quantity, 'costTotal');
    const total = returnedShare(line, before, quantity, 'total');
    const kpi = returnedShare(line, before, quantity, 'kpi');
    const campaignArea = line.campaignArea ? roundQty(roundQty(line.campaignArea * roundQty(before + quantity) / line.quantity) - roundQty(line.campaignArea * before / line.quantity)) : 0;
    const campaignAreaBonus = returnedShare(line, before, quantity, 'campaignAreaBonus');
    const bonusRestored = returnedShare(line, before, quantity, 'bonusUsed');
    const bonusReversed = returnedShare(line, before, quantity, 'bonusEarn');
    line.returnedQuantity = roundQty(before + quantity);
    if (product.stock + quantity > 1_000_000) fail(422, 'Qoldiq chegaradan oshdi.');
    if (!roll) product.cost = Math.round((product.cost * product.stock + costTotal) / (product.stock + quantity));
    changeStock(product, roll, quantity);
    await product.save({ session });
    lines.push({ line: line._id, product: product._id, name: line.name, quantity, total, costTotal, kpi, campaignArea, campaignAreaBonus, bonusRestored, bonusReversed });
    movements.push({
      product: product._id, roll: roll?._id, rollLabel: roll?.label, type: 'return', quantity,
      stockAfter: product.stock, unitCost: Math.round(costTotal / quantity), actor: req.user._id, actorName: req.user.name,
    });
  }
  return { lines, movements };
}

export async function createReturn(req, res) {
  const outcome = await command(req, Return, 'actor', async (session, token) => {
    const sale = await findSale(req, session);
    if (sale.status !== 'completed') fail(409, 'Savdo to‘liq qaytarilgan.');
    const { items, reason, refundMethod } = req.valid;
    const { lines, movements } = await restoreSaleStock(req, sale, items, session);
    const sum = (field) => lines.reduce((total, line) => total + line[field], 0);
    const amount = sum('total');
    const costTotal = sum('costTotal');
    const kpiTotal = sum('kpi');
    const campaignAreaTotal = roundQty(sum('campaignArea'));
    const campaignAreaBonusTotal = sum('campaignAreaBonus');
    const bonusRestored = sum('bonusRestored');
    const bonusReversed = sum('bonusReversed');
    sale.returnedTotal += amount;
    sale.returnedCost += costTotal;
    sale.returnedKpi += kpiTotal;
    const outstanding = sale.total - sale.returnedTotal;
    const refund = Math.max(0, sale.paid - outstanding);
    if (refund && !refundMethod) fail(422, 'Pulni qaytarish usulini tanlang.');
    if (refund) {
      await recordCash(req, [{ type: 'refund', method: refundMethod, amount: -refund, source: sale._id, note: reason }], session);
    }
    sale.paid -= refund;
    sale.debt = outstanding - sale.paid;
    if (sale.lines.every((line) => line.returnedQuantity === line.quantity)) sale.status = 'returned';
    await sale.save({ session });

    const [result] = await Return.create([{
      ...token, sale: sale._id, saleNumber: sale.number, seller: sale.seller, sellerName: sale.sellerName, actor: req.user._id,
      reason, lines, amount, costTotal, kpiTotal, campaignAreaTotal, campaignAreaBonusTotal, refund, refundMethod: refund ? refundMethod : undefined, bonusRestored, bonusReversed,
    }], { session });
    await StockMovement.insertMany(movements.map((item) => ({ ...item, source: result._id, note: reason })), { session });
    if (sale.customer) {
      await changeBonus({ _id: sale.customer }, sale._id, req.user._id, [
        { type: 'restore', amount: bonusRestored }, { type: 'reverse', amount: -bonusReversed },
      ], session);
    }
    await actorAudit(req, 'sale.return', result._id, { number: sale.number, customerName: sale.customerName,
      items: lines.map(line => `${line.name} — ${line.quantity}`), amount, refund,
      refundMethod: refund ? refundMethod : undefined, reason }, session);
    return result;
  }, returnCosts);
  return finish(req, res, outcome, saleTags);
}

export async function collectDebt(req, res) {
  const outcome = await command(req, CashEntry, 'seller', async (session, token) => {
    const sale = await findSale(req, session, true);
    const { method, amount } = req.valid;
    if (sale.debt < amount) fail(422, 'To‘lov qarz qoldig‘idan ortiq.');
    sale.paid += amount;
    sale.debt -= amount;
    await sale.save({ session });
    const [entry] = await recordCash(req, [{ ...token, type: 'debt_payment', method, amount, source: sale._id }], session);
    await actorAudit(req, 'debt.collect', sale._id, { number: sale.number,
      customerName: sale.debtParty === 'organization' ? sale.organizationName : sale.customerName,
      amount, method, debt: sale.debt }, session);
    return entry;
  });
  return finish(req, res, outcome, debtTags);
}

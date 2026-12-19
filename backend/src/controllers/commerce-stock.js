import { randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import { Campaign, CashEntry, Customer, BonusEntry, Organization, Product, ProductImage, Reservation, Sale, StockMovement, StockPayment, StockCount } from '../models/commerce.js';
import { removeProductImageFile, saveProductImageData, copyProductImageToDisk } from '../utils/product-image-storage.js';
import {
  actorAudit, changeReserved, changeStock, checkAvailability, command, dateRange, fail, finish,
  isAdmin, isOwner, keyOf, listLimit, maxOptions, productCosts, productField, recordCash, releaseExpiredReservations, releaseHold, roundQty, safeMoney,
  searchPattern, serialize, stockLine, syncEmployeePrice, tablePage, tablePageSize, transaction, validateQuantity,
} from '../utils/commerce.js';
import { auditDiff, changed } from '../utils/http.js';
import { productSearchConditions } from '../services/product-search.js';
import { PriceCatalogItem } from '../models/price-catalog.js';
import { Settings } from '../models/management.js';
import { styledWorkbook } from '../services/receipt-excel.js';
import { usdRate } from '../services/exchange-rate.js';

const stockTags = ['Products', 'Stock', 'Reservations', 'Dashboard', 'Reports', 'Payables'];
const depositTags = ['Reservations', 'Cash', 'Reports', 'Dashboard'];
const customerTags = ['Customers', 'Sales', 'Debts', 'Reservations', 'Dashboard'];
const campaignTags = ['Campaigns', 'Sales', 'Products', 'Dashboard'];

async function saveProductImage(value, current, session) {
  if (!Object.hasOwn(value, 'imageData')) return null;
  const { imageData } = value;
  delete value.imageData;
  value.image = '';
  if (imageData !== null) {
    value.image = await saveProductImageData(imageData);
  }
  const previousPath = current?.image || '';
  const previous = previousPath.match(/^product-images\/([a-f0-9]{24})$/i)?.[1];
  if (previous) await ProductImage.deleteOne({ _id: previous }).session(session);
  return previousPath;
}

async function expire(req) {
  if (await releaseExpiredReservations()) changed(req, [...stockTags, 'Audit']);
}

export async function products(req, res) {
  await expire(req);
  const filter = isAdmin(req) || req.user.role === 'warehouse' ? {} : { active: true };
  const query = Product.find(filter).sort({ name: 1, _id: 1 }).collation({ locale: 'en', strength: 2, numericOrdering: true });
  if (isAdmin(req)) query.select(productCosts);
  res.json((await query.lean()).map((item) => serialize(item, req, 'product')));
}

export const defaultRemnantMeters = 3;
const rollUnits = ['metr', 'kg'];

// Rulon kartochkasi: har bir rulon uchun kirim, sotuv, qaytarish, sanoq va qoldiq harakat jurnalidan hisoblanadi.
export async function productRolls(req, res) {
  const admin = isAdmin(req);
  const product = await Product.findById(req.params.id).select(admin ? productCosts : '').lean();
  if (!product) fail(404, 'Mahsulot topilmadi.');
  const [settings, rows] = await Promise.all([
    Settings.findById('shop').select('rollRemnantMeters').lean(),
    rollUnits.includes(product.unit) ? StockMovement.aggregate([
      { $match: { product: product._id, roll: { $exists: true, $ne: null } } },
      { $group: { _id: { roll: '$roll', type: '$type' }, quantity: { $sum: '$quantity' }, first: { $min: '$createdAt' }, last: { $max: '$createdAt' } } },
    ]) : [],
  ]);
  const remnantLimit = settings?.rollRemnantMeters ?? defaultRemnantMeters;
  const ledger = new Map();
  for (const { _id, quantity, first, last } of rows) {
    const key = String(_id.roll);
    const entry = ledger.get(key) ?? { receipt: 0, sale: 0, return: 0, count: 0, promotion: 0, first: null, last: null };
    if (_id.type === 'promotion_out' || _id.type === 'promotion_in') entry.promotion = roundQty(entry.promotion + quantity);
    else entry[_id.type] = roundQty(entry[_id.type] + quantity);
    entry.first = !entry.first || first < entry.first ? first : entry.first;
    entry.last = !entry.last || last > entry.last ? last : entry.last;
    ledger.set(key, entry);
  }
  const rolls = (product.rolls ?? []).map((roll) => {
    const entry = ledger.get(String(roll._id));
    const stock = roundQty(roll.stock ?? 0);
    const reserved = roundQty(roll.reserved ?? 0);
    const expected = entry ? roundQty(entry.receipt + entry.sale + entry.return + entry.count + entry.promotion) : null;
    const state = stock <= 0 ? 'empty' : product.unit === 'metr' && stock <= remnantLimit ? 'remnant' : 'active';
    return {
      _id: roll._id, label: roll.label, baleWeight: roll.baleWeight, stock, reserved, available: roundQty(stock - reserved), state,
      received: entry?.receipt ?? 0, sold: roundQty(-(entry?.sale ?? 0)), returned: entry?.return ?? 0, adjusted: entry?.count ?? 0,
      moved: entry?.promotion ?? 0, receivedAt: entry?.first ?? null, lastMovementAt: entry?.last ?? null,
      // Jurnal qoldiqqa mos kelmasa, rulon tarixi to‘liq emas yoki qoldiq qo‘lda o‘zgargan.
      mismatch: expected !== null && Math.abs(expected - stock) > 0.0005,
      ...(admin && roll.cost != null ? { cost: roll.cost } : {}),
    };
  }).sort((a, b) => (a.state === 'empty') - (b.state === 'empty') || String(a.receivedAt ?? '').localeCompare(String(b.receivedAt ?? '')) || a.label.localeCompare(b.label, 'en', { numeric: true }));
  res.json({ product: { _id: product._id, name: product.name, unit: product.unit, width: product.width, stock: roundQty(product.stock ?? 0) }, remnantLimit, rolls });
}

export async function rollMovements(req, res) {
  const rows = await StockMovement.find({ product: req.params.id, roll: req.params.roll })
    .sort({ createdAt: -1 }).limit(200).select('type quantity stockAfter actorName createdAt receivedAt source cancelledAt note').lean();
  res.json(rows);
}

async function productPageFilter(req) {
  const filter = isAdmin(req) || req.user.role === 'warehouse' ? {} : { active: true };
  const { search = '', status = 'all', stock = 'all', type = 'all', bonus = 'all', promotion = 'all', category = 'all' } = req.query;
  if ([search, status, stock, type, bonus, promotion, category].some((value) => typeof value !== 'string')) fail(422, 'Filtr qiymati noto‘g‘ri.');
  if (!['all', 'active', 'inactive'].includes(status) || !['all', 'available', 'empty', 'low'].includes(stock)
    || !['all', 'carpet', 'dona', 'metr', 'kg'].includes(type) || !['all', 'yes', 'no'].includes(bonus)
    || !['all', 'active', 'regular'].includes(promotion)) fail(422, 'Filtr qiymati noto‘g‘ri.');
  if (search.length > 120) fail(422, 'Qidiruv matni juda uzun.');
  if (category !== 'all' && !mongoose.isValidObjectId(category)) fail(422, 'Kategoriya noto‘g‘ri.');
  if (status === 'inactive' && !isAdmin(req) && req.user.role !== 'warehouse') {
    return null;
  }
  if (status !== 'all') filter.active = status === 'active';
  if (type !== 'all') filter.unit = type === 'carpet' ? { $ne: 'kg' } : type;
  if (category !== 'all') filter.category = new mongoose.Types.ObjectId(category);
  if (bonus !== 'all') filter.bonusEligible = bonus === 'yes';
  if (promotion === 'regular') filter.promotionPiece = { $ne: true };
  if (promotion === 'active') filter._id = { $in: (await Campaign.distinct('products', activeCampaignFilter())).map(id => new mongoose.Types.ObjectId(id)) };
  if (stock !== 'all') {
    const available = { $subtract: ['$stock', '$reserved'] };
    filter.$expr = stock === 'available' ? { $gt: [available, 0] }
      : stock === 'empty' ? { $lte: [available, 0] }
        : { $and: [{ $gt: [available, 0] }, { $lte: [available, '$lowStock'] }] };
  }
  const term = search.trim();
  if (term) {
    const categories = await PriceCatalogItem.find({}, { name: 1 }).lean();
    filter.$and = productSearchConditions(term, categories);
  }
  return filter;
}

function productSizeSort() {
  return [
    { $lookup: { from: PriceCatalogItem.collection.name, localField: 'category', foreignField: '_id', as: 'categoryItem' } },
    { $addFields: {
      categoryMissing: { $eq: [{ $size: '$categoryItem' }, 0] },
      categorySort: { $ifNull: [{ $arrayElemAt: ['$categoryItem.name', 0] }, ''] },
      sizeSort: { $multiply: [{ $ifNull: ['$width', 0] }, { $ifNull: ['$length', 1] }] },
    } },
    { $sort: { categoryMissing: 1, categorySort: 1, name: 1, sizeSort: -1, width: -1, length: -1, _id: 1 } },
  ];
}

function productPagePipeline(filter) {
  return [
    { $match: filter },
    ...productSizeSort(),
  ];
}

export async function productPage(req, res) {
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10_000) fail(422, 'Sahifa raqami noto‘g‘ri.');
  const filter = await productPageFilter(req);
  if (!filter) return res.json({ items: [], nextPage: null });
  const pageSize = 50;
  const rows = await Product.aggregate([
    { $match: filter },
    ...productSizeSort(),
    { $skip: (page - 1) * pageSize }, { $limit: pageSize + 1 },
    { $project: { sizeSort: 0, categoryMissing: 0, categorySort: 0, categoryItem: 0 } },
  ]).collation({ locale: 'en', strength: 2, numericOrdering: true });
  res.json({ items: rows.slice(0, pageSize).map((item) => serialize(item, req, 'product')), nextPage: rows.length > pageSize ? page + 1 : null });
}

export async function exportProducts(req, res) {
  await expire(req);
  const filter = await productPageFilter(req);
  const products = filter ? await Product.aggregate(productPagePipeline(filter)).collation({ locale: 'en', strength: 2, numericOrdering: true }) : [];
  const admin = isAdmin(req);
  const exchange = admin ? await usdRate() : null;
  const headers = ['№', 'Kategoriya', 'Mahsulot', 'Shtrix-kod', 'Rangi', 'Eni (m)', '×', 'Bo‘yi (m)', 'Turi', 'Qoldiq', 'Bron', 'Mavjud', 'Jami m²', ...(admin ? ['Tan narxi (USD)'] : []), 'Sotuv narxi', 'Holat'];
  const rows = [{ values: ['Mahsulotlar · filtr natijasi'], style: 1 }, { values: [], style: 0 }, { values: headers, style: 2 }];
  let costValue = 0;
  let categoryKey = null;
  let categoryName = '';
  let categoryArea = 0;
  let categoryCost = 0;
  function addCategoryTotal() {
    if (categoryKey === null) return;
    const values = Array(headers.length).fill('');
    values[9] = `${categoryName} — jami`;
    values[12] = Math.round(categoryArea * 1000) / 1000;
    if (admin) values[13] = Math.round(categoryCost / exchange.rate * 100) / 100;
    rows.push({ values, style: 8, rightLabel: { from: 9, to: 11 } });
  }
  for (const [index, product] of products.entries()) {
    const category = product.categoryItem?.[0];
    const nextCategoryKey = String(product.category ?? category?._id ?? category?.name ?? 'kategoriyasiz');
    if (categoryKey !== nextCategoryKey) {
      if (categoryKey !== null) { addCategoryTotal(); rows.push({ values: [] }); }
      categoryKey = nextCategoryKey;
      categoryName = category?.name ?? 'Kategoriyasiz';
      categoryArea = 0;
      categoryCost = 0;
    }
    const stock = Number(product.stock) || 0;
    const rollCount = product.unit === 'metr' ? (product.rolls ?? []).filter(roll => Number(roll.stock) > 0).length : stock;
    const reserved = Number(product.reserved) || 0;
    const available = stock - reserved;
    const length = product.unit === 'metr' ? stock : product.length;
    const area = product.unit === 'kg' ? '' : product.unit === 'metr' ? Number(product.width) * available : product.unit === 'dona' ? Number(product.width) * Number(product.length) * available : available;
    const salePrice = product.promotionPiece ? category?.promotionSquareMeterPrice ?? product.employeePrice ?? product.price : category
      ? product.unit === 'metr' && category.meterPrice != null ? category.meterPrice : category.squareMeterPrice
      : product.employeePrice ?? product.price;
    if (Number.isFinite(area)) categoryArea += area;
    if (admin && Number.isFinite(product.cost)) {
      const value = product.cost * stock;
      categoryCost += value;
      costValue += value;
    }
    rows.push({ values: [index + 1, category?.name ?? '', product.name, product.barcode ?? '', product.color ?? '', product.width ?? '',
      product.width && length ? '×' : '', length ?? '', product.unit === 'metr' ? 'Metr' : product.unit === 'dona' ? 'Dona' : product.unit === 'kg' ? 'kg' : 'm²',
      rollCount, reserved, available, Number.isFinite(area) ? Math.round(area * 1000) / 1000 : '', ...(admin ? [Number.isFinite(product.cost) ? Math.round(product.cost / exchange.rate * 100) / 100 : ''] : []), salePrice ?? '', product.active === false ? 'Arxiv' : 'Faol'], style: 0 });
  }
  addCategoryTotal();
  if (admin) {
    rows.push({ values: [] });
    const values = Array(headers.length).fill('');
    values[10] = 'Barcha tannarx (USD)';
    values[13] = Math.round(costValue / exchange.rate * 100) / 100;
    rows.push({ values, style: 8, rightLabel: { from: 10, to: 12 } });
  }
  const widths = [6, Math.min(38, Math.max(28, ...products.map(product => (product.categoryItem?.[0]?.name?.length ?? 0) + 3))), 30, 14, 18, 12, 4, 12, 10, 12, 12, 12, 15, ...(admin ? [17] : []), 17, 11];
  const centerColumns = [0, 3, 5, 6, 7, 9, 10, 11, 12, 13, ...(admin ? [14] : [])];
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('SAG-mahsulotlar.xlsx')
    .send(styledWorkbook(rows, widths, 'Mahsulotlar', { naturalNumbers: true, centerColumns }));
}

export async function createProduct(req, res) {
  const value = { ...req.valid };
  if (value.category && !await PriceCatalogItem.exists({ _id: value.category })) fail(422, 'Kategoriya topilmadi.');
  const manualBarcode = Boolean(value.barcode);
  value.employeePriceMode ??= 'fixed';
  value.employeePriceValue ??= value.price;
  value.employeePrice = value.employeePriceMode === 'fixed'
    ? value.employeePriceValue
    : Math.round((value.cost || 0) * (100 + value.employeePriceValue) / 100);
  value.price = value.employeePrice;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (!manualBarcode) value.barcode = String(randomInt(0, 10_000)).padStart(4, '0');
    try {
      const product = await transaction(async (session) => {
        const fields = { ...value };
        await saveProductImage(fields, null, session);
        const [created] = await Product.create([fields], { session });
        await actorAudit(req, 'product.create', created._id, { name: created.name, barcode: created.barcode,
          width: created.width, length: created.length, unit: created.unit, cost: created.cost, price: created.price }, session);
        return created;
      });
      return finish(req, res, { result: product, created: true }, stockTags, 'product');
    } catch (error) {
      if (!manualBarcode && error.code === 11000 && error.keyPattern?.barcode) continue;
      throw error;
    }
  }
  fail(409, 'Bo‘sh 4 xonali shtrix-kod topilmadi.');
}

export async function updateProduct(req, res) {
  let previousImagePath = '';
  const product = await transaction(async (session) => {
    const current = await Product.findById(req.params.id).select(productCosts).session(session);
    if (!current) fail(404, 'Mahsulot topilmadi.');
    const wasActive = current.active !== false;
    const before = current.toObject();
    const value = { ...req.valid };
    if (value.category && !await PriceCatalogItem.exists({ _id: value.category }).session(session)) fail(422, 'Kategoriya topilmadi.');
    if (value.unit && value.unit !== current.unit) {
      const hasMovements = current.stock || current.reserved || await StockMovement.exists({ product: current._id }).session(session);
      if (hasMovements) fail(409, 'Ombor tarixi bor mahsulotning o‘lchov birligini o‘zgartirib bo‘lmaydi.');
    }
    if (value.active === false && current.reserved) fail(409, 'Bron qilingan mahsulotni arxivlab bo‘lmaydi.');
    if ('barcode' in value && !value.barcode) fail(422, 'Shtrix-kod 4 ta raqamdan iborat bo‘lsin.');
    previousImagePath = await saveProductImage(value, current, session) || '';
    current.set(value);
    if (current.unit === 'kg' && 'cost' in value && value.cost !== before.cost) {
      for (const roll of current.rolls) if (roll.stock > 0) roll.cost = value.cost;
    }
    if ('employeePriceMode' in value || 'employeePriceValue' in value || 'price' in value || 'cost' in value) {
      if (current.employeePriceMode === 'fixed' && !('employeePriceValue' in value) && !current.employeePriceValue) current.employeePriceValue = current.price;
      syncEmployeePrice(current);
    }
    await current.save({ session });
    const action = 'active' in value && value.active !== wasActive
      ? value.active ? 'product.restore' : 'product.archive'
      : 'product.update';
    const diff = auditDiff(before, current.toObject(), Object.keys(value));
    const imageChanged = before.image !== current.image;
    if (imageChanged) delete diff.unchanged;
    await actorAudit(req, action, current._id, { name: current.name, ...diff,
      ...(imageChanged ? { imageChanged: true } : {}) }, session);
    return current;
  });
  if (previousImagePath && previousImagePath !== product.image) await removeProductImageFile(previousImagePath);
  changed(req, [...stockTags, 'Audit']);
  res.json(serialize(product, req, 'product'));
}

export function allocatePromotionRolls(product, quantity) {
  let remaining = quantity;
  const allocations = [];
  for (const roll of product.rolls) {
    const available = roundQty(roll.stock - roll.reserved);
    if (available <= 0) continue;
    const taken = roundQty(Math.min(available, remaining));
    allocations.push({ roll, quantity: taken, cost: roll.cost ?? product.cost ?? 0 });
    remaining = roundQty(remaining - taken);
    if (remaining <= 0) break;
  }
  if (remaining > 0) fail(409, 'Rulonlarning erkin qoldig‘i yetarli emas.');
  return allocations;
}

export async function createPromotionPiece(req, res) {
  const { quantity } = req.valid;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const piece = await transaction(async (session) => {
        const source = await Product.findById(req.params.id).select(productCosts).session(session);
        if (!source || !source.active || !['metr', 'dona'].includes(source.unit) || source.promotionPiece) fail(422, 'Faol mahsulotni tanlang.');
        const isRoll = source.unit === 'metr';
        if (isRoll && !(source.width > 0)) fail(422, 'Rulon eni kiritilmagan.');
        if (!isRoll && (!(source.width > 0) || !(source.length > 0))) fail(422, 'Donali mahsulot uchun en va bo‘y kiritilmagan. 1 m² narxini hisoblash uchun o‘lcham kerak.');
        if (!isRoll && !Number.isInteger(quantity)) fail(422, 'Donali mahsulot miqdori butun son bo‘lishi kerak.');
        checkAvailability(source, undefined, quantity);
        const allocations = isRoll ? allocatePromotionRolls(source, quantity)
          : [{ roll: undefined, quantity, cost: source.cost ?? 0 }];
        const category = source.category && await PriceCatalogItem.findById(source.category).session(session);
        if (!category) fail(422, 'Mahsulot kategoriyasi topilmadi. Avval mahsulotga kategoriya belgilang.');
        const price = category.promotionSquareMeterPrice;
        if (price == null) fail(422, 'Kategoriya uchun 1 m² aksiya narxini Narxlar bo‘limida kiriting.');
        const cost = Math.round(allocations.reduce((sum, item) => sum + item.cost * item.quantity, 0) / quantity);
        const pieceName = source.name;
        let image = source.image;
        if (image) image = await copyProductImageToDisk(image, ProductImage, session);
        const [created] = await Product.create([{
          barcode: String(randomInt(0, 10_000)).padStart(4, '0'), name: pieceName,
          image, color: source.color, width: source.width, length: source.length, unit: source.unit, category: source.category,
          cost, stock: quantity, sourceProduct: source._id, promotionPiece: true,
          bonusEligible: source.bonusEligible, lowStock: source.lowStock,
          employeePriceMode: 'fixed', employeePriceValue: price, employeePrice: price, price,
          rolls: isRoll ? allocations.map((item) => ({ label: item.roll.label, cost: item.cost, stock: item.quantity })) : [],
        }], { session });
        const movements = [];
        let destinationStock = 0;
        for (const [index, allocation] of allocations.entries()) {
          changeStock(source, allocation.roll, -allocation.quantity);
          destinationStock = roundQty(destinationStock + allocation.quantity);
          movements.push({ product: source._id, productName: source.name, productUnit: source.unit,
            roll: allocation.roll?._id, rollLabel: allocation.roll?.label, type: 'promotion_out', quantity: -allocation.quantity,
            stockAfter: source.stock, unitCost: allocation.cost, source: created._id,
            actor: req.user._id, actorName: req.user.name });
          movements.push({ product: created._id, productName: created.name, productUnit: created.unit,
            roll: created.rolls[index]?._id, rollLabel: created.rolls[index]?.label, type: 'promotion_in', quantity: allocation.quantity,
            stockAfter: destinationStock, unitCost: allocation.cost, source: source._id,
            actor: req.user._id, actorName: req.user.name });
        }
        await source.save({ session });
        await Campaign.create([{
          name: `${pieceName} aksiyasi`.slice(0, 120), products: [created._id],
          discountPercent: 0, startAt: new Date(), active: true,
        }], { session });
        await StockMovement.create(movements, { session, ordered: true });
        await actorAudit(req, 'product.promotion-piece', created._id,
          { source: source.name, name: created.name, unit: source.unit, quantity, width: created.width, price, category: source.category }, session);
        return created;
      });
      changed(req, [...stockTags, ...campaignTags, 'Audit']);
      return res.status(201).json(serialize(piece, req, 'product'));
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.barcode) continue;
      throw error;
    }
  }
  fail(409, 'Bo‘sh 4 xonali shtrix-kod topilmadi.');
}

export async function stockMovements(req, res) {
  const query = StockMovement.find(dateRange(req)).sort({ createdAt: -1 }).limit(listLimit(req)).populate('product', productField);
  if (isAdmin(req)) query.select('+unitCost +totalCost +paidAmount');
  res.json((await query.lean()).map((item) => serialize(item, req)));
}

export async function stockPayables(req, res) {
  const [items, totals] = await Promise.all([
    StockMovement.find({ type: 'receipt', procurement: { $exists: false }, cancelledAt: { $exists: false } }).select('+unitCost +totalCost +paidAmount').sort({ receivedAt: -1, createdAt: -1 }).limit(listLimit(req)).populate('product', productField).lean(),
    StockMovement.aggregate([
      { $match: { type: 'receipt', procurement: { $exists: false }, cancelledAt: { $exists: false }, totalCost: { $exists: true } } },
      { $group: { _id: null, totalCost: { $sum: '$totalCost' }, totalPaid: { $sum: '$paidAmount' } } },
    ]),
  ]);
  res.json({ items: items.map((item) => ({ ...serialize(item, req), debt: Math.max(0, (item.totalCost || 0) - (item.paidAmount || 0)) })),
    totalCost: totals[0]?.totalCost || 0, totalPaid: totals[0]?.totalPaid || 0,
    totalDebt: (totals[0]?.totalCost || 0) - (totals[0]?.totalPaid || 0) });
}

export async function stockPayments(req, res) {
  const receipt = await StockMovement.exists({ _id: req.params.id, type: 'receipt' });
  if (!receipt) fail(404, 'Kirim topilmadi.');
  res.json(await StockPayment.find({ receipt: req.params.id }).sort({ paidAt: -1, createdAt: -1 }).lean());
}

export async function stockCounts(req, res) {
  res.json(await StockCount.find().sort({ createdAt: -1 }).limit(listLimit(req)).populate('lines.product', productField).lean());
}

export async function createStockCount(req, res) {
  const result = await transaction(async (session) => {
    const lines = [];
    const auditItems = [];
    const seen = new Set();
    for (const line of req.valid.lines) {
      const { product, roll } = await stockLine(line, session, { active: false });
      const key = keyOf(product._id, roll?._id);
      if (seen.has(key)) fail(422, 'Mahsulot yoki rulon ikki marta kiritilgan.');
      seen.add(key);
      lines.push({ ...line, rollLabel: roll?.label, stockAtCount: roll ? roll.stock : product.stock });
      auditItems.push(`${product.name} — ${roll ? roll.stock : product.stock} → ${line.quantity}`);
    }
    if (lines.some((line) => line.quantity !== line.stockAtCount) && !req.valid.note) {
      fail(422, 'Qoldiq farqi sababini izohda kiriting.');
    }
    const [count] = await StockCount.create([{
      lines, actor: req.user._id, actorName: req.user.name, note: req.valid.note,
    }], { session });
    await actorAudit(req, 'stock.count.create', count._id, { lines: lines.length, note: count.note,
      items: auditItems }, session);
    return count;
  });
  await result.populate('lines.product', productField);
  return finish(req, res, { result, created: true }, ['Stock', 'Dashboard']);
}

export async function approveStockCount(req, res) {
  await expire(req);
  const result = await transaction(async (session) => {
    const count = await StockCount.findById(req.params.id).session(session);
    if (!count) fail(404, 'Sanoq topilmadi.');
    if (count.status !== 'pending') fail(409, 'Sanoq allaqachon ko‘rib chiqilgan.');
    const auditItems = [];
    for (const line of count.lines) {
      const { product, roll } = await stockLine(line, session, { active: false });
      auditItems.push(`${product.name} — ${line.stockAtCount} → ${line.quantity}`);
      const current = roll || product;
      if (current.stock !== line.stockAtCount) fail(409, `${product.name} qoldig‘i o‘zgargan. Yangi sanoq kiriting.`);
      if (line.quantity < current.reserved) fail(409, `${product.name} qoldig‘i bron miqdoridan past.`);
      const difference = roundQty(line.quantity - current.stock);
      if (product.stock + difference > 1_000_000) fail(422, 'Qoldiq chegaradan oshdi.');
      line.difference = difference;
      if (difference === 0) continue;
      const unitCost = roll?.cost ?? product.cost;
      changeStock(product, roll, difference);
      await product.save({ session });
      await StockMovement.create([{
        product: product._id, roll: roll?._id, rollLabel: roll?.label, type: 'count', quantity: difference, stockAfter: product.stock,
        unitCost, actor: req.user._id, actorName: req.user.name, source: count._id, note: count.note,
      }], { session });
    }
    count.status = 'approved';
    count.approvedBy = req.user._id;
    count.approvedAt = new Date();
    await count.save({ session });
    await actorAudit(req, 'stock.count.approve', count._id, { lines: count.lines.length, note: count.note, status: count.status,
      items: auditItems }, session);
    return count;
  });
  await result.populate('lines.product', productField);
  changed(req, [...stockTags, 'Audit']);
  res.json(result);
}

export async function cancelStockCount(req, res) {
  const result = await transaction(async (session) => {
    const count = await StockCount.findOneAndUpdate({ _id: req.params.id, status: 'pending' }, { status: 'cancelled' }, { new: true, session });
    if (!count) fail(409, 'Sanoq topilmadi yoki allaqachon ko‘rib chiqilgan.');
    const productNames = new Map((await Product.find({ _id: { $in: count.lines.map(line => line.product) } }).select('name').session(session).lean())
      .map(product => [String(product._id), product.name]));
    await actorAudit(req, 'stock.count.cancel', count._id, { lines: count.lines.length, note: count.note,
      reason: req.valid.reason, status: count.status,
      items: count.lines.map(line => `${productNames.get(String(line.product)) || 'O‘chirilgan mahsulot'} — ${line.quantity}`) }, session);
    return count;
  });
  await result.populate('lines.product', productField);
  changed(req, [...stockTags, 'Audit']);
  res.json(result);
}

export async function reservations(req, res) {
  await expire(req);
  res.json(await Reservation.find(isAdmin(req) ? {} : { seller: req.user._id }).sort({ createdAt: -1 }).limit(listLimit(req))
    .populate('customer', 'name phone').populate('lines.product', productField).lean());
}

export async function createReservation(req, res) {
  await expire(req);
  const outcome = await command(req, Reservation, 'seller', async (session, token) => {
    const { expiresAt, note, deposit } = req.valid;
    if (expiresAt <= new Date()) fail(422, 'Bron muddati kelajakda bo‘lishi kerak.');
    const customer = await Customer.findById(req.valid.customer).session(session);
    if (!customer) fail(404, 'Mijoz topilmadi.');
    const campaigns = deposit ? await Campaign.find({
      ...activeCampaignFilter(), products: { $in: req.valid.lines.map((line) => line.product) },
    }).sort(campaignPriority).session(session) : [];
    const lines = [];
    const seen = new Set();
    let estimate = 0;
    for (const line of req.valid.lines) {
      const { product, roll } = await stockLine(line, session, { resolveRoll: true });
      if (product.unit === 'kg' && Math.abs(line.quantity / (roll?.baleWeight || 25) - Math.round(line.quantity / (roll?.baleWeight || 25))) > 0.000001) fail(422, 'Paxta faqat butun to‘y bilan band qilinadi.');
      if (deposit) {
        const campaign = campaigns.find((item) => item.products.some((id) => id.equals(product._id)));
        const price = Math.round((product.employeePrice ?? product.price) * (100 - (campaign?.discountPercent ?? 0)) / 100);
        estimate = safeMoney(estimate + Math.round(price * line.quantity));
      }
      const key = keyOf(product._id, roll?._id);
      if (seen.has(key)) fail(422, 'Mahsulot yoki rulon ikki marta kiritilgan.');
      seen.add(key);
      checkAvailability(product, roll, line.quantity);
      changeReserved(product, roll, line.quantity);
      await product.save({ session });
      lines.push({ product: product._id, name: product.name, roll: roll?._id, rollLabel: roll?.label, quantity: line.quantity });
    }
    if (deposit && deposit.amount > estimate) fail(422, 'Avans bron narxidan ortiq.');
    const [reservation] = await Reservation.create([{
      ...token, customer: customer._id, customerName: customer.name, lines, expiresAt, note, deposit,
      seller: req.user._id, sellerName: req.user.name,
    }], { session });
    if (deposit) await recordCash(req, [{ ...deposit, type: 'reservation_deposit', source: reservation._id }], session);
    await actorAudit(req, 'reservation.create', reservation._id, { customerName: customer.name, lines: lines.length,
      items: lines.map(line => `${line.name} — ${line.quantity}`), expiresAt, deposit, note }, session);
    return reservation;
  });
  return finish(req, res, outcome, req.valid.deposit ? [...stockTags, ...depositTags] : stockTags);
}

export async function updateReservation(req, res) {
  await expire(req);
  const result = await transaction(async (session) => {
    const reservation = await Reservation.findById(req.params.id).session(session);
    if (!reservation || (!isAdmin(req) && !isOwner(req, reservation.seller))) fail(404, 'Bron topilmadi.');
    if (reservation.status !== 'active') fail(409, 'Faqat faol bronni tahrirlash mumkin.');
    const before = { customerName: reservation.customerName, lines: reservation.lines.length, expiresAt: reservation.expiresAt,
      note: reservation.note, items: reservation.lines.map(line => `${line.name} — ${line.quantity}`) };
    const { customer, lines: requestedLines, expiresAt, note } = req.valid;
    if (expiresAt <= new Date()) fail(422, 'Bron muddati kelajakda bo‘lishi kerak.');
    const client = await Customer.findById(customer).session(session);
    if (!client) fail(404, 'Mijoz topilmadi.');
    const products = new Map();
    async function getProduct(id) {
      const key = String(id);
      if (!products.has(key)) {
        const product = await Product.findById(id).select(productCosts).session(session);
        if (!product) fail(404, 'Mahsulot topilmadi.');
        products.set(key, product);
      }
      return products.get(key);
    }
    for (const line of reservation.lines) {
      const product = await getProduct(line.product);
      const roll = line.roll ? product.rolls.id(line.roll) : undefined;
      changeReserved(product, roll, -line.quantity);
    }
    const seen = new Set();
    const lines = [];
    for (const line of requestedLines) {
      const product = await getProduct(line.product);
      if (!product.active) fail(404, 'Mahsulot faol emas.');
      validateQuantity(product, line.quantity);
      const roll = ['metr', 'kg'].includes(product.unit) ? product.rolls.id(line.roll) : undefined;
      if (['metr', 'kg'].includes(product.unit) && !roll) fail(422, `${product.name} uchun rulonni tanlang.`);
      if (!['metr', 'kg'].includes(product.unit) && line.roll) fail(422, 'Bu mahsulot rulon bilan hisoblanmaydi.');
      if (product.unit === 'kg' && Math.abs(line.quantity / (roll?.baleWeight || 25) - Math.round(line.quantity / (roll?.baleWeight || 25))) > 0.000001) fail(422, 'Paxta faqat butun to‘y bilan band qilinadi.');
      const key = keyOf(product._id, roll?._id);
      if (seen.has(key)) fail(422, 'Mahsulot yoki rulon ikki marta kiritilgan.');
      seen.add(key);
      checkAvailability(product, roll, line.quantity);
      changeReserved(product, roll, line.quantity);
      lines.push({ product: product._id, name: product.name, roll: roll?._id, rollLabel: roll?.label, quantity: line.quantity });
    }
    for (const product of products.values()) await product.save({ session });
    reservation.set({ customer: client._id, customerName: client.name, lines, expiresAt, note });
    await reservation.save({ session });
    const after = { customerName: reservation.customerName, lines: reservation.lines.length, expiresAt: reservation.expiresAt,
      note: reservation.note, items: reservation.lines.map(line => `${line.name} — ${line.quantity}`) };
    await actorAudit(req, 'reservation.update', reservation._id, { before, after }, session);
    return reservation;
  });
  await result.populate('customer', 'name phone');
  await result.populate('lines.product', productField);
  changed(req, [...stockTags, 'Audit']);
  res.json(result);
}

export async function refundReservationDeposit(req, res) {
  await expire(req);
  const outcome = await command(req, CashEntry, 'seller', async (session, token) => {
    const reservation = await Reservation.findById(req.params.id).session(session);
    if (!reservation || (!isAdmin(req) && !isOwner(req, reservation.seller))) fail(404, 'Bron topilmadi.');
    if (!['cancelled', 'expired'].includes(reservation.status)) fail(409, 'Avans faqat bekor qilingan yoki muddati o‘tgan bronda qaytariladi.');
    if (!reservation.deposit || reservation.depositRefundedAt) fail(409, 'Qaytariladigan avans yo‘q.');
    const method = req.valid.method ?? reservation.deposit.method;
    const amount = reservation.deposit.amount;
    reservation.set({ depositRefundedAt: new Date(), depositRefundedBy: req.user._id, depositRefundMethod: method });
    await reservation.save({ session });
    const [entry] = await recordCash(req, [{
      ...token, type: 'reservation_refund', method, amount: -amount, source: reservation._id,
    }], session);
    await actorAudit(req, 'reservation.refund', reservation._id, { customerName: reservation.customerName, method, amount }, session);
    return entry;
  });
  return finish(req, res, outcome, depositTags);
}

export async function cancelReservation(req, res) {
  await expire(req);
  const result = await transaction(async (session) => {
    const reservation = await Reservation.findById(req.params.id).session(session);
    if (!reservation || (!isAdmin(req) && !isOwner(req, reservation.seller))) fail(404, 'Bron topilmadi.');
    if (reservation.status !== 'active') fail(409, 'Bron faol emas.');
    await releaseHold(reservation, 'cancelled', session);
    await actorAudit(req, 'reservation.cancel', reservation._id, { customerName: reservation.customerName,
      lines: reservation.lines.length, items: reservation.lines.map(line => `${line.name} — ${line.quantity}`),
      deposit: reservation.deposit, status: reservation.status, reason: req.valid.reason }, session);
    return reservation;
  });
  changed(req, [...stockTags, 'Audit']);
  res.json(result);
}

export async function customers(req, res) {
  res.json(await Customer.find().sort({ name: 1, _id: 1 }).limit(maxOptions).lean());
}

export async function customersPage(req, res) {
  const page = tablePage(req);
  const search = searchPattern(req);
  const filter = search ? { $or: [{ name: search }, { phone: search }] } : {};
  const [items, total] = await Promise.all([
    Customer.find(filter).sort({ name: 1, _id: 1 }).skip((page - 1) * tablePageSize).limit(tablePageSize).lean(),
    Customer.countDocuments(filter),
  ]);
  res.json({ items, total, page, pageSize: tablePageSize });
}

export async function organizations(_req, res) {
  res.json(await Organization.find({ active: true }).sort({ name: 1 }).lean());
}

export async function createOrganization(req, res) {
  let organization;
  try {
    organization = await transaction(async (session) => {
      const [created] = await Organization.create([req.valid], { session });
      await actorAudit(req, 'organization.create', created._id, { name: created.name, phone: created.phone }, session);
      return created;
    });
  } catch (error) {
    if (error.code === 11000) fail(409, 'Bu tashkilot allaqachon mavjud.');
    throw error;
  }
  changed(req, ['Organizations', 'Audit']);
  res.status(201).json(organization);
}

export async function saveCustomer(req, res) {
  const result = await transaction(async (session) => {
    const customer = req.params.id ? await Customer.findById(req.params.id).session(session) : new Customer();
    if (!customer) fail(404, 'Mijoz topilmadi.');
    const before = customer.toObject();
    customer.set(req.valid);
    await customer.save({ session });
    await actorAudit(req, req.params.id ? 'customer.update' : 'customer.create', customer._id,
      req.params.id ? { name: customer.name, ...auditDiff(before, customer.toObject(), Object.keys(req.valid)) }
        : { name: customer.name, phone: customer.phone }, session);
    return customer;
  });
  changed(req, [...customerTags, 'Audit']);
  res.status(req.params.id ? 200 : 201).json(result);
}

export async function deleteCustomer(req, res) {
  await transaction(async (session) => {
    const customer = await Customer.findById(req.params.id).session(session);
    if (!customer) fail(404, 'Mijoz topilmadi.');
    const [sale, reservation, bonus] = await Promise.all([
      Sale.exists({ customer: customer._id }).session(session),
      Reservation.exists({ customer: customer._id }).session(session),
      BonusEntry.exists({ customer: customer._id }).session(session),
    ]);
    if (sale || reservation || bonus || customer.bonusBalance) fail(409, 'Bu mijozda savdo, bron yoki bonus tarixi mavjud. Tarixni saqlash uchun mijozni o‘chirib bo‘lmaydi.');
    await Customer.deleteOne({ _id: customer._id }, { session });
    await actorAudit(req, 'customer.delete', customer._id, { name: customer.name, phone: customer.phone }, session);
  });
  changed(req, [...customerTags, 'Audit']);
  res.status(204).end();
}

export async function customerBonuses(req, res) {
  if (!await Customer.exists({ _id: req.params.id })) fail(404, 'Mijoz topilmadi.');
  res.json(await BonusEntry.find({ customer: req.params.id }).sort({ createdAt: -1 }).limit(listLimit(req)).lean());
}

export function activeCampaignFilter(now = new Date()) {
  return { active: true, startAt: { $lte: now }, $or: [{ endAt: null }, { endAt: { $gt: now } }] };
}

export const campaignPriority = { discountPercent: -1, startAt: -1, _id: 1 };
const campaignProductFields = 'name image barcode color width length price employeePrice unit stock reserved active bonusEligible category promotionPiece';

export async function campaigns(req, res) {
  const activeOnly = req.query.active === 'true' || !isAdmin(req);
  res.json(await Campaign.find(activeOnly ? activeCampaignFilter() : {}).sort(activeOnly ? campaignPriority : { startAt: -1 }).populate('products', campaignProductFields).lean());
}

export async function saveCampaign(req, res) {
  const result = await transaction(async (session) => {
    const campaign = req.params.id ? await Campaign.findById(req.params.id).session(session) : new Campaign();
    if (!campaign) fail(404, 'Aksiya topilmadi.');
    const before = campaign.toObject();
    const value = { ...req.valid };
    if (value.products) {
      value.products = [...new Set(value.products)];
      if (await Product.countDocuments({ _id: { $in: value.products } }).session(session) !== value.products.length) fail(404, 'Aksiyadagi mahsulotlardan biri topilmadi.');
    }
    campaign.set(value);
    if (campaign.endAt && campaign.startAt >= campaign.endAt) fail(422, 'Aksiya tugash sanasi boshlanish sanasidan keyin bo‘lishi kerak.');
    await campaign.save({ session });
    const diff = req.params.id ? auditDiff(before, campaign.toObject(), Object.keys(value)) : null;
    const productIds = [...new Set([...(diff?.before?.products || []), ...(diff?.after?.products || []), ...(!req.params.id ? campaign.products.map(String) : [])])];
    const productNames = new Map((productIds.length
      ? await Product.find({ _id: { $in: productIds } }).select('name').session(session).lean() : [])
      .map(product => [String(product._id), product.name]));
    if (diff?.before?.products) diff.before.products = diff.before.products.map(id => productNames.get(id) || 'O‘chirilgan mahsulot');
    if (diff?.after?.products) diff.after.products = diff.after.products.map(id => productNames.get(id) || 'O‘chirilgan mahsulot');
    await actorAudit(req, req.params.id ? 'campaign.update' : 'campaign.create', campaign._id,
      req.params.id ? { name: campaign.name, ...diff } : { name: campaign.name, discountPercent: campaign.discountPercent,
        startAt: campaign.startAt, endAt: campaign.endAt, active: campaign.active,
        items: campaign.products.map(id => productNames.get(String(id)) || 'O‘chirilgan mahsulot') }, session);
    return campaign;
  });
  await result.populate('products', campaignProductFields);
  changed(req, [...campaignTags, 'Audit']);
  res.status(req.params.id ? 200 : 201).json(result);
}

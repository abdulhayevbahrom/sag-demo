import mongoose from 'mongoose';
import { randomInt } from 'node:crypto';
import { Product, ProductImage, StockMovement, StockPayment } from '../../models/commerce.js';
import { saveProductImageData, removeProductImageFile } from '../../utils/product-image-storage.js';
import { PriceCatalogItem } from '../../models/price-catalog.js';
import { ProcurementAction, ReceiptDocument, Supplier, SupplierPayment } from '../../models/procurement.js';
import { actorAudit, changeStock, command, fail, finish, nextRollLabel, productCosts, roundQty, safeMoney, syncEmployeePrice, transaction, validateQuantity } from '../../utils/commerce.js';
import { changed } from '../../utils/http.js';
import { appendUnpaidPurchase } from '../../services/supplier-settlement.js';
import { canCorrectReceiptQuantity } from '../../services/receipt-correction.js';
import { usdRate } from '../../services/exchange-rate.js';
import { logger } from '../../utils/logger.js';
import { receiptWorkbook } from '../../services/receipt-excel.js';
import { checkSupplierRevision, filterId, lockSupplier, notFuture, number, page, receiptAmounts, settle, tags, term, view, who } from './shared.js';

async function receiptFilter(req) {
  const filter = {};
  const dates = {};
  for (const key of ['from', 'to']) {
    const value = req.query[key];
    if (value == null || value === '') continue;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(422, 'Sana noto‘g‘ri.');
    const date = new Date(`${value}T00:00:00+05:00`);
    if (!Number.isFinite(date.getTime()) || new Date(date.getTime() + 5 * 3600000).toISOString().slice(0, 10) !== value) fail(422, 'Sana noto‘g‘ri.');
    dates[key] = date;
  }
  if (dates.from && dates.to && dates.from > dates.to) fail(422, 'Boshlanish sanasi tugash sanasidan keyin bo‘lmasin.');
  if (dates.from || dates.to) {
    filter.receivedAt = {};
    if (dates.from) filter.receivedAt.$gte = dates.from;
    if (dates.to) filter.receivedAt.$lt = new Date(dates.to.getTime() + 86400000);
  }
  if (req.query.kind && !['purchase', 'production'].includes(req.query.kind)) fail(422, 'Kirim turi noto‘g‘ri.');
  if (req.query.kind === 'purchase' || req.query.kind === 'production') filter.kind = req.query.kind;
  if (req.query.status === 'posted' || req.query.status === 'cancelled') filter.status = req.query.status;
  const supplier = filterId(req.query.supplier);
  if (supplier) filter.supplier = supplier;
  const search = term(req);
  if (search) {
    const [supplierIds, categoryIds] = await Promise.all([
      Supplier.distinct('_id', { name: search }),
      PriceCatalogItem.distinct('_id', { name: search }),
    ]);
    const categoryProductIds = categoryIds.length ? await Product.distinct('_id', { category: { $in: categoryIds } }) : [];
    filter.$or = [{ number: search }, { reference: search }, { supplierName: search }, { 'lines.name': search },
      { supplier: { $in: supplierIds } }, { 'lines.product': { $in: categoryProductIds } }];
  }
  const paymentStatus = req.query.paymentStatus ?? '';
  if (!['', 'unpaid', 'partial', 'paid'].includes(paymentStatus)) fail(422, 'To‘lov holati noto‘g‘ri.');
  if (paymentStatus) {
    const settled = { $ifNull: ['$settled', 0] };
    const expressions = {
      unpaid: { $and: [{ $eq: [settled, 0] }, { $gt: ['$total', 0] }] },
      partial: { $and: [{ $gt: [settled, 0] }, { $lt: [settled, '$total'] }] },
      paid: { $gte: [settled, '$total'] },
    };
    filter.$and = [{ kind: 'purchase' }, { status: 'posted' }, { $expr: expressions[paymentStatus] }];
  }
  return filter;
}

export async function receipts(req, res) {
  const filter = await receiptFilter(req);
  const [result, summary, legacyCount, filteredTotals] = await Promise.all([
    page(ReceiptDocument, req, filter, { receivedAt: -1, createdAt: -1, _id: -1 }, undefined, 50,
      { path: 'supplier', select: 'name phone' }),
    ReceiptDocument.aggregate([{ $match: { ...filter, status: 'posted' } }, { $group: { _id: '$kind', total: { $sum: '$total' }, count: { $sum: 1 }, outstanding: { $sum: { $max: [0, { $subtract: ['$total', { $ifNull: ['$settled', 0] }] }] } } } }]),
    StockMovement.countDocuments({ type: 'receipt', procurement: { $exists: false }, cancelledAt: { $exists: false } }),
    ReceiptDocument.aggregate([{ $match: filter }, { $group: { _id: null, total: { $sum: '$total' } } }]),
  ]);
  const productIds = [...new Set(result.items.flatMap(receipt => receipt.lines.map(line => line.product).filter(id => mongoose.isValidObjectId(id)).map(String)))];
  const products = productIds.length ? await Product.find({ _id: { $in: productIds } }).select('category').lean() : [];
  const categoryIds = [...new Set(products.map(product => product.category).filter(id => mongoose.isValidObjectId(id)).map(String))];
  const categories = categoryIds.length ? await PriceCatalogItem.find({ _id: { $in: categoryIds } }).select('name').lean() : [];
  const categoryById = new Map(categories.map(category => [String(category._id), category.name]));
  const categoryByProduct = new Map(products.map(product => [String(product._id), categoryById.get(String(product.category))]));
  result.items = result.items.map(receipt => ({ ...receipt, categoryNames: [...new Set(receipt.lines.map(line => categoryByProduct.get(String(line.product))).filter(Boolean))] }));
  res.json({ ...result, summary, legacyCount, filteredTotal: filteredTotals[0]?.total ?? 0 });
}

export function receiptProductSearchFilters(input) {
  const filters = [];
  const size = input.match(/(\d+(?:[.,]\d+)?)\s*[x×х]\s*(\d+(?:[.,]\d+)?)/i);
  let text = input;
  if (size) {
    filters.push({ 'lines.width': Number(size[1].replace(',', '.')), 'lines.length': Number(size[2].replace(',', '.')) });
    text = text.replace(size[0], ' ');
  }
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const regex = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = { $regex: regex, $options: 'i' };
    const conditions = [{ 'lines.name': pattern }, { 'product.name': pattern }, { 'product.color': pattern }, { 'categoryItem.name': pattern }];
    if (/^\d+(?:[.,]\d+)?$/.test(word)) {
      const value = Number(word.replace(',', '.'));
      conditions.push({ 'lines.width': value }, { 'lines.length': value });
    }
    filters.push({ $or: conditions });
  }
  return filters;
}

export async function receiptProducts(req, res) {
  const pageNumber = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > 100_000) fail(422, 'Sahifa noto‘g‘ri.');
  term(req);
  const searchText = String(req.query.search ?? '').trim().slice(0, 120);
  const match = { status: 'posted' };
  const kind = req.query.kind ?? '';
  if (!['', 'purchase', 'production'].includes(kind)) fail(422, 'Kirim turi noto‘g‘ri.');
  if (kind) match.kind = kind;
  const category = filterId(req.query.category);
  const dates = {};
  for (const key of ['from', 'to']) {
    const value = req.query[key];
    if (value == null || value === '') continue;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(422, 'Sana noto‘g‘ri.');
    const date = new Date(`${value}T00:00:00+05:00`);
    if (!Number.isFinite(date.getTime()) || new Date(date.getTime() + 5 * 3600000).toISOString().slice(0, 10) !== value) fail(422, 'Sana noto‘g‘ri.');
    dates[key] = date;
  }
  if (dates.from && dates.to && dates.from > dates.to) fail(422, 'Boshlanish sanasi tugash sanasidan keyin bo‘lmasin.');
  if (dates.from || dates.to) match.receivedAt = { ...(dates.from ? { $gte: dates.from } : {}), ...(dates.to ? { $lt: new Date(dates.to.getTime() + 86400000) } : {}) };
  const [result] = await ReceiptDocument.aggregate([
    { $unwind: '$lines' }, { $match: match },
    { $lookup: { from: Product.collection.name, localField: 'lines.product', foreignField: '_id', as: 'product' } },
    { $lookup: { from: PriceCatalogItem.collection.name, localField: 'product.category', foreignField: '_id', as: 'categoryItem' } },
    ...(category ? [{ $match: { 'product.category': new mongoose.Types.ObjectId(category) } }] : []),
    ...(searchText ? [{ $match: { $and: receiptProductSearchFilters(searchText) } }] : []),
    { $sort: { receivedAt: -1, createdAt: -1, _id: -1, 'lines._id': 1 } },
    { $facet: {
      items: [{ $skip: (pageNumber - 1) * 50 }, { $limit: 50 }, { $project: {
        _id: '$lines._id', document: '$_id', number: 1, receivedAt: 1, kind: 1, currency: 1, exchangeRate: 1,
        name: '$lines.name', unit: '$lines.unit', width: '$lines.width', length: '$lines.length', rollLabel: '$lines.rollLabel',
        color: { $arrayElemAt: ['$product.color', 0] },
        quantity: '$lines.quantity', cost: '$lines.cost', originalCost: '$lines.originalCost', total: '$lines.total',
        categoryName: { $arrayElemAt: ['$categoryItem.name', 0] },
      } }],
      count: [{ $count: 'total' }],
    } },
  ]);
  res.json({ items: result.items, total: result.count[0]?.total ?? 0, page: pageNumber, pageSize: 50 });
}

export async function receiptDetail(req, res) {
  const document = await ReceiptDocument.findById(req.params.id)
    .populate('supplier', 'name phone').populate({ path: 'lines.product', select: 'name unit color category barcode lowStock image', populate: { path: 'category', select: 'name' } }).lean();
  if (!document) fail(404, 'Kirim hujjati topilmadi.');
  const payments = document.supplier ? await SupplierPayment.find({ supplier: document.supplier._id, 'allocations.document': document._id }).sort({ paidAt: -1 }).lean() : [];
  const legacyPayments = document.legacyReceipt ? await StockPayment.find({ receipt: document.legacyReceipt }).sort({ paidAt: -1 }).lean() : [];
  const paidByPayments = payments.reduce((sum, payment) => sum + payment.allocations.filter(entry => String(entry.document) === String(document._id)).reduce((sum, entry) => sum + entry.amount, 0), 0);
  res.json({ ...view(document), payments: payments.map(view), legacyPayments, openingAdvanceApplied: Math.max(0, document.settled - paidByPayments) });
}

export async function exportReceipt(req, res) {
  const document = await ReceiptDocument.findById(req.params.id).populate('supplier', 'name phone')
    .populate({ path: 'lines.product', select: 'color category', populate: { path: 'category', select: 'name' } }).lean();
  if (!document) fail(404, 'Kirim hujjati topilmadi.');
  const filename = `Gilam-kirim-${String(document.number).replace(/[^a-zA-Z0-9-]/g, '')}.xlsx`;
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(filename).send(receiptWorkbook([document], `Kirim hujjati · ${document.number}`));
}

export async function exportReceipts(req, res) {
  const filter = await receiptFilter(req);
  const documents = await ReceiptDocument.find(filter).sort({ receivedAt: 1, createdAt: 1, _id: 1 }).populate('supplier', 'name phone')
    .populate({ path: 'lines.product', select: 'color category', populate: { path: 'category', select: 'name' } }).lean();
  const from = req.query.from || 'boshi', to = req.query.to || 'hozir';
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(`Gilam-kirimlar-${from}-${to}.xlsx`).send(receiptWorkbook(documents, `Kirimlar · ${from} — ${to}`));
}

export async function createReceipt(req, res) {
  const startedAt = performance.now();
  const timings = {};
  let outcome;
  try {
    const exchange = req.valid.currency === 'USD' ? await usdRate() : null;
    outcome = await command(req, ReceiptDocument, 'actor', async (session, token) => {
    const { lines: input, kind, receivedAt, dueAt, ...rest } = req.valid;
    notFuture(receivedAt, 'Kirim sanasi');
    const supplier = kind === 'purchase' ? await lockSupplier(rest.supplier, session, true) : null;
    if (supplier) checkSupplierRevision(supplier, rest.expectedSupplierRevision);
    timings.supplierMs = Math.round(performance.now() - startedAt);
    const document = new ReceiptDocument({ ...rest, ...token, ...who(req), kind, receivedAt,
      currency: req.valid.currency, exchangeRate: exchange?.rate,
      dueAt: supplier ? dueAt ?? receivedAt : undefined, supplierName: supplier?.name, number: number(kind === 'purchase' ? 'XAR' : 'ICH'), lines: [] });
    let total = 0;
    let originalTotal = 0;
    const seen = new Set();
    for (const entry of input) {
      let product;
      let newProductCreated = false;
      if (entry.newProduct) {
        const data = { ...entry.newProduct, cost: 0 };
        delete data.imageData;
        if (data.unit !== 'kg' && (!data.category || !await PriceCatalogItem.exists({ _id: data.category }).session(session))) fail(422, 'Yangi mahsulot kategoriyasini tanlang.');
        if (!data.barcode) {
          for (let attempt = 0; attempt < 100; attempt++) {
            const candidate = String(randomInt(0, 10_000)).padStart(4, '0');
            if (!await Product.exists({ barcode: candidate }).session(session)) { data.barcode = candidate; break; }
          }
          if (!data.barcode) fail(409, 'Bo‘sh shtrix-kod topilmadi.');
        }
        data.employeePriceMode ??= 'fixed';
        data.employeePriceValue ??= data.price;
        if (entry.newProduct.imageData) {
          data.image = await saveProductImageData(entry.newProduct.imageData);
        }
        product = new Product(data);
        newProductCreated = true;
      } else product = await Product.findOne({ _id: entry.product, active: true }).select(productCosts).session(session);
      if (!product) fail(404, 'Faol mahsulot topilmadi.');
      if ((product.unit === 'kg') !== (req.valid.currency === 'UZS')) fail(422, 'Paxta kirimi so‘mda, gilam kirimi dollarda bo‘lsin.');
      if (product.unit === 'kg' && !entry.baleWeight) fail(422, 'Paxta to‘yining vaznini kiriting.');
      if (product.unit !== 'kg' && entry.baleWeight) fail(422, 'To‘y vazni faqat paxta uchun.');
      const amounts = receiptAmounts(product, entry.quantity, entry.cost, kind, exchange?.rate ?? 1);
      const lineTotal = safeMoney(amounts.total);
      const unitCost = safeMoney(Math.round(lineTotal / entry.quantity));
      const priceBefore = product.price;
      const employeePriceModeBefore = product.employeePriceMode;
      const employeePriceValueBefore = product.employeePriceValue;
      if (entry.price !== undefined) {
        product.employeePriceMode = 'fixed';
        product.employeePriceValue = entry.price;
      }
      validateQuantity(product, entry.quantity);
      const rollLabel = entry.rollLabel?.trim() || nextRollLabel(product);
      const key = `${product._id}:${['metr', 'kg'].includes(product.unit) ? rollLabel.toLocaleLowerCase() : ''}`;
      if (seen.has(key)) fail(422, `${product.name} ikki marta kiritilgan.`);
      seen.add(key);
      let roll;
      if (product.unit === 'metr' || product.unit === 'kg') {
        if (product.rolls.some(roll => roll.label.toLocaleLowerCase() === rollLabel.toLocaleLowerCase())) fail(409, `${product.name}: rulon belgisi band.`);
        roll = product.rolls.create({ label: rollLabel, cost: unitCost, baleWeight: product.unit === 'kg' ? entry.baleWeight : undefined });
        product.rolls.push(roll);
      }
      if (roundQty(product.stock + entry.quantity) > 1_000_000) fail(422, 'Qoldiq chegaradan oshdi.');
      total = safeMoney(total + lineTotal);
      originalTotal += amounts.originalTotal;
      const stockBefore = product.stock;
      const costBefore = product.cost;
      product.cost = Math.round((product.stock * product.cost + lineTotal) / (product.stock + entry.quantity));
      syncEmployeePrice(product);
      changeStock(product, roll, entry.quantity);
      await product.save({ session });
      if (newProductCreated) await actorAudit(req, 'product.create', product._id, { name: product.name, source: 'receipt' }, session);
      const [movement] = await StockMovement.create([{
        product: product._id, productName: product.name, productUnit: product.unit, roll: roll?._id, rollLabel: roll?.label, type: 'receipt', quantity: entry.quantity, stockAfter: product.stock,
        unitCost, totalCost: lineTotal, receivedAt, supplier: supplier?.name,
        source: document._id, procurement: document._id, ...who(req), note: rest.note,
      }], { session });
      document.lines.push({ product: product._id, quantity: entry.quantity, baleWeight: entry.baleWeight, cost: unitCost, originalCost: entry.cost, rollLabel: ['metr', 'kg'].includes(product.unit) ? rollLabel : undefined, name: product.name, unit: product.unit, width: product.width, length: product.length, total: lineTotal,
        roll: roll?._id, movement: movement._id, stockBefore, costBefore, costAfter: product.cost, priceBefore, priceAfter: product.price,
        employeePriceModeBefore, employeePriceValueBefore });
    }
    document.total = total;
    document.originalTotal = Math.round(originalTotal * 100) / 100;
    await document.save({ session });
    timings.linesMs = Math.round(performance.now() - startedAt - (timings.supplierMs ?? 0));
    let settlementRecalculated = false;
    if (supplier) {
      const directTotals = appendUnpaidPurchase(supplier, total);
      if (directTotals) {
        supplier.set(directTotals);
        await supplier.save({ session });
      } else {
        await settle(supplier, session);
        settlementRecalculated = true;
      }
    }
    timings.settlementMs = Math.round(performance.now() - startedAt - (timings.supplierMs ?? 0) - (timings.linesMs ?? 0));
    await actorAudit(req, 'procurement.post', document._id, { number: document.number, kind,
      supplier: supplier?.name, lines: document.lines.length, total, receivedAt: document.receivedAt,
      items: document.lines.map(line => `${line.name} — ${line.quantity} ${line.unit} × ${line.cost} so‘m`), note: document.note }, session);
    return settlementRecalculated ? ReceiptDocument.findById(document._id).session(session) : document;
    });
  } finally {
    const totalMs = Math.round(performance.now() - startedAt);
    if (totalMs >= 1000) logger.warn('procurement.createReceipt sekin', { totalMs, ...timings, commitAndAuditMs: totalMs - Object.values(timings).reduce((sum, value) => sum + value, 0), lines: req.valid.lines.length, currency: req.valid.currency });
  }
  return finish(req, res, outcome, tags);
}

async function correctReceiptQuantityAfterSales(document, group, productId, lastMovement, session) {
  if (group.some(({ line, next }) => next.width !== undefined && next.width !== line.width || next.length !== undefined && next.length !== line.length)) {
    fail(409, 'Keyingi ombor harakatidan so‘ng en yoki bo‘yni o‘zgartirib bo‘lmaydi.');
  }
  if (group.length !== 1 || group[0].line.originalCost !== group[0].next.cost) {
    fail(409, 'Keyingi ombor harakatidan so‘ng faqat bitta mahsulot miqdorini, narxini o‘zgartirmasdan tuzatish mumkin.');
  }
  const { line, next } = group[0];
  const movement = await StockMovement.findById(line.movement).select('+unitCost +totalCost').session(session);
  if (!movement || movement.type !== 'receipt' || !movement.procurement?.equals(document._id)) fail(409, 'Kirimning ombor harakati topilmadi.');
  const later = await StockMovement.find({ product: productId, $or: [
    { createdAt: { $gt: movement.createdAt } },
    { createdAt: movement.createdAt, _id: { $gt: movement._id } },
  ] }).sort({ createdAt: 1, _id: 1 }).session(session);
  if (!later.length || later.some(item => !['sale', 'return'].includes(item.type))) {
    fail(409, 'Keyingi kirim yoki inventarizatsiyadan so‘ng miqdorni tuzatib bo‘lmaydi.');
  }
  const product = await Product.findById(productId).select(productCosts).session(session);
  if (!product || !lastMovement || roundQty(lastMovement.stockAfter) !== roundQty(product.stock)) fail(409, 'Ombor qoldig‘i o‘zgargan. Qayta urinib ko‘ring.');
  validateQuantity(product, next.quantity);
  const delta = roundQty(next.quantity - line.quantity);
  const roll = line.roll ? product.rolls.id(line.roll) : null;
  if (!canCorrectReceiptQuantity({ newQuantity: next.quantity, delta, currentStock: product.stock, reserved: product.reserved,
    later, rollId: line.roll, rollStock: roll?.stock, rollReserved: roll?.reserved })) {
    fail(409, 'Tuzatilgan miqdor sotilgan yoki bron qilingan mahsulotdan kam bo‘la olmaydi.');
  }
  if (product.unit === 'kg' && Math.abs(next.quantity / (line.baleWeight || 25) - Math.round(next.quantity / (line.baleWeight || 25))) > 0.000001) fail(422, 'Paxta miqdori butun to‘y bo‘lsin.');
  const total = safeMoney(receiptAmounts(line, next.quantity, next.cost, document.kind, document.exchangeRate ?? 1).total);
  const unitCost = safeMoney(Math.round(total / next.quantity));
  const oldTotal = line.total;
  const inventoryValue = product.cost * product.stock + total - oldTotal;
  if (inventoryValue < 0) fail(409, 'Tuzatilgan miqdor ombor tannarxiga mos emas.');
  product.stock = roundQty(product.stock + delta);
  product.cost = product.stock > 0 ? Math.round(inventoryValue / product.stock) : product.cost;
  if (roll) { roll.stock = roundQty(roll.stock + delta); roll.cost = unitCost; }
  syncEmployeePrice(product);
  await product.save({ session });
  line.set({ quantity: next.quantity, originalCost: next.cost, cost: unitCost, total,
    costAfter: Math.round((line.stockBefore * line.costBefore + total) / roundQty(line.stockBefore + next.quantity)) });
  movement.set({ quantity: next.quantity, stockAfter: roundQty(movement.stockAfter + delta), unitCost, totalCost: total });
  await movement.save({ session });
  await StockMovement.updateMany({ _id: { $in: later.map(item => item._id) } }, { $inc: { stockAfter: delta } }, { session });
}

export async function updateReceipt(req, res) {
  const replacedImagePaths = [];
  const updated = await transaction(async session => {
    const document = await ReceiptDocument.findById(req.params.id).session(session);
    if (!document) fail(404, 'Kirim hujjati topilmadi.');
    if (document.status !== 'posted' || document.legacyReceipt) fail(409, 'Bu kirimni tahrirlab bo‘lmaydi.');
    if (document.updatedAt.getTime() !== req.valid.expectedUpdatedAt.getTime()) fail(409, 'Kirim o‘zgargan. Ma’lumotlarni yangilang.');
    const { lines: input, receivedAt, dueAt, reference, note, supplier: requestedSupplier, kind: requestedKind } = req.valid;
    const nextKind = requestedKind ?? document.kind;
    const kindChanged = nextKind !== document.kind;
    const previousSupplierId = document.supplier?.toString();
    if (nextKind === 'production' && requestedSupplier) fail(422, 'O‘z ishlab chiqarishida yetkazib beruvchi bo‘lmaydi.');
    const nextSupplierId = nextKind === 'purchase' ? requestedSupplier ?? previousSupplierId : undefined;
    if (nextKind === 'purchase' && !nextSupplierId) fail(422, 'Yetkazib beruvchini tanlang.');
    const supplierChanged = nextSupplierId !== previousSupplierId;
    notFuture(receivedAt, 'Kirim sanasi');
    if (dueAt && dueAt < receivedAt) fail(422, 'To‘lov muddati kirim sanasidan oldin bo‘lmasin.');
    if (input.length !== document.lines.length || new Set(input.map(line => String(line.id))).size !== input.length || input.some(line => !document.lines.id(line.id))) fail(422, 'Kirim qatorlari mos kelmadi.');
    const entries = document.lines.map(line => ({ line, next: input.find(item => String(item.id) === String(line._id)) }));
    const renamedProducts = [];
    for (const productId of new Set(document.lines.map(line => String(line.product)))) {
      const group = entries.filter(({ line }) => String(line.product) === productId);
      const names = [...new Set(group.map(({ line, next }) => next.name ?? line.name))];
      if (names.length !== 1) fail(422, 'Bitta mahsulotning barcha qatorlarida nom bir xil bo‘lsin.');
      if (group.some(({ line }) => line.name !== names[0])) renamedProducts.push({ productId, name: names[0], group });
    }
    const financialChange = kindChanged || entries.some(({ line, next }) => line.quantity !== next.quantity || line.originalCost !== next.cost || next.width !== undefined && next.width !== line.width || next.length !== undefined && next.length !== line.length);
    if (document.currency === 'UZS' && input.some(line => !Number.isInteger(line.cost))) fail(422, 'So‘m tannarxi butun son bo‘lsin.');
    if (financialChange) {
      for (const productId of new Set(document.lines.map(line => String(line.product)))) {
        const group = entries.filter(({ line }) => String(line.product) === productId);
        if (!kindChanged && !group.some(({ line, next }) => line.quantity !== next.quantity || line.originalCost !== next.cost || next.width !== undefined && next.width !== line.width || next.length !== undefined && next.length !== line.length)) continue;
        if (group.some(({ line, next }) => (next.width ?? line.width) !== (group[0].next.width ?? group[0].line.width) || (next.length ?? line.length) !== (group[0].next.length ?? group[0].line.length))) fail(422, 'Bitta mahsulotning barcha qatorlarida o‘lchamlar bir xil bo‘lsin.');
        const lastMovement = await StockMovement.findOne({ product: productId }).sort({ createdAt: -1, _id: -1 }).session(session);
        if (!lastMovement?.procurement?.equals(document._id)) {
          if (kindChanged) fail(409, 'Keyingi ombor harakatidan so‘ng kirim manbasini o‘zgartirib bo‘lmaydi.');
          await correctReceiptQuantityAfterSales(document, group, productId, lastMovement, session);
          continue;
        }
        const product = await Product.findById(productId).select(productCosts).session(session);
        const oldQuantity = roundQty(group.reduce((sum, item) => sum + item.line.quantity, 0));
        const baseStock = group[0].line.stockBefore;
        if (!product || roundQty(product.stock - oldQuantity) !== baseStock || product.cost !== group.at(-1).line.costAfter || product.price !== group.at(-1).line.priceAfter) fail(409, 'Mahsulot qoldig‘i yoki tannarxi o‘zgargan.');
        for (const { line, next } of group) {
          validateQuantity(product, next.quantity);
          if (product.unit === 'kg' && Math.abs(next.quantity / (line.baleWeight || 25) - Math.round(next.quantity / (line.baleWeight || 25))) > 0.000001) fail(422, 'Paxta miqdori butun to‘y bo‘lsin.');
          if (!['m2', 'kg'].includes(product.unit) && !(next.width ?? line.width) || product.unit === 'dona' && !(next.length ?? line.length)) fail(422, 'En va bo‘yni kiriting.');
          const roll = line.roll ? product.rolls.id(line.roll) : null;
          if (line.roll && (!roll || roll.stock !== line.quantity || roll.reserved > 0)) fail(409, 'Rulon sotilgan yoki bron qilingan.');
        }
        const newQuantity = roundQty(group.reduce((sum, item) => sum + item.next.quantity, 0));
        if (baseStock + newQuantity > 1_000_000 || baseStock + newQuantity < product.reserved) fail(409, 'Yangi miqdor ombor chegarasiga mos emas.');
        let runningStock = baseStock;
        let runningValue = baseStock * group[0].line.costBefore;
        for (const { line, next } of group) {
          const dimensions = { ...line.toObject(), width: next.width ?? line.width, length: next.length ?? line.length };
          const total = safeMoney(receiptAmounts(dimensions, next.quantity, next.cost, nextKind, document.exchangeRate ?? 1).total);
          const unitCost = safeMoney(Math.round(total / next.quantity));
          runningStock = roundQty(runningStock + next.quantity);
          runningValue += total;
          line.set({ quantity: next.quantity, width: dimensions.width, length: dimensions.length, originalCost: next.cost, cost: unitCost, total, costAfter: runningStock ? Math.round(runningValue / runningStock) : 0 });
          const roll = line.roll ? product.rolls.id(line.roll) : null;
          if (roll) { roll.stock = next.quantity; roll.cost = unitCost; }
          const movement = await StockMovement.findById(line.movement).select('+unitCost +totalCost').session(session);
          if (!movement) fail(409, 'Kirimning ombor harakati topilmadi.');
          movement.set({ quantity: next.quantity, stockAfter: runningStock, unitCost, totalCost: total });
          await movement.save({ session });
        }
        product.stock = runningStock;
        product.width = group[0].next.width ?? group[0].line.width;
        if (product.unit === 'dona') product.length = group[0].next.length ?? group[0].line.length;
        product.cost = runningStock ? Math.round(runningValue / runningStock) : 0;
        syncEmployeePrice(product);
        group.at(-1).line.priceAfter = product.price;
        await product.save({ session });
      }
      document.total = safeMoney(document.lines.reduce((sum, line) => sum + line.total, 0));
      document.originalTotal = Math.round(document.lines.reduce((sum, line) => sum + receiptAmounts(line, line.quantity, line.originalCost, nextKind).originalTotal, 0) * 100) / 100;
    }
    for (const { productId, name, group } of renamedProducts) {
      const product = await Product.findById(productId).session(session);
      if (!product) fail(409, 'Mahsulot topilmadi. Kirimni qayta yuklang.');
      product.name = name;
      await product.save({ session });
      for (const { line } of group) line.name = name;
      await StockMovement.updateMany({ procurement: document._id, product: productId, type: 'receipt' }, { $set: { productName: name } }, { session });
    }
    for (const productId of new Set(document.lines.map(line => String(line.product)))) {
      const group = entries.filter(({ line }) => String(line.product) === productId);
      const fields = ['color', 'category', 'barcode', 'lowStock', 'imageData'];
      const updates = {};
      for (const field of fields) {
        const values = group.map(({ next }) => next[field]).filter(value => value !== undefined);
        if (values.length && values.some(value => String(value) !== String(values[0]))) fail(422, 'Bitta mahsulotning barcha qatorlarida ma’lumotlar bir xil bo‘lsin.');
        if (values.length) updates[field] = values[0];
      }
      if (!Object.keys(updates).length) continue;
      const product = await Product.findById(productId).session(session);
      if (!product) fail(409, 'Mahsulot topilmadi. Kirimni qayta yuklang.');
      if (updates.category !== undefined && updates.category !== null && !await PriceCatalogItem.exists({ _id: updates.category }).session(session)) fail(422, 'Kategoriya topilmadi.');
      if (updates.barcode && updates.barcode !== product.barcode && await Product.exists({ barcode: updates.barcode, _id: { $ne: product._id } }).session(session)) fail(422, 'Shtrix-kod band.');
      if (updates.imageData !== undefined) {
        const previousPath = product.image || '';
        const previous = previousPath.match(/^product-images\/([a-f0-9]{24})$/i)?.[1];
        product.image = '';
        if (updates.imageData !== null) {
          product.image = await saveProductImageData(updates.imageData);
        }
        if (previous) await ProductImage.deleteOne({ _id: previous }).session(session);
        if (previousPath) replacedImagePaths.push(previousPath);
      }
      for (const field of ['color', 'category', 'barcode', 'lowStock']) if (updates[field] !== undefined) product[field] = updates[field];
      await product.save({ session });
    }
    const newSupplier = supplierChanged && nextSupplierId ? await lockSupplier(nextSupplierId, session, true) : null;
    await StockMovement.updateMany({ procurement: document._id, type: 'receipt' }, {
      $set: { receivedAt, note, ...(newSupplier ? { supplier: newSupplier.name } : {}) },
      ...(nextKind === 'production' ? { $unset: { supplier: '' } } : {}),
    }, { session });
    document.set({ kind: nextKind, receivedAt, dueAt: nextKind === 'production' ? undefined : dueAt ?? document.dueAt ?? receivedAt,
      ...(reference !== undefined ? { reference } : {}), note,
      ...(supplierChanged ? { supplier: newSupplier?._id, supplierName: newSupplier?.name, settled: 0 } : {}) });
    await document.save({ session });
    if (previousSupplierId) await settle(await lockSupplier(previousSupplierId, session), session);
    if (newSupplier) await settle(newSupplier, session);
    await actorAudit(req, 'procurement.update', document._id, { number: document.number, financialChange, kindChanged, kind: nextKind, renamedProducts: renamedProducts.map(item => item.productId), total: document.total,
      ...(newSupplier ? { previousSupplier: previousSupplierId, supplier: String(newSupplier._id) } : {}) }, session);
    return ReceiptDocument.findById(document._id).session(session);
  });
  for (const imagePath of replacedImagePaths) await removeProductImageFile(imagePath);
  changed(req, tags);
  res.json(view(updated));
}

export async function cancelReceipt(req, res) {
  const outcome = await command(req, ProcurementAction, 'actor', async (session, token) => {
    const document = await ReceiptDocument.findById(req.params.id).session(session);
    if (!document) fail(404, 'Kirim hujjati topilmadi.');
    if (document.status !== 'posted') fail(409, 'Hujjat allaqachon bekor qilingan.');
    if (document.legacyReceipt) fail(409, 'Avvalgi kirimni ombor tarixini tekshirmasdan bekor qilib bo‘lmaydi.');
    const supplier = document.supplier ? await lockSupplier(document.supplier, session) : null;
    const productIds = [...new Set(document.lines.map(line => String(line.product)))];
    for (const id of productIds) {
      const lines = document.lines.filter(line => String(line.product) === id);
      const last = await StockMovement.findOne({ product: id }).sort({ createdAt: -1, _id: -1 }).session(session);
      if (!last?.procurement?.equals(document._id)) fail(409, 'Bu kirimdan keyin mahsulot harakati bor. Hujjatni bekor qilib bo‘lmaydi.');
      const product = await Product.findById(id).select(productCosts).session(session);
      const quantity = roundQty(lines.reduce((sum, line) => sum + line.quantity, 0));
      if (!product || roundQty(product.stock - quantity) !== lines[0].stockBefore || product.stock - quantity < product.reserved || product.cost !== lines.at(-1).costAfter || (lines.at(-1).priceAfter != null && product.price !== lines.at(-1).priceAfter)) {
        fail(409, 'Mahsulot qoldig‘i, broni yoki tannarxi o‘zgargan. Bekor qilish mumkin emas.');
      }
      for (const line of lines) {
        const roll = line.roll ? product.rolls.id(line.roll) : null;
        if (line.roll && (!roll || roll.stock !== line.quantity || roll.reserved > 0)) fail(409, 'Rulon ishlatilgan yoki bron qilingan.');
        if (roll) product.rolls.pull(roll._id);
        changeStock(product, null, -line.quantity);
        await StockMovement.create([{ product: product._id, type: 'count', quantity: -line.quantity, stockAfter: product.stock,
          unitCost: line.cost, source: document._id, procurement: document._id, ...who(req), note: `Bekor qilindi: ${document.number}. ${req.valid.reason}` }], { session });
      }
      product.cost = lines[0].costBefore;
      if (lines[0].employeePriceModeBefore) product.employeePriceMode = lines[0].employeePriceModeBefore;
      if (lines[0].employeePriceValueBefore != null) product.employeePriceValue = lines[0].employeePriceValueBefore;
      if (lines[0].priceBefore != null) product.price = lines[0].priceBefore;
      syncEmployeePrice(product);
      await product.save({ session });
    }
    document.set({ status: 'cancelled', settled: 0, cancelledAt: new Date(), cancelledBy: req.user._id, cancelReason: req.valid.reason });
    await document.save({ session });
    if (supplier) await settle(supplier, session);
    await actorAudit(req, 'procurement.cancel', document._id, { number: document.number,
      supplier: document.supplierName, total: document.total, reason: req.valid.reason }, session);
    const [action] = await ProcurementAction.create([{ ...token, ...who(req), kind: 'cancel_receipt', target: document._id, response: view(document) }], { session });
    return action;
  });
  if (outcome.created) changed(req, [...tags, 'Audit']);
  res.json(outcome.result.response);
}

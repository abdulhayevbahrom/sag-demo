import { randomUUID } from 'node:crypto';
import { ReceiptDocument, Supplier, SupplierPayment } from '../../models/procurement.js';
import { fail } from '../../utils/commerce.js';
import { calculateSettlement } from '../../services/supplier-settlement.js';
import { receiptPricing } from '../../services/receipt-pricing.js';

export const tags = ['Suppliers', 'Procurement', 'Payables', 'MoneyAccounts', 'Products', 'Stock', 'Cash', 'Reports', 'Dashboard'];

function receiptArea(product, quantity) {
  const area = product.unit === 'kg' ? quantity : product.unit === 'm2' ? quantity : product.unit === 'metr'
    ? Number(product.width) * quantity : Number(product.width) * Number(product.length) * quantity;
  if (!Number.isFinite(area) || area <= 0) fail(422, `${product.name} uchun en va bo‘yni kiriting.`);
  return Math.round(area * 1000) / 1000;
}

export function receiptAmounts(product, quantity, cost, kind, exchangeRate = 1) {
  return receiptPricing(kind === 'purchase' ? receiptArea(product, 1) : 1, quantity, cost, exchangeRate);
}

export const who = req => ({ actor: req.user._id, actorName: req.user.name });

export const nameKey = name => name.normalize('NFKC').toLocaleLowerCase('uz').replace(/\s+/g, ' ').trim();

export const number = prefix => `${prefix}-${new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' }).format(new Date()).replaceAll('-', '')}-${randomUUID().slice(0, 8).toUpperCase()}`;

export const view = doc => {
  const value = doc?.toObject ? doc.toObject() : { ...doc };
  delete value.requestId;
  delete value.requestFingerprint;
  return value;
};

export function filterId(value) {
  if (value == null || value === '') return undefined;
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value)) fail(422, 'ID noto‘g‘ri.');
  return value;
}

export function term(req) {
  if (req.query.search != null && typeof req.query.search !== 'string') fail(422, 'Qidiruv matni noto‘g‘ri.');
  const value = (req.query.search ?? '').trim().slice(0, 120);
  return value ? { $regex: value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } : undefined;
}

export async function page(Model, req, filter, sort = { createdAt: -1, _id: -1 }, projection, size = 25, populate) {
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) fail(422, 'Sahifa noto‘g‘ri.');
  const query = Model.find(filter).select(projection ?? '').sort(sort).skip((page - 1) * size).limit(size);
  if (populate) query.populate(populate);
  const [items, total] = await Promise.all([
    query.lean(),
    Model.countDocuments(filter),
  ]);
  return { items: items.map(view), total, page, pageSize: size };
}

export async function lockSupplier(id, session, active = false) {
  const supplier = await Supplier.findOneAndUpdate({ _id: id, ...(active ? { active: true } : {}) }, { $inc: { revision: 1 } }, { returnDocument: 'after', session });
  if (!supplier) fail(404, 'Yetkazib beruvchi topilmadi yoki arxivda.');
  return supplier;
}

export function checkSupplierRevision(supplier, expected) {
  if (expected != null && supplier.revision - 1 !== expected) fail(409, 'Yetkazib beruvchi hisobi o‘zgargan. Ma’lumotlarni yangilab, qayta tekshiring.');
}

export async function settle(supplier, session) {
  const documents = await ReceiptDocument.find({ supplier: supplier._id, kind: 'purchase', status: 'posted' })
    .select('_id total settled dueAt receivedAt createdAt').sort({ dueAt: 1, receivedAt: 1, createdAt: 1, _id: 1 }).session(session).lean();
  const payments = await SupplierPayment.find({ supplier: supplier._id, status: 'posted' })
    .select('_id amount unallocated allocations preferredAllocations paidAt createdAt').sort({ paidAt: 1, createdAt: 1, _id: 1 }).session(session).lean();
  const result = calculateSettlement(supplier.openingBalance, documents, payments);
  const previousDocuments = new Map(documents.map(doc => [String(doc._id), doc]));
  const docs = result.obligations.filter(entry => entry.key !== 'opening' && (previousDocuments.get(entry.key)?.settled ?? 0) !== entry.settled);
  if (docs.length) await ReceiptDocument.bulkWrite(docs.map(doc => ({ updateOne: { filter: { _id: doc.key }, update: { $set: { settled: doc.settled } } } })), { session });
  const previousPayments = new Map(payments.map(payment => [String(payment._id), payment]));
  const credits = result.credits.filter(entry => {
    if (entry.key === 'opening') return false;
    const previous = previousPayments.get(entry.key);
    return (previous?.unallocated ?? 0) !== entry.remaining || JSON.stringify(previous?.allocations ?? []) !== JSON.stringify(entry.allocations);
  });
  if (credits.length) await SupplierPayment.bulkWrite(credits.map(credit => ({ updateOne: {
    filter: { _id: credit.key }, update: { $set: { allocations: credit.allocations, unallocated: credit.remaining } },
  } })), { session });
  const { balance, outstanding, advance, totalPurchases, totalPayments } = result;
  supplier.set({ balance, outstanding, advance, totalPurchases, totalPayments });
  await supplier.save({ session });
  return result;
}

export function notFuture(date, label) {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' });
  if (day.format(date) > day.format(new Date())) fail(422, `${label} kelajakda bo‘lmasin.`);
}

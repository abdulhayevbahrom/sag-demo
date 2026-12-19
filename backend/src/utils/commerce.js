import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import { HttpError, audit, changed } from './http.js';
import { CashEntry, Product, Reservation } from '../models/commerce.js';
import { Audit } from '../models/management.js';

export const fail = (status, message) => { throw new HttpError(status, message); };
export const isAdmin = (req) => req.user.role === 'admin';
export const isOwner = (req, owner) => String(req.user._id) === String(owner);
export const roundQty = (value) => Math.round(value * 1000) / 1000;
export const productField = '_id name';
export const productCosts = '+cost +rolls.cost';
export const saleCosts = '+costTotal +returnedCost +lines.costTotal';
export const returnCosts = '+costTotal +lines.costTotal';
export const maxMoney = 1_000_000_000_000;
export const maxRows = 500;
// Tanlov ro‘yxatlari (mijoz, katalog, narxlar) uchun xavfsizlik chegarasi: bazani bir so‘rovda to‘liq o‘qib yubormaslik uchun.
export const maxOptions = 2000;
export const tablePageSize = 50;

export function tablePage(req) {
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) fail(422, 'Sahifa raqami noto‘g‘ri.');
  return page;
}

export function searchPattern(req) {
  const value = req.query.search ?? '';
  if (typeof value !== 'string' || value.length > 120) fail(422, 'Qidiruv matni noto‘g‘ri.');
  const trimmed = value.trim();
  return trimmed ? new RegExp(trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
}

export function listLimit(req) {
  const limit = Number(req.query.limit);
  return Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, maxRows) : maxRows;
}

export function dateRange(req) {
  const range = {};
  for (const [name, key] of [['from', '$gte'], ['to', '$lt']]) {
    const value = req.query[name];
    if (value == null) continue;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(422, 'Sana YYYY-MM-DD shaklida bo‘lishi kerak.');
    const date = new Date(`${value}T00:00:00+05:00`);
    if (!Number.isFinite(date.valueOf()) || new Date(date.valueOf() + 18_000_000).toISOString().slice(0, 10) !== value) fail(422, 'Sana noto‘g‘ri.');
    range[key] = key === '$lt' ? new Date(date.valueOf() + 86_400_000) : date;
  }
  if (range.$gte && range.$lt && range.$gte >= range.$lt) fail(422, 'Sana oralig‘i noto‘g‘ri.');
  return Object.keys(range).length ? { createdAt: range } : {};
}

export function serialize(doc, req, type) {
  if (!doc) return doc;
  const value = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  delete value.requestId;
  delete value.requestFingerprint;
  if (!isAdmin(req)) {
    delete value.cost;
    delete value.employeePriceMode;
    delete value.employeePriceValue;
    delete value.costTotal;
    delete value.returnedCost;
    delete value.unitCost;
    if (value.lines) value.lines = value.lines.map(({ costTotal: _cost, ...line }) => line);
  }
  if (type === 'product') {
    for (const removed of ['sku', 'collection', 'manufacturer', 'bonusEarn', 'squareMeterPrice', 'meterPrice']) delete value[removed];
    value.available = roundQty(value.stock - value.reserved);
    value.rolls = value.rolls.map((roll) => {
      const result = { ...roll, available: roundQty(roll.stock - roll.reserved) };
      if (!isAdmin(req)) delete result.cost;
      return result;
    });
  }
  return value;
}

export function transaction(operation) {
  return mongoose.connection.transaction(operation);
}

export async function command(req, Model, ownerField, operation, projection = '') {
  const requestId = req.valid.requestId;
  const token = requestId ? { [ownerField]: req.user._id, requestId } : null;
  const requestFingerprint = token
    ? createHash('sha256').update(JSON.stringify([req.method, req.path, req.valid])).digest('hex')
    : undefined;
  const lookup = async (session) => {
    const query = Model.findOne(token).select(`${projection} +requestFingerprint`);
    if (session) query.session(session);
    const existing = await query;
    if (existing && existing.requestFingerprint !== requestFingerprint) fail(409, 'Bu so‘rov identifikatori boshqa amal uchun ishlatilgan.');
    return existing;
  };
  try {
    return await transaction(async (session) => {
      const existing = token ? await lookup(session) : null;
      if (existing) return { result: existing, created: false };
      const result = await operation(session, token ? { requestId, requestFingerprint } : {});
      return { result, created: true };
    });
  } catch (error) {
    if (token && error.code === 11000) {
      const existing = await lookup();
      if (existing) return { result: existing, created: false };
    }
    throw error;
  }
}

export async function finish(req, res, outcome, tags, type) {
  if (outcome.created) changed(req, [...tags, 'Audit']);
  return res.status(outcome.created ? 201 : 200).json(serialize(outcome.result, req, type));
}

export async function actorAudit(req, operation, target, detail, session) {
  return audit(req, operation, String(target), detail, session);
}

export function validateQuantity(product, quantity) {
  if (product.unit === 'dona' && !Number.isInteger(quantity)) fail(422, `${product.name} uchun butun dona kiriting.`);
}

// Rulon/to‘y uchun o‘qiladigan ketma-ket nom: R-001, R-002… (paxta uchun TOY-001…).
export function nextRollLabel(product) {
  const prefix = product.unit === 'kg' ? 'TOY' : 'R';
  const pattern = new RegExp(`^${prefix}-(\\d{1,4})$`, 'i');
  const highest = (product.rolls ?? []).reduce((max, item) => {
    const match = pattern.exec(item.label ?? '');
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(3, '0')}`;
}

export function keyOf(product, roll) {
  return `${String(product)}:${roll ? String(roll) : ''}`;
}

export async function stockLine(input, session, { active = true, resolveRoll = false } = {}) {
  const product = await Product.findById(input.product).select(productCosts).session(session);
  if (!product || (active && !product.active)) fail(404, 'Mahsulot topilmadi yoki faol emas.');
  validateQuantity(product, input.quantity);
  let roll;
  if (product.unit === 'metr' || product.unit === 'kg') {
    roll = input.roll ? product.rolls.id(input.roll) : undefined;
    if (!roll && resolveRoll && !input.roll) {
      const candidates = product.rolls.filter((item) => roundQty(item.stock - item.reserved) >= input.quantity);
      if (candidates.length === 1) [roll] = candidates;
    }
    if (!roll) fail(422, `${product.name} uchun rulonni tanlang.`);
  } else if (input.roll) {
    fail(422, 'Bu mahsulot rulon bilan hisoblanmaydi.');
  }
  return { product, roll };
}

export function checkAvailability(product, roll, quantity) {
  const available = roundQty(roll ? roll.stock - roll.reserved : product.stock - product.reserved);
  if (available < quantity) fail(409, `${product.name} qoldig‘i yetarli emas. Mavjud: ${available} ${product.unit}.`);
}

export function changeStock(product, roll, quantity) {
  product.stock = roundQty(product.stock + quantity);
  if (roll) {
    roll.stock = roundQty(roll.stock + quantity);
    if (product.stock > 0) {
      const combined = product.rolls.reduce((sum, entry) => sum + (entry.cost ?? product.cost) * entry.stock, 0);
      product.cost = Math.round(combined / product.stock);
    }
  }
  syncEmployeePrice(product);
}

export function syncEmployeePrice(product) {
  product.employeePrice = product.employeePriceMode === 'percent'
    ? Math.round((product.cost || 0) * (100 + (product.employeePriceValue || 0)) / 100)
    : product.employeePriceValue ?? product.price;
  product.price = product.employeePrice;
}

export function changeReserved(product, roll, quantity) {
  product.reserved = roundQty(product.reserved + quantity);
  if (roll) roll.reserved = roundQty(roll.reserved + quantity);
}

export function safeMoney(amount) {
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > maxMoney) fail(422, 'Jami summa ruxsat etilgan chegaradan oshdi.');
  return amount;
}

export function proportional(amount, used, total) {
  if (!used || !amount || !total) return 0;
  const scale = 1000;
  const base = BigInt(Math.round(total * scale));
  const value = BigInt(amount) * BigInt(Math.round(used * scale));
  return Number((value * 2n + base) / (2n * base));
}

export function allocate(amount, weights) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (amount > total) fail(422, 'Chegirma yoki bonus ishlatish uchun summa yetarli emas.');
  let used = 0;
  let previous = 0;
  return weights.map((weight) => {
    used += weight;
    const next = proportional(amount, used, total);
    const share = next - previous;
    previous = next;
    return share;
  });
}

export async function releaseHold(reservation, status, session) {
  for (const line of reservation.lines) {
    const { product, roll } = await stockLine(line, session, { active: false });
    changeReserved(product, roll, -line.quantity);
    await product.save({ session });
  }
  reservation.status = status;
  await reservation.save({ session });
}

export async function releaseExpiredReservations() {
  const now = new Date();
  const expired = await Reservation.find({ status: 'active', expiresAt: { $lte: now } }).sort({ expiresAt: 1 }).limit(100).select('_id').lean();
  let completed = 0;
  for (const { _id } of expired) {
    completed += await transaction(async (session) => {
      const reservation = await Reservation.findOne({ _id, status: 'active', expiresAt: { $lte: now } }).session(session);
      if (!reservation) return 0;
      await releaseHold(reservation, 'expired', session);
      await Audit.create([{ actorName: 'Tizim', action: 'reservation.expire', target: String(reservation._id),
        detail: { customerName: reservation.customerName, expiresAt: reservation.expiresAt,
          items: reservation.lines.map(line => `${line.name} — ${line.quantity}`), status: reservation.status } }], { session });
      return 1;
    });
  }
  return completed;
}

export async function recordCash(req, entries, session) {
  if (!entries.length) return [];
  return CashEntry.insertMany(entries.map((entry) => ({
    ...entry,
    seller: req.user._id,
    sellerName: req.user.name,
  })), { session });
}

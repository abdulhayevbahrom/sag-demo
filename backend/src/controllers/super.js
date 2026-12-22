import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { z } from 'zod';
import { config } from '../config.js';
import { clearShopStatusCache } from '../middlewares/auth.js';
import { Audit, Employee } from '../models/management.js';
import { Shop } from '../models/shop.js';
import { SuperAdmin, SuperAudit } from '../models/super-admin.js';
import '../models/commerce.js';
import '../models/procurement.js';
import '../models/catalog.js';
import '../models/price-catalog.js';
import '../models/reminder.js';
import { HttpError } from '../utils/http.js';
import { checkPassword } from '../utils/password.js';

// Do‘kon tokeni (audience: sag-store) bu yerda yaroqsiz, super token esa do‘kon API'sida yaroqsiz.
const { EJSON } = mongoose.mongo.BSON;
const audience = 'sag-super';
const day = 86_400_000;
const credentials = z.object({ username: z.string().trim().toLowerCase().min(1).max(60), password: z.string().min(1).max(200) }).strict();
const shopPatch = z.object({
  name: z.string().trim().min(2, 'Do‘kon nomini kiriting.').max(80).optional(),
  phone: z.string().trim().max(30).regex(/^[0-9+()\-\s]*$/, 'Telefon raqami noto‘g‘ri.').optional(),
  status: z.enum(['active', 'blocked', 'unblocked']).optional(),
  extendDays: z.number().int().min(1).max(365).optional(),
  note: z.string().trim().max(500).optional(),
}).strict();
const confirmation = z.object({ confirmName: z.string() }).strict();

export async function superLogin(req, res) {
  const { username, password } = credentials.parse(req.body);
  const admin = await SuperAdmin.findOne({ username }).select('+passwordHash +tokenVersion');
  if (!(await checkPassword(password, admin?.passwordHash)) || !admin) throw new HttpError(401, 'Login yoki parol noto‘g‘ri.');
  const token = jwt.sign({ ver: admin.tokenVersion }, config.jwtSecret, { subject: String(admin._id), audience, algorithm: 'HS256', expiresIn: '8h' });
  res.json({ token, user: { username: admin.username } });
}

export async function superAuth(req, res, next) {
  const [, token] = /^Bearer (\S+)$/i.exec(req.get('authorization') || '') || [];
  try {
    const claims = jwt.verify(token, config.jwtSecret, { audience, algorithms: ['HS256'] });
    const admin = await SuperAdmin.findById(claims.sub).select('+tokenVersion');
    if (!admin || admin.tokenVersion !== claims.ver) throw new Error();
    req.superAdmin = admin;
  } catch {
    throw new HttpError(401, 'Tizimga qayta kiring.');
  }
  next();
}

const log = (req, action, shop, detail) => SuperAudit.create({ admin: req.superAdmin.username, action, shop: shop?._id, shopName: shop?.name, detail });

async function findShop(req) {
  const shop = await Shop.findById(req.params.id);
  if (!shop) throw new HttpError(404, 'Do‘kon topilmadi.');
  return shop;
}

function guardPrimary(shop) {
  if (shop.primary) throw new HttpError(422, 'Asosiy do‘kon himoyalangan: uni bloklab, tozalab yoki o‘chirib bo‘lmaydi.');
}

function confirmDeletion(req, shop) {
  const { confirmName } = confirmation.parse(req.body);
  if (confirmName.trim() !== shop.name) throw new HttpError(422, 'Tasdiqlash uchun do‘kon nomini aynan yozing.');
}

const shopModels = () => Object.values(mongoose.models).filter(model => model.schema.path('shop'));

function disconnectShop(req, shop) {
  req.app.get('io')?.in(['admin', 'seller', 'warehouse'].map(role => `${shop._id}:${role}`)).disconnectSockets(true);
}

export async function listShops(_req, res) {
  const allShops = { allShops: true };
  const [shops, staff, activity] = await Promise.all([
    Shop.find().sort({ createdAt: -1 }).lean(),
    Employee.aggregate([{ $group: { _id: '$shop', employees: { $sum: 1 } } }]).option(allShops),
    Audit.aggregate([{ $group: { _id: '$shop', lastActivity: { $max: '$createdAt' } } }]).option(allShops),
  ]);
  const employees = new Map(staff.map(row => [String(row._id), row.employees]));
  const last = new Map(activity.map(row => [String(row._id), row.lastActivity]));
  res.json(shops.map(shop => ({
    ...shop,
    expired: shop.status === 'trial' && shop.trialEndsAt ? shop.trialEndsAt.getTime() <= Date.now() : false,
    employees: employees.get(String(shop._id)) ?? 0,
    lastActivity: [shop.lastActiveAt, last.get(String(shop._id))].filter(Boolean).sort((a, b) => b - a)[0] ?? null,
  })));
}

export async function updateShop(req, res) {
  const patch = shopPatch.parse(req.body);
  const shop = await findShop(req);
  const before = { name: shop.name, phone: shop.phone, status: shop.status, trialEndsAt: shop.trialEndsAt, note: shop.note };
  if (patch.status === 'blocked' || patch.extendDays) guardPrimary(shop);
  const renamed = patch.name !== undefined && patch.name !== shop.name;
  if (patch.name !== undefined) shop.name = patch.name;
  if (patch.phone !== undefined) shop.phone = patch.phone;
  if (patch.note !== undefined) shop.note = patch.note;
  if (patch.status === 'active') shop.status = 'active';
  if (patch.status === 'blocked' && shop.status !== 'blocked') {
    shop.statusBeforeBlock = shop.status;
    shop.status = 'blocked';
  }
  // Blokdan chiqarish: oldingi holatga (sinov yoki faol) qaytadi.
  if (patch.status === 'unblocked' && shop.status === 'blocked') shop.status = shop.statusBeforeBlock ?? 'active';
  if (patch.extendDays) {
    const base = Math.max(Date.now(), shop.trialEndsAt?.getTime() ?? 0);
    shop.trialEndsAt = new Date(base + patch.extendDays * day);
    shop.status = 'trial';
  }
  await shop.save();
  // Chek va hisobotlarda do‘kon nomi sozlamalardan olinadi: nom o‘zgarsa, sozlamalarda ham yangilanadi.
  if (renamed || patch.phone !== undefined) {
    await mongoose.connection.collection('settings').updateOne({ shop: shop._id },
      { $set: { ...(renamed ? { shopName: shop.name } : {}), ...(patch.phone !== undefined ? { shopPhone: shop.phone } : {}) } });
  }
  clearShopStatusCache(shop._id);
  if (shop.status === 'blocked') disconnectShop(req, shop);
  await log(req, 'shop.update', shop, { before, after: { name: shop.name, phone: shop.phone, status: shop.status, trialEndsAt: shop.trialEndsAt, note: shop.note } });
  res.json(shop);
}

// Do‘konning barcha ma’lumoti bitta faylda: sotib olganda alohida nusxaga ko‘chirish uchun (scripts/import-shop.js).
export async function exportShop(req, res) {
  const shop = await findShop(req);
  const collections = {};
  for (const model of shopModels()) {
    const docs = await model.collection.find({ shop: shop._id }).toArray();
    if (docs.length) collections[model.collection.name] = docs;
  }
  await log(req, 'shop.export', shop, { collections: Object.fromEntries(Object.entries(collections).map(([name, docs]) => [name, docs.length])) });
  const safeName = shop.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'shop';
  res.set('Content-Type', 'application/json; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="${safeName}-${new Date().toISOString().slice(0, 10)}.json"`);
  res.send(EJSON.stringify({ format: 'sag-shop-export', version: 1, exportedAt: new Date(), shop: shop.toObject(), collections }, null, 1));
}

async function deleteShopData(shop, { keep = [] } = {}) {
  const counts = {};
  for (const model of shopModels()) {
    if (keep.includes(model.collection.name)) continue;
    const { deletedCount } = await model.collection.deleteMany({ shop: shop._id });
    if (deletedCount) counts[model.collection.name] = deletedCount;
  }
  return counts;
}

// Xodimlar va sozlamalar qoladi, sotuv/kirim/mahsulot kabi barcha ish ma’lumotlari o‘chadi.
export async function clearShop(req, res) {
  const shop = await findShop(req);
  guardPrimary(shop);
  confirmDeletion(req, shop);
  const removed = await deleteShopData(shop, { keep: ['employees', 'settings'] });
  await log(req, 'shop.clear', shop, { removed });
  res.json({ removed });
}

export async function deleteShop(req, res) {
  const shop = await findShop(req);
  guardPrimary(shop);
  confirmDeletion(req, shop);
  disconnectShop(req, shop);
  const removed = await deleteShopData(shop);
  await Shop.deleteOne({ _id: shop._id });
  clearShopStatusCache(shop._id);
  await log(req, 'shop.delete', shop, { removed });
  res.status(204).end();
}

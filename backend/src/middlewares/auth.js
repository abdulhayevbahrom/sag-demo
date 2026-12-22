import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { Employee, Settings } from '../models/management.js';
import { Shop } from '../models/shop.js';
import { runInShop } from '../utils/tenant.js';
import { HttpError } from '../utils/http.js';
import { effectiveSections, sectionsByRole } from '../sections.js';

const audience = 'sag-store';
export const tokenLifetimeSeconds = 12 * 60 * 60;
const tashkentClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const accessHoursCache = new Map();
const shopStatusCache = new Map();

export function clearEmployeeAccessHoursCache(shop) { if (shop) accessHoursCache.delete(String(shop)); else accessHoursCache.clear(); }

// Bloklangan do‘kon xodimlari tizimga kira olmaydi (status tezkor keshlanadi).
export async function assertShopActive(shopId) {
  const key = String(shopId);
  let entry = shopStatusCache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    const shop = await Shop.findById(shopId).select('status trialEndsAt').lean();
    entry = { status: shop?.status, trialEndsAt: shop?.trialEndsAt, expiresAt: Date.now() + 5000 };
    shopStatusCache.set(key, entry);
  }
  if (!entry.status) throw new HttpError(401, 'Tizimga qayta kiring.');
  if (entry.status === 'blocked') throw new HttpError(403, 'Do‘kon hisobi bloklangan. Administrator bilan bog‘laning.');
  return trialState(entry);
}

// Sinov muddatidagi do‘kon uchun tugash sanasi; muddat tugagach faqat ko‘rish rejimi.
export function trialState({ status, trialEndsAt }) {
  if (status !== 'trial' || !trialEndsAt) return null;
  return { endsAt: trialEndsAt, expired: trialEndsAt.getTime() <= Date.now() };
}

// Do‘kon faolligini daqiqada ko‘pi bilan bir marta yozamiz (har so‘rovda bazaga yozmaslik uchun).
const touched = new Map();
export async function touchShop(shopId) {
  const key = String(shopId);
  if (Date.now() - (touched.get(key) ?? 0) < 60_000) return;
  touched.set(key, Date.now());
  await Shop.updateOne({ _id: shopId }, { $set: { lastActiveAt: new Date() } });
}

export function clearShopStatusCache(shop) { if (shop) shopStatusCache.delete(String(shop)); else shopStatusCache.clear(); }

export function withinEmployeeAccessWindow(now, start = '07:00', end = '17:00') {
  const time = tashkentClock.format(now);
  return start < end ? time >= start && time < end : time >= start || time < end;
}

export async function checkEmployeeAccess(employee, now = new Date()) {
  if (employee.role === 'admin') return;
  const key = String(employee.shop);
  let hours = accessHoursCache.get(key);
  if (!hours || hours.expiresAt <= Date.now()) {
    const settings = await runInShop(key, () => Settings.findOne().select('employeeAccessStart employeeAccessEnd').lean());
    hours = { start: settings?.employeeAccessStart ?? '07:00', end: settings?.employeeAccessEnd ?? '17:00', expiresAt: Date.now() + 5000 };
    accessHoursCache.set(key, hours);
  }
  if (!withinEmployeeAccessWindow(now, hours.start, hours.end)) {
    throw new HttpError(403, `Dasturga kirish vaqti ${hours.start}–${hours.end} (Toshkent vaqti).`);
  }
}

export function issueToken(employee) {
  return jwt.sign({ ver: employee.tokenVersion }, config.jwtSecret, {
    subject: String(employee._id),
    audience,
    algorithm: 'HS256',
    expiresIn: tokenLifetimeSeconds
  });
}

export function publicUser(employee, trial = null) {
  const { _id, name, username, role } = employee;
  return { _id, shop: String(employee.shop), name, username, role, sections: effectiveSections(employee), trial };
}

export async function authenticate(token) {
  let claims;
  try {
    claims = jwt.verify(token, config.jwtSecret, { audience, algorithms: ['HS256'] });
    if (!mongoose.isObjectIdOrHexString(claims.sub)) throw new Error();
  } catch {
    throw new HttpError(401, 'Tizimga qayta kiring.');
  }

  const employee = await Employee.findById(claims.sub).setOptions({ allShops: true }).select('+tokenVersion');
  if (!employee?.active || employee.tokenVersion !== claims.ver) {
    throw new HttpError(401, 'Tizimga qayta kiring.');
  }
  const trial = await assertShopActive(employee.shop);
  await checkEmployeeAccess(employee);
  return { ...publicUser(employee, trial), expiresAt: claims.exp * 1000 };
}

export async function auth(req, res, next) {
  const [, token] = /^Bearer (\S+)$/i.exec(req.get('authorization') || '') || [];
  req.user = await authenticate(token);
  if (req.user.trial?.expired && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.path !== '/auth/logout') {
    throw new HttpError(403, 'Sinov muddati tugadi: ma’lumotlarni faqat ko‘rish mumkin. Davom etish uchun biz bilan bog‘laning.');
  }
  // `/auth/me` har 30 soniyada o‘zi so‘raladi: bu foydalanuvchi faolligi emas.
  if (!(req.method === 'GET' && req.path === '/auth/me')) touchShop(req.user.shop).catch(() => {});
  // Shundan keyingi barcha so‘rovlar faqat shu do‘kon ma’lumotlari bilan ishlaydi.
  runInShop(req.user.shop, () => next());
}

export function allow(...allowed) {
  return (req, res, next) => {
    const newlyGranted = req.authorizedSections?.some(section => !sectionsByRole[req.user.role]?.includes(section));
    if (!allowed.includes(req.user.role) && !newlyGranted) throw new HttpError(403, 'Bu amal uchun ruxsat yo‘q.');
    next();
  };
}

export function loginLimit({ perIp = 20, perAccount = 8, interval = 15 * 60 * 1000, maxKeys = 20_000 } = {}) {
  const attempts = new Map();
  let nextCleanup = 0;
  function bucketFor(key, now) {
    const current = attempts.get(key);
    if (current?.expires > now) return current;
    if (attempts.size >= maxKeys) attempts.delete(attempts.keys().next().value);
    const bucket = { count: 0, expires: now + interval };
    attempts.set(key, bucket);
    return bucket;
  }
  return (req, res, next) => {
    const now = Date.now();
    if (now >= nextCleanup) {
      for (const [key, value] of attempts) if (value.expires <= now) attempts.delete(key);
      nextCleanup = now + interval;
    }
    // Hisob bo‘yicha ham sanaymiz: turli IP'lardan bitta loginga parol terishni to‘xtatadi.
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase().slice(0, 40) : '';
    const buckets = [[bucketFor(`ip:${req.ip}`, now), perIp], ...(username ? [[bucketFor(`user:${username}`, now), perAccount]] : [])];
    const blocked = buckets.find(([bucket, limit]) => bucket.count >= limit);
    if (blocked) {
      res.set('Retry-After', String(Math.ceil((blocked[0].expires - now) / 1000)));
      throw new HttpError(429, 'Kirish urinishlari ko‘p. Keyinroq qayta urinib ko‘ring.');
    }
    for (const [bucket] of buckets) bucket.count += 1;
    res.once('finish', () => { if (res.statusCode === 200) for (const [bucket] of buckets) bucket.count = Math.max(0, bucket.count - 1); });
    next();
  };
}

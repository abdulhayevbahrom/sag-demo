import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { Employee, Settings } from '../models/management.js';
import { HttpError } from '../utils/http.js';
import { effectiveSections, sectionsByRole } from '../sections.js';

const audience = 'sag-store';
export const tokenLifetimeSeconds = 12 * 60 * 60;
const tashkentClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
let accessHoursCache;

export function clearEmployeeAccessHoursCache() { accessHoursCache = undefined; }

export function withinEmployeeAccessWindow(now, start = '07:00', end = '17:00') {
  const time = tashkentClock.format(now);
  return start < end ? time >= start && time < end : time >= start || time < end;
}

export async function checkEmployeeAccess(employee, now = new Date()) {
  if (employee.role === 'admin') return;
  if (!accessHoursCache || accessHoursCache.expiresAt <= Date.now()) {
    const settings = await Settings.findById('shop').select('employeeAccessStart employeeAccessEnd').lean();
    accessHoursCache = { start: settings?.employeeAccessStart ?? '07:00', end: settings?.employeeAccessEnd ?? '17:00', expiresAt: Date.now() + 5000 };
  }
  if (!withinEmployeeAccessWindow(now, accessHoursCache.start, accessHoursCache.end)) {
    throw new HttpError(403, `Dasturga kirish vaqti ${accessHoursCache.start}–${accessHoursCache.end} (Toshkent vaqti).`);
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

export function publicUser(employee) {
  const { _id, name, username, role } = employee;
  return { _id, name, username, role, sections: effectiveSections(employee) };
}

export async function authenticate(token) {
  let claims;
  try {
    claims = jwt.verify(token, config.jwtSecret, { audience, algorithms: ['HS256'] });
    if (!mongoose.isObjectIdOrHexString(claims.sub)) throw new Error();
  } catch {
    throw new HttpError(401, 'Tizimga qayta kiring.');
  }

  const employee = await Employee.findById(claims.sub).select('+tokenVersion');
  if (!employee?.active || employee.tokenVersion !== claims.ver) {
    throw new HttpError(401, 'Tizimga qayta kiring.');
  }
  await checkEmployeeAccess(employee);
  return { ...publicUser(employee), expiresAt: claims.exp * 1000 };
}

export async function auth(req, res, next) {
  const [, token] = /^Bearer (\S+)$/i.exec(req.get('authorization') || '') || [];
  req.user = await authenticate(token);
  next();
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

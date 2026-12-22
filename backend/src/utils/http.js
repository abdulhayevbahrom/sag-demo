import { Audit } from '../models/management.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function audit(req, action, target, detail, session) {
  await Audit.create([{
    actor: req.user?._id,
    actorName: req.user?.name || 'Tizim',
    action,
    target: target == null ? undefined : String(target),
    detail
  }], { session });
}

export function auditDiff(before, after, keys) {
  const oldValues = {};
  const newValues = {};
  for (const key of keys) {
    if (['password', 'image', 'imageUpload', 'requestId', 'tokenVersion'].includes(key)) continue;
    const normalize = value => value instanceof Date ? value.toISOString() : Array.isArray(value) ? value.map(item => String(item)) : value;
    const oldValue = normalize(before?.[key]);
    const newValue = normalize(after?.[key]);
    if (JSON.stringify(oldValue) === JSON.stringify(newValue)) continue;
    oldValues[key] = oldValue ?? null;
    newValues[key] = newValue ?? null;
  }
  return { before: oldValues, after: newValues, ...(Object.keys(oldValues).length ? {} : { unchanged: true }) };
}

const warehouseTags = new Set(['Products', 'Stock', 'Campaigns', 'Dashboard', 'Reservations', 'Catalog']);
const sellerTags = new Set([...warehouseTags, 'Customers', 'Organizations', 'Sales', 'Debts', 'Cash', 'Reports', 'Expenses', 'Prices']);

export function changed(req, tags, shop = req.user?.shop) {
  const io = req.app.get('io');
  if (!io || !shop) return;

  for (const [role, allowed] of [['admin', null], ['seller', sellerTags], ['warehouse', warehouseTags]]) {
    const visible = allowed ? tags.filter(tag => allowed.has(tag)) : tags;
    if (visible.length) io.to(`${shop}:${role}`).emit('data:changed', [...new Set(visible)]);
  }
}

export function formatEmployee(employee) {
  const { _id, name, username, role, sections, active, archivedAt, baseSalary, createdAt } = employee;
  return { _id, name, username, role, sections, active, archivedAt, baseSalary, createdAt };
}

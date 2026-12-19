import { ReceiptDocument, Supplier, SupplierPayment } from '../../models/procurement.js';
import { actorAudit, command, fail, finish, transaction } from '../../utils/commerce.js';
import { auditDiff, changed } from '../../utils/http.js';
import { calculateSettlement } from '../../services/supplier-settlement.js';
import { lockSupplier, nameKey, notFuture, page, tags, term, view, who } from './shared.js';

export async function suppliers(req, res) {
  const search = term(req);
  const filter = search ? { $or: [{ name: search }, { phone: search }] } : {};
  if (req.query.active === 'true') filter.active = true;
  const result = await page(Supplier, req, filter, { preferred: -1, name: 1, _id: 1 });
  const totals = await Supplier.aggregate([{ $group: { _id: null, outstanding: { $sum: '$outstanding' }, advance: { $sum: '$advance' } } }]);
  res.json({ ...result, summary: totals[0] ?? { outstanding: 0, advance: 0 } });
}

export async function supplierOptions(_req, res) {
  res.json(await Supplier.find({ active: true }).select('name phone preferred balance advance revision').sort({ preferred: -1, name: 1 }).lean());
}

export async function createSupplier(req, res) {
  const outcome = await command(req, Supplier, 'actor', async (session, token) => {
    const { openingBalance, openingDate, ...rest } = req.valid;
    if (openingDate) notFuture(openingDate, 'Boshlang‘ich sana');
    if (rest.preferred) await Supplier.updateMany({ preferred: true }, { $set: { preferred: false } }, { session });
    const [supplier] = await Supplier.create([{ ...rest, ...token, ...who(req), nameKey: nameKey(rest.name), openingBalance,
      openingDate: openingDate ?? new Date(), balance: openingBalance, outstanding: Math.max(0, openingBalance), advance: Math.max(0, -openingBalance) }], { session });
    await actorAudit(req, 'supplier.create', supplier._id, { name: supplier.name, phone: supplier.phone,
      openingBalance, openingDate: supplier.openingDate, preferred: supplier.preferred }, session);
    return supplier;
  });
  return finish(req, res, outcome, tags);
}

export async function updateSupplier(req, res) {
  const supplier = await transaction(async session => {
    const supplier = await lockSupplier(req.params.id, session);
    const before = supplier.toObject();
    if (req.valid.preferred) await Supplier.updateMany({ _id: { $ne: supplier._id }, preferred: true }, { $set: { preferred: false } }, { session });
    supplier.set({ ...req.valid, ...(req.valid.name ? { nameKey: nameKey(req.valid.name) } : {}) });
    await supplier.save({ session });
    await actorAudit(req, 'supplier.update', supplier._id, { name: supplier.name,
      ...auditDiff(before, supplier.toObject(), Object.keys(req.valid)) }, session);
    return supplier;
  });
  changed(req, [...tags, 'Audit']);
  res.json(view(supplier));
}

export async function supplierDetail(req, res) {
  const supplier = await Supplier.findById(req.params.id).lean();
  if (!supplier) fail(404, 'Yetkazib beruvchi topilmadi.');
  const [documents, payments] = await Promise.all([
    ReceiptDocument.find({ supplier: supplier._id, status: 'posted' }).sort({ dueAt: 1, receivedAt: 1, _id: 1 }).lean(),
    SupplierPayment.find({ supplier: supplier._id, status: 'posted' }).sort({ paidAt: 1, _id: 1 }).lean(),
  ]);
  const result = calculateSettlement(supplier.openingBalance, documents, payments);
  const opening = result.obligations.find(entry => entry.key === 'opening');
  res.json({ ...view(supplier), openingOutstanding: opening ? opening.total - opening.settled : 0,
    openingAdvance: result.credits.find(entry => entry.key === 'opening')?.remaining ?? 0,
    openDocuments: documents.filter(doc => doc.total > doc.settled).map(doc => ({ _id: doc._id, number: doc.number, receivedAt: doc.receivedAt, dueAt: doc.dueAt, total: doc.total, settled: doc.settled })),
  });
}

export async function supplierStatement(req, res) {
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1) fail(422, 'Sahifa noto‘g‘ri.');
  const kind = req.query.kind ?? 'all';
  if (!['all', 'payments', 'receipts'].includes(kind)) fail(422, 'Hisob harakati turi noto‘g‘ri.');
  const status = req.query.status ?? '';
  if (!['', 'posted', 'cancelled'].includes(status)) fail(422, 'Holat noto‘g‘ri.');
  const paymentStatus = req.query.paymentStatus ?? '';
  if (!['', 'unpaid', 'partial', 'paid'].includes(paymentStatus)) fail(422, 'To‘lov holati noto‘g‘ri.');
  const search = req.query.search ?? '';
  if (typeof search !== 'string' || search.length > 120) fail(422, 'Qidiruv matni noto‘g‘ri.');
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
  const result = await transaction(async session => {
    const supplier = await Supplier.findById(req.params.id).session(session).lean();
    if (!supplier) fail(404, 'Yetkazib beruvchi topilmadi.');
    const documents = await ReceiptDocument.find({ supplier: supplier._id }).session(session).lean();
    const payments = await SupplierPayment.find({ supplier: supplier._id }).session(session).lean();
    const rows = [];
    for (const doc of documents) {
      rows.push({ _id: String(doc._id), document: doc._id, supplier: doc.supplier, date: doc.receivedAt, createdAt: doc.createdAt,
        type: 'purchase', kind: doc.kind, actorName: doc.actorName, dueAt: doc.dueAt, status: doc.status,
        settled: doc.settled, total: doc.total, legacyReceipt: doc.legacyReceipt, number: doc.number, amount: doc.total, note: doc.reference });
      if (doc.status === 'cancelled') rows.push({ _id: `${doc._id}-cancel`, document: doc._id, date: doc.cancelledAt, createdAt: doc.cancelledAt,
        type: 'purchase_cancel', kind: doc.kind, actorName: doc.actorName, dueAt: doc.dueAt, status: 'cancelled',
        number: doc.number, amount: -doc.total, note: doc.cancelReason });
    }
    for (const payment of payments) {
      rows.push({ _id: String(payment._id), supplier: payment.supplier, supplierName: payment.supplierName, date: payment.paidAt, paidAt: payment.paidAt, createdAt: payment.createdAt, type: payment.sourceType === 'legacy' ? 'legacy_payment' : 'payment', status: payment.status, sourceType: payment.sourceType, number: payment.number, amount: -payment.amount, currency: payment.currency, originalAmount: payment.originalAmount, exchangeRate: payment.exchangeRate, method: payment.method, preferredAllocations: payment.preferredAllocations, allocations: payment.allocations, unallocated: payment.unallocated, note: payment.note });
      if (payment.status === 'reversed') rows.push({ _id: `${payment._id}-reverse`, date: payment.reversedAt, createdAt: payment.reversedAt, type: 'payment_reverse', number: payment.number, amount: payment.amount, currency: payment.currency, originalAmount: payment.originalAmount, exchangeRate: payment.exchangeRate, method: payment.method, note: payment.reversalReason });
    }
    rows.sort((a, b) => a.date - b.date || a.createdAt - b.createdAt || a._id.localeCompare(b._id));
    let balance = supplier.openingBalance;
    for (const row of rows) { balance += row.amount; row.balance = balance; }
    if (balance !== supplier.balance) fail(409, 'Hisob aylanmasi qoldiqqa mos emas.');
    const queryText = search.trim().toLocaleLowerCase('uz');
    const filtered = rows.reverse().filter(row => {
      if (kind !== 'all' && !(kind === 'receipts' ? ['purchase', 'purchase_cancel'].includes(row.type) : ['payment', 'legacy_payment', 'payment_reverse'].includes(row.type))) return false;
      if (dates.from && new Date(row.date) < dates.from) return false;
      if (dates.to && new Date(row.date) >= new Date(dates.to.getTime() + 86400000)) return false;
      if (queryText && ![row.number, row.note, row.actorName].some(value => String(value ?? '').toLocaleLowerCase('uz').includes(queryText))) return false;
      if (kind === 'receipts') {
        if (status && (status === 'cancelled' ? row.status !== 'cancelled' : row.status !== 'posted')) return false;
        if (paymentStatus) {
          if (row.type !== 'purchase' || row.status !== 'posted') return false;
          if (paymentStatus === 'unpaid' && row.settled !== 0) return false;
          if (paymentStatus === 'partial' && !(row.settled > 0 && row.settled < row.total)) return false;
          if (paymentStatus === 'paid' && row.settled < row.total) return false;
        }
      }
      return true;
    });
    return { items: filtered.slice((page - 1) * 25, page * 25), page, pageSize: 25, total: filtered.length,
      openingBalance: supplier.openingBalance, openingDate: supplier.openingDate, balance };
  });
  res.json(result);
}

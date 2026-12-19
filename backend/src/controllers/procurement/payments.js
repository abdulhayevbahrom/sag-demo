import mongoose from 'mongoose';
import { Product, StockMovement } from '../../models/commerce.js';
import { MoneyAccount, MoneyEntry, ProcurementAction, ReceiptDocument, Supplier, SupplierPayment } from '../../models/procurement.js';
import { actorAudit, command, fail, finish, maxOptions, safeMoney, transaction } from '../../utils/commerce.js';
import { auditDiff, changed } from '../../utils/http.js';
import { usdRate } from '../../services/exchange-rate.js';
import { checkSupplierRevision, filterId, lockSupplier, nameKey, notFuture, number, page, settle, tags, term, view, who } from './shared.js';

async function moveAccount(req, accountId, amount, type, source, note, session) {
  const account = await MoneyAccount.findOneAndUpdate({ _id: accountId, active: true,
    ...(amount < 0 ? { balance: { $gte: -amount } } : { balance: { $lte: 1_000_000_000_000 - amount } }),
  }, { $inc: { balance: amount } }, { returnDocument: 'after', session });
  if (!account) fail(409, 'Pul hisobi topilmadi, faol emas yoki qoldig‘i yetarli emas.');
  const [entry] = await MoneyEntry.create([{ account: account._id, accountName: account.name, amount, balanceAfter: account.balance, type, source, note, ...who(req) }], { session });
  return { account, entry };
}

export async function payments(req, res) {
  const supplier = filterId(req.query.supplier);
  const filter = supplier ? { supplier } : {};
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
    filter.paidAt = {};
    if (dates.from) filter.paidAt.$gte = dates.from;
    if (dates.to) filter.paidAt.$lt = new Date(dates.to.getTime() + 86400000);
  }
  const method = req.query.method ?? '';
  if (!['', 'cash', 'card', 'transfer'].includes(method)) fail(422, 'To‘lov usuli noto‘g‘ri.');
  if (method) filter.method = method;
  const search = term(req);
  if (search) {
    const supplierIds = await Supplier.distinct('_id', { name: search });
    filter.$or = [{ supplierName: search }, { number: search }, { supplier: { $in: supplierIds } }];
  }
  if (req.query.status === 'posted' || req.query.status === 'reversed') filter.status = req.query.status;
  res.json(await page(SupplierPayment, req, filter, { paidAt: -1, createdAt: -1, _id: -1 }, undefined, 25, { path: 'supplier', select: 'name phone' }));
}

export async function createPayment(req, res) {
  const rate = req.valid.currency === 'USD' ? (await usdRate()).rate : null;
  if (rate && req.valid.expectedExchangeRate && rate !== req.valid.expectedExchangeRate) fail(409, 'Dollar kursi o‘zgardi. To‘lovni qayta tekshiring.');
  const convertedAmount = safeMoney(Math.round(req.valid.amount * (rate ?? 1)));
  if (convertedAmount <= 0) fail(422, 'To‘lov summasi noldan katta bo‘lsin.');
  const outcome = await command(req, SupplierPayment, 'actor', async (session, token) => {
    const { allocations, ...input } = req.valid;
    if (allocations.reduce((sum, item) => sum + item.amount, 0) > convertedAmount) fail(422, 'Taqsimlangan summa to‘lovdan ortiq.');
    notFuture(input.paidAt, 'To‘lov sanasi');
    const supplier = await lockSupplier(input.supplier, session, true);
    checkSupplierRevision(supplier, input.expectedSupplierRevision);
    for (const allocation of allocations) {
      const document = await ReceiptDocument.findOne({ _id: allocation.document, supplier: supplier._id, kind: 'purchase', status: 'posted' }).session(session);
      if (!document || document.total - document.settled < allocation.amount) fail(409, 'Tanlangan xaridning qolgan qarzi o‘zgargan.');
    }
    const payment = new SupplierPayment({ ...input, amount: convertedAmount, originalAmount: input.amount, exchangeRate: rate, ...token, ...who(req), number: number('TOL'), supplierName: supplier.name, preferredAllocations: allocations });
    if (input.sourceType === 'account') {
      const source = await MoneyAccount.findById(input.account).session(session);
      if (!source || (source.kind === 'cash' ? input.method !== 'cash' : input.method === 'cash')) fail(422, 'To‘lov usuli hisob turiga mos emas.');
      const { account } = await moveAccount(req, input.account, -convertedAmount, 'supplier_payment', payment._id, input.note, session);
      payment.accountName = account.name;
    }
    await payment.save({ session });
    await settle(supplier, session);
    await actorAudit(req, 'supplier.payment', payment._id, { number: payment.number, supplier: supplier.name,
      amount: payment.amount, method: payment.method, sourceType: payment.sourceType,
      accountName: payment.accountName, paidAt: payment.paidAt, note: payment.note }, session);
    return SupplierPayment.findById(payment._id).session(session);
  });
  return finish(req, res, outcome, tags);
}

export async function updatePayment(req, res) {
  const rate = req.valid.currency === 'USD' ? (await usdRate()).rate : null;
  if (rate && req.valid.expectedExchangeRate && rate !== req.valid.expectedExchangeRate) fail(409, 'Dollar kursi o‘zgardi. To‘lovni qayta tekshiring.');
  const convertedAmount = safeMoney(Math.round(req.valid.amount * (rate ?? 1)));
  if (convertedAmount <= 0) fail(422, 'To‘lov summasi noldan katta bo‘lsin.');
  const updated = await transaction(async session => {
    const payment = await SupplierPayment.findById(req.params.id).session(session);
    if (!payment) fail(404, 'To‘lov topilmadi.');
    if (payment.status !== 'posted' || payment.sourceType !== 'recorded') fail(409, 'Faqat qayd etilgan faol to‘lovni tahrirlash mumkin.');
    notFuture(req.valid.paidAt, 'To‘lov sanasi');
    const supplier = await lockSupplier(payment.supplier, session);
    checkSupplierRevision(supplier, req.valid.expectedSupplierRevision);
    const before = payment.toObject();
    payment.set({ amount: convertedAmount, originalAmount: req.valid.amount, currency: req.valid.currency, exchangeRate: rate,
      method: req.valid.method, paidAt: req.valid.paidAt, note: req.valid.note ?? '', preferredAllocations: [] });
    await payment.save({ session });
    await settle(supplier, session);
    await actorAudit(req, 'supplier.payment.update', payment._id, { number: payment.number, supplier: supplier.name,
      ...auditDiff(before, payment.toObject(), ['amount', 'method', 'paidAt', 'note']) }, session);
    return payment;
  });
  changed(req, [...tags, 'Audit']);
  res.json(view(updated));
}

export async function deletePayment(req, res) {
  await transaction(async session => {
    const payment = await SupplierPayment.findById(req.params.id).session(session);
    if (!payment) fail(404, 'To‘lov topilmadi.');
    if (payment.status !== 'posted' || payment.sourceType !== 'recorded') fail(409, 'Faqat qayd etilgan faol to‘lovni o‘chirish mumkin.');
    const supplier = await lockSupplier(payment.supplier, session);
    await payment.deleteOne({ session });
    await settle(supplier, session);
    await actorAudit(req, 'supplier.payment.delete', payment._id, { number: payment.number,
      supplier: supplier.name, amount: payment.amount, method: payment.method, paidAt: payment.paidAt,
      note: payment.note, reason: req.valid.reason }, session);
  });
  changed(req, [...tags, 'Audit']);
  res.status(204).end();
}

export async function reversePayment(req, res) {
  const outcome = await command(req, ProcurementAction, 'actor', async (session, token) => {
    const payment = await SupplierPayment.findById(req.params.id).session(session);
    if (!payment) fail(404, 'To‘lov topilmadi.');
    if (payment.status !== 'posted') fail(409, 'To‘lov allaqachon bekor qilingan.');
    if (payment.sourceType === 'legacy') fail(409, 'Avvalgi to‘lovni avtomatik qaytarib bo‘lmaydi. Avval hisobni tekshiring.');
    const supplier = await lockSupplier(payment.supplier, session);
    if (payment.sourceType === 'account') await moveAccount(req, payment.account, payment.amount, 'supplier_reversal', payment._id, req.valid.reason, session);
    payment.set({ status: 'reversed', reversedAt: new Date(), reversedBy: req.user._id, reversalReason: req.valid.reason, allocations: [], unallocated: 0 });
    await payment.save({ session });
    await settle(supplier, session);
    await actorAudit(req, 'supplier.payment.reverse', payment._id, { number: payment.number,
      supplier: supplier.name, amount: payment.amount, method: payment.method, reason: req.valid.reason }, session);
    const [action] = await ProcurementAction.create([{ ...token, ...who(req), kind: 'reverse_payment', target: payment._id, response: view(payment) }], { session });
    return action;
  });
  if (outcome.created) changed(req, [...tags, 'Audit']);
  res.json(outcome.result.response);
}

export async function accounts(_req, res) {
  res.json(await MoneyAccount.find().sort({ kind: 1, name: 1 }).limit(maxOptions).lean());
}

export async function createAccount(req, res) {
  const outcome = await command(req, MoneyAccount, 'actor', async (session, token) => {
    const [account] = await MoneyAccount.create([{ ...req.valid, ...token, ...who(req), nameKey: nameKey(req.valid.name), balance: req.valid.openingBalance }], { session });
    await MoneyEntry.create([{ account: account._id, accountName: account.name, amount: account.balance, balanceAfter: account.balance,
      type: 'opening', note: 'Boshlang‘ich qoldiq', ...who(req) }], { session });
    await actorAudit(req, 'money.account.create', account._id, { name: account.name,
      openingBalance: account.balance, kind: account.kind }, session);
    return account;
  });
  return finish(req, res, outcome, tags);
}

export async function fundAccount(req, res) {
  const outcome = await command(req, MoneyEntry, 'actor', async (session, token) => {
    const { amount, note } = req.valid;
    const { account, entry } = await moveAccount(req, req.params.id, amount, 'funding', undefined, note, session);
    entry.set(token);
    await entry.save({ session });
    await actorAudit(req, 'money.account.fund', account._id, { name: account.name,
      amount, note }, session);
    return entry;
  });
  return finish(req, res, outcome, tags);
}

export async function accountEntries(req, res) {
  res.json(await page(MoneyEntry, req, { account: new mongoose.Types.ObjectId(req.params.id) }));
}

export async function legacyReceipts(req, res) {
  const result = await page(StockMovement, req, { type: 'receipt', procurement: { $exists: false }, cancelledAt: { $exists: false } }, { createdAt: -1, _id: -1 }, '+unitCost +totalCost +paidAmount');
  await StockMovement.populate(result.items, { path: 'product', select: 'name unit' });
  res.json(result);
}

export async function importLegacyReceipt(req, res) {
  const outcome = await command(req, ReceiptDocument, 'actor', async (session, token) => {
    const movement = await StockMovement.findOne({ _id: req.params.id, type: 'receipt', procurement: { $exists: false }, cancelledAt: { $exists: false } })
      .select('+unitCost +totalCost +paidAmount').session(session);
    if (!movement) fail(409, 'Avvalgi kirim topilmadi yoki allaqachon o‘tkazilgan.');
    if (movement.totalCost == null || movement.unitCost == null) fail(409, 'Avvalgi kirimda tannarx ma’lumoti yetishmaydi.');
    if (req.valid.kind === 'production' && movement.paidAmount > 0) fail(409, 'Bu kirimga to‘lov yozilgan. Ishlab chiqarishga o‘tkazishdan oldin hisobni tekshiring.');
    const supplier = req.valid.kind === 'purchase' ? await lockSupplier(req.valid.supplier, session, true) : null;
    const currentProduct = await Product.findById(movement.product).session(session);
    const product = currentProduct ?? (movement.productName && movement.productUnit
      ? { _id: movement.product, name: movement.productName, unit: movement.productUnit } : null);
    if (!product) fail(404, 'Avvalgi kirim mahsuloti topilmadi.');
    const [document] = await ReceiptDocument.create([{ ...token, ...who(req), number: number('OLD'), kind: req.valid.kind,
      supplier: supplier?._id, supplierName: supplier?.name, receivedAt: movement.receivedAt ?? movement.createdAt,
      dueAt: supplier ? movement.receivedAt ?? movement.createdAt : undefined, total: movement.totalCost, legacyReceipt: movement._id,
      note: 'Avvalgi kirimdan o‘tkazilgan. Ombor qoldig‘i o‘zgarmadi.', lines: [{ product: product._id, name: product.name, unit: product.unit,
        quantity: movement.quantity, cost: movement.unitCost, total: movement.totalCost, roll: movement.roll, movement: movement._id }] }], { session });
    if (supplier && movement.paidAmount > 0) {
      await SupplierPayment.create([{ ...who(req), number: number('OLD-TOL'), supplier: supplier._id, supplierName: supplier.name,
        amount: movement.paidAmount, sourceType: 'legacy', accountName: 'Avvalgi hisob', legacyReceipt: movement._id,
        paidAt: movement.receivedAt ?? movement.createdAt, preferredAllocations: [{ document: document._id, amount: movement.paidAmount }],
        note: 'Avval qayd etilgan to‘lov. Pul hisobidan qayta yechilmadi.' }], { session });
    }
    movement.procurement = document._id;
    await movement.save({ session });
    if (supplier) await settle(supplier, session);
    await actorAudit(req, 'procurement.legacy.import', document._id, { number: document.number,
      kind: document.kind, supplier: supplier?.name, items: [`${product.name} — ${movement.quantity} ${product.unit}`],
      total: document.total }, session);
    return ReceiptDocument.findById(document._id).session(session);
  });
  return finish(req, res, outcome, tags);
}

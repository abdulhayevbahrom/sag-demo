import { CashEntry, Expense } from '../models/commerce.js';
import { changed } from '../utils/http.js';
import {
  actorAudit, command, dateRange, fail, finish, isAdmin, listLimit, recordCash, transaction,
} from '../utils/commerce.js';

export * from './commerce-stock.js';
export * from './commerce-sales.js';

const cashTags = ['Cash', 'Dashboard', 'Reports'];
const expenseTags = [...cashTags, 'Expenses'];

function ownerFilter(req) {
  return isAdmin(req) ? {} : { seller: req.user._id };
}

export async function cashEntries(req, res) {
  const filter = { ...ownerFilter(req), ...dateRange(req) };
  res.json(await CashEntry.find(filter).sort({ createdAt: -1 }).limit(listLimit(req)).lean());
}

export async function expenses(req, res) {
  res.json(await Expense.find({ ...ownerFilter(req), ...dateRange(req), deletedAt: { $exists: false } }).sort({ createdAt: -1, _id: -1 }).limit(listLimit(req)).lean());
}

export async function createExpense(req, res) {
  const outcome = await command(req, Expense, 'actor', async (session, token) => {
    const { title, category, amount, method, note } = req.valid;
    const [expense] = await Expense.create([{
      ...token, title, category, amount, method, note, actor: req.user._id, actorName: req.user.name,
      seller: req.user._id, sellerName: req.user.name,
    }], { session });
    await recordCash(req, [{ type: 'expense', method, amount: -amount, source: expense._id, note: title }], session);
    await actorAudit(req, 'expense.create', expense._id, { title, category, amount, method, note }, session);
    return expense;
  });
  return finish(req, res, outcome, expenseTags);
}

function expenseSnapshot(expense) {
  const { title, category, amount, method, note, actor, actorName, sellerName, revision } = expense;
  return { title, category, amount, method, note, actor, actorName: actorName || sellerName, revision: revision ?? 0 };
}

async function correctExpenseCash(expense, next, session) {
  const filter = { source: expense._id, type: 'expense' };
  if (next) {
    await CashEntry.updateOne(filter, { $set: { amount: -next.amount, method: next.method, note: next.title } }, { session });
  } else {
    await CashEntry.deleteMany(filter, { session });
  }
}

export async function updateExpense(req, res) {
  const result = await transaction(async session => {
    const expense = await Expense.findOne({ _id: req.params.id, ...ownerFilter(req), deletedAt: { $exists: false } }).session(session);
    if (!expense) fail(404, 'Xarajat topilmadi.');
    if ((expense.revision ?? 0) !== req.valid.expectedRevision) fail(409, 'Xarajat boshqa foydalanuvchi tomonidan o‘zgartirilgan. Ro‘yxatni yangilang.');
    const before = expenseSnapshot(expense);
    const { title, category, amount, method, note = '' } = req.valid;
    await correctExpenseCash(expense, { title, amount, method }, session);
    expense.set({ title, category, amount, method, note, actorName: expense.actorName || expense.sellerName,
      updatedBy: req.user._id, updatedByName: req.user.name, revision: (expense.revision ?? 0) + 1 });
    await expense.save({ session });
    await actorAudit(req, 'expense.update', expense._id, { before, after: expenseSnapshot(expense) }, session);
    return expense;
  });
  changed(req, [...expenseTags, 'Audit']);
  res.json(result);
}

export async function deleteExpense(req, res) {
  await transaction(async session => {
    const expense = await Expense.findOne({ _id: req.params.id, ...ownerFilter(req) }).session(session);
    if (!expense) fail(404, 'Xarajat topilmadi.');
    if (expense.deletedAt) return;
    if ((expense.revision ?? 0) !== req.valid.expectedRevision) fail(409, 'Xarajat boshqa foydalanuvchi tomonidan o‘zgartirilgan. Ro‘yxatni yangilang.');
    await correctExpenseCash(expense, null, session);
    await actorAudit(req, 'expense.delete', expense._id, { ...expenseSnapshot(expense), reason: req.valid.reason }, session);
    expense.set({ deletedAt: new Date(), deletedBy: req.user._id, deletedByName: req.user.name, revision: (expense.revision ?? 0) + 1 });
    await expense.save({ session });
  });
  changed(req, [...expenseTags, 'Audit']);
  res.status(204).end();
}

import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { createExpense, updateExpense, deleteExpense, expenses } from '../src/controllers/commerce.js';
import { Expense, CashEntry } from '../src/models/commerce.js';
import { Audit } from '../src/models/management.js';
import { schemas } from '../src/validations/commerce.js';

const creator = 'a'.repeat(24);
const editor = 'b'.repeat(24);
const expenseId = 'c'.repeat(24);
const body = { title: 'Elektr', category: 'Kommunal', amount: 300, method: 'card', note: 'Tuzatildi', expectedRevision: 0 };
const req = (valid = body, role = 'admin') => ({ user: { _id: editor, name: 'Muharrir', role }, params: { id: expenseId }, valid, app: { get: () => null } });
function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; }, end() {} };
}
function setup(t) {
  const expense = new Expense({ _id: expenseId, title: 'Ijara', category: 'Ijara', amount: 200, method: 'cash',
    note: 'Asl izoh', actor: creator, actorName: 'Yaratgan', seller: creator, sellerName: 'Yaratgan' });
  const calls = { audit: [], updates: [], deletions: 0 };
  t.mock.method(mongoose.connection, 'transaction', async operation => operation({}));
  t.mock.method(Expense, 'findOne', () => ({ session: async () => expense }));
  t.mock.method(Expense.prototype, 'save', async function () { return this; });
  t.mock.method(CashEntry, 'updateOne', async (filter, update) => { calls.updates.push({ filter, update }); return { matchedCount: 1 }; });
  t.mock.method(CashEntry, 'deleteMany', async () => { calls.deletions++; return { deletedCount: 1 }; });
  t.mock.method(Audit, 'create', async records => { calls.audit.push(...records); return records; });
  return { expense, calls };
}

test('expense validation rejects invalid money and forged attribution', () => {
  for (const patch of [{ amount: 0 }, { amount: -5 }, { amount: 1.5 }, { method: 'coin' }, { expectedRevision: -1 }]) {
    assert.equal(schemas.expenseUpdate.safeParse({ ...body, ...patch }).success, false);
  }
  const parsed = schemas.expenseUpdate.parse({ ...body, actorName: 'Fake', updatedByName: 'Fake' });
  assert.equal(parsed.actorName, undefined);
  assert.equal(parsed.updatedByName, undefined);
});

test('expense creation needs no shift and records the employee name', async t => {
  let cashEntry;
  let created;
  t.mock.method(mongoose.connection, 'transaction', async operation => operation({}));
  t.mock.method(Expense, 'create', async records => { [created] = records; return [{ _id: expenseId, ...created }]; });
  t.mock.method(CashEntry, 'insertMany', async records => { [cashEntry] = records; return records; });
  t.mock.method(Audit, 'create', async records => records);
  const res = response();
  await createExpense({ ...req({ title: 'Ijara', category: 'Ijara', amount: 200, method: 'cash', note: '' }, 'seller'), method: 'POST', path: '/expenses' }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(created.actorName, 'Muharrir');
  assert.equal(created.sellerName, 'Muharrir');
  assert.equal(created.shift, undefined);
  assert.equal(cashEntry.sellerName, 'Muharrir');
  assert.equal(cashEntry.shift, undefined);
});

test('editing an expense updates its cash entry and retains the creator name', async t => {
  const { expense, calls } = setup(t);
  await updateExpense(req(), response());
  assert.equal(expense.actorName, 'Yaratgan');
  assert.equal(String(expense.actor), creator);
  assert.equal(String(expense.updatedBy), editor);
  assert.equal(expense.updatedByName, 'Muharrir');
  assert.equal(expense.revision, 1);
  assert.deepEqual(calls.updates[0].filter, { source: expense._id, type: 'expense' });
  assert.equal(calls.updates[0].update.$set.amount, -300);
  assert.equal(calls.audit[0].detail.before.actorName, 'Yaratgan');
});

test('deleting an expense preserves attribution and removes its cash entry', async t => {
  const { expense, calls } = setup(t);
  expense.requestId = 'original-create-request';
  const res = response();
  await deleteExpense(req({ expectedRevision: 0, reason: 'Xato' }), res);
  assert.equal(res.statusCode, 204);
  assert.ok(expense.deletedAt);
  assert.equal(expense.actorName, 'Yaratgan');
  assert.equal(expense.deletedByName, 'Muharrir');
  assert.equal(expense.requestId, 'original-create-request');
  assert.equal(calls.audit[0].detail.actorName, 'Yaratgan');
  assert.equal(calls.deletions, 1);
  await deleteExpense(req({ expectedRevision: 0, reason: 'Xato' }), response());
  assert.equal(calls.deletions, 1);
});

test('stale edits and deletes fail before any cash change', async t => {
  const { calls } = setup(t);
  for (const operation of [updateExpense, deleteExpense]) {
    await assert.rejects(operation(req({ ...body, expectedRevision: 9 }), response()), error => error.status === 409);
  }
  assert.equal(calls.updates.length, 0);
  assert.equal(calls.deletions, 0);
});

test('seller expense lookups remain scoped to own rows', async t => {
  const filters = [];
  t.mock.method(mongoose.connection, 'transaction', async operation => operation({}));
  t.mock.method(Expense, 'findOne', filter => { filters.push(filter); return { session: async () => null }; });
  for (const operation of [updateExpense, deleteExpense]) {
    await assert.rejects(operation(req(body, 'seller'), response()), error => error.status === 404);
  }
  assert.ok(filters.every(filter => filter.seller === editor && filter._id === expenseId));
});

test('expense lists exclude deleted rows and preserve seller scope', async t => {
  let filter;
  t.mock.method(Expense, 'find', input => { filter = input; return { sort: () => ({ limit: () => ({ lean: async () => [] }) }) }; });
  await expenses({ user: { _id: creator, role: 'seller' }, query: {} }, response());
  assert.equal(filter.seller, creator);
  assert.deepEqual(filter.deletedAt, { $exists: false });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { createPayment, reversePayment, updatePayment, deletePayment } from '../src/controllers/procurement.js';
import { procurementSchemas } from '../src/validations/procurement.js';
import { Supplier, SupplierPayment, ReceiptDocument, MoneyAccount, MoneyEntry, ProcurementAction } from '../src/models/procurement.js';
import { Audit } from '../src/models/management.js';
import { CashEntry } from '../src/models/commerce.js';
import { enterShop } from '../src/utils/tenant.js';

// Modellar so‘rovlari do‘kon kontekstini talab qiladi; bu sinov bazasiz ishlaydi, shuning uchun soxta do‘kon beriladi.
enterShop(new mongoose.Types.ObjectId());

const supplierId = 'a'.repeat(24);
const actorId = 'b'.repeat(24);
const documentId = 'c'.repeat(24);
const payload = method => ({ supplier: supplierId, amount: 400, method, paidAt: '2020-01-01T12:00:00+05:00', requestId: 'recorded-payment-123' });

test('supplier payments accept cash, card and bank without a money account', async () => {
  for (const method of ['cash', 'card', 'transfer']) {
    const parsed = procurementSchemas.payment.parse(payload(method));
    assert.equal(parsed.sourceType, 'recorded');
    assert.equal(parsed.account, undefined);
    await new SupplierPayment({ ...parsed, actor: actorId, number: 'TOL-TEST' }).validate();
  }
  assert.equal(procurementSchemas.payment.safeParse({ ...payload('cash'), account: actorId }).success, false);
  assert.equal(procurementSchemas.payment.safeParse(payload('invalid')).success, false);
});

test('recording and reversing a payment updates supplier debt without touching cash or bank accounts', async t => {
  const payments = [];
  const supplier = { _id: supplierId, name: 'SAG', active: true, openingBalance: 0, revision: 0,
    set(values) { Object.assign(this, values); }, async save() {} };
  const document = { _id: documentId, total: 1000, settled: 0 };
  t.mock.method(mongoose.connection, 'transaction', async operation => operation({}));
  t.mock.method(Supplier, 'findOneAndUpdate', async () => { supplier.revision++; return supplier; });
  t.mock.method(ReceiptDocument, 'find', () => ({ select: () => ({ sort: () => ({ session: () => ({ lean: async () => [document] }) }) }) }));
  t.mock.method(ReceiptDocument, 'bulkWrite', async updates => { document.settled = updates[0].updateOne.update.$set.settled; });
  t.mock.method(SupplierPayment.prototype, 'save', async function () { if (!payments.includes(this)) payments.push(this); return this; });
  t.mock.method(SupplierPayment, 'findById', id => ({ session: async () => payments.find(payment => String(payment._id) === String(id)) }));
  t.mock.method(SupplierPayment, 'find', () => ({ select: () => ({ sort: () => ({ session: () => ({ lean: async () => payments.filter(payment => payment.status === 'posted').map(payment => payment.toObject()) }) }) }) }));
  t.mock.method(SupplierPayment, 'bulkWrite', async updates => {
    for (const update of updates) payments.find(payment => String(payment._id) === String(update.updateOne.filter._id)).set(update.updateOne.update.$set);
  });
  t.mock.method(Audit, 'create', async () => []);
  t.mock.method(ProcurementAction, 'create', async values => values);
  for (const [Model, method] of [[MoneyAccount, 'findById'], [MoneyAccount, 'findOneAndUpdate'], [MoneyEntry, 'create'], [CashEntry, 'create']]) {
    t.mock.method(Model, method, () => { assert.fail('Recorded payments must not touch cash or bank balances'); });
  }
  const req = { user: { _id: actorId, name: 'Admin', role: 'admin' }, app: { get: () => null } };
  let result;
  const res = { status() { return this; }, json(value) { result = value; } };
  for (const method of ['cash', 'card', 'transfer']) {
    const { requestId, ...valid } = procurementSchemas.payment.parse(payload(method));
    await createPayment({ ...req, valid }, res);
    assert.equal(result.sourceType, 'recorded');
    assert.equal(result.method, method);
    assert.equal(supplier.outstanding, 600);
    assert.equal(document.settled, 400);
    const id = String(result._id);
    await reversePayment({ ...req, params: { id }, valid: { reason: 'Xato qayd etilgan' } }, res);
    assert.equal(result.status, 'reversed');
    assert.equal(supplier.outstanding, 1000);
    assert.equal(document.settled, 0);
  }
});

test('editing and deleting a recorded payment recalculates debt', async t => {
  const supplier = { _id: supplierId, name: 'SAG', active: true, openingBalance: 0, revision: 0,
    set(values) { Object.assign(this, values); }, async save() {} };
  const document = { _id: documentId, total: 1000, settled: 400 };
  const payment = new SupplierPayment({ _id: 'd'.repeat(24), number: 'TOL-TEST', supplier: supplierId, supplierName: 'SAG', actor: actorId,
    amount: 400, method: 'cash', sourceType: 'recorded', paidAt: new Date('2020-01-01T00:00:00Z') });
  let present = true;
  t.mock.method(mongoose.connection, 'transaction', async operation => operation({}));
  t.mock.method(Supplier, 'findOneAndUpdate', async () => { supplier.revision++; return supplier; });
  t.mock.method(SupplierPayment, 'findById', () => ({ session: async () => present ? payment : null }));
  t.mock.method(SupplierPayment.prototype, 'save', async function () { return this; });
  t.mock.method(SupplierPayment.prototype, 'deleteOne', async () => { present = false; });
  t.mock.method(SupplierPayment, 'find', () => ({ select: () => ({ sort: () => ({ session: () => ({ lean: async () => present ? [payment.toObject()] : [] }) }) }) }));
  t.mock.method(ReceiptDocument, 'find', () => ({ select: () => ({ sort: () => ({ session: () => ({ lean: async () => [document] }) }) }) }));
  t.mock.method(ReceiptDocument, 'bulkWrite', async updates => { document.settled = updates[0].updateOne.update.$set.settled; });
  t.mock.method(SupplierPayment, 'bulkWrite', async () => {});
  t.mock.method(Audit, 'create', async () => []);
  for (const [Model, method] of [[MoneyAccount, 'findOneAndUpdate'], [MoneyEntry, 'create'], [CashEntry, 'create']]) {
    t.mock.method(Model, method, () => { assert.fail('Editing recorded payments must not move money accounts'); });
  }
  const req = { user: { _id: actorId, name: 'Admin', role: 'admin' }, app: { get: () => null }, params: { id: String(payment._id) } };
  let result;
  const res = { status(code) { result = { status: code }; return this; }, json(value) { result = value; }, end() {} };
  await updatePayment({ ...req, valid: procurementSchemas.paymentUpdate.parse({ amount: 600, method: 'card', paidAt: '2020-01-02T12:00:00+05:00' }) }, res);
  assert.equal(result.amount, 600);assert.equal(result.method, 'card');
  assert.equal(document.settled, 600);assert.equal(supplier.outstanding, 400);
  await deletePayment({ ...req, valid: procurementSchemas.paymentDelete.parse({ reason: 'Xato to‘lov' }) }, res);
  assert.equal(result.status, 204);assert.equal(present, false);
  assert.equal(document.settled, 0);assert.equal(supplier.outstanding, 1000);
});

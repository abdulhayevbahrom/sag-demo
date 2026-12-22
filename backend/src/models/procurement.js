import mongoose from 'mongoose';
import './tenant-plugin.js';

const { Schema } = mongoose;
const id = (ref, required = false) => ({ type: Schema.Types.ObjectId, ...(ref ? { ref } : {}), required });
const money = { type: Number, default: 0 };
const text = { type: String, trim: true };
const actor = { actor: id('Employee', true), actorName: text };
const token = { requestId: { ...text, select: false }, requestFingerprint: { ...text, select: false } };
function model(name, fields, indices = []) {
  const schema = new Schema(fields, { timestamps: true, versionKey: false });
  for (const [keys, options] of indices) schema.index({ shop: 1, ...keys }, options);
  return mongoose.model(name, schema);
}
const uniqueCommand = [{ actor: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } }];

export const Supplier = model('Supplier', {
  name: { ...text, required: true }, nameKey: { ...text, required: true }, phone: text, note: text,
  active: { type: Boolean, default: true }, preferred: { type: Boolean, default: false },
  openingBalance: money, openingDate: Date, balance: money, outstanding: money, advance: money,
  totalPurchases: money, totalPayments: money, revision: money, ...actor, ...token,
}, [[{ nameKey: 1 }, { unique: true }], [{ preferred: 1 }, { unique: true, partialFilterExpression: { preferred: true } }], uniqueCommand]);

const line = new Schema({
  product: id('Product', true), name: text, unit: text, width: Number, length: Number, quantity: Number, cost: Number, total: Number,
  roll: id(), rollLabel: text, baleWeight: Number, movement: id('StockMovement'),
  stockBefore: Number, costBefore: Number, costAfter: Number, priceBefore: Number, priceAfter: Number, originalCost: Number,
  employeePriceModeBefore: String, employeePriceValueBefore: Number,
}, { _id: true });
export const ReceiptDocument = model('ReceiptDocument', {
  number: { ...text, required: true }, kind: { type: String, enum: ['purchase', 'production'], required: true },
  supplier: id('Supplier'), supplierName: text, lines: [line], total: money, settled: money,
  currency: { type: String, enum: ['UZS', 'USD'], default: 'UZS' }, exchangeRate: Number, originalTotal: Number,
  receivedAt: { type: Date, required: true }, dueAt: Date, reference: text, note: text,
  status: { type: String, enum: ['posted', 'cancelled'], default: 'posted' },
  cancelledAt: Date, cancelledBy: id('Employee'), cancelReason: text,
  legacyReceipt: id('StockMovement'), ...actor, ...token,
}, [[{ number: 1 }, { unique: true }], [{ supplier: 1, status: 1, dueAt: 1 }],
  [{ receivedAt: -1 }], [{ cancelledAt: -1 }, { sparse: true }],
  [{ legacyReceipt: 1 }, { unique: true, partialFilterExpression: { legacyReceipt: { $type: 'objectId' } } }], uniqueCommand]);

const allocation = new Schema({ document: id('ReceiptDocument'), amount: Number, opening: Boolean }, { _id: false });
export const SupplierPayment = model('SupplierPayment', {
  number: { ...text, required: true }, supplier: id('Supplier', true), supplierName: text,
  amount: { type: Number, required: true }, originalAmount: Number, currency: { type: String, enum: ['UZS', 'USD'], default: 'UZS' }, exchangeRate: Number,
  method: { type: String, enum: ['cash', 'card', 'transfer'] },
  sourceType: { type: String, enum: ['recorded', 'account', 'shift', 'legacy'], required: true },
  account: id('MoneyAccount'), accountName: text, paidAt: { type: Date, required: true },
  preferredAllocations: [allocation], allocations: [allocation], unallocated: money,
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reversedAt: Date, reversedBy: id('Employee'), reversalReason: text, legacyReceipt: id('StockMovement'),
  note: text, ...actor, ...token,
}, [[{ number: 1 }, { unique: true }], [{ supplier: 1, status: 1, paidAt: 1 }],
  [{ paidAt: -1 }], [{ reversedAt: -1 }, { sparse: true }], uniqueCommand]);

export const MoneyAccount = model('MoneyAccount', {
  name: { ...text, required: true }, nameKey: { ...text, required: true },
  kind: { type: String, enum: ['cash', 'bank'], required: true }, openingBalance: money, balance: money,
  active: { type: Boolean, default: true }, ...actor, ...token,
}, [[{ nameKey: 1 }, { unique: true }], uniqueCommand]);
export const MoneyEntry = model('MoneyEntry', {
  account: id('MoneyAccount', true), accountName: text, amount: Number, balanceAfter: Number,
  type: { type: String, enum: ['opening', 'funding', 'supplier_payment', 'supplier_reversal'], required: true },
  source: id(), note: text, ...actor, ...token,
}, [[{ account: 1, createdAt: -1 }], uniqueCommand]);

export const ProcurementAction = model('ProcurementAction', {
  kind: text, target: id(), response: Schema.Types.Mixed, ...actor, ...token,
}, [uniqueCommand]);

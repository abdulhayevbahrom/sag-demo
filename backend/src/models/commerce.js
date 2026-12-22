import mongoose from 'mongoose';
import './tenant-plugin.js';

const { Schema } = mongoose;
const id = (ref, options = {}) => ({ type: Schema.Types.ObjectId, ...(ref ? { ref } : {}), ...options });
const text = (options = {}) => ({ type: String, trim: true, ...options });
const number = (options = {}) => ({ type: Number, default: 0, ...options });
const time = (options = {}) => ({ type: Date, ...options });
const model = (name, fields, indices = []) => {
  const schema = new Schema(fields, { timestamps: true, versionKey: false, suppressReservedKeysWarning: true });
  for (const [keys, options] of indices) schema.index({ shop: 1, ...keys }, options);
  return mongoose.model(name, schema);
};

export const PAYMENT_METHODS = ['cash', 'card', 'transfer'];
export const PRODUCT_UNITS = ['dona', 'metr', 'm2', 'kg'];

const payment = new Schema({
  method: text({ enum: PAYMENT_METHODS, required: true }),
  amount: number({ required: true }),
}, { _id: false });

const roll = new Schema({
  label: text({ required: true }),
  baleWeight: number(),
  cost: { type: Number, select: false },
  stock: number(),
  reserved: number(),
});

export const Product = model('Product', {
  barcode: text({ required: true, match: /^\d{4}$/ }),
  name: text({ required: true }),
  image: text(),
  color: text(),
  width: Number,
  length: Number,
  unit: text({ enum: PRODUCT_UNITS, default: 'dona' }),
  category: id('PriceCatalogItem'),
  price: number(),
  squareMeterPrice: number(),
  meterPrice: number(),
  employeePriceMode: text({ enum: ['percent', 'fixed'], default: 'fixed' }),
  employeePriceValue: number(),
  employeePrice: number(),
  cost: number({ select: false }),
  stock: number(),
  reserved: number(),
  lowStock: number(),
  bonusEligible: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  rolls: [roll],
  sourceProduct: id('Product'),
  promotionPiece: { type: Boolean, default: false },
}, [
  [{ barcode: 1 }, { unique: true, partialFilterExpression: { barcode: { $type: 'string' } } }],
  [{ name: 1, _id: 1 }],
  [{ name: 1, _id: 1 }, { name: 'product_page_name', collation: { locale: 'en', strength: 2, numericOrdering: true } }],
]);

export const ProductImage = model('ProductImage', {
  contentType: text({ required: true, enum: ['image/jpeg', 'image/png', 'image/webp'] }),
  data: { type: Buffer, required: true },
});

export const StockMovement = model('StockMovement', {
  product: id('Product', { required: true }),
  productName: text(),
  productUnit: text(),
  cancelledAt: time(),
  cancelReason: text(),
  roll: id(),
  rollLabel: text(),
  type: text({ enum: ['receipt', 'sale', 'return', 'count', 'promotion_out', 'promotion_in'], required: true }),
  quantity: number(),
  stockAfter: number(),
  unitCost: number({ select: false }),
  supplier: text(),
  receivedAt: time(),
  totalCost: { type: Number, select: false },
  paidAmount: { type: Number, default: 0, select: false },
  actor: id('Employee'),
  actorName: text(),
  requestId: text({ select: false }),
  requestFingerprint: text({ select: false }),
  source: id(),
  procurement: id('ReceiptDocument'),
  note: text(),
}, [
  [{ product: 1, createdAt: -1 }],
  [{ product: 1, type: 1, createdAt: -1 }],
  [{ type: 1, procurement: 1, createdAt: -1 }],
  [{ actor: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } }],
]);

export const StockPayment = model('StockPayment', {
  receipt: id('StockMovement', { required: true }),
  amount: number({ required: true }),
  method: text({ enum: PAYMENT_METHODS, required: true }),
  paidAt: time({ default: Date.now }),
  actor: id('Employee', { required: true }),
  actorName: text(),
  note: text(),
  requestId: text({ select: false }),
  requestFingerprint: text({ select: false }),
}, [
  [{ receipt: 1, createdAt: -1 }],
  [{ actor: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } }],
]);

const stockCountLine = new Schema({
  product: id('Product', { required: true }),
  roll: id(),
  rollLabel: text(),
  quantity: number(),
  stockAtCount: number(),
  difference: Number,
}, { _id: false });

export const StockCount = model('StockCount', {
  lines: [stockCountLine],
  note: text(),
  actor: id('Employee'),
  actorName: text(),
  approvedBy: id('Employee'),
  approvedAt: time(),
  status: text({ enum: ['pending', 'approved', 'cancelled'], default: 'pending' }),
}, [[{ createdAt: -1 }]]);

const reservationLine = new Schema({
  product: id('Product', { required: true }),
  name: text(),
  roll: id(),
  rollLabel: text(),
  quantity: number(),
}, { _id: false });

export const Reservation = model('Reservation', {
  customer: id('Customer', { required: true }),
  customerName: text(),
  lines: [reservationLine],
  note: text(),
  seller: id('Employee', { required: true }),
  sellerName: text(),
  sale: id('Sale'),
  deposit: payment,
  depositRefundedAt: time(),
  depositRefundedBy: id('Employee'),
  depositRefundMethod: text({ enum: PAYMENT_METHODS }),
  requestId: text({ select: false }),
  requestFingerprint: text({ select: false }),
  expiresAt: time({ required: true }),
  status: text({ enum: ['active', 'cancelled', 'expired', 'sold'], default: 'active' }),
}, [
  [{ status: 1, expiresAt: 1 }],
  [{ seller: 1, createdAt: -1 }],
  [{ seller: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } }],
]);

export const Customer = model('Customer', {
  name: text({ required: true }),
  phone: text(),
  note: text(),
  bonusBalance: number(),
}, [[{ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } }]]);

export const Organization = model('Organization', {
  name: text({ required: true }),
  phone: text(),
  active: { type: Boolean, default: true },
}, [[{ name: 1 }, { unique: true }]]);

export const BonusEntry = model('BonusEntry', {
  customer: id('Customer', { required: true }),
  sale: id('Sale'),
  actor: id('Employee'),
  type: text({ enum: ['earn', 'redeem', 'restore', 'reverse'], required: true }),
  amount: number(),
}, [[{ customer: 1, createdAt: -1 }]]);

export const Campaign = model('Campaign', {
  name: text({ required: true }),
  description: text(),
  products: [id('Product')],
  discountPercent: number(),
  kpiPerUnit: number(),
  startAt: time({ required: true }),
  endAt: time({ default: null }),
  active: { type: Boolean, default: true },
}, [[{ active: 1, startAt: 1, endAt: 1, products: 1 }]]);

const saleLine = new Schema({
  product: id('Product', { required: true }),
  name: text(),
  barcode: text(),
  color: text(),
  width: number(),
  length: number(),
  roll: id(),
  rollLabel: text(),
  unit: text(),
  quantity: number(),
  areaQuantity: Number,
  returnedQuantity: number(),
  price: number(),
  originalPrice: number(),
  subtotal: number(),
  discount: number(),
  bonusUsed: number(),
  bonusEarn: number(),
  bonusEligible: Boolean,
  total: number(),
  costTotal: number({ select: false }),
  campaign: id('Campaign'),
  campaignName: text(),
  kpi: number(),
  campaignArea: number(),
  campaignBonusRate: number(),
  campaignAreaBonus: number(),
});

export const Sale = model('Sale', {
  number: text({ required: true }),
  requestId: text({ select: false }),
  requestFingerprint: text({ select: false }),
  seller: id('Employee', { required: true }),
  sellerName: text(),
  customer: id('Customer'),
  customerName: text(),
  customerPhone: text(),
  debtParty: text({ enum: ['customer', 'organization'] }),
  organization: id('Organization'),
  organizationName: text(),
  organizationPhone: text(),
  reservation: id('Reservation'),
  exchangeFor: id('Return'),
  deposit: number(),
  depositMethod: text({ enum: PAYMENT_METHODS }),
  lines: [saleLine],
  payments: [payment],
  subtotal: number(),
  discount: number(),
  bonusUsed: number(),
  bonusEarned: number(),
  total: number(),
  paid: number(),
  debt: number(),
  dueDate: time(),
  returnedTotal: number(),
  costTotal: number({ select: false }),
  kpiTotal: number(),
  campaignAreaTotal: number(),
  campaignAreaBonusTotal: number(),
  returnedCost: number({ select: false }),
  returnedKpi: number(),
  status: text({ enum: ['completed', 'returned'], default: 'completed' }),
}, [
  [{ number: 1 }, { unique: true }],
  [{ exchangeFor: 1 }, { unique: true, partialFilterExpression: { exchangeFor: { $type: 'objectId' } } }],
  [{ seller: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } }],
  [{ seller: 1, createdAt: -1 }],
  [{ debt: 1, dueDate: 1 }],
  [{ createdAt: -1 }],
]);

const returnLine = new Schema({
  line: id(),
  product: id('Product'),
  name: text(),
  quantity: number(),
  total: number(),
  costTotal: number({ select: false }),
  kpi: number(),
  campaignArea: number(),
  campaignAreaBonus: number(),
  bonusRestored: number(),
  bonusReversed: number(),
}, { _id: false });

export const Return = model('Return', {
  sale: id('Sale', { required: true }),
  saleNumber: text(),
  seller: id('Employee', { required: true }),
  sellerName: text(),
  actor: id('Employee', { required: true }),
  requestId: text({ select: false }),
  requestFingerprint: text({ select: false }),
  reason: text(),
  lines: [returnLine],
  amount: number(),
  costTotal: number({ select: false }),
  kpiTotal: number(),
  campaignAreaTotal: number(),
  campaignAreaBonusTotal: number(),
  refund: number(),
  refundMethod: text({ enum: PAYMENT_METHODS }),
  bonusRestored: number(),
  bonusReversed: number(),
}, [
  [{ actor: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } }],
  [{ sale: 1, createdAt: -1 }],
  [{ createdAt: -1 }],
  [{ seller: 1, createdAt: -1 }],
]);

export const CashEntry = model('CashEntry', {
  seller: id('Employee', { required: true }),
  sellerName: text(),
  type: text({ enum: ['sale', 'debt_payment', 'refund', 'expense', 'reservation_deposit', 'reservation_refund', 'supplier_payment', 'supplier_reversal', 'account_transfer'], required: true }),
  method: text({ enum: PAYMENT_METHODS, required: true }),
  amount: number(),
  source: id(),
  requestId: text({ select: false }),
  requestFingerprint: text({ select: false }),
  note: text(),
}, [
  [{ seller: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } }],
  [{ type: 1, createdAt: -1 }],
  [{ seller: 1, createdAt: -1 }],
  [{ source: 1, type: 1, createdAt: 1 }],
]);

export const Expense = model('Expense', {
  title: text({ required: true }),
  category: text({ required: true }),
  amount: number(),
  method: text({ enum: PAYMENT_METHODS, required: true }),
  note: text(),
  actor: id('Employee', { required: true }),
  actorName: text(),
  updatedBy: id('Employee'),
  updatedByName: text(),
  revision: number(),
  deletedAt: time(),
  deletedBy: id('Employee'),
  deletedByName: text(),
  seller: id('Employee'),
  sellerName: text(),
  requestId: text({ select: false }),
  requestFingerprint: text({ select: false }),
}, [
  [{ actor: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } }],
  [{ createdAt: -1 }],
  [{ seller: 1, createdAt: -1 }],
]);

import { z } from 'zod';
import { PAYMENT_METHODS, PRODUCT_UNITS } from '../models/commerce.js';
import { HttpError } from '../utils/http.js';
import { decodeProductImage, maxImageBytes } from '../utils/product-image.js';

const identifier = z.string().regex(/^[a-f0-9]{24}$/i, 'ID noto‘g‘ri.');
const text = (max = 120) => z.string().trim().min(1, 'Qiymat kiriting.').max(max);
const optionalText = (max = 120) => z.string().trim().max(max).optional();
const barcode = z.string().trim().refine((value) => value === '' || /^\d{4}$/.test(value), 'Shtrix-kod 4 ta raqamdan iborat bo‘lsin.').optional();
const date = z.string().trim().refine((value) => value.length > 0 && Number.isFinite(Date.parse(value)), 'Sana noto‘g‘ri.').transform((value) => new Date(value));
const number = (max) => z.number().finite().min(0).max(max);
const money = number(1_000_000_000_000).int();
const unitMoney = number(1_000_000_000).int();
const quantity = number(1_000_000).refine((value) => Math.abs(value * 1000 - Math.round(value * 1000)) < 0.000001, 'Uch xonagacha kasr kiriting.');
const positiveQuantity = quantity.refine((value) => value > 0, 'Miqdor noldan katta bo‘lishi kerak.');
const positiveMoney = money.refine((value) => value > 0, 'Summa noldan katta bo‘lishi kerak.');
const method = z.enum(PAYMENT_METHODS);
const requestId = z.string().trim().min(12).max(100).regex(/^[a-z0-9_-]+$/i).optional();
const unit = z.enum(PRODUCT_UNITS);
const stockLine = z.object({ product: identifier, quantity, roll: identifier.optional() });
const saleItem = stockLine.extend({ quantity: positiveQuantity, saleWidth: positiveQuantity.optional(), areaQuantity: positiveQuantity.optional(), price: unitMoney.optional(), total: money.optional() });
const note = optionalText(600);
const payment = z.object({ method, amount: positiveMoney });

const product = z.object({
  barcode,
  name: text(),
  imageData: z.string().max(Math.ceil(maxImageBytes / 3) * 4 + 40).refine((value) => {
    try { decodeProductImage(value); return true; } catch { return false; }
  }, 'JPG, PNG yoki WebP rasm yuklang (3 MB gacha).').nullable().optional(),
  color: optionalText(80),
  width: number(10_000).optional(),
  length: number(10_000).optional(),
  unit: unit.default('dona'),
  category: identifier.optional(),
  cost: unitMoney.optional(),
  price: unitMoney,
  employeePriceMode: z.enum(['percent', 'fixed']).optional(),
  employeePriceValue: unitMoney.optional(),
  lowStock: quantity.optional(),
  bonusEligible: z.boolean().optional(),
  active: z.boolean().optional(),
});

const receiptFields = z.object({
  quantity: positiveQuantity, cost: unitMoney, rollLabel: optionalText(80),
  supplier: optionalText(120), receivedAt: date.optional(),
  paidAmount: money.optional(), paymentMethod: method.optional(),
}).refine((value) => (value.paidAmount ?? 0) <= Math.round(value.quantity * value.cost), 'To‘lov kirim summasidan oshmasin.');

const customer = z.object({
  name: text(),
  phone: optionalText(30).transform((value) => value?.replace(/[^0-9+]/g, '') || undefined)
    .refine((value) => !value || /^\+?[0-9]{7,15}$/.test(value), 'Telefon raqami noto‘g‘ri.'),
  note,
});
const organization = z.object({ name: text(), phone: optionalText(30) });

const campaign = z.object({
  name: text(),
  description: note,
  products: z.array(identifier).min(1).max(200),
  discountPercent: number(100),
  kpiPerUnit: unitMoney.optional(),
  startAt: date,
  endAt: date.nullable().optional(),
  active: z.boolean().optional(),
});

export const schemas = {
  identifier,
  product,
  productUpdate: product.partial().safeExtend({ unit: unit.optional() }),
  promotionPiece: z.object({ quantity: positiveQuantity }),
  receipt: receiptFields.safeExtend({ note, requestId }),
  receiptPayment: payment.extend({ note, requestId }),
  stockCount: z.object({ lines: z.array(stockLine).min(1).max(100), note }),
  stockCountCancel: z.object({ reason: text(600) }),
  reservation: z.object({
    customer: identifier, lines: z.array(saleItem).min(1).max(40), expiresAt: date, note,
    deposit: payment.optional(), requestId,
  }),
  reservationUpdate: z.object({
    customer: identifier, lines: z.array(saleItem).min(1).max(40), expiresAt: date, note,
  }),
  reservationCancel: z.object({ reason: text(600) }),
  depositRefund: z.object({ method: method.optional(), requestId }),
  customer,
  customerUpdate: customer.partial(),
  organization,
  campaign,
  campaignUpdate: campaign.partial(),
  sale: z.object({
    items: z.array(saleItem).max(40).default([]),
    payments: z.array(payment).max(6).default([]),
    customer: identifier.optional().nullable(),
    debtParty: z.enum(['customer', 'organization']).optional(),
    organization: identifier.optional().nullable(),
    discount: money.default(0),
    bonusUsed: money.default(0),
    dueDate: date.optional().nullable(),
    reservation: identifier.optional(),
    exchangeFor: identifier.optional(),
    expectedTotal: money.optional(),
    expectedPaid: money.optional(),
    requestId,
  }).refine((value) => value.items.length > 0 || value.reservation, 'Savdoga mahsulot qo‘shing.'),
  return: z.object({
    items: z.array(z.object({ line: identifier, quantity: positiveQuantity })).min(1).max(40),
    reason: text(600),
    refundMethod: method.optional(),
    requestId,
  }),
  debtPayment: payment.extend({ requestId }),
  expense: z.object({ title: text(), category: text(80), amount: positiveMoney, method, note, requestId }),
  expenseUpdate: z.object({ title: text(), category: text(80), amount: positiveMoney, method, note, expectedRevision: z.number().int().min(0) }),
  expenseDelete: z.object({ expectedRevision: z.number().int().min(0), reason: text(600) }),
};

export function validate(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      const issue = result.error.issues[0];
      return next(new HttpError(422, issue.path.length ? `${issue.path.join('.')} — ${issue.message}` : issue.message));
    }
    req.valid = result.data;
    next();
  };
}

export function validateId(req, _res, next) {
  if (!identifier.safeParse(req.params.id).success) return next(new HttpError(400, 'ID noto‘g‘ri.'));
  next();
}

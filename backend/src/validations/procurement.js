import { z } from 'zod';
import { schemas } from './commerce.js';

const id = z.string().regex(/^[a-f0-9]{24}$/i, 'ID noto‘g‘ri.');
const text = (max = 120) => z.string().trim().min(1, 'Qiymat kiriting.').max(max);
const note = z.string().trim().max(600).optional();
const money = z.number().int().min(0).max(1_000_000_000_000);
const positive = money.refine(n => n > 0, 'Summa noldan katta bo‘lsin.');
const date = z.iso.datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value)), 'Sana noto‘g‘ri.').transform(value => new Date(value));
const requestId = z.string().min(12).max(100).regex(/^[a-z0-9_-]+$/i);
const qty = z.number().positive().max(1_000_000).refine(value => Math.abs(value * 1000 - Math.round(value * 1000)) < .000001, 'Uch xonagacha kasr kiriting.');
const allocations = z.array(z.object({ document: id, amount: positive })).max(100).default([]);

export const procurementSchemas = {
  supplier: z.object({ name: text(), phone: z.string().trim().max(30).optional(), note,
    openingBalance: z.number().int().min(-1_000_000_000_000).max(1_000_000_000_000).default(0),
    openingDate: date.optional(), preferred: z.boolean().default(false), requestId }),
  supplierUpdate: z.object({ name: text().optional(), phone: z.string().trim().max(30).optional(), note,
    active: z.boolean().optional(), preferred: z.boolean().optional() }),
  receipt: z.object({ kind: z.enum(['purchase', 'production']), supplier: id.optional(),
    currency: z.enum(['USD', 'UZS']).default('USD'),
    expectedSupplierRevision: z.number().int().nonnegative().optional(),
    receivedAt: date, dueAt: date.optional(), reference: z.string().trim().max(100).optional(), note, requestId,
    lines: z.array(z.object({ product: id.optional(), newProduct: schemas.product.omit({ cost: true, active: true }).optional(), quantity: qty, baleWeight: qty.optional(), cost: z.number().min(0).max(1_000_000_000).refine(n => Math.abs(Math.round(n * 100) - n * 100) < 0.000001, 'Ikki xonagacha kasr kiriting.'), price: money.max(1_000_000_000).optional(), rollLabel: z.string().trim().max(80).optional() })
      .refine(line => Boolean(line.product) !== Boolean(line.newProduct), 'Mavjud mahsulotni tanlang yoki yangi mahsulot ma’lumotlarini kiriting.')).min(1).max(100),
  }).superRefine((value, ctx) => {
    if (value.kind === 'purchase' && !value.supplier) ctx.addIssue({ code: 'custom', message: 'Yetkazib beruvchini tanlang.', path: ['supplier'] });
    if (value.kind === 'production' && (value.supplier || value.dueAt)) ctx.addIssue({ code: 'custom', message: 'O‘z ishlab chiqarishida yetkazib beruvchi va qarz muddati bo‘lmaydi.' });
    if (value.dueAt && value.dueAt < value.receivedAt) ctx.addIssue({ code: 'custom', message: 'To‘lov muddati kirim sanasidan oldin bo‘lmasin.', path: ['dueAt'] });
    if (value.currency === 'UZS') value.lines.forEach((line, index) => {
      if (!Number.isInteger(line.cost)) ctx.addIssue({ code: 'custom', message: 'So‘m narxi butun son bo‘lsin.', path: ['lines', index, 'cost'] });
    });
    value.lines.forEach((line, index) => {
      if (line.newProduct?.unit === 'kg' && !(line.newProduct.price > 0)) ctx.addIssue({ code: 'custom', message: 'Paxtaning 1 kg sotuv narxini kiriting.', path: ['lines', index, 'newProduct', 'price'] });
      if (line.baleWeight && (Math.abs(line.quantity / line.baleWeight - Math.round(line.quantity / line.baleWeight)) > 0.000001 || value.currency !== 'UZS')) ctx.addIssue({ code: 'custom', message: 'To‘y soni va vaznini tekshiring.', path: ['lines', index, 'baleWeight'] });
    });
  }),
  receiptUpdate: z.object({ expectedUpdatedAt: date, receivedAt: date, kind: z.enum(['purchase', 'production']).optional(), supplier: id.optional(), dueAt: date.optional(), reference: z.string().trim().max(100).optional(), note,
    lines: z.array(z.object({ id, name: text().optional(), color: z.string().trim().max(80).optional(), category: id.nullable().optional(), barcode: z.string().regex(/^\d{4}$/).optional(), lowStock: z.number().min(0).max(1_000_000).optional(), imageData: schemas.product.shape.imageData, quantity: qty, width: z.number().positive().max(10_000).optional(), length: z.number().positive().max(10_000).optional(), cost: z.number().min(0).max(1_000_000_000).refine(n => Math.abs(Math.round(n * 100) - n * 100) < 0.000001, 'Ikki xonagacha kasr kiriting.') })).min(1).max(100),
  }),
  payment: z.object({ supplier: id, amount: z.number().positive().max(1_000_000_000_000), currency: z.enum(['UZS', 'USD']).default('UZS'), expectedExchangeRate: z.number().positive().optional(), method: z.enum(['cash', 'card', 'transfer']),
    expectedSupplierRevision: z.number().int().nonnegative().optional(),
    sourceType: z.enum(['recorded', 'account']).default('recorded'), account: id.optional(), paidAt: date, note, requestId, allocations,
  }).superRefine((value, ctx) => {
    if (value.currency === 'UZS' && !Number.isInteger(value.amount)) ctx.addIssue({ code: 'custom', message: 'So‘m summasi butun bo‘lsin.', path: ['amount'] });
    if (value.currency === 'USD' && Math.abs(Math.round(value.amount * 100) - value.amount * 100) > 0.000001) ctx.addIssue({ code: 'custom', message: 'Dollar summasida ikki xonagacha kasr kiriting.', path: ['amount'] });
    if (value.sourceType === 'account' && !value.account) ctx.addIssue({ code: 'custom', message: 'Pul hisobini tanlang.', path: ['account'] });
    if (value.sourceType === 'recorded' && value.account) ctx.addIssue({ code: 'custom', message: 'Bu to‘lov uchun pul hisobi tanlanmaydi.' });
    if (value.currency === 'UZS' && value.allocations.reduce((sum, entry) => sum + entry.amount, 0) > value.amount) ctx.addIssue({ code: 'custom', message: 'Taqsimlangan summa to‘lovdan ortiq.' });
    if (new Set(value.allocations.map(entry => entry.document)).size !== value.allocations.length) ctx.addIssue({ code: 'custom', message: 'Xarid ikki marta tanlangan.' });
  }),
  paymentUpdate: z.object({ amount: z.number().positive().max(1_000_000_000_000), currency: z.enum(['UZS', 'USD']).default('UZS'), expectedExchangeRate: z.number().positive().optional(), method: z.enum(['cash', 'card', 'transfer']), paidAt: date,
    note, expectedSupplierRevision: z.number().int().nonnegative().optional() }).refine(value => value.currency === 'USD'
    ? Math.abs(Math.round(value.amount * 100) - value.amount * 100) < 0.000001 : Number.isInteger(value.amount), 'To‘lov summasi valyutaga mos bo‘lsin.'),
  paymentDelete: z.object({ reason: text(600) }),
  account: z.object({ name: text(), kind: z.enum(['cash', 'bank']), openingBalance: money.default(0), requestId }),
  funding: z.object({ amount: positive, note: text(600), requestId }),
  reversal: z.object({ reason: text(600), requestId }),
  legacy: z.object({ kind: z.enum(['purchase', 'production']), supplier: id.optional(), requestId })
    .refine(value => value.kind === 'purchase' ? Boolean(value.supplier) : !value.supplier, 'Xarid uchun yetkazib beruvchini tanlang.'),
};

import { z } from 'zod';
import { roles } from '../models/management.js';

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Identifikator yaroqsiz.');
export const money = z.number().int().min(0).max(1_000_000_000_000);
const username = z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{3,40}$/, 'Login uchun 3–40 ta lotin harfi, raqam yoki ._- ishlating.');
export const password = z.string().min(3, 'Parol kamida 3 belgidan iborat bo‘lsin.').max(200);
export const fields = z.object({
  name: z.string().trim().min(2).max(100),
  username,
  password,
  role: z.enum(roles),
  sections: z.array(z.string()).max(25).optional(),
  baseSalary: money.optional(),
  active: z.boolean().optional()
}).strict();

export const login = z.object({ username, password: z.string().min(1).max(200) }).strict();
export const register = z.object({
  shopName: z.string().trim().min(2, 'Do‘kon nomini kiriting.').max(80),
  phone: z.string().trim().max(30).regex(/^[0-9+()\-\s]*$/, 'Telefon raqami noto‘g‘ri.').optional().default(''),
  name: z.string().trim().min(2, 'Ismingizni kiriting.').max(100),
  username,
  password: z.string().min(8, 'Parol kamida 8 belgidan iborat bo‘lsin.').max(200)
}).strict();
export const month = z.string().regex(/^[2-9]\d{3}-(0[1-9]|1[0-2])$/, 'Oyni YYYY-MM formatida kiriting.');
export const attendanceValue = z.object({ value: z.number().min(0).max(1).refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 0.000001, 'Ikki xonagacha kasr kiriting.') }).strict();
export const payrollPayment = z.object({
  month, amount: money.min(1),
  method: z.enum(['cash', 'card', 'transfer']),
  note: z.string().trim().max(250).optional()
}).strict();
export const payrollPaymentEdit = payrollPayment.omit({ month: true });
export const payrollAdjustment = z.object({ month, type: z.enum(['bonus', 'penalty']), amount: money.min(1), note: z.string().trim().min(2).max(250) }).strict();
export const settings = z.object({
  shopName: z.string().trim().min(2).max(100).optional(),
  shopPhone: z.string().trim().max(30).optional(),
  shopAddress: z.string().trim().max(240).optional(),
  autoPrintReceipt: z.boolean().optional(),
  employeeAccessStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  employeeAccessEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  campaignBonusPerSquareMeter: z.number().int().min(0).max(1_000_000).optional(),
  usdMarkup: z.number().int().min(0).max(10_000).optional(),
  rollRemnantMeters: z.number().min(0).max(100).optional(),
  salePriceMode: z.enum(['manual', 'auto', 'auto_edit']).optional(),
  telegramEnabled: z.boolean().optional(),
  telegramHour: z.number().int().min(0).max(23).optional()
}).strict().refine(value => !value.employeeAccessStart || !value.employeeAccessEnd || value.employeeAccessStart !== value.employeeAccessEnd, { message: 'Kirish boshlanishi va tugashi bir xil bo‘lmasin.' });

import mongoose from 'mongoose';
import './tenant-plugin.js';

const { Schema, model } = mongoose;
const objectId = Schema.Types.ObjectId;

export const roles = ['admin', 'seller', 'warehouse'];

const employeeSchema = new Schema({
  name: { type: String, required: true },
  username: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, required: true, enum: roles },
  sections: { type: [String], default: undefined },
  baseSalary: { type: Number, default: 0, min: 0 },
  active: { type: Boolean, default: true },
  archivedAt: Date,
  payrollRevision: { type: Number, default: 0, select: false },
  salaryHistory: {
    type: [{ _id: false, month: String, amount: Number }],
    default: [],
    select: false
  },
  tokenVersion: { type: Number, default: 0, select: false }
}, { timestamps: true, optimisticConcurrency: true });
employeeSchema.index({ shop: 1, role: 1 }, { unique: true, partialFilterExpression: { role: 'admin' } });
export const Employee = model('Employee', employeeSchema);

const audit = new Schema({
  actor: { type: objectId, ref: 'Employee' },
  actorName: { type: String, required: true },
  action: { type: String, required: true },
  target: String,
  detail: Schema.Types.Mixed
}, { timestamps: { createdAt: true, updatedAt: false } });
audit.index({ createdAt: -1 });
audit.index({ action: 1, createdAt: -1 });
export const Audit = model('Audit', audit);

const payroll = new Schema({
  employee: { type: objectId, ref: 'Employee', required: true },
  month: { type: String, required: true },
  baseSalary: { type: Number, required: true },
  paid: { type: Number, default: 0 },
  adjustments: [{ type: { type: String, enum: ['bonus', 'penalty'], required: true }, amount: { type: Number, required: true }, note: { type: String, required: true }, actor: { type: objectId, ref: 'Employee' }, createdAt: { type: Date, default: Date.now } }],
  payments: [{
    amount: { type: Number, required: true },
    method: { type: String, enum: ['cash', 'card', 'transfer'], required: true },
    note: String,
    requestId: String,
    actor: { type: objectId, ref: 'Employee' },
    createdAt: { type: Date, default: Date.now }
  }]
}, { timestamps: true });
payroll.index({ employee: 1, month: 1 }, { unique: true });
export const Payroll = model('Payroll', payroll);

const attendance = new Schema({
  employee: { type: objectId, ref: 'Employee', required: true },
  date: { type: String, required: true },
  value: { type: Number, required: true, min: 0, max: 1 },
  actor: { type: objectId, ref: 'Employee' },
}, { timestamps: true });
attendance.index({ employee: 1, date: 1 }, { unique: true });
attendance.index({ date: 1 });
export const Attendance = model('Attendance', attendance);

const settingsSchema = new Schema({
  shopName: { type: String, default: 'Gilam do‘kon' },
  shopPhone: { type: String, default: '' },
  shopAddress: { type: String, default: '' },
  autoPrintReceipt: { type: Boolean, default: true },
  employeeAccessStart: { type: String, default: '07:00' },
  employeeAccessEnd: { type: String, default: '17:00' },
  campaignBonusPerSquareMeter: { type: Number, default: 500 },
  usdMarkup: { type: Number, default: 100 },
  rollRemnantMeters: { type: Number, default: 3 },
  salePriceMode: { type: String, enum: ['manual', 'auto', 'auto_edit'], default: 'manual' },
  telegramEnabled: { type: Boolean, default: false },
  telegramHour: { type: Number, default: 9 },
  telegramUpdateOffset: { type: Number, default: 0, select: false },
  attendanceSectionsMigrated: { type: Boolean, default: false, select: false }
}, { timestamps: true });
settingsSchema.index({ shop: 1 }, { unique: true });
export const Settings = model('Settings', settingsSchema);

export const JobRun = model('JobRun', new Schema({
  _id: String,
  leaseUntil: Date,
  owner: String,
  completed: Boolean,
  expiresAt: { type: Date, expires: 0 }
}, { tenant: false }));

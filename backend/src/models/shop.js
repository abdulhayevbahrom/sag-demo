import mongoose from 'mongoose';
import './tenant-plugin.js';

const { Schema } = mongoose;

// Do‘kon (tenant). Boshqa modellardan farqli o‘laroq `shop` maydoni yo‘q.
const schema = new Schema({
  name: { type: String, trim: true, required: true, maxlength: 80 },
  phone: { type: String, trim: true, default: '' },
  status: { type: String, enum: ['trial', 'active', 'blocked'], default: 'trial' },
  trialEndsAt: Date,
  // Eski yagona do‘kon (migratsiya) va Telegram bot shu do‘konga bog‘langan.
  primary: { type: Boolean, default: false },
  note: { type: String, trim: true, default: '' },
  // Oxirgi haqiqiy faollik (kirish yoki so‘rov): super-panelda ko‘rsatiladi.
  lastActiveAt: Date,
  // Bloklashdan oldingi holat: blokdan chiqarilganda shu holatga qaytadi (sinov muddati yo‘qolmaydi).
  statusBeforeBlock: { type: String, enum: ['trial', 'active'] },
}, { timestamps: true, versionKey: false, tenant: false });
schema.index({ primary: 1 }, { unique: true, partialFilterExpression: { primary: true } });
schema.index({ status: 1, trialEndsAt: 1 });

export const Shop = mongoose.model('Shop', schema);

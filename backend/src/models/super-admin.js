import mongoose from 'mongoose';
import './tenant-plugin.js';

const { Schema } = mongoose;

// Platforma egasi (do‘konlarni boshqaradi). Hech qaysi do‘konga tegishli emas.
export const SuperAdmin = mongoose.model('SuperAdmin', new Schema({
  username: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  tokenVersion: { type: Number, default: 0, select: false },
}, { timestamps: true, tenant: false }));

export const SuperAudit = mongoose.model('SuperAudit', new Schema({
  admin: String,
  action: { type: String, required: true },
  shop: Schema.Types.ObjectId,
  shopName: String,
  detail: Schema.Types.Mixed,
}, { timestamps: { createdAt: true, updatedAt: false }, tenant: false }));

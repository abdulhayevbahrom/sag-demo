import mongoose from 'mongoose';
import './tenant-plugin.js';

const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  text: { type: String, required: true, maxlength: 2000 },
  dueDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
  priority: { type: String, enum: ['normal', 'important'], default: 'normal' },
  done: { type: Boolean, default: false }
}, { timestamps: true });
schema.index({ owner: 1, createdAt: -1 });
export const Reminder = mongoose.model('Reminder', schema);

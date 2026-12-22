import mongoose from 'mongoose';
import './tenant-plugin.js';

const { Schema, model } = mongoose;
export const PriceCatalogItem = model('PriceCatalogItem', new Schema({
  name: { type: String, trim: true, required: true },
  unit: { type: String, enum: ['dona', 'metr'] },
  width: Number,
  length: Number,
  squareMeterPrice: Number,
  meterPrice: Number,
  promotionSquareMeterPrice: Number,
}, { timestamps: true }));

export const PriceCatalogMigration = model('PriceCatalogMigration', new Schema({
  _id: String,
  completedAt: Date,
}, { tenant: false }));

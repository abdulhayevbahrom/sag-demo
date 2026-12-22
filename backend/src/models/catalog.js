import mongoose from 'mongoose';
import './tenant-plugin.js';

const schema = new mongoose.Schema({
  name: { type: String, trim: true, required: true },
  area: { type: Number, required: true, min: 0 },
  image: { type: String, required: true },
}, { timestamps: true });
schema.index({ shop: 1, name: 1, area: -1, _id: 1 }, { collation: { locale: 'en', strength: 2, numericOrdering: true } });
export const CatalogItem = mongoose.model('CatalogItem', schema);

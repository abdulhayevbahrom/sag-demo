import mongoose from 'mongoose';
import '../models/management.js';
import '../models/commerce.js';
import '../models/procurement.js';
import '../models/catalog.js';
import '../models/price-catalog.js';
import '../models/reminder.js';

// Do‘kon (shopId) joriy qilinishidan oldingi ma’lumotlar `shop` maydonisiz qoladi.
// Ularni `npm run migrate:shops:apply` bilan asosiy do‘konga biriktirmasdan server ishga tushmaydi.
export async function legacyCollections() {
  const rows = [];
  for (const model of Object.values(mongoose.models)) {
    if (!model.schema.path('shop')) continue;
    const count = await model.collection.countDocuments({ shop: { $exists: false } });
    if (count) rows.push({ model: model.modelName, count });
  }
  return rows;
}

export async function assertShopsMigrated() {
  const rows = await legacyCollections();
  if (rows.length) {
    throw new Error(`Do‘konlarga biriktirilmagan ma’lumotlar bor (${rows.map(row => `${row.model}: ${row.count}`).join(', ')}). Avval "npm run migrate:shops:apply" ni ishga tushiring.`);
  }
}

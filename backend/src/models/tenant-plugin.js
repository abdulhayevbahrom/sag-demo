import mongoose from 'mongoose';
import { currentShop } from '../utils/tenant.js';

// Har bir model (tenant: false bo‘lganlardan tashqari) `shop` maydoniga ega bo‘ladi va barcha
// so‘rovlar joriy do‘kon bilan cheklanadi. Kontekst bo‘lmasa so‘rov rad etiladi: do‘kon ko‘rsatilmagan
// so‘rov boshqa do‘kon ma’lumotini qaytarib yubormasligi uchun. Ataylab hamma do‘konlar bo‘yicha
// ishlash kerak bo‘lsa, `.setOptions({ allShops: true })` (aggregate uchun `.option({ allShops: true })`) beriladi.
const queryOperations = ['find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace',
  'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany', 'countDocuments', 'distinct'];

export const isShopScoped = model => Boolean(model.schema.path('shop'));

function resolveShop(options = {}) {
  const shop = currentShop();
  if (shop) return new mongoose.Types.ObjectId(shop);
  if (options.allShops) return null;
  throw new Error('Do‘kon konteksti yo‘q: so‘rov do‘kon ichida bajarilishi kerak.');
}

// Ichki (embedded) sxemalarga `shop` kerak emas: faqat hujjat-model sxemalariga qo‘llanadi.
mongoose.set('applyPluginsToChildSchemas', false);
mongoose.plugin(function tenantPlugin(schema) {
  if (schema.options.tenant === false) return;
  schema.add({ shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true } });
  if (!schema.indexes().some(([keys]) => Object.keys(keys).length === 1 && keys.shop === 1)) schema.index({ shop: 1 });

  schema.pre(queryOperations, function () {
    const shop = resolveShop(this.getOptions());
    if (shop) this.setQuery({ ...this.getQuery(), shop });
  });

  schema.pre('aggregate', function () {
    const shop = resolveShop(this.options);
    if (shop) this.pipeline().unshift({ $match: { shop } });
  });

  schema.pre('validate', function () {
    if (!this.shop) this.shop = resolveShop(this.$locals?.allShops ? { allShops: true } : {});
  });

  schema.pre('bulkWrite', function (...args) {
    const operations = args.find(Array.isArray);
    const shop = resolveShop();
    for (const operation of operations ?? []) {
      const [kind, body] = Object.entries(operation)[0];
      if (kind === 'insertOne') body.document.shop ??= shop;
      else if (kind === 'replaceOne') { body.filter = { ...body.filter, shop }; body.replacement.shop = shop; }
      else body.filter = { ...body.filter, shop };
      if (body.update?.$setOnInsert || body.upsert) body.update = { ...body.update, $setOnInsert: { ...body.update?.$setOnInsert, shop } };
    }
  });
});

import mongoose from 'mongoose';
import '../src/config.js';
import { config } from '../src/config.js';
import '../src/models/management.js';
import '../src/models/commerce.js';
import '../src/models/procurement.js';
import '../src/models/catalog.js';
import '../src/models/price-catalog.js';
import '../src/models/reminder.js';
import { Shop } from '../src/models/shop.js';
import { legacyCollections } from '../src/services/shop-migration.js';

// Bir martalik: mavjud yagona do‘kon ma’lumotlarini asosiy do‘konga (primary) biriktiradi.
// Avval zaxira nusxa oling. Standart rejim faqat nima o‘zgarishini ko‘rsatadi, `--apply` esa bajaradi.
const apply = process.argv.includes('--apply');
try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000, autoIndex: false });
  const legacy = await legacyCollections();
  const rawSettings = await mongoose.connection.db.collection('settings').findOne({ _id: 'shop' });
  console.log(legacy.length ? 'Do‘konga biriktirilmagan ma’lumotlar:' : 'Biriktirilmagan ma’lumot yo‘q.');
  for (const row of legacy) console.log(`  ${row.model}: ${row.count}`);
  if (!apply) {
    console.log(legacy.length ? 'Bajarish uchun --apply bilan qayta ishga tushiring.' : '');
  } else {
    let shop = await Shop.findOne({ primary: true });
    shop ??= await Shop.create({ name: rawSettings?.shopName || 'Gilam do‘kon', phone: rawSettings?.shopPhone || '', status: 'active', primary: true });
    for (const model of Object.values(mongoose.models)) {
      if (!model.schema.path('shop') || model.modelName === 'Settings') continue;
      const result = await model.collection.updateMany({ shop: { $exists: false } }, { $set: { shop: shop._id } });
      if (result.modifiedCount) console.log(`  ${model.modelName}: ${result.modifiedCount} ta hujjat biriktirildi`);
    }
    // Sozlamalar: `_id: 'shop'` o‘rniga do‘konning o‘z hujjati.
    if (rawSettings) {
      const { _id, ...rest } = rawSettings;
      await mongoose.connection.db.collection('settings').insertOne({ ...rest, shop: shop._id });
      await mongoose.connection.db.collection('settings').deleteOne({ _id });
    }
    // Narxlar katalogi boshlang‘ich ko‘chirilishi allaqachon bajarilgan.
    const migrations = mongoose.connection.db.collection('pricecatalogmigrations');
    await migrations.updateOne({ _id: 'initial-products' }, { $set: { done: true } });
    // Eski global indekslarni (nomi bir xil, kaliti boshqa bo‘lganlarini ham) olib tashlab, do‘kon bo‘yicha yangilarini yaratadi.
    for (const model of Object.values(mongoose.models)) {
      if (model.schema.options.tenant === false) continue;
      for (const index of await model.collection.indexes().catch(() => [])) {
        if (index.name !== '_id_' && !('shop' in index.key) && !Object.keys(index.key).some(key => key.endsWith('.shop'))) {
          await model.collection.dropIndex(index.name);
        }
      }
    }
    for (const model of Object.values(mongoose.models)) {
      if (model.schema.options.tenant === false) continue;
      await model.syncIndexes();
    }
    console.log(`Tayyor. Asosiy do‘kon: ${shop.name} (${shop._id})`);
  }
} catch (error) {
  console.error(`Migratsiya bajarilmadi: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}

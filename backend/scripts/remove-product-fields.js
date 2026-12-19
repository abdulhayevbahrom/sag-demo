import mongoose from 'mongoose';
import { config } from '../src/config.js';
import '../src/models/management.js';
import { Product } from '../src/models/commerce.js';
import { connectDatabase } from '../src/utils/database.js';

try {
  const apply = process.argv.includes('--apply');
  if (apply) await connectDatabase();
  else await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000, autoIndex: false });

  const affected = await Product.collection.countDocuments({ $or: [
    { sku: { $exists: true } }, { collection: { $exists: true } },
    { manufacturer: { $exists: true } }, { bonusEarn: { $exists: true } },
  ] });
  const indexes = await Product.collection.indexes();
  const skuIndex = indexes.find((index) => Object.keys(index.key).length === 1 && index.key.sku === 1);
  console.log(`Ta’sirlanadigan mahsulotlar: ${affected}. Artikul indeksi: ${skuIndex?.name || 'yo‘q'}.`);
  if (!apply) {
    console.log('Faqat tekshiruv bajarildi. O‘zgartirish uchun --apply kerak.');
  } else {
    if (skuIndex) await Product.collection.dropIndex(skuIndex.name);

    const result = await Product.collection.updateMany({}, {
      $unset: { sku: '', collection: '', manufacturer: '', bonusEarn: '' },
    });
    console.log(`Mahsulotlar yangilandi: ${result.modifiedCount}. Artikul indeksi: ${skuIndex ? 'o‘chirildi' : 'yo‘q'}.`);
  }
} catch (error) {
  console.error(`Mahsulot migratsiyasi bajarilmadi: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}

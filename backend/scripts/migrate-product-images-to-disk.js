process.env.PRODUCT_IMAGE_DIR ||= '/root/sag-demo-data/product-images';
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { ProductImage } from '../src/models/commerce.js';

const { migrateLegacyProductImage, productImageDirectory } = await import('../src/utils/product-image-storage.js');

try {
  const apply = process.argv.includes('--apply');
  if (!config.mongoUri) throw new Error('MONGODB_URI ni belgilang.');
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000, autoIndex: false });
  const count = await ProductImage.countDocuments();
  if (!apply) {
    console.log(`MongoDB'da ${count} ta eski rasm bor. Saqlash joyi: ${productImageDirectory}. Ko‘chirish va MongoDB nusxalarini o‘chirish uchun: npm run migrate:images -- --apply`);
  } else {
    let copied = 0;
    for await (const image of ProductImage.find().select('contentType data').lean().cursor()) {
      await migrateLegacyProductImage(image);
      copied += 1;
      if (copied % 100 === 0) console.log(`Ko‘chirildi: ${copied}/${count}`);
    }
    if (copied !== count) throw new Error(`Kutilgan ${count} ta rasmning ${copied} tasi ko‘chirildi; MongoDB yozuvlari o‘chirilmadi.`);
    await ProductImage.deleteMany({});
    console.log(`Tayyor: ${copied} ta rasm server papkasiga ko‘chirildi, MongoDB nusxalari o‘chirildi.`);
  }
} catch (error) {
  console.error(`Rasm migratsiyasi bajarilmadi: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}

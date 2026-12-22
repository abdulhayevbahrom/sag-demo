import mongoose from 'mongoose';
import { enterShop, findScriptShop } from './shop-context.js';
import { config } from '../src/config.js';
import { Campaign, Product } from '../src/models/commerce.js';
import { Audit } from '../src/models/management.js';

if (!config.mongoUri) throw new Error('MONGODB_URI topilmadi.');
const apply = process.argv.includes('--apply');
await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000 });
enterShop((await findScriptShop())._id);
try {
  const pieces = await Product.distinct('_id', { promotionPiece: true });
  const legacy = await Campaign.find({ products: { $nin: pieces } }).select('_id name products').lean();
  console.log(`Eski aksiyalar: ${legacy.length}`);
  for (const item of legacy) console.log(`${item._id}  ${item.name}`);
  if (!apply) {
    console.log('Faqat ko‘rish rejimi. O‘chirish uchun --apply qo‘shing.');
  } else if (legacy.length) {
    const ids = legacy.map((item) => item._id);
    const targets = ids.map(String);
    await mongoose.connection.transaction(async (session) => {
      await Campaign.deleteMany({ _id: { $in: ids } }).session(session);
      await Audit.deleteMany({ target: { $in: targets }, action: /^campaign\./ }).session(session);
    });
    console.log(`${legacy.length} ta eski aksiya va ularga tegishli boshqaruv tarixi tozalandi. Savdo tarixi saqlandi.`);
  }
} finally {
  await mongoose.disconnect();
}

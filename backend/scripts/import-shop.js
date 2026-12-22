import mongoose from 'mongoose';
import { readFileSync } from 'node:fs';
import { config } from '../src/config.js';

// Super-panelda eksport qilingan do‘kon faylini shu bazaga ko‘chiradi (id'lar saqlanadi, parollar xeshlangan holda ko‘chadi).
// Foydalanish: npm run import:shop -- fayl.json        (faqat tekshiradi)
//              npm run import:shop -- fayl.json --apply
// Mahsulot rasmlari (PRODUCT_IMAGE_DIR papkasi) alohida nusxalanadi.
const { EJSON } = mongoose.mongo.BSON;
const [file] = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const apply = process.argv.includes('--apply');
try {
  if (!file) throw new Error('Eksport fayli yo‘lini bering.');
  const data = EJSON.parse(readFileSync(file, 'utf8'));
  if (data.format !== 'sag-shop-export' || !data.shop?._id) throw new Error('Fayl formati noto‘g‘ri.');
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000, autoIndex: false });
  const db = mongoose.connection.db;
  if (await db.collection('shops').findOne({ _id: data.shop._id })) throw new Error('Bu do‘kon bazada allaqachon bor.');
  console.log(`Do‘kon: ${data.shop.name}`);
  for (const [name, docs] of Object.entries(data.collections)) console.log(`  ${name}: ${docs.length}`);
  if (!apply) {
    console.log('Ko‘chirish uchun --apply bilan qayta ishga tushiring.');
  } else {
    const usernames = (data.collections.employees ?? []).map(employee => employee.username);
    if (usernames.length && await db.collection('employees').findOne({ username: { $in: usernames } })) {
      throw new Error('Bazada bir xil login bor: ko‘chirishdan oldin to‘qnashuvni hal qiling.');
    }
    // Yangi nusxada asosiy do‘kon bo‘lishi mumkin: ko‘chirilgan do‘kon uning o‘rnini egallaydi.
    await db.collection('shops').insertOne({ ...data.shop, primary: !(await db.collection('shops').findOne({ primary: true })) });
    for (const [name, docs] of Object.entries(data.collections)) await db.collection(name).insertMany(docs);
    console.log('Ko‘chirildi. Serverni ishga tushirganda indekslar avtomatik yaratiladi.');
  }
} catch (error) {
  console.error(`Bajarilmadi: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}

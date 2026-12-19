import mongoose from 'mongoose';
import { config } from '../src/config.js';
import '../src/models/management.js';
import { Product } from '../src/models/commerce.js';
import { Audit } from '../src/models/management.js';
import { connectDatabase } from '../src/utils/database.js';

const valid = (value) => typeof value === 'string' && /^\d{4}$/.test(value);

try {
  const apply = process.argv.includes('--apply');
  if (apply) await connectDatabase();
  else await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000, autoIndex: false });
  const products = await Product.collection.find({}, { projection: { _id: 1, name: 1, barcode: 1 } }).toArray();
  const used = new Set(products.filter((item) => valid(item.barcode)).map((item) => item.barcode));
  const affected = products.filter((item) => !valid(item.barcode))
    .sort((a, b) => a.name.localeCompare(b.name) || String(a._id).localeCompare(String(b._id)));
  const candidates = [...Array.from({ length: 9000 }, (_, index) => String(index + 1000)),
    ...Array.from({ length: 1000 }, (_, index) => String(index).padStart(4, '0'))];
  const free = candidates.filter((code) => !used.has(code));
  if (affected.length > free.length) throw new Error('Barcha mahsulotlarga 4 xonali kod yetmaydi.');
  const changes = affected.map((item, index) => ({ _id: item._id, name: item.name, from: item.barcode, to: free[index] }));
  console.log(JSON.stringify({ database: mongoose.connection.name, products: products.length, affected: changes.length, sample: changes.slice(0, 20).map(({ name, from, to }) => ({ name, from: from ?? null, to })) }, null, 2));
  if (apply && changes.length) {
    await mongoose.connection.transaction(async (session) => {
      await Product.collection.bulkWrite(changes.map(({ _id, to }) => ({
        updateOne: { filter: { _id }, update: { $set: { barcode: to } } },
      })), { session });
      await Audit.insertMany(changes.map(({ _id, name, from, to }) => ({
        actorName: 'Tizim', action: 'product.barcode.migrate', target: String(_id),
        detail: { name, oldBarcode: from ?? null, barcode: to },
      })), { session });
    });
    console.log(`${changes.length} ta shtrix-kod 4 xonali kodga almashtirildi.`);
  }
} catch (error) {
  console.error(`Shtrix-kod migratsiyasi bajarilmadi: ${error.name} ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}

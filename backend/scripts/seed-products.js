import mongoose from 'mongoose';
import { enterShop, findScriptShop } from './shop-context.js';
import '../src/config.js';
import { connectDatabase } from '../src/utils/database.js';
import { Product } from '../src/models/commerce.js';
import { Audit } from '../src/models/management.js';
import { schemas } from '../src/validations/commerce.js';

const catalog = [
  ['Samarqand Naqsh', 'dona', 2, 3, 'Bordo', 1_080_000, 1_390_000, 1_850_000, 'fixed', 3],
  ['Buxoro Zarhal', 'dona', 2, 4, 'To‘q ko‘k', 1_760_000, 2_100_000, 2_780_000, 'fixed', 2],
  ['Atlas Ipak', 'dona', 1.5, 2.3, 'Bej', 680_000, 825_000, 1_150_000, 'fixed', 4],
  ['Xiva Meros', 'dona', 2.5, 3.5, 'Qizil', 1_940_000, 2_250_000, 3_050_000, 'fixed', 2],
  ['Navro‘z Klassik', 'dona', 2, 3, 'Yashil', 970_000, 1_250_000, 1_690_000, 'fixed', 3],
  ['Zamin Minimal', 'dona', 1.6, 2.3, 'Kulrang', 560_000, 720_000, 990_000, 'fixed', 5],
  ['Oqshom Soft', 'dona', 2, 2.9, 'Och kulrang', 780_000, 980_000, 1_390_000, 'fixed', 3],
  ['Yulduz Premium', 'dona', 3, 4, 'Shampan', 2_450_000, 18, 3_390_000, 'percent', 2],
  ['Meros Medalion', 'dona', 2, 3, 'Ko‘k', 1_210_000, 1_490_000, 2_090_000, 'fixed', 3],
  ['Baxmal Komfort', 'dona', 1.2, 1.8, '', 420_000, 25, 690_000, 'percent', 5],
  ['Atlas Rulon 80', 'metr', 0.8, null, 'Bej', 115_000, 145_000, 195_000, 'fixed', 8],
  ['Yo‘lak Meros 100', 'metr', 1, null, 'Qizil', 145_000, 180_000, 245_000, 'fixed', 10],
  ['Yo‘lak Sharq 120', 'metr', 1.2, null, 'To‘q ko‘k', 185_000, 20, 290_000, 'percent', 7],
  ['Atlas Rulon 150', 'metr', 1.5, null, 'Kulrang', 230_000, 275_000, 365_000, 'fixed', 6],
  ['Premium Rulon 200', 'metr', 2, null, 'Jigarrang', 340_000, 15, 520_000, 'percent', 5],
].map(([name, unit, width, length, color, cost, employeePriceValue, price, employeePriceMode, lowStock], index) => schemas.product.parse({
  name, unit, width, ...(length ? { length } : {}), color,
  barcode: String(1000 + index),
  cost, employeePriceMode, employeePriceValue, price, lowStock,
}));

try {
  await connectDatabase();
  enterShop((await findScriptShop())._id);
  const barcodes = catalog.map((item) => item.barcode);
  const existing = await Product.find({ $or: [{ barcode: { $in: barcodes } }, { name: { $in: catalog.map((item) => item.name) } }] }, { barcode: 1, name: 1 }).lean();
  const found = new Set(existing.map((item) => item.name));
  const pending = catalog.filter((item) => !found.has(item.name));
  const occupied = new Set(existing.map((item) => item.barcode));
  if (pending.some((item) => occupied.has(item.barcode))) throw new Error('Shtrix-kod boshqa mahsulotga biriktirilgan.');
  console.log(JSON.stringify({ database: mongoose.connection.name, existing: existing.length, pending: pending.map(({ name, unit, price }) => ({ name, unit, price })) }, null, 2));
  if (process.argv.includes('--apply') && pending.length) {
    await mongoose.connection.transaction(async (session) => {
      const created = await Product.insertMany(pending.map((item) => ({
        ...item, employeePrice: item.employeePriceMode === 'percent'
          ? Math.round(item.cost * (100 + item.employeePriceValue) / 100)
          : item.employeePriceValue,
      })), { session });
      await Audit.insertMany(created.map((item) => ({
        actorName: 'Tizim', action: 'product.create', target: String(item._id),
        detail: { name: item.name, source: 'seed-products' },
      })), { session });
    });
    console.log(`${pending.length} ta mahsulot qo‘shildi.`);
  }
} catch (error) {
  console.error(`${error.name}: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}

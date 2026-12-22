// Eski harakat, sotuv, bron va sanoq yozuvlariga rulon nomini (rollLabel) yozadi.
import { enterShop, findScriptShop } from './shop-context.js';
// Avval ko‘rish rejimi: node scripts/backfill-roll-labels.js ; yozish uchun --apply qo‘shing.
// Ishga tushirishdan oldin MongoDB zaxira nusxasini oling.
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { Product, Reservation, Sale, StockCount, StockMovement } from '../src/models/commerce.js';

if (!config.mongoUri) throw new Error('MONGODB_URI topilmadi.');
const apply = process.argv.includes('--apply');
await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000 });
enterShop((await findScriptShop())._id);
try {
  const products = await Product.find({ 'rolls.0': { $exists: true } }).select('name rolls').lean();
  const rolls = products.flatMap((product) => product.rolls.map((roll) => ({ id: roll._id, label: roll.label })));
  console.log(`Rulonli mahsulotlar: ${products.length}, rulonlar: ${rolls.length}`);

  const missing = { $exists: false };
  const targets = [
    ['Harakatlar', StockMovement, (roll) => [{ roll: roll.id, rollLabel: missing }, { $set: { rollLabel: roll.label } }]],
    ...[['Sotuv qatorlari', Sale], ['Bron qatorlari', Reservation], ['Sanoq qatorlari', StockCount]].map(([name, Model]) => [name, Model, (roll) => [
      { 'lines.roll': roll.id },
      { $set: { 'lines.$[line].rollLabel': roll.label } },
      { arrayFilters: [{ 'line.roll': roll.id, 'line.rollLabel': missing }] },
    ]]),
  ];

  for (const [name, Model, build] of targets) {
    let matched = 0;
    for (const roll of rolls) {
      const [filter, update, options] = build(roll);
      if (!apply) {
        matched += await Model.countDocuments(name === 'Harakatlar' ? filter : { 'lines': { $elemMatch: { roll: roll.id, rollLabel: missing } } });
      } else {
        const result = await Model.updateMany(filter, update, options ?? {});
        matched += result.modifiedCount;
      }
    }
    console.log(`${name}: ${matched} ta ${apply ? 'yangilandi' : 'yangilanadi'}`);
  }
  if (!apply) console.log('Faqat ko‘rish rejimi. Yozish uchun --apply qo‘shing.');
} finally {
  await mongoose.disconnect();
}

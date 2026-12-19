import mongoose from 'mongoose';
import { Product } from '../models/commerce.js';
import { PriceCatalogItem, PriceCatalogMigration } from '../models/price-catalog.js';

export async function migratePriceCatalog() {
  await mongoose.connection.transaction(async session => {
    if (await PriceCatalogMigration.exists({ _id: 'initial-products' }).session(session)) return;
    const products = await Product.find({ active: true, unit: { $in: ['dona', 'metr'] } })
      .select('name unit width length squareMeterPrice meterPrice').session(session).lean();
    if (products.length) await PriceCatalogItem.insertMany(products.map(product => ({
      name: product.name, unit: product.unit, width: product.width, length: product.length,
      squareMeterPrice: product.squareMeterPrice,
      meterPrice: product.unit === 'metr' ? product.meterPrice : undefined,
    })), { session });
    await PriceCatalogMigration.create([{ _id: 'initial-products', completedAt: new Date() }], { session });
  });
}

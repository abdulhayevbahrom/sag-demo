import mongoose from 'mongoose';
import { PriceCatalogItem } from '../models/price-catalog.js';
import { Product } from '../models/commerce.js';
import { maxOptions } from '../utils/commerce.js';
import { audit, changed, HttpError } from '../utils/http.js';

const tags = ['Prices', 'Products', 'Audit'];
export async function listPrices(_req, res) {
  res.json(await PriceCatalogItem.find().sort({ name: 1, _id: 1 }).limit(maxOptions).lean());
}

export async function createPrice(req, res) {
  const item = await mongoose.connection.transaction(async session => {
    const [created] = await PriceCatalogItem.create([req.valid], { session });
    await audit(req, 'price.create', created._id, { name: created.name, unit: created.unit }, session);
    return created;
  });
  changed(req, tags);
  res.status(201).json(item);
}

export async function updatePrice(req, res) {
  const item = await mongoose.connection.transaction(async session => {
    const current = await PriceCatalogItem.findById(req.params.id).session(session);
    if (!current) throw new HttpError(404, 'Narx yozuvi topilmadi.');
    current.set(req.valid);
    await current.save({ session });
    await audit(req, 'price.update', current._id, { name: current.name, squareMeterPrice: current.squareMeterPrice,
      meterPrice: current.meterPrice, promotionSquareMeterPrice: current.promotionSquareMeterPrice }, session);
    return current;
  });
  changed(req, tags);
  res.json(item);
}

export async function deletePrice(req, res) {
  await mongoose.connection.transaction(async session => {
    if (await Product.exists({ category: req.params.id }).session(session)) throw new HttpError(409, 'Bu kategoriyaga mahsulotlar bog‘langan. Avval ularni boshqa kategoriyaga o‘tkazing.');
    const item = await PriceCatalogItem.findByIdAndDelete(req.params.id, { session });
    if (!item) throw new HttpError(404, 'Narx yozuvi topilmadi.');
    await audit(req, 'price.delete', item._id, { name: item.name }, session);
  });
  changed(req, tags);
  res.status(204).end();
}

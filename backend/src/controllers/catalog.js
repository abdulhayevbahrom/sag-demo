import mongoose from 'mongoose';
import { CatalogItem } from '../models/catalog.js';
import { ProductImage } from '../models/commerce.js';
import { removeProductImageFile, saveProductImageData } from '../utils/product-image-storage.js';
import { actorAudit, maxOptions } from '../utils/commerce.js';
import { changed } from '../utils/http.js';
import { HttpError } from '../utils/http.js';

const imageId = path => path?.match(/^product-images\/([a-f0-9]{24})$/i)?.[1];

export async function catalogItems(_req, res) {
  res.json(await CatalogItem.find().sort({ name: 1, area: -1, _id: 1 }).collation({ locale: 'en', strength: 2, numericOrdering: true }).limit(maxOptions).lean());
}

export async function createCatalogItem(req, res) {
  let item;
  await mongoose.connection.transaction(async session => {
    const image = await saveProductImageData(req.valid.imageData);
    [item] = await CatalogItem.create([{ name: req.valid.name, area: req.valid.area, image }], { session });
    await actorAudit(req, 'catalog.create', item._id, { name: item.name }, session);
  });
  changed(req, ['Catalog', 'Audit']);
  res.status(201).json(item);
}

export async function updateCatalogItem(req, res) {
  let item;
  let previousImagePath = '';
  await mongoose.connection.transaction(async session => {
    item = await CatalogItem.findById(req.params.id).session(session);
    if (!item) throw new HttpError(404, 'Katalog yozuvi topilmadi.');
    previousImagePath = item.image || '';
    const previousImage = imageId(previousImagePath);
    item.name = req.valid.name;
    item.area = req.valid.area;
    if (Object.hasOwn(req.valid, 'imageData')) {
      if (req.valid.imageData) {
        item.image = await saveProductImageData(req.valid.imageData);
      } else item.image = '';
      if (previousImage) await ProductImage.deleteOne({ _id: previousImage }).session(session);
    }
    await item.save({ session });
    await actorAudit(req, 'catalog.update', item._id, { name: item.name }, session);
  });
  if (previousImagePath && previousImagePath !== item.image) await removeProductImageFile(previousImagePath);
  changed(req, ['Catalog', 'Audit']);
  res.json(item);
}

export async function deleteCatalogItem(req, res) {
  let imagePath = '';
  await mongoose.connection.transaction(async session => {
    const item = await CatalogItem.findById(req.params.id).session(session);
    if (!item) throw new HttpError(404, 'Katalog yozuvi topilmadi.');
    await CatalogItem.deleteOne({ _id: item._id }).session(session);
    imagePath = item.image || '';
    const id = imageId(imagePath);
    if (id) await ProductImage.deleteOne({ _id: id }).session(session);
    await actorAudit(req, 'catalog.delete', item._id, { name: item.name }, session);
  });
  await removeProductImageFile(imagePath);
  changed(req, ['Catalog', 'Audit']);
  res.sendStatus(204);
}

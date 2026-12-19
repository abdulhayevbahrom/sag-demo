import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeProductImage } from './product-image.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
// Production'da rasmlar /root/sag-demo-data/product-images papkasida, lokal ishlab chiqishda backend/uploads/product-images ichida.
// Boshqa joy kerak bo'lsa PRODUCT_IMAGE_DIR bilan o'zgartiriladi.
const defaultImageDirectory = process.env.NODE_ENV === 'production'
  ? '/root/sag-demo-data/product-images'
  : path.join(moduleDir, '../../uploads/product-images');
export const productImageDirectory = path.resolve(process.env.PRODUCT_IMAGE_DIR || defaultImageDirectory);
const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const imagePathId = value => value?.match(/^product-images\/([a-f0-9]{24})$/i)?.[1];

function asImageBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (data?.buffer instanceof Uint8Array) {
    const length = Number.isInteger(data.position) ? data.position : data.buffer.length;
    return Buffer.from(data.buffer.subarray(0, length));
  }
  if (data instanceof Uint8Array) return Buffer.from(data);
  throw new TypeError('MongoDB rasm ma’lumotini Bufferga o‘girib bo‘lmadi.');
}

function imageFile(id, extension) {
  return path.join(productImageDirectory, `${id}.${extension}`);
}

export async function saveProductImageData(value) {
  const image = decodeProductImage(value);
  const id = randomBytes(12).toString('hex');
  await mkdir(productImageDirectory, { recursive: true });
  const target = imageFile(id, extensions[image.contentType]);
  const temporary = `${target}.tmp`;
  await writeFile(temporary, image.data, { flag: 'wx', mode: 0o640 });
  await rename(temporary, target);
  return `product-images/${id}`;
}

export async function saveProductImageBuffer(contentType, data, id = randomBytes(12).toString('hex')) {
  const extension = extensions[contentType];
  if (!extension) throw new Error('Unsupported product image type.');
  const imageData = asImageBuffer(data);
  await mkdir(productImageDirectory, { recursive: true });
  const target = imageFile(id, extension);
  try {
    await readFile(target);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const temporary = `${target}.tmp`;
    await writeFile(temporary, imageData, { flag: 'wx', mode: 0o640 });
    await rename(temporary, target);
  }
  return `product-images/${id}`;
}

export async function readProductImageFile(id) {
  if (!/^[a-f0-9]{24}$/i.test(id)) return null;
  await mkdir(productImageDirectory, { recursive: true });
  for (const [contentType, extension] of Object.entries(extensions)) {
    try { return { contentType, data: await readFile(imageFile(id, extension)) }; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return null;
}

export async function removeProductImageFile(value) {
  const id = imagePathId(value);
  if (!id) return;
  for (const extension of Object.values(extensions)) {
    try { await unlink(imageFile(id, extension)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

export async function copyProductImageToDisk(value, ProductImage, session) {
  const id = imagePathId(value);
  if (!id) return value || '';
  const stored = await readProductImageFile(id);
  if (stored) {
    const newId = randomBytes(12).toString('hex');
    return saveProductImageBuffer(stored.contentType, stored.data, newId);
  }
  const legacy = await ProductImage.findById(id).session(session);
  if (!legacy) return value;
  return saveProductImageBuffer(legacy.contentType, legacy.data);
}

export async function migrateLegacyProductImage(image) {
  return saveProductImageBuffer(image.contentType, image.data, String(image._id));
}

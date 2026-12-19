import { z } from 'zod';
import { decodeProductImage, maxImageBytes } from '../utils/product-image.js';

const imageData = z.string().max(Math.ceil(maxImageBytes / 3) * 4 + 40).refine(value => {
  try { decodeProductImage(value); return true; } catch { return false; }
}, 'JPG, PNG yoki WebP rasm yuklang (3 MB gacha).');
const fields = { name: z.string().trim().min(1).max(120), area: z.number().positive().max(1_000_000).refine(value => Math.abs(value * 1000 - Math.round(value * 1000)) < 0.000001, 'm² qiymatini uch xonagacha kiriting.') };
export const catalogCreate = z.object({ ...fields, imageData });
export const catalogUpdate = z.object({ ...fields, imageData: imageData.nullable().optional() });

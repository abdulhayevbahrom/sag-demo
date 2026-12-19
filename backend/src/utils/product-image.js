import { HttpError } from './http.js';

export const maxImageBytes = 3 * 1024 * 1024;

export function decodeProductImage(value) {
  const match = typeof value === 'string' && value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[2].length > Math.ceil(maxImageBytes / 3) * 4) {
    throw new HttpError(422, 'JPG, PNG yoki WebP rasm yuklang (3 MB gacha).');
  }
  const [, contentType, encoded] = match;
  const data = Buffer.from(encoded, 'base64');
  const valid = contentType === 'image/jpeg' ? data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    : contentType === 'image/png' ? data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP';
  if (!data.length || data.length > maxImageBytes || data.toString('base64') !== encoded || !valid) {
    throw new HttpError(422, 'Rasm fayli yaroqsiz. JPG, PNG yoki WebP rasm tanlang.');
  }
  return { contentType, data };
}

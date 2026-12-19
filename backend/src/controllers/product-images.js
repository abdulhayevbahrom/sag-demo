import { ProductImage } from '../models/commerce.js';
import { HttpError } from '../utils/http.js';
import { readProductImageFile } from '../utils/product-image-storage.js';

export async function productImage(req, res) {
  const image = await readProductImageFile(req.params.id) || await ProductImage.findById(req.params.id);
  if (!image) throw new HttpError(404, 'Mahsulot rasmi topilmadi.');
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.type(image.contentType).send(image.data);
}

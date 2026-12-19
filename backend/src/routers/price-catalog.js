import { Router } from 'express';
import { allow } from '../middlewares/auth.js';
import { validate, validateId } from '../validations/commerce.js';
import { priceCatalogItem } from '../validations/price-catalog.js';
import * as prices from '../controllers/price-catalog.js';

const router = Router();
router.get('/prices', allow('admin', 'seller', 'warehouse'), prices.listPrices);
router.post('/prices', allow('admin'), validate(priceCatalogItem), prices.createPrice);
router.patch('/prices/:id', allow('admin'), validateId, validate(priceCatalogItem), prices.updatePrice);
router.delete('/prices/:id', allow('admin'), validateId, prices.deletePrice);
export default router;

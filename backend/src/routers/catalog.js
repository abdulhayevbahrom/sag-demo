import { Router } from 'express';
import { allow } from '../middlewares/auth.js';
import { validate, validateId } from '../validations/commerce.js';
import { catalogCreate, catalogUpdate } from '../validations/catalog.js';
import * as controller from '../controllers/catalog.js';

const router = Router();
router.get('/catalog', allow('admin', 'seller', 'warehouse'), controller.catalogItems);
router.post('/catalog', allow('admin'), validate(catalogCreate), controller.createCatalogItem);
router.patch('/catalog/:id', allow('admin'), validateId, validate(catalogUpdate), controller.updateCatalogItem);
router.delete('/catalog/:id', allow('admin'), validateId, controller.deleteCatalogItem);
export default router;

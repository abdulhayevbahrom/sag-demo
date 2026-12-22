import { Router } from 'express';
import { loginLimit } from '../middlewares/auth.js';
import { validateId } from '../validations/commerce.js';
import * as controller from '../controllers/super.js';

const router = Router();
router.post('/login', loginLimit({ perIp: 10, perAccount: 5 }), controller.superLogin);
router.use(controller.superAuth);
router.get('/shops', controller.listShops);
router.patch('/shops/:id', validateId, controller.updateShop);
router.get('/shops/:id/export', validateId, controller.exportShop);
router.post('/shops/:id/clear', validateId, controller.clearShop);
router.post('/shops/:id/delete', validateId, controller.deleteShop);
router.use((_req, res) => res.status(404).json({ message: 'So‘rov yo‘li topilmadi.' }));
export default router;

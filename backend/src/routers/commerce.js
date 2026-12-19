import { Router } from 'express';
import * as controllers from '../controllers/commerce.js';
import { allow } from '../middlewares/auth.js';
import { schemas, validate, validateId } from '../validations/commerce.js';

const router = Router();
const store = allow('admin', 'seller', 'warehouse');
const checkout = allow('admin', 'seller');
const warehouse = allow('admin', 'warehouse');
const admin = allow('admin');

router.get('/products', store, controllers.products);
router.get('/products/page', store, controllers.productPage);
router.get('/products/:id/rolls', store, validateId, controllers.productRolls);
router.get('/products/:id/rolls/:roll/movements', store, validateId, controllers.rollMovements);
router.get('/products/export', store, controllers.exportProducts);
router.post('/products', admin, validate(schemas.product), controllers.createProduct);
router.patch('/products/:id', admin, validateId, validate(schemas.productUpdate), controllers.updateProduct);
router.post('/products/:id/promotion-piece', admin, validateId, validate(schemas.promotionPiece), controllers.createPromotionPiece);
router.post('/products/:id/receive', admin, (_req, res) => res.status(410).json({ message: 'Kirimni yangi kirim hujjatlari orqali kiriting: /procurement/receipts.' }));

router.get('/stock/payables', admin, controllers.stockPayables);
router.get('/stock/payables/:id/payments', admin, validateId, controllers.stockPayments);
router.post('/stock/payables/:id/payments', admin, (_req, res) => res.status(410).json({ message: 'Avvalgi kirimni yangi hisobga o‘tkazing va yetkazib beruvchiga to‘lov orqali to‘lang.' }));

router.get('/stock/movements', warehouse, controllers.stockMovements);
router.get('/stock/counts', warehouse, controllers.stockCounts);
router.post('/stock/counts', warehouse, validate(schemas.stockCount), controllers.createStockCount);
router.post('/stock/counts/:id/approve', admin, validateId, controllers.approveStockCount);
router.post('/stock/counts/:id/cancel', admin, validateId, validate(schemas.stockCountCancel), controllers.cancelStockCount);

router.get('/reservations', checkout, controllers.reservations);
router.post('/reservations', checkout, validate(schemas.reservation), controllers.createReservation);
router.patch('/reservations/:id', checkout, validateId, validate(schemas.reservationUpdate), controllers.updateReservation);
router.post('/reservations/:id/cancel', checkout, validateId, validate(schemas.reservationCancel), controllers.cancelReservation);
router.post('/reservations/:id/deposit-refund', checkout, validateId, validate(schemas.depositRefund), controllers.refundReservationDeposit);

router.get('/customers', checkout, controllers.customers);
router.get('/customers/page', checkout, controllers.customersPage);
router.post('/customers', checkout, validate(schemas.customer), controllers.saveCustomer);
router.patch('/customers/:id', checkout, validateId, validate(schemas.customerUpdate), controllers.saveCustomer);
router.delete('/customers/:id', checkout, validateId, controllers.deleteCustomer);
router.get('/customers/:id/bonuses', checkout, validateId, controllers.customerBonuses);
router.get('/organizations', checkout, controllers.organizations);
router.post('/organizations', checkout, validate(schemas.organization), controllers.createOrganization);

router.get('/campaigns', store, controllers.campaigns);
router.post('/campaigns', admin, validate(schemas.campaign), controllers.saveCampaign);
router.patch('/campaigns/:id', admin, validateId, validate(schemas.campaignUpdate), controllers.saveCampaign);

router.get('/sales', checkout, controllers.sales);
router.get('/sales/page', checkout, controllers.salesPage);
router.get('/sales/items/page', checkout, controllers.soldItemsPage);
router.get('/sales/products-summary', checkout, controllers.soldProducts);
router.get('/sales/products-summary/export', checkout, controllers.exportSoldProducts);
router.get('/sales/export', checkout, controllers.exportSales);
router.post('/sales', checkout, validate(schemas.sale), controllers.createSale);
router.get('/sales/:id', checkout, validateId, controllers.saleDetail);
router.get('/sales/:id/export', checkout, validateId, controllers.exportSale);
router.get('/sales/:id/payments', checkout, validateId, controllers.salePayments);
router.get('/sales/:id/returns', checkout, validateId, controllers.saleReturns);
router.post('/sales/:id/returns', checkout, validateId, validate(schemas.return), controllers.createReturn);

router.get('/debts', checkout, controllers.debts);
router.get('/debts/page', checkout, controllers.debtsPage);
router.get('/debts/:id/payments', checkout, validateId, controllers.debtPayments);
router.post('/debts/:id/payments', checkout, validateId, validate(schemas.debtPayment), controllers.collectDebt);

router.get('/cash/entries', checkout, controllers.cashEntries);

router.get('/expenses', checkout, controllers.expenses);
router.post('/expenses', checkout, validate(schemas.expense), controllers.createExpense);
router.patch('/expenses/:id', checkout, validateId, validate(schemas.expenseUpdate), controllers.updateExpense);
router.delete('/expenses/:id', checkout, validateId, validate(schemas.expenseDelete), controllers.deleteExpense);

export default router;

import { Router } from 'express';
import { allow } from '../middlewares/auth.js';
import * as admin from '../controllers/management.js';
import * as setup from '../controllers/settings.js';

const router = Router();
const onlyAdmin = allow('admin');

router.get('/reports', admin.reports);
router.get('/reports/export', allow('admin', 'seller'), admin.exportReport);
router.get('/employees', onlyAdmin, admin.employees);
router.post('/employees', onlyAdmin, admin.createEmployee);
router.patch('/employees/:id', onlyAdmin, admin.updateEmployee);
router.get('/attendance', allow('admin', 'seller', 'warehouse'), admin.attendance);
router.put('/attendance/:employee/:date', allow('admin', 'seller', 'warehouse'), admin.setAttendance);
router.delete('/attendance/:employee/:date', allow('admin', 'seller', 'warehouse'), admin.clearAttendance);
router.get('/payroll', onlyAdmin, admin.payroll);
router.get('/payroll/:employee/history', onlyAdmin, admin.payrollHistory);
router.post('/payroll/:employee/payments', onlyAdmin, admin.payPayroll);
router.patch('/payroll/:employee/payments/:payment', onlyAdmin, admin.changePayrollPayment);
router.delete('/payroll/:employee/payments/:payment', onlyAdmin, admin.changePayrollPayment);
router.post('/payroll/:employee/adjustments', onlyAdmin, admin.addPayrollAdjustment);
router.get('/audit', onlyAdmin, admin.auditLog);
router.get('/audit/export', onlyAdmin, admin.exportAuditLog);
router.get('/receipt-settings', allow('admin', 'seller'), setup.receiptSettings);
router.get('/settings', onlyAdmin, setup.settings);
router.get('/exchange-rate', onlyAdmin, setup.exchangeRate);
router.patch('/settings', onlyAdmin, setup.updateSettings);

export default router;

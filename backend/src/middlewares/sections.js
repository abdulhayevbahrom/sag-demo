import { HttpError } from '../utils/http.js';

export function sectionAccess(req, _res, next) {
  const path = req.path;
  const read = req.method === 'GET';
  let sections;
  if (path.startsWith('/reminders')) sections = ['/eslatmalar'];
  else if (path === '/reports' || path.startsWith('/reports/')) sections = ['/', '/hisobotlar'];
  else if (path.startsWith('/employees')) sections = read ? ['/xodimlar', '/hisobotlar'] : ['/xodimlar'];
  else if (path.startsWith('/payroll')) sections = ['/oylik'];
  else if (path.startsWith('/attendance')) sections = ['/davomat'];
  else if (path === '/audit' || path === '/audit/export') sections = ['/amallar'];
  else if (path === '/receipt-settings') sections = ['/sotuv/yangi'];
  else if (path === '/settings' || path === '/exchange-rate') sections = ['/sozlamalar', ...(read && path === '/exchange-rate' ? ['/kirimlar', '/ta-minot-tolovlari'] : [])];
  else if (path.startsWith('/prices')) sections = read ? ['/narxlar', '/kirimlar', '/mahsulotlar', '/sotuv/yangi'] : ['/narxlar', '/kirimlar', '/mahsulotlar'];
  else if (path.startsWith('/procurement/suppliers/options')) sections = ['/kirimlar', '/ta-minot-tolovlari', '/yetkazib-beruvchilar'];
  else if (path.startsWith('/procurement/suppliers')) sections = ['/yetkazib-beruvchilar', ...(read ? ['/kirimlar', '/ta-minot-tolovlari'] : [])];
  else if (path.startsWith('/procurement/receipts') || path.startsWith('/procurement/legacy')) sections = ['/kirimlar'];
  else if (path.startsWith('/procurement/payments') || path.startsWith('/procurement/accounts')) sections = ['/ta-minot-tolovlari', ...(read ? ['/kirimlar', '/yetkazib-beruvchilar'] : [])];
  else if (path.startsWith('/products')) sections = read ? ['/mahsulotlar', '/sotuv/yangi', '/bron', '/kirimlar'] : ['/mahsulotlar', '/kirimlar'];
  else if (path.startsWith('/stock/payables')) sections = ['/ta-minot-tolovlari'];
  else if (path.startsWith('/stock/')) sections = ['/mahsulotlar'];
  else if (path.startsWith('/reservations')) sections = ['/bron'];
  else if (path.startsWith('/customers') || path.startsWith('/organizations')) sections = read ? ['/mijozlar', '/sotuv/yangi', '/qarzdorlar', '/bron'] : ['/mijozlar', '/sotuv/yangi'];
  else if (path.startsWith('/campaigns')) sections = read ? ['/aksiyalar', '/sotuv/yangi'] : ['/aksiyalar'];
  else if (path.startsWith('/sales')) sections = read ? ['/sotuv', '/sotuv/yangi', '/qarzdorlar'] : path === '/sales' ? ['/sotuv/yangi'] : ['/sotuv'];
  else if (path.startsWith('/debts')) sections = ['/qarzdorlar'];
  else if (path.startsWith('/cash/')) sections = ['/sotuv/yangi', '/sotuv', '/xarajatlar'];
  else if (path.startsWith('/expenses')) sections = ['/xarajatlar'];
  if (sections && !sections.some(section => req.user.sections.includes(section))) throw new HttpError(403, 'Bu bo‘limga ruxsat yo‘q.');
  req.authorizedSections = sections?.filter(section => req.user.sections.includes(section)) || [];
  next();
}

const labels = {
  name: 'Nomi', title: 'Nomi', role: 'Lavozim', category: 'Toifa', kind: 'Turi', source: 'Manba', supplier: 'Yetkazib beruvchi',
  number: 'Hujjat raqami', month: 'Oy', amount: 'Summa', total: 'Jami', paid: 'To‘langan', debt: 'Qarz', refund: 'Qaytarilgan pul',
  openingBalance: 'Boshlang‘ich qoldiq', openingCash: 'Boshlang‘ich naqd pul', countedCash: 'Sanab chiqilgan naqd pul', difference: 'Farq',
  deposit: 'Avans', method: 'To‘lov usuli', sourceType: 'Pul manbasi', type: 'Turi', note: 'Izoh', reason: 'Sabab', lines: 'Qatorlar soni',
  fields: 'Tahrirga yuborilgan maydonlar', before: 'Avval', after: 'Keyin', priceChanges: 'Narx o‘zgarishlari', from: 'Avvalgi narx', to: 'Yangi narx',
  actorName: 'Xodim', revision: 'Tahrir raqami', shopName: 'Do‘kon nomi', shopPhone: 'Telefon', shopAddress: 'Manzil',
  autoPrintReceipt: 'Chekni avtomatik chiqarish', campaignBonusPerSquareMeter: 'Aksiya bonusi (1 m²)', usdMarkup: 'Dollar kursi ustamasi', rollRemnantMeters: 'Rulon kam qoldiq chegarasi (m)', salePriceMode: 'Sotuv summasini aniqlash usuli', telegramEnabled: 'Telegram hisoboti',
  telegramHour: 'Telegram yuborish soati', baseSalary: 'Asosiy oylik', active: 'Faol', username: 'Login',
  price: 'Xodim narxi', cost: 'Tannarx', width: 'Eni', length: 'Bo‘yi', unit: 'O‘lchov birligi', stock: 'Ombordagi qoldiq',
  promotionSquareMeterPrice: 'Aksiya narxi (1 m²)',
  lowStock: 'Kam qoldiq chegarasi', bonusEligible: 'Bonusli mahsulot', discountPercent: 'Chegirma foizi',
  startAt: 'Boshlanish vaqti', endAt: 'Tugash vaqti', phone: 'Telefon', employeePrice: 'Xodim narxi',
  employeePriceMode: 'Xodim narxi usuli', employeePriceValue: 'Xodim narxi qiymati', barcode: 'Shtrix kod', color: 'Rangi', image: 'Rasmi',
  products: 'Mahsulotlar', items: 'Mahsulotlar', customerName: 'Mijoz', expiresAt: 'Bron muddati', status: 'Holati',
  preferred: 'Asosiy yetkazib beruvchi', openingDate: 'Boshlang‘ich sana',
  employeeName: 'Xodim', sellerName: 'Sotuvchi', organizationName: 'Tashkilot', accountName: 'Pul hisobi',
  subtotal: 'Chegirmadan oldingi summa', discount: 'Chegirma', bonusUsed: 'Ishlatilgan bonus', kpiTotal: 'Xodim KPI',
  payments: 'To‘lovlar', sale: 'Savdo raqami', refundMethod: 'Pul qaytarish usuli', expectedCash: 'Kutilgan naqd pul',
  receivedAt: 'Kirim sanasi', paidAt: 'To‘lov sanasi', dueAt: 'To‘lov muddati', fromShift: 'Pul kassadan olindi',
  description: 'Tavsif', passwordChanged: 'Parol yangilandi', imageChanged: 'Rasm yangilandi', unchanged: 'Qiymatlar o‘zgarmadi',
  reference: 'Hujjat belgisi', openingAdvanceApplied: 'Qoplangan avans',
};
const moneyFields = new Set(['amount', 'total', 'paid', 'debt', 'refund', 'openingBalance', 'openingCash', 'countedCash', 'difference', 'deposit', 'from', 'to', 'campaignBonusPerSquareMeter', 'baseSalary', 'price', 'cost', 'employeePrice', 'promotionSquareMeterPrice', 'subtotal', 'discount', 'bonusUsed', 'kpiTotal', 'expectedCash']);
const names = { cash: 'Naqd', card: 'Karta', transfer: 'O‘tkazma', bank: 'Bank', purchase: 'Xarid', production: 'O‘z ishlab chiqarishi', bonus: 'Bonus', penalty: 'Jarima', admin: 'Administrator', seller: 'Sotuvchi', warehouse: 'Omborchi', active: 'Faol', cancelled: 'Bekor qilingan', approved: 'Tasdiqlangan', pending: 'Kutilmoqda', posted: 'Tasdiqlangan', reversed: 'Bekor qilingan', recorded: 'Qayd etilgan to‘lov', account: 'Pul hisobidan', shift: 'Kassadan', legacy: 'Avvalgi hisobdan', fixed: 'Belgilangan summa', percent: 'Foizli ustama', dona: 'Dona', metr: 'Metr', m2: 'm²', receipt: 'Kirim hujjati' };
const hidden = new Set(['actor', 'paymentId', 'movement', 'exchangeFor', 'password', 'requestId', 'revision', 'saleDetails']);
const formatMoney = value => `${new Intl.NumberFormat('uz-UZ').format(value)} so‘m`;

export function auditValue(key, value) {
  if (key === 'endAt' && value == null) return 'Muddatsiz';
  if (value == null || value === '') return 'Ko‘rsatilmagan';
  if (key === 'fromShift') return value ? 'Ha' : 'Yo‘q';
  if (key === 'month' && typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    return new Intl.DateTimeFormat('uz-UZ', { timeZone: 'Asia/Tashkent', year: 'numeric', month: 'long' })
      .format(new Date(`${value}-01T00:00:00+05:00`));
  }
  if (key === 'products' && Array.isArray(value)) return value.length ? value.join(', ') : 'Yo‘q';
  if (key === 'items' && Array.isArray(value)) return value.join(', ');
  if (Array.isArray(value) && key !== 'fields') return `${value.length} ta`;
  if (typeof value === 'boolean') return value ? 'Ha' : 'Yo‘q';
  if (['startAt', 'endAt', 'openingDate', 'expiresAt', 'receivedAt', 'paidAt', 'dueAt'].includes(key) && typeof value === 'string') {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return new Intl.DateTimeFormat('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: key === 'openingDate' ? undefined : '2-digit', minute: key === 'openingDate' ? undefined : '2-digit' }).format(date);
  }
  if (key === 'telegramHour') return `${String(value).padStart(2, '0')}:00`;
  if (key === 'fields' && Array.isArray(value)) return value.map(field => field === 'password' ? 'Parol' : labels[field] || field).join(', ');
  if (key === 'discountPercent') return `${value}%`;
  if (typeof value === 'number') return moneyFields.has(key) ? formatMoney(value) : new Intl.NumberFormat('uz-UZ').format(value);
  if (typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value)) return 'Bog‘liq yozuv';
  if (typeof value === 'string') return names[value] || value;
  return String(value);
}

export function auditRows(detail) {
  if (!detail || typeof detail !== 'object') return [];
  return Object.entries(detail).flatMap(([key, value]) => {
    if (hidden.has(key)) return [];
    if (value === undefined || value === '') return [];
    if (key === 'fields' && Array.isArray(value)) return [{ label: labels.fields, value: auditValue('fields', value) }];
    if (key === 'deposit' && value && typeof value === 'object' && !Array.isArray(value)) {
      return [
        { label: 'Avans summasi', value: auditValue('amount', value.amount) },
        ...(value.method ? [{ label: 'Avans usuli', value: auditValue('method', value.method) }] : []),
      ];
    }
    if ((key === 'before' || key === 'after') && value && typeof value === 'object') {
      return auditRows(value).map(row => ({ ...row, label: `${labels[key]}: ${row.label}` }));
    }
    if (key === 'priceChanges' && Array.isArray(value)) return value.map((change, index) => ({ label: `Narx o‘zgarishi ${index + 1}`, value: `${formatMoney(change.from)} → ${formatMoney(change.to)}` }));
    if (key === 'payments' && Array.isArray(value)) return value.map((payment, index) => ({ label: `To‘lov ${index + 1}`, value: `${auditValue('amount', payment.amount)} · ${auditValue('method', payment.method)}` }));
    if (Array.isArray(value) && key !== 'fields') return [{ label: labels[key] || key, value: auditValue(key, value) }];
    if (value && typeof value === 'object') return auditRows(value).map(row => ({ ...row, label: `${labels[key] || key}: ${row.label}` }));
    return [{ label: labels[key] || key, value: auditValue(key, value) }];
  });
}

export function auditChanges(detail) {
  if (Array.isArray(detail?.priceChanges) && detail.priceChanges.length) return detail.priceChanges.map((change, index) => ({ label: change.name || `Narx o‘zgarishi ${index + 1}`, before: auditValue('price', change.from), after: auditValue('price', change.to) }));
  if (!detail?.before || !detail?.after || typeof detail.before !== 'object' || typeof detail.after !== 'object') return [];
  return [...new Set([...Object.keys(detail.before), ...Object.keys(detail.after)])]
    .filter(key => !hidden.has(key) && JSON.stringify(detail.before[key]) !== JSON.stringify(detail.after[key]))
    .map(key => ({ label: labels[key] || key, before: auditValue(key, detail.before[key]), after: auditValue(key, detail.after[key]) }));
}

export function auditOtherRows(detail) {
  if (!detail || typeof detail !== 'object') return [];
  const { before, after, priceChanges, ...rest } = detail;
  if (!detail.before || !detail.after) return auditRows(priceChanges ? rest : detail);
  return auditRows(rest);
}

export function auditSummary(item) {
  const detail = item.detail || {};
  if (detail.number) return `${detail.number}${detail.total != null ? ` · ${formatMoney(detail.total)}` : ''}${detail.debt > 0 ? ` · qarz ${formatMoney(detail.debt)}` : ''}`;
  if (detail.name) return `${detail.name}${detail.amount != null ? ` · ${formatMoney(detail.amount)}` : ''}`;
  if (detail.employeeName) return `${detail.employeeName}${detail.amount != null ? ` · ${formatMoney(detail.amount)}` : ''}`;
  if (detail.customerName) return `${detail.customerName}${detail.deposit?.amount ? ` · avans ${formatMoney(detail.deposit.amount)}` : ''}`;
  if (item.targetName) return `${item.targetName}${detail.amount != null ? ` · ${formatMoney(detail.amount)}` : ''}`;
  if (detail.supplier) return `${detail.supplier}${detail.amount != null ? ` · ${formatMoney(detail.amount)}` : ''}`;
  if (detail.amount != null) return `${formatMoney(detail.amount)}${detail.method ? ` · ${auditValue('method', detail.method)}` : ''}`;
  if (detail.total != null) return formatMoney(detail.total);
  if (detail.month) return auditValue('month', detail.month);
  if (detail.fields?.length) return `Tahrir maydonlari: ${auditValue('fields', detail.fields)}`;
  const rows = auditRows(detail);
  if (rows.length) return `${rows[0].label}: ${rows[0].value}`;
  const current = auditRows(item.currentDetails);
  return current.length ? `Hozirgi yozuv: ${current[0].value}` : 'Amal qayd etilgan';
}

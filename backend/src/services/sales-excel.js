import { styledWorkbook } from './receipt-excel.js';

const day = value => value ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' }).format(new Date(value)) : '';
const dateTime = value => value ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent', dateStyle: 'short', timeStyle: 'short', hour12: false }).format(new Date(value)) : '';
const payMethod = { cash: 'Naqd', card: 'Karta', transfer: 'O‘tkazma' };
const payType = { sale: 'Savdo', refund: 'Pul qaytarish', debt_payment: 'Qarz to‘lovi', reservation_deposit: 'Bron avansi' };
const meta = (rows, leftLabel, leftValue, rightLabel, rightValue) => rows.push({ values: [leftLabel, leftValue, null, null, null, null, rightLabel, rightValue], meta: true });

export function salesWorkbook(sales, payments = [], title = 'Savdo tarixi') {
  const rows = [{ values: [] }, { values: [title], style: 1, merge: true }, { values: [`Savdolar: ${sales.length} ta`, '', `Yaratilgan: ${dateTime(new Date())}`] }, { values: [] }];
  for (const sale of sales) {
    rows.push({ values: [`${dateTime(sale.createdAt)}  |  ${sale.number || String(sale._id).slice(-7).toUpperCase()}`], style: 5, merge: true });
    meta(rows, 'Savdo sanasi', dateTime(sale.createdAt), 'Savdo raqami', sale.number || String(sale._id));
    meta(rows, 'Sotuvchi', sale.sellerName || '—', 'Holat', sale.status === 'returned' ? 'Qaytarilgan' : 'Yakunlangan');
    meta(rows, 'Xaridor', sale.customer?.name || sale.customerName || '—', 'Xaridor telefoni', sale.customer?.phone || sale.customerPhone || '—');
    if (sale.debtParty === 'organization') meta(rows, 'Qarz tashkiloti', sale.organization?.name || sale.organizationName || '—', 'Tashkilot telefoni', sale.organization?.phone || sale.organizationPhone || '—');
    meta(rows, 'Savdo summasi (so‘m)', sale.total, 'To‘langan (so‘m)', sale.paid);
    meta(rows, 'Qarz qoldig‘i (so‘m)', sale.debt, 'To‘lov muddati', day(sale.dueDate) || '—');
    meta(rows, 'Chegirma (so‘m)', sale.discount || 0, 'Ishlatilgan bonus (so‘m)', sale.bonusUsed || 0);
    meta(rows, 'Bron avansi (so‘m)', sale.deposit || 0, 'Qaytarilgan mahsulot (so‘m)', sale.returnedTotal || 0);
    rows.push({ values: [] });
    rows.push({ values: ['№', 'Mahsulot', 'Birlik', 'Eni (m)', 'Bo‘yi (m)', 'Miqdor', 'Maydon (m²)', '1 m² narxi', 'Chegirma', 'Bonus', 'Qaytgan miqdor', 'Jami (so‘m)'], style: 2 });
    (sale.lines ?? []).forEach((line, index) => {
      const width = Number(line.width || line.product?.width || 0), length = Number(line.length || line.product?.length || 0);
      const area = line.areaQuantity ?? (line.unit === 'metr' ? width * Number(line.quantity) : width * length * Number(line.quantity));
      rows.push({ values: [index + 1, line.name || line.product?.name || '', line.unit || '', line.width || line.product?.width, line.unit === 'metr' ? line.quantity : line.length || line.product?.length, line.quantity, area || '', area > 0 ? Math.round((line.total || 0) / area * 100) / 100 : '', line.discount || 0, line.bonusUsed || 0, line.returnedQuantity || 0, line.total] });
    });
    rows.push({ values: ['MAHSULOTLAR JAMI', '', '', '', '', '', '', '', '', '', '', sale.total], style: 4 });
    const history = payments.filter(entry => String(entry.source) === String(sale._id) || sale.reservation && String(entry.source) === String(sale.reservation));
    rows.push({ values: [] });
    rows.push({ values: ['To‘lovlar'], style: 5, merge: true });
    rows.push({ values: ['Sana va vaqt', 'Amal', 'Usul', 'Summa (so‘m)'], style: 2 });
    for (const entry of history) rows.push({ values: [dateTime(entry.createdAt), payType[entry.type] || entry.type || '', payMethod[entry.method] || entry.method || '', entry.amount] });
    if (!history.length) rows.push({ values: ['To‘lov qayd etilmagan'] });
    rows.push({ values: [] }); rows.push({ values: [] });
  }
  rows.push({ values: ['BARCHA SAVDOLAR JAMI', '', '', '', '', '', '', '', '', '', '', sales.reduce((sum, sale) => sum + (sale.total || 0) - (sale.returnedTotal || 0), 0)], style: 4 });
  return styledWorkbook(rows, [24, 32, 17, 20, 20, 16, 20, 23, 19, 18, 20, 23], 'Savdolar');
}

export function soldProductsWorkbook(products, from, to) {
  const rows = [{ values: [] }, { values: [`Sotilgan gilamlar · ${from} — ${to}`], style: 1, merge: true }, { values: [`Modellar: ${products.length} ta`, '', `Yaratilgan: ${dateTime(new Date())}`] }, { values: [] },
    { values: ['№', 'Gilam nomi', 'Model / o‘lcham', 'Birlik', 'Sotilgan miqdor', 'Sotilgan m²', 'Savdolar soni'], style: 2 }];
  products.forEach((item, index) => rows.push({ values: [index + 1, item.name, item.unit === 'metr' ? `${item.width || '—'} m eni` : `${item.width || '—'} × ${item.length || '—'} m`, item.unit === 'metr' ? 'm' : item.unit, item.quantity, item.area, item.salesCount] }));
  rows.push({ values: ['JAMI', '', '', '', '', Math.round(products.reduce((sum, item) => sum + item.area, 0) * 1000) / 1000], style: 4 });
  return styledWorkbook(rows, [13, 36, 25, 16, 24, 23, 19, 16, 16, 16, 16, 16], 'Sotilgan gilamlar');
}

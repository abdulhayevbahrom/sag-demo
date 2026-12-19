import mongoose from 'mongoose';
import { Employee, Audit, Attendance, Payroll, Settings } from '../models/management.js';
import { Return, Sale, Product, Customer, Organization, Campaign, Reservation, StockCount, Expense } from '../models/commerce.js';
import { Supplier, SupplierPayment, ReceiptDocument, MoneyAccount } from '../models/procurement.js';
import { auditDiff, changed, audit, formatEmployee, HttpError } from '../utils/http.js';
import { hashPassword } from '../utils/password.js';
import { maxRows } from '../utils/commerce.js';
import { fields, objectId, payrollPayment, payrollPaymentEdit, payrollAdjustment, month, attendanceValue } from '../validations/management.js';
import { makeReport } from '../services/reports.js';
import { localDate, monthRange } from '../utils/dates.js';
import { payrollBalance } from '../utils/payroll.js';
import { effectiveSections, validSections } from '../sections.js';
import { styledWorkbook } from '../services/receipt-excel.js';

export async function employees(req, res) {
  const rows = await Employee.find().sort({ active: -1, name: 1 }).limit(maxRows).lean();
  res.json(rows.map(formatEmployee));
}

function attendanceDate(raw) {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T12:00:00Z`)) || new Date(`${raw}T12:00:00Z`).toISOString().slice(0, 10) !== raw) throw new HttpError(422, 'Davomat sanasi noto‘g‘ri.');
  if (raw > localDate()) throw new HttpError(422, 'Kelajak kuniga davomat kiritib bo‘lmaydi.');
  return raw;
}

export async function attendance(req, res) {
  const selected = month.parse(req.query.month ?? localDate().slice(0, 7));
  const [employees, records] = await Promise.all([
    Employee.find().select('name active').sort({ active: -1, name: 1 }).lean(),
    Attendance.find({ date: { $gte: `${selected}-01`, $lte: `${selected}-31` } }).select('employee date value updatedAt').lean(),
  ]);
  const byEmployee = new Map();
  for (const record of records) {
    const key = String(record.employee);
    if (!byEmployee.has(key)) byEmployee.set(key, []);
    byEmployee.get(key).push({ date: record.date, value: record.value, updatedAt: record.updatedAt });
  }
  res.json({ month: selected, employees: employees.map(employee => {
    const days = byEmployee.get(String(employee._id)) ?? [];
    return { employee: employee._id, name: employee.name, active: employee.active, total: Math.round(days.reduce((sum, day) => sum + day.value, 0) * 100) / 100, days };
  }) });
}

export async function setAttendance(req, res) {
  const employeeId = objectId.parse(req.params.employee);
  const date = attendanceDate(req.params.date);
  const { value } = attendanceValue.parse(req.body);
  const result = await mongoose.connection.transaction(async session => {
    const employee = await Employee.findById(employeeId).select('name').session(session);
    if (!employee) throw new HttpError(404, 'Xodim topilmadi.');
    const previous = await Attendance.findOne({ employee: employeeId, date }).session(session);
    const before = previous?.value;
    const record = previous ?? new Attendance({ employee: employeeId, date });
    record.value = value;
    record.actor = req.user._id;
    await record.save({ session });
    await audit(req, 'attendance.set', employeeId, { employeeName: employee.name, date, before, value }, session);
    return record;
  });
  changed(req, ['Attendance', 'Audit']);
  res.json({ employee: result.employee, date: result.date, value: result.value });
}

export async function clearAttendance(req, res) {
  const employeeId = objectId.parse(req.params.employee);
  const date = attendanceDate(req.params.date);
  await mongoose.connection.transaction(async session => {
    const record = await Attendance.findOneAndDelete({ employee: employeeId, date }, { session });
    if (!record) throw new HttpError(404, 'Davomat yozuvi topilmadi.');
    const employee = await Employee.findById(employeeId).select('name').session(session);
    await audit(req, 'attendance.clear', employeeId, { employeeName: employee?.name, date, before: record.value }, session);
  });
  changed(req, ['Attendance', 'Audit']);
  res.status(204).end();
}

export async function createEmployee(req, res) {
  const { password, ...values } = fields.parse(req.body);
  if (values.role === 'admin') throw new HttpError(422, 'Administrator faqat bitta bo‘ladi. Yangi administrator qo‘shib bo‘lmaydi.');
  if (values.sections && !validSections(values.role, values.sections)) throw new HttpError(422, 'Bo‘limlar rolga mos emas.');
  const passwordHash = await hashPassword(password);
  const employee = await mongoose.connection.transaction(async session => {
    const salaryHistory = [{ month: localDate().slice(0, 7), amount: values.baseSalary ?? 0 }];
    const [row] = await Employee.create([{ ...values, passwordHash, salaryHistory }], { session });
    await audit(req, 'employee.create', row._id, { name: row.name, username: row.username,
      role: row.role, baseSalary: row.baseSalary }, session);
    return row;
  });
  changed(req, ['Employees', 'Payroll', 'Dashboard', 'Audit']);
  res.status(201).json(formatEmployee(employee));
}

export async function updateEmployee(req, res) {
  const id = objectId.parse(req.params.id);
  const { password, ...values } = fields.partial().parse(req.body);
  const passwordHash = password ? await hashPassword(password) : undefined;
  const { employee, revoked } = await mongoose.connection.transaction(async session => {
    await Settings.updateOne({ _id: 'shop' }, { $currentDate: { updatedAt: true } }, { session });
    const actor = await Employee.findById(req.user._id).session(session);
    if (!actor?.active || !effectiveSections(actor).includes('/xodimlar')) throw new HttpError(403, 'Bu amal uchun ruxsat yo‘q.');
    const row = await Employee.findById(id).select('+tokenVersion +salaryHistory').session(session);
    if (!row) throw new HttpError(404, 'Xodim topilmadi.');
    const before = row.toObject();
    if (values.role === 'admin' && row.role !== 'admin') throw new HttpError(422, 'Administrator faqat bitta bo‘ladi. Boshqa xodimni administrator qilib bo‘lmaydi.');
    if (row.role === 'admin' && ((values.role && values.role !== 'admin') || values.active === false)) {
      throw new HttpError(422, 'Administratorni nofaol qilib yoki rolini o‘zgartirib bo‘lmaydi.');
    }
    if (String(actor._id) === id && (values.active === false || (values.role && values.role !== row.role))) {
      throw new HttpError(422, 'O‘z hisobingizni faolsizlantirib yoki rolini o‘zgartirib bo‘lmaydi.');
    }
    if (values.sections && !validSections(values.role || row.role, values.sections)) throw new HttpError(422, 'Bo‘limlar rolga mos emas.');
    if (values.role && values.role !== row.role && !values.sections) values.sections = effectiveSections({ role: values.role });
    if (String(actor._id) === id && values.sections && !values.sections.includes('/xodimlar')) {
      throw new HttpError(422, 'O‘zingizning Xodimlar bo‘limi ruxsatini olib tashlab bo‘lmaydi.');
    }
    const revoked = Boolean(passwordHash || (values.role && row.role !== values.role) || (values.active != null && row.active !== values.active));
    if (revoked) row.tokenVersion += 1;
    const archived = values.active === false && row.active;
    const restored = values.active === true && !row.active;
    if (archived) row.archivedAt = new Date();
    if (restored) row.archivedAt = undefined;
    if (values.baseSalary != null && row.baseSalary !== values.baseSalary) {
      const currentMonth = localDate().slice(0, 7);
      if (!row.salaryHistory.length) row.salaryHistory.push({ month: '2000-01', amount: row.baseSalary });
      const rate = row.salaryHistory.find(item => item.month === currentMonth);
      if (rate) rate.amount = values.baseSalary;
      else row.salaryHistory.push({ month: currentMonth, amount: values.baseSalary });
    }
    row.set(values);
    if (passwordHash) row.passwordHash = passwordHash;
    await row.save({ session });
    const diff = auditDiff(before, row.toObject(), Object.keys(values));
    if (passwordHash) delete diff.unchanged;
    await audit(req, archived ? 'employee.archive' : restored ? 'employee.restore' : 'employee.update', row._id,
      { name: row.name, ...diff,
        ...(passwordHash ? { passwordChanged: true } : {}) }, session);
    return { employee: row, revoked };
  });
  if (revoked) req.app.get('io')?.in(`user:${id}`).disconnectSockets(true);
  changed(req, ['Employees', 'Payroll', 'Dashboard', 'Audit']);
  res.json(formatEmployee(employee));
}

function auditFilter(req) {
  const page = Number(req.query.page ?? 1);
  const action = req.query.action ?? '';
  const employee = req.query.employee ?? '';
  const from = req.query.from ?? '';
  const to = req.query.to ?? '';
  const searchInput = req.query.search ?? '';
  const search = typeof searchInput === 'string' ? searchInput.trim() : searchInput;
  const validDate = value => typeof value === 'string' && (!value || /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value) &&
    new Date(Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)))).toISOString().slice(0, 10) === value);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100_000 || typeof action !== 'string' || action.length > 100 ||
      typeof search !== 'string' || search.length > 80 || typeof employee !== 'string' || employee && !mongoose.isValidObjectId(employee) ||
      !validDate(from) || !validDate(to) || from && to && from > to) throw new HttpError(400, 'Amallar tarixi filtri noto‘g‘ri.');
  const filter = {};
  if (action) filter.action = action;
  if (employee) filter.actor = new mongoose.Types.ObjectId(employee);
  if (from || to) filter.createdAt = { ...(from ? { $gte: new Date(`${from}T00:00:00+05:00`) } : {}),
    ...(to ? { $lt: new Date(new Date(`${to}T00:00:00+05:00`).getTime() + 86_400_000) } : {}) };
  if (search) {
    const term = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = ['actorName', 'action', 'detail.name', 'detail.title', 'detail.number', 'detail.customerName',
      'detail.employeeName', 'detail.supplier', 'detail.organizationName', 'detail.reason', 'detail.note']
      .map(field => ({ [field]: term }));
  }
  return { filter, page };
}

export async function exportAuditLog(req, res) {
  const { filter } = auditFilter(req);
  const rows = await Audit.find(filter).sort({ createdAt: -1, _id: -1 }).select('createdAt actorName action target detail').lean();
  const date = value => new Intl.DateTimeFormat('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(value);
  const summary = detail => detail?.number || detail?.name || detail?.employeeName || detail?.customerName || detail?.supplier || detail?.note || '';
  const workbook = styledWorkbook([
    { values: ['Vaqt', 'Xodim', 'Amal kodi', 'Qisqacha', 'Bog‘liq yozuv ID', 'To‘liq tafsilot'], style: 2 },
    ...rows.map(row => ({ values: [date(row.createdAt), row.actorName || 'Tizim', row.action, summary(row.detail), String(row.target ?? ''), JSON.stringify(row.detail ?? {})] })),
  ], [22, 25, 30, 38, 30, 90], 'Amallar tarixi');
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('SAG-amallar-tarixi.xlsx').send(workbook);
}

export async function auditLog(req, res) {
  const { filter, page } = auditFilter(req);
  const [rows, total, actions] = await Promise.all([
    Audit.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 50).limit(50).select('-__v').lean(),
    Audit.countDocuments(filter), Audit.distinct('action'),
  ]);
  const sources = [
    ['product.', Product, 'name'], ['customer.', Customer, 'name'], ['organization.', Organization, 'name'],
    ['campaign.', Campaign, 'name'], ['reservation.', Reservation, 'customerName'], ['employee.', Employee, 'name'],
    ['payroll.', Employee, 'name'], ['supplier.payment.', SupplierPayment, 'supplierName'],
    ['supplier.', Supplier, 'name'], ['procurement.', ReceiptDocument, 'number'],
    ['money.account.', MoneyAccount, 'name'], ['expense.', Expense, 'title'],
    ['sale.', Sale, 'number'], ['debt.', Sale, 'number'],
  ];
  const names = new Map();
  await Promise.all(sources.map(async ([prefix, Model, field]) => {
    const ids = [...new Set(rows.filter(row => row.action.startsWith(prefix) && mongoose.isValidObjectId(row.target)).map(row => row.target))];
    if (!ids.length) return;
    for (const record of await Model.find({ _id: { $in: ids } }).select(field).lean()) names.set(`${prefix}${record._id}`, record[field]);
  }));
  const oldWithoutDetail = rows.filter(row => (!row.detail || typeof row.detail === 'object' && !Object.keys(row.detail).length) && mongoose.isValidObjectId(row.target));
  const historicalSources = [
    ['reservation.', Reservation, 'customerName lines.name lines.quantity deposit expiresAt status note', row => ({ customerName: row.customerName, items: row.lines.map(line => `${line.name} — ${line.quantity}`), deposit: row.deposit, expiresAt: row.expiresAt, status: row.status, note: row.note })],
    ['stock.count.', StockCount, 'lines status note', row => ({ lines: row.lines.length, status: row.status, note: row.note })],
    ['campaign.', Campaign, 'name discountPercent active', row => ({ name: row.name, discountPercent: row.discountPercent, active: row.active })],
    ['customer.', Customer, 'name phone', row => ({ name: row.name, phone: row.phone })],
  ];
  const currentDetails = new Map();
  await Promise.all(historicalSources.map(async ([prefix, Model, fields, describe]) => {
    const ids = [...new Set(oldWithoutDetail.filter(row => row.action.startsWith(prefix)).map(row => row.target))];
    if (!ids.length) return;
    for (const record of await Model.find({ _id: { $in: ids } }).select(fields).lean()) currentDetails.set(`${prefix}${record._id}`, describe(record));
  }));
  const oldSaleIds = [...new Set(rows.filter(row => row.action === 'sale.create' && !row.detail?.saleDetails && mongoose.isValidObjectId(row.target)).map(row => row.target))];
  const oldSales = new Map();
  if (oldSaleIds.length) {
    for (const sale of await Sale.find({ _id: { $in: oldSaleIds } })
      .select('sellerName customerPhone organizationPhone dueDate lines.name lines.width lines.length lines.unit lines.quantity lines.returnedQuantity lines.areaQuantity lines.price lines.originalPrice lines.subtotal lines.discount lines.bonusUsed lines.total').lean()) {
      oldSales.set(String(sale._id), { sellerName: sale.sellerName, customerPhone: sale.customerPhone,
        organizationPhone: sale.organizationPhone, dueDate: sale.dueDate, lines: sale.lines });
    }
  }
  const receiptIds = [...new Set(rows.filter(row => row.action === 'procurement.post' && mongoose.isValidObjectId(row.target)).map(row => row.target))];
  const receipts = new Map();
  if (receiptIds.length) {
    for (const receipt of await ReceiptDocument.find({ _id: { $in: receiptIds } })
      .select('lines.name lines.width lines.length lines.unit lines.quantity').lean()) {
      receipts.set(String(receipt._id), receipt.lines.map(line => ({ name: line.name, width: line.width,
        length: line.length ?? (line.unit === 'metr' ? line.quantity : null) })));
    }
  }
  const items = rows.map(row => {
    const prefix = historicalSources.find(([value]) => row.action.startsWith(value))?.[0];
    const source = sources.find(([value]) => row.action.startsWith(value))?.[0];
    return { ...row, targetName: source ? names.get(`${source}${row.target}`) : undefined,
      saleDetails: row.action === 'sale.create' ? row.detail?.saleDetails ?? oldSales.get(row.target) : undefined,
      receiptDimensions: row.action === 'procurement.post' ? receipts.get(row.target) : undefined,
      currentDetails: prefix ? currentDetails.get(`${prefix}${row.target}`) : undefined };
  });
  res.json({ items, total, page, pageSize: 50, actions });
}

function kpiPipeline(filter) {
  return [{ $match: filter }, { $group: { _id: '$seller', amount: { $sum: '$kpiTotal' },
    campaignArea: { $sum: '$campaignAreaTotal' }, campaignBonus: { $sum: '$campaignAreaBonusTotal' } } }];
}

function salaryFor(employee, selected) {
  if (!employee.salaryHistory?.length) return employee.baseSalary ?? 0;
  return employee.salaryHistory.filter(rate => rate.month <= selected).at(-1)?.amount ?? 0;
}

function payrollRow(employee, ledger, kpi, selected, carryIn = 0) {
  const baseSalary = ledger?.baseSalary ?? salaryFor(employee, selected);
  const adjustments = ledger?.adjustments || [];
  const bonus = adjustments.filter(item => item.type === 'bonus').reduce((sum, item) => sum + item.amount, 0);
  const penalty = adjustments.filter(item => item.type === 'penalty').reduce((sum, item) => sum + item.amount, 0);
  const total = Math.max(0, baseSalary + kpi + bonus - penalty);
  const paid = ledger?.paid || 0;
  const balance = payrollBalance(total, paid, carryIn);
  return {
    employee: employee._id, name: employee.name, active: employee.active,
    baseSalary, kpi, bonus, penalty, total, paid, carryIn, ...balance,
    payments: ledger?.payments || [], adjustments
  };
}

export async function payroll(req, res) {
  const selected = month.parse(req.query.month ?? localDate().slice(0, 7));
  const { start, end } = monthRange(selected);
  const filter = { createdAt: { $gte: start, $lt: end } };
  const historicalKpi = collection => collection.aggregate([
    { $match: { createdAt: { $lt: start } } },
    { $group: { _id: { employee: '$seller', month: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: 'Asia/Tashkent' } } }, amount: { $sum: '$kpiTotal' } } }
  ]);
  const [staff, ledgers, sales, returns, olderLedgers, olderSales, olderReturns] = await Promise.all([
    Employee.find().select('+salaryHistory').sort({ active: -1, name: 1 }).lean(),
    Payroll.find({ month: selected }).lean(),
    Sale.aggregate(kpiPipeline(filter)),
    Return.aggregate(kpiPipeline(filter)),
    Payroll.find({ month: { $lt: selected } }).lean(),
    historicalKpi(Sale), historicalKpi(Return)
  ]);
  const index = new Map(ledgers.map(row => [String(row.employee), row]));
  const kpi = new Map(sales.map(row => [String(row._id), row.amount]));
  for (const row of returns) kpi.set(String(row._id), (kpi.get(String(row._id)) || 0) - row.amount);
  const campaignBonus = new Map(sales.map(row => [String(row._id), { areaSold: row.campaignArea || 0, bonusEarned: row.campaignBonus || 0, areaReturned: 0, bonusReturned: 0 }]));
  for (const row of returns) {
    const key = String(row._id);
    const current = campaignBonus.get(key) || { areaSold: 0, bonusEarned: 0, areaReturned: 0, bonusReturned: 0 };
    current.areaReturned += row.campaignArea || 0;
    current.bonusReturned += row.campaignBonus || 0;
    campaignBonus.set(key, current);
  }
  const oldKpi = new Map();
  for (const row of olderSales) oldKpi.set(`${row._id.employee}:${row._id.month}`, row.amount);
  for (const row of olderReturns) {
    const key = `${row._id.employee}:${row._id.month}`;
    oldKpi.set(key, (oldKpi.get(key) || 0) - row.amount);
  }
  const oldLedgerIndex = new Map(olderLedgers.map(row => [`${row.employee}:${row.month}`, row]));
  const priorMonths = new Set([...olderLedgers.map(row => row.month), ...[...oldKpi.keys()].map(key => key.slice(-7))]);
  res.json(staff.filter(row => row.createdAt <= end || index.has(String(row._id)) || kpi.has(String(row._id)))
    .map(row => {
      const firstMonth = localDate(row.createdAt).slice(0, 7);
      const lastMonth = row.archivedAt ? localDate(row.archivedAt).slice(0, 7) : selected;
      const months = new Set(priorMonths);
      for (let cursor = firstMonth; cursor < selected && cursor <= lastMonth;) {
        months.add(cursor);
        const [year, monthNumber] = cursor.split('-').map(Number);
        cursor = `${year + (monthNumber === 12)}-${String(monthNumber % 12 + 1).padStart(2, '0')}`;
      }
      let carry = 0;
      const previous = [...months].filter(value => value >= firstMonth && value < selected && value <= lastMonth).sort()
        .map(value => {
          const result = { ...payrollRow(row, oldLedgerIndex.get(`${row._id}:${value}`), oldKpi.get(`${row._id}:${value}`) || 0, value, carry), month: value };
          carry = result.overpaid;
          return result;
        });
      const current = payrollRow(row, index.get(String(row._id)), kpi.get(String(row._id)) || 0, selected, carry);
      const campaign = campaignBonus.get(String(row._id)) || { areaSold: 0, bonusEarned: 0, areaReturned: 0, bonusReturned: 0 };
      return { ...current, campaignAreaSold: campaign.areaSold, campaignAreaReturned: campaign.areaReturned,
        campaignBonusEarned: campaign.bonusEarned, campaignBonusReturned: campaign.bonusReturned,
        campaignAreaNet: Math.round((campaign.areaSold - campaign.areaReturned) * 1000) / 1000,
        campaignBonusNet: campaign.bonusEarned - campaign.bonusReturned,
        previous, previousDue: previous.reduce((sum, value) => sum + value.remaining, 0), previousCredit: carry };
    }));
}

export async function addPayrollAdjustment(req, res) {
  const id = objectId.parse(req.params.employee);
  const { month: selected, type, amount, note } = payrollAdjustment.parse(req.body);
  if (selected > localDate().slice(0, 7)) throw new HttpError(422, 'Kelgusi oyga yozuv kiritib bo‘lmaydi.');
  const row = await mongoose.connection.transaction(async session => {
    const employee = await Employee.findByIdAndUpdate(id, { $inc: { payrollRevision: 1 } }, { session, timestamps: false }).select('+salaryHistory');
    if (!employee) throw new HttpError(404, 'Xodim topilmadi.');
    const ledger = await Payroll.findOne({ employee: id, month: selected }).session(session)
      || new Payroll({ employee: id, month: selected, baseSalary: salaryFor(employee, selected) });
    ledger.adjustments.push({ type, amount, note, actor: req.user._id });
    await ledger.save({ session });
    await audit(req, 'payroll.adjust', id, { employeeName: employee.name, month: selected, type, amount, note }, session);
    return { employee: id, month: selected };
  });
  changed(req, ['Payroll', 'Dashboard', 'Audit']);
  res.status(201).json(row);
}

export async function payrollHistory(req, res) {
  const id = objectId.parse(req.params.employee);
  const employee = await Employee.findById(id).select('name').lean();
  if (!employee) throw new HttpError(404, 'Xodim topilmadi.');
  const ledgers = await Payroll.find({ employee: id }).sort({ month: -1 }).lean();
  const entries = ledgers.flatMap(ledger => [
    ...(ledger.payments || []).map(payment => ({ _id: payment._id, month: ledger.month, date: payment.createdAt, type: 'payment', amount: payment.amount, method: payment.method, note: payment.note || '' })),
    ...(ledger.adjustments || []).map(entry => ({ _id: entry._id, month: ledger.month, date: entry.createdAt, type: entry.type, amount: entry.amount, note: entry.note || '' }))
  ]).sort((a, b) => new Date(b.date) - new Date(a.date));
  res.json(entries);
}

export async function changePayrollPayment(req, res) {
  const id = objectId.parse(req.params.employee);
  const paymentId = objectId.parse(req.params.payment);
  const values = req.method === 'DELETE' ? null : payrollPaymentEdit.parse(req.body);
  const result = await mongoose.connection.transaction(async session => {
    const employee = await Employee.findByIdAndUpdate(id, { $inc: { payrollRevision: 1 } }, { session, timestamps: false }).select('+salaryHistory');
    if (!employee) throw new HttpError(404, 'Xodim topilmadi.');
    const ledger = await Payroll.findOne({ employee: id, 'payments._id': paymentId }).session(session);
    if (!ledger) throw new HttpError(404, 'To‘lov topilmadi.');
    const payment = ledger.payments.id(paymentId);
    const before = { amount: payment.amount, method: payment.method, note: payment.note || '' };
    if (values) {
      ledger.paid += values.amount - payment.amount;
      payment.set(values);
      payment.requestId = undefined;
    } else {
      ledger.paid -= payment.amount;
      payment.deleteOne();
    }
    await ledger.save({ session });
    await audit(req, values ? 'payroll.payment.update' : 'payroll.payment.delete', id,
      { employeeName: employee.name, month: ledger.month, before,
        ...(values ? { after: { amount: values.amount, method: values.method, note: values.note || '' } } : {}) }, session);
    return { employee: id, month: ledger.month };
  });
  changed(req, ['Payroll', 'Dashboard', 'Audit']);
  res.json(result);
}

export async function payPayroll(req, res) {
  const id = objectId.parse(req.params.employee);
  const { month: selected, amount, method, note } = payrollPayment.parse(req.body);
  if (selected > localDate().slice(0, 7)) throw new HttpError(422, 'Kelgusi oyga to‘lov kiritib bo‘lmaydi.');
  const { start, end } = monthRange(selected);
  const requestId = req.get('Idempotency-Key');
  if (requestId && !/^[a-z0-9-]{8,100}$/i.test(requestId)) throw new HttpError(422, 'So‘rov kaliti yaroqsiz.');
  const row = await mongoose.connection.transaction(async session => {
    const employee = await Employee.findByIdAndUpdate(id, { $inc: { payrollRevision: 1 } }, {
      session, timestamps: false
    }).select('+salaryHistory');
    if (!employee) throw new HttpError(404, 'Xodim topilmadi.');
    const filter = { seller: employee._id, createdAt: { $gte: start, $lt: end } };
    const sales = await Sale.aggregate(kpiPipeline(filter)).session(session);
    const returns = await Return.aggregate(kpiPipeline(filter)).session(session);
    const kpi = (sales[0]?.amount || 0) - (returns[0]?.amount || 0);
    const ledger = await Payroll.findOne({ employee: id, month: selected }).session(session)
      || new Payroll({ employee: id, month: selected, baseSalary: salaryFor(employee, selected) });
    const previous = requestId && ledger.payments.find(payment => payment.requestId === requestId);
    if (previous) {
      if (previous.amount !== amount || previous.method !== method || (previous.note || '') !== (note || '')) {
        throw new HttpError(409, 'Bu so‘rov kaliti boshqa to‘lov uchun ishlatilgan.');
      }
      return payrollRow(employee, ledger, kpi, selected);
    }
    ledger.paid += amount;
    ledger.payments.push({ amount, method, note, requestId, actor: req.user._id });
    await ledger.save({ session });
    await audit(req, 'payroll.pay', id, { employeeName: employee.name, month: selected, amount, method, note }, session);
    return payrollRow(employee, ledger, kpi, selected);
  });
  changed(req, ['Payroll', 'Dashboard', 'Audit']);
  res.status(201).json(row);
}

export async function reports(req, res) {
  if (req.query.view != null && !['full', 'dashboard'].includes(req.query.view)) {
    throw new HttpError(422, 'Hisobot ko‘rinishi yaroqsiz.');
  }
  res.json(await makeReport(req.user, req.query, { view: req.query.view || 'full' }));
}

export async function exportReport(req, res) {
  const report = await makeReport(req.user, req.query, { view: 'export' });
  const admin = req.user.role === 'admin';
  const headers = ['Sana', 'Sotuvlar soni', 'Yalpi savdo', 'Qaytarish', 'Sof savdo', 'Qabul qilingan pul', 'Qaytarilgan pul', 'Sof tushum', 'Xarajatlar', ...(admin ? ['Tan narxi', 'Operatsion foyda'] : [])];
  const fields = ['salesCount', 'grossSales', 'returns', 'sales', 'received', 'refunded', 'collections', 'expenses', ...(admin ? ['cost', 'profit'] : [])];
  const rows = report.series.map(row => [row.date, ...fields.map(field => row[field] ?? 0)]);
  rows.push(['Jami', ...fields.map(field => report.series.reduce((sum, row) => sum + (row[field] || 0), 0))]);
  res.type('text/csv').attachment(`SAG-${report.period.from}-${report.period.to}.csv`);
  const cell = value => `"${String(value).replaceAll('"', '""')}"`;
  res.send('\uFEFF' + [headers, ...rows].map(row => row.map(cell).join(',')).join('\r\n'));
}

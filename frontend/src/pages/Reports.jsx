import { SearchSelect as AntSelect } from '../search-ranking.jsx';
import { useMemo, useState } from 'react';
import { DatePicker, Pagination, Segmented } from 'antd';
import uzDatePickerLocale from 'antd/es/date-picker/locale/uz_UZ';
import dayjs from 'dayjs';
import 'dayjs/locale/uz-latn';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownToLine, Banknote, Building2, ChartNoAxesCombined, CircleDollarSign, HandCoins, Package, RefreshCw, RotateCcw, ShoppingBag, Wallet } from 'lucide-react';
import { downloadApi, useEmployeesQuery, useReportQuery } from '../api';
import { useAuth } from '../auth';
import { Badge, Button, DataTable, dateLong, Dialog, Empty, Feedback, money, number, paymentNames, Panel, Pending, todayISO } from '../ui';
import { PaymentChart, Stat } from './ReportCharts';
import { reportPresets, reportRange, reportRangeError, reportUnits } from './report-utils';
import './reports.css';

dayjs.locale('uz-latn');
const pageSize = 15;

function ReportFilters({ period, seller, isAdmin, employees, onChange, onExport, downloading, ready, refreshing, onRefresh, error }) {
  const today = todayISO();
  const activePreset = Object.keys(reportPresets).find(key => {
    const range = reportRange(key, today);
    return range.from === period.from && range.to === period.to;
  });
  return <Panel className="report-filter-panel">
    <div className="report-filter-toolbar" role="group" aria-label="Hisobot filtrlari" tabIndex={0}>
      <div className="report-presets" aria-label="Hisobot davri">
        {Object.entries(reportPresets).map(([key, label]) => <Button key={key} variant={activePreset === key ? 'primary' : 'secondary'}
          aria-pressed={activePreset === key} onClick={() => onChange({ ...period, ...reportRange(key, today), seller })}>{label}</Button>)}
      </div>
      <div className="report-filter-fields">
        <div className="report-date-field" title="Toshkent vaqti · ko‘pi bilan 366 kun">
          <DatePicker.RangePicker size="small" value={error ? null : [dayjs(period.from), dayjs(period.to)]} locale={uzDatePickerLocale} format="DD.MM.YYYY"
            allowClear={false} inputReadOnly aria-label="Hisobot sanalari oralig‘i" placeholder={['Boshlanish', 'Tugash']}
            onChange={dates => { if (dates?.[0] && dates?.[1]) onChange({ from: dates[0].format('YYYY-MM-DD'), to: dates[1].format('YYYY-MM-DD'), seller }); }} />
        </div>
        {isAdmin && <div className="report-employee-field">
          <AntSelect size="small" aria-label="Hisobot uchun xodim" value={seller} disabled={employees.isLoading}
            onChange={value => onChange({ ...period, seller: value })}
            options={[
              { value: '', label: 'Barcha xodimlar' },
              ...(employees.data || []).filter(employee => employee.role !== 'warehouse').map(employee => ({ value: employee._id, label: `${employee.name}${employee.active === false ? ' (arxiv)' : ''}` })),
              ...(seller && !employees.data?.some(employee => employee._id === seller) ? [{ value: seller, label: 'Tanlangan xodim' }] : [])
            ]} />
        </div>}
        <div className="report-filter-actions">
          <Button variant="secondary" aria-label="Hisobotni yangilash" title="Yangilash" disabled={!ready || refreshing} onClick={onRefresh}><RefreshCw size={17} className={refreshing ? 'report-refreshing' : undefined} /></Button>
          <Button variant="secondary" className="report-export-button" onClick={() => window.print()} disabled={!ready || refreshing}>PDF</Button>
          <Button variant="secondary" aria-label="Excel uchun CSV hisobotini yuklash" title="Excel / CSV yuklash" onClick={onExport} disabled={!ready || downloading || refreshing}><ArrowDownToLine size={17} />{downloading ? 'Yuklanmoqda…' : 'Excel'}</Button>
        </div>
      </div>
    </div>
    {error && <Feedback error={{ message: error }} />}
    {isAdmin && employees.isError && <div className="report-filter-error"><Feedback error={employees.error} /><Button variant="secondary" className="btn-sm" onClick={employees.refetch}>Xodimlarni qayta yuklash</Button></div>}
  </Panel>;
}

function OwnerInsights({ data, activeTab }) {
  const [selectedDebt, setSelectedDebt] = useState(null);
  if (activeTab === 'debts') return <>
    <Panel title="Qarzdorlik nazorati" className="report-owner-panel" actions={<Badge>{money((data.debtItems || []).reduce((sum, row) => sum + row.debt, 0))} · {number(data.debtItems?.length || 0)} ta</Badge>}>
    {data.debtItems?.length ? <DataTable rows={data.debtItems} rowKey={row => row._id} columns={[
      { key: 'party', label: 'Mijoz / tashkilot', render: row => <div><strong>{row.debtParty === 'organization' ? row.organizationName || 'Tashkilot' : row.customerName || 'Mijoz'}</strong><small className="report-detail-note">{row.debtParty === 'organization' ? row.organizationPhone : row.customerPhone}</small></div> },
      { key: 'number', label: 'Savdo №', render: row => row.number },
      { key: 'sellerName', label: 'Sotuvchi', render: row => row.sellerName || '—' },
      { key: 'dueDate', label: 'To‘lov muddati', render: row => row.dueDate ? dailyDate(String(row.dueDate).slice(0, 10)) : 'Belgilanmagan' },
      { key: 'status', label: 'Holat', render: row => row.dueDate && String(row.dueDate).slice(0, 10) < todayISO() ? <Badge tone="danger">Kechikkan</Badge> : <Badge tone="warning">Ochiq</Badge> },
      { key: 'debt', label: 'Qarz', align: 'end', render: row => <strong>{money(row.debt)}</strong> },
      { key: 'products', label: 'Mahsulotlar', align: 'end', render: row => <Button variant="secondary" className="btn-sm" onClick={() => setSelectedDebt(row)}>Ko‘rish</Button> },
    ]} /> : <Empty title="Ochiq qarzdorlik topilmadi" />}
    {data.debtItemsTruncated && <p className="report-note">Faqat dastlabki 1000 ta qarzdorlik yozuvi ko‘rsatilgan.</p>}
    </Panel>
    {selectedDebt && <Dialog title={`Savdo ${selectedDebt.number} · mahsulotlar`} className="report-debt-dialog" onClose={() => setSelectedDebt(null)}>
      <p className="report-debt-summary">{selectedDebt.debtParty === 'organization' ? selectedDebt.organizationName || 'Tashkilot' : selectedDebt.customerName || 'Mijoz'} · Qolgan qarz: <strong>{money(selectedDebt.debt)}</strong></p>
      {selectedDebt.lines?.length ? <DataTable rows={selectedDebt.lines} rowKey={row => row._id} columns={[
        { key: 'name', label: 'Mahsulot', render: row => <strong>{row.name || 'Mahsulot'}</strong> },
        { key: 'color', label: 'Rangi', render: row => row.color || '—' },
        { key: 'quantity', label: 'Miqdor', align: 'end', render: row => `${number(row.quantity)} ${reportUnits[row.unit] || row.unit || ''}` },
        { key: 'total', label: 'Mahsulot summasi', align: 'end', render: row => money(row.total) },
      ]} /> : <Empty title="Savdoda mahsulotlar topilmadi" />}
    </Dialog>}
  </>;
  if (activeTab === 'stock') return <Panel title="Kamayib borayotgan zaxira" className="report-owner-panel" actions={<Badge>{number(data.lowStock?.length || 0)} ta</Badge>}>
    {data.lowStock?.length ? <DataTable rows={data.lowStock} rowKey={row => row.product} columns={[
      { key: 'category', label: 'Kategoriya', render: row => row.category || 'Kategoriyasiz' },
      { key: 'name', label: 'Mahsulot', render: row => <strong>{row.name}</strong> },
      { key: 'color', label: 'Rangi', render: row => row.color || '—' },
      { key: 'size', label: 'O‘lchami', render: row => [row.width, row.length].filter(value => Number(value) > 0).map(number).join(' × ') || '—' },
      { key: 'available', label: 'Mavjud', align: 'end', render: row => <strong>{number(row.available)} {reportUnits[row.unit] || row.unit || ''}</strong> },
      { key: 'threshold', label: 'Ogohlantirish darajasi', align: 'end', render: row => `${number(row.threshold)} ${reportUnits[row.unit] || row.unit || ''}` },
      { key: 'status', label: 'Holat', render: row => <Badge tone={row.available <= 0 ? 'danger' : 'warning'}>{row.available <= 0 ? 'Tugagan' : 'Kam qolgan'}</Badge> },
    ]} /> : <Empty title="Qoldig‘i kam mahsulot yo‘q" />}
    <p className="report-note">Mavjud qoldiq ogohlantirish darajasiga teng yoki undan past bo‘lgan mahsulotlar.</p>
  </Panel>;
  if (activeTab === 'campaigns') return <Panel title="Aksiya samarasi" className="report-owner-panel" actions={<Badge>{number(data.campaignPerformance?.length || 0)} ta aksiya</Badge>}>
    {data.campaignPerformance?.length ? <DataTable rows={data.campaignPerformance} rowKey={row => row.name} columns={[
      { key: 'name', label: 'Aksiya', render: row => <strong>{row.name}</strong> },
      { key: 'productCount', label: 'Mahsulotlar', align: 'end', render: row => number(row.productCount) },
      { key: 'area', label: 'Sotilgan maydon', align: 'end', render: row => `${number(row.area)} m²` },
      { key: 'netSales', label: 'Sof savdo', align: 'end', render: row => <strong>{money(row.netSales)}</strong> },
    ]} /> : <Empty title="Tanlangan davrda aksiya savdosi yo‘q" />}
    <p className="report-note">Qaytarishlar ayrilgandan keyingi aksiya savdolari va maydoni.</p>
  </Panel>;
  if (activeTab === 'turnover') return <Panel title="Mahsulot aylanishi" className="report-owner-panel" actions={<Badge>{number(data.productTurnover?.length || 0)} ta mahsulot</Badge>}>
    {data.productTurnover?.length ? <DataTable rows={data.productTurnover} rowKey={row => row.product} columns={[
      { key: 'category', label: 'Kategoriya', render: row => row.category || 'Kategoriyasiz' },
      { key: 'name', label: 'Mahsulot', render: row => <strong>{row.name}</strong> },
      { key: 'color', label: 'Rangi', render: row => row.color || '—' },
      { key: 'sold', label: 'Sotildi', align: 'end', render: row => `${number(row.sold)} ${reportUnits[row.unit] || row.unit || ''}` },
      { key: 'area', label: 'Maydon', align: 'end', render: row => `${number(row.area)} m²` },
      { key: 'available', label: 'Hozirgi qoldiq', align: 'end', render: row => `${number(row.available)} ${reportUnits[row.unit] || row.unit || ''}` },
      { key: 'daysRemaining', label: 'Taxminiy zaxira', align: 'end', render: row => row.daysRemaining == null ? '—' : `${number(row.daysRemaining)} kun` },
    ]} /> : <Empty title="Tanlangan davrda mahsulot savdosi yo‘q" />}
    <p className="report-note">Sotuv tezligi tanlangan davr bo‘yicha hisoblangan. Taxminiy kunlar zaxira va o‘rtacha kunlik sotuvga asoslanadi.</p>
  </Panel>;
  return null;
}

function TopSellingProducts({ groups = {} }) {
  const [selectedUnit, setSelectedUnit] = useState('');
  const units = ['dona', 'metr', 'm2'].filter(unit => groups[unit]?.length);
  const unit = units.includes(selectedUnit) ? selectedUnit : units[0];
  const rows = (groups[unit] || []).slice(0, 10);
  const maximum = Math.max(...rows.map(row => row.quantity), 0) || 1;
  const unitLabels = { dona: 'Dona', metr: 'Metr', m2: 'm²' };
  return <Panel title="Eng ko‘p sotilgan 10 ta mahsulot" className="top-products-panel" actions={units.length > 1
    ? <Segmented size="small" aria-label="Mahsulotlar diagrammasi birligi" value={unit} onChange={setSelectedUnit}
      options={units.map(value => ({ value, label: unitLabels[value] }))} />
    : unit && <Badge>{unitLabels[unit]}</Badge>}>
    {rows.length ? <>
      <ol className="top-product-chart" aria-label={`${unitLabels[unit]} bo‘yicha eng ko‘p sotilgan mahsulotlar`}>
        {rows.map((row, index) => <li className="top-product-row" key={row.product} title={`${row.name}: ${number(row.quantity)} ${reportUnits[unit]} · ${money(row.total)}`}>
          <span className="top-product-rank">{index + 1}</span>
          <div className="top-product-name"><strong>{row.name}</strong><small>{money(row.total)} <span className="top-product-meta">· {row.color || 'Rangsiz'} · {row.category || 'Kategoriyasiz'}</span></small></div>
          <div className="top-product-track" aria-hidden="true"><div className="top-product-fill" style={{ width: `${Math.max(0, Math.min(100, row.quantity / maximum * 100))}%` }} /></div>
          <strong className="top-product-quantity">{number(row.quantity)} <span>{reportUnits[unit]}</span></strong>
        </li>)}
      </ol>
      <p className="report-note">Qaytarishlar ayrilgan sotuv miqdori bo‘yicha. Dona, metr va m² alohida taqqoslanadi.</p>
    </> : <Empty title="Bu davrda sotilgan mahsulot yo‘q" />}
  </Panel>;
}

function Overview({ data, isAdmin }) {
  const summary = data.summary;
  return <>
    <div className="report-detail-grid">
      <Panel title="To‘lov usullari" className="payment-breakdown-panel"><PaymentChart items={data.byPayment} /></Panel>
    {isAdmin && <Panel title="Xarajatlar toifalari">
      {data.expenseCategories?.length ? <DataTable rows={data.expenseCategories} rowKey={row => row._id || 'other'} columns={[
        { key: '_id', label: 'Toifa', render: row => row._id || 'Boshqa' },
        { key: 'count', label: 'Amallar', align: 'end', render: row => number(row.count) },
        { key: 'amount', label: 'Summa', align: 'end', render: row => money(row.amount) },
      ]} /> : <Empty title="Bu davrda xarajat yo‘q" />}
    </Panel>}
    </div>
  </>;
}

const dailyDate = value => value.split('-').reverse().join('.');
const dailyDateTime = value => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(value)).map(part => [part.type, part.value]));
  return `${parts.day}.${parts.month}.${parts.year} ${parts.hour}:${parts.minute}`;
};

function DailyTable({ title, rows, columns, totalLabel, total, empty }) {
  const [page, setPage] = useState(1);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  return <Panel title={title} className="report-daily-panel" actions={<Badge>{number(rows.length)} kun</Badge>}>
    {rows.length ? <DataTable rows={rows.slice((currentPage - 1) * pageSize, currentPage * pageSize)} rowKey={row => row.date} columns={[
      { key: 'date', label: 'Sana', render: row => dailyDate(row.date) }, ...columns,
    ]} /> : <Empty title={empty} />}
    <div className="report-table-footer"><span>{totalLabel}: <strong>{money(total)}</strong></span>
      {rows.length > pageSize && <Pagination current={currentPage} total={rows.length} pageSize={pageSize} onChange={setPage} showSizeChanger={false} responsive />}
    </div>
  </Panel>;
}

function DailyItemsTable({ title, rows, columns, totalLabel, total, empty, truncated, rowKey }) {
  const [page, setPage] = useState(1);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  return <Panel title={title} className="report-daily-panel" actions={<Badge>{number(rows.length)} ta</Badge>}>
    {rows.length ? <DataTable rows={rows.slice((currentPage - 1) * pageSize, currentPage * pageSize)} rowKey={rowKey} columns={[
      { key: 'createdAt', label: 'Sana', render: row => dailyDateTime(row.createdAt) }, ...columns,
    ]} /> : <Empty title={empty} />}
    <div className="report-table-footer"><span>{totalLabel}: <strong>{money(total)}</strong>{truncated && ' · Faqat so‘nggi 1000 ta yozuv ko‘rsatilgan'}</span>
      {rows.length > pageSize && <Pagination current={currentPage} total={rows.length} pageSize={pageSize} onChange={setPage} showSizeChanger={false} responsive />}
    </div>
  </Panel>;
}

function DailyReport({ data, isAdmin }) {
  const series = useMemo(() => [...data.series].reverse(), [data.series]);
  const sales = series.filter(row => row.salesCount || row.returnCount || row.received || row.refunded);
  const expenses = series.filter(row => row.expenses);
  return <div className="stack">
    <DailyTable title="Kunlik savdo" rows={sales} totalLabel="Davr bo‘yicha sotildi" total={data.summary.netSales} empty="Bu davrda savdo yoki to‘lov yo‘q" columns={[
      { key: 'sales', label: 'Sotildi', align: 'end', render: row => <div className="report-daily-value"><strong>{money(row.sales)}</strong><small>{number(row.salesCount)} ta sotuv</small></div> },
      { key: 'returns', label: 'Qaytarilgan', align: 'end', render: row => <div className="report-daily-value">{money(row.returns)}<small>{number(row.returnCount)} ta qaytarish</small></div> },
      ...(isAdmin ? [{ key: 'cost', label: 'Tannarx', align: 'end', render: row => money(row.cost) },
        { key: 'grossProfit', label: 'Foyda', align: 'end', render: row => <strong>{money(row.grossProfit)}</strong> }] : []),
      { key: 'received', label: 'Olingan to‘lovlar', align: 'end', render: row => money(row.received) },
      { key: 'debtCreated', label: 'Qarzga sotildi', align: 'end', render: row => money(row.debtCreated) },
    ]} />
    {isAdmin ? <DailyItemsTable title="Xarajatlar" rows={data.expenseItems ?? []} rowKey={row => row._id} totalLabel="Davr bo‘yicha xarajatlar" total={data.summary.expenses} empty="Bu davrda xarajat yo‘q" truncated={data.expenseItemsTruncated} columns={[
      { key: 'title', label: 'Nimaga sarflandi', render: row => <div><strong>{row.title}</strong>{row.note && <small className="report-detail-note">{row.note}</small>}</div> },
      { key: 'category', label: 'Toifa', render: row => row.category },
      { key: 'actorName', label: 'Kim kiritdi', render: row => row.actorName || row.sellerName || '—' },
      { key: 'amount', label: 'Summa', align: 'end', render: row => <strong>{money(row.amount)}</strong> },
    ]} /> : <DailyTable title="Kunlik xarajatlar" rows={expenses} totalLabel="Davr bo‘yicha xarajatlar" total={data.summary.expenses} empty="Bu davrda xarajat yo‘q" columns={[
      { key: 'expenses', label: 'Xarajatlar', align: 'end', render: row => <strong>{money(row.expenses)}</strong> },
    ]} />}
    {isAdmin && <DailyItemsTable title="Berilgan oylik" rows={data.salaryItems ?? []} rowKey={row => `${row.ledger}:${row.payment}`} totalLabel="Davr bo‘yicha berilgan oylik" total={data.summary.paidSalaryPeriod} empty="Bu davrda oylik to‘lovi yo‘q" truncated={data.salaryItemsTruncated} columns={[
      { key: 'employeeName', label: 'Qaysi xodimga', render: row => <strong>{row.employeeName || '—'}</strong> },
      { key: 'month', label: 'Qaysi oy uchun', render: row => row.month?.split('-').reverse().join('.') || '—' },
      { key: 'method', label: 'To‘lov usuli', render: row => paymentNames[row.method] || row.method || '—' },
      { key: 'note', label: 'Izoh', render: row => row.note || '—' },
      { key: 'amount', label: 'Summa', align: 'end', render: row => <strong>{money(row.amount)}</strong> },
    ]} />}
    <p className="report-note">“Qarzga sotildi” sotuv paytida qarzga yozilgan summa; keyingi qarz to‘lovlari undan ayrilmaydi. Hozirgi qarz qoldig‘i yuqoridagi kartalarda ko‘rsatilgan.</p>
  </div>;
}

function StaffReport({ rows }) {
  const [metric, setMetric] = useState('netSales');
  const ranked = useMemo(() => [...rows].sort((a, b) =>
    b[metric] - a[metric] || b.netSales - a.netSales || b.sales - a.sales || String(a.seller).localeCompare(String(b.seller))), [rows, metric]);
  const leaders = ranked.filter(row => row[metric] > 0).slice(0, 10);
  const maximum = Math.max(...leaders.map(row => row[metric]), 0) || 1;
  const valueLabel = row => metric === 'sales' ? `${number(row.sales)} ta sotuv` : money(row.netSales);
  return <div className="stack">
    <Panel title="Eng ko‘p sotuv qilgan xodimlar" className="top-products-panel" actions={<Segmented size="small"
      aria-label="Xodimlar reytingi mezoni" value={metric} onChange={setMetric}
      options={[{ value: 'netSales', label: 'Sof savdo' }, { value: 'sales', label: 'Sotuvlar soni' }]} />}>
      {leaders.length ? <ol className="top-product-chart" aria-label="Top 10 xodimlar reytingi">
        {leaders.map((row, index) => <li className="top-product-row" key={row.seller} title={`${row.name || 'Xodim'}: ${valueLabel(row)}`}>
          <span className="top-product-rank">{index + 1}</span>
          <div className="top-product-name"><strong>{row.name || 'Xodim'}</strong><small>{metric === 'sales' ? money(row.netSales) : `${number(row.sales)} ta sotuv`}</small></div>
          <div className="top-product-track" aria-hidden="true"><div className="top-product-fill" style={{ width: `${Math.min(100, row[metric] / maximum * 100)}%` }} /></div>
          <strong className="top-product-quantity">{valueLabel(row)}</strong>
        </li>)}
      </ol> : <Empty title="Bu davrda tanlangan mezon bo‘yicha ijobiy natija yo‘q" />}
      <p className="report-note">Reyting tanlangan mezon bo‘yicha kamayish tartibida. Sof savdodan qaytarishlar ayrilgan; sotuvlar soni davrda yaratilgan sotuvlarni bildiradi.</p>
    </Panel>
    <Panel title="Xodimlar natijalari">
      {ranked.length ? <DataTable rows={ranked} rowKey={row => row.seller} columns={[
        { key: 'name', label: 'Xodim', render: row => <strong>{row.name || 'Xodim'}</strong> },
        { key: 'sales', label: 'Sotuvlar', align: 'end', render: row => number(row.sales) },
        { key: 'grossSales', label: 'Yalpi savdo', align: 'end', render: row => money(row.grossSales) },
        { key: 'returns', label: 'Qaytarish', align: 'end', render: row => money(row.returns) },
        { key: 'netSales', label: 'Sof savdo', align: 'end', render: row => <strong>{money(row.netSales)}</strong> },
        { key: 'kpi', label: 'KPI', align: 'end', render: row => money(row.kpi) },
      ]} /> : <Empty title="Bu davrda savdo yoki qaytarish yo‘q" />}
    </Panel>
  </div>;
}

function ProductsReport({ rows, bestSellingProducts }) {
  return <div className="stack">
    <TopSellingProducts groups={bestSellingProducts} />
    <Panel title="Sotuv summasi bo‘yicha Top 10" actions={<Badge>Top 10</Badge>}>
    {rows.length ? <DataTable rows={rows} rowKey={row => row.product} columns={[
      { key: 'name', label: 'Mahsulot', render: row => <strong>{row.name}</strong> },
      { key: 'quantity', label: 'Sof miqdor', align: 'end', render: row => <>{number(row.quantity)} {reportUnits[row.unit] || row.unit || ''}</> },
      { key: 'total', label: 'Sof savdo', align: 'end', render: row => money(row.total) },
    ]} /> : <Empty title="Bu davrda mahsulot savdosi yo‘q" />}
    <p className="report-note">Mahsulotlar qaytarishlar ayrilgan savdo summasi bo‘yicha tartiblangan. Turli o‘lchov birliklari bir-biriga qo‘shilmaydi.</p>
    </Panel>
  </div>;
}

function CategorySalesReport({ rows = [] }) {
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [metric, setMetric] = useState('area');
  const [page, setPage] = useState(1);
  const ranked = useMemo(() => [...rows].sort((a, b) => b[metric] - a[metric] || b.total - a.total || a.name.localeCompare(b.name)), [rows, metric]);
  const selected = ranked.find(row => row.category === selectedCategory);
  const products = useMemo(() => [...(selected?.products || [])].sort((a, b) => b[metric] - a[metric] || b.total - a.total || a.name.localeCompare(b.name)), [selected, metric]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(products.length / pageSize)));
  return <div className="stack">
    <Panel title="Kategoriyalar bo‘yicha savdo" className="category-sales-panel" actions={<Segmented size="small" value={metric} onChange={value => { setMetric(value); setPage(1); }} options={[{ value: 'area', label: 'm²' }, { value: 'total', label: 'Sof savdo' }]} aria-label="Kategoriya reytingi mezoni" />}>
      {ranked.length ? <DataTable rows={ranked} rowKey={row => row.category} columns={[
        { key: 'rank', label: '№', render: row => ranked.indexOf(row) + 1 },
        { key: 'name', label: 'Kategoriya', render: row => <strong>{row.name}</strong> },
        { key: 'products', label: 'Mahsulot variantlari', align: 'end', render: row => number(row.products.length) },
        { key: 'area', label: 'Sof maydon', align: 'end', render: row => <strong>{number(row.area)} m²</strong> },
        { key: 'total', label: 'Sof savdo', align: 'end', render: row => <strong>{money(row.total)}</strong> },
        { key: 'view', label: '', align: 'end', render: row => <Button variant="secondary" className="btn-sm" onClick={() => { setSelectedCategory(row.category); setPage(1); }}>Ko‘rish</Button> },
      ]} /> : <Empty title="Bu davrda kategoriya savdosi yo‘q" />}
      <p className="report-note">Kategoriya nomini bosib, mahsulotlarini modal oynada ko‘ring. Maydon va summadan qaytarishlar ayrilgan.</p>
    </Panel>
    {selected && <Dialog title={`${selected.name} · mahsulotlar`} className="report-category-dialog" onClose={() => setSelectedCategory(null)}>
      <div className="report-category-dialog-content"><Badge>{number(products.length)} ta variant</Badge>
      <DataTable rows={products.slice((currentPage - 1) * pageSize, currentPage * pageSize)} rowKey={row => `${row.product}:${row.unit}:${row.width}:${row.length}:${row.color}`} columns={[
        { key: 'rank', label: '№', render: row => products.indexOf(row) + 1 },
        { key: 'name', label: 'Mahsulot', render: row => <strong>{row.name}</strong> },
        { key: 'color', label: 'Rangi', render: row => row.color || '—' },
        { key: 'width', label: 'Eni', align: 'end', render: row => row.width ? `${number(row.width)} m` : '—' },
        { key: 'length', label: 'Bo‘yi', align: 'end', render: row => row.length || row.unit === 'metr' ? `${number(row.length || row.quantity)} m` : '—' },
        { key: 'quantity', label: 'Sof miqdor', align: 'end', render: row => `${number(row.quantity)} ${reportUnits[row.unit] || row.unit || ''}` },
        { key: 'area', label: 'Sof maydon', align: 'end', render: row => `${number(row.area)} m²` },
      ]} />
      {products.length > pageSize && <Pagination current={currentPage} total={products.length} pageSize={pageSize} onChange={setPage} showSizeChanger={false} responsive className="report-category-pagination" />}
      <p className="report-note">Rulonli mahsulotda “Bo‘yi” sof sotilgan uzunlikni bildiradi. Maydon sotuvdagi o‘lchamlardan hisoblanadi; o‘lcham bo‘lmasa 0 ko‘rinadi. Kategoriya va sotuvda yozilmagan rang mahsulotning hozirgi kartasidan olinadi.</p>
      </div>
    </Dialog>}
  </div>;
}

export default function ReportsPage({ user }) {
  const { token } = useAuth();
  const [search, setSearch] = useSearchParams();
  const defaults = reportRange('month', todayISO());
  const period = { from: search.get('from') ?? defaults.from, to: search.get('to') ?? defaults.to };
  const isAdmin = user.role === 'admin';
  const seller = isAdmin ? search.get('seller') || '' : '';
  const params = { ...period, ...(seller ? { seller } : {}) };
  const error = reportRangeError(period) || (seller && !/^[a-f\d]{24}$/i.test(seller) ? 'Xodim filtrini qayta tanlang.' : null);
  const report = useReportQuery(params, { skip: Boolean(error), refetchOnReconnect: true });
  const employees = useEmployeesQuery(undefined, { skip: !isAdmin });
  const data = report.currentData;
  const [tab, setTab] = useState('overview');
  const [downloadError, setDownloadError] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const tabs = [{ value: 'overview', label: 'Umumiy' }, { value: 'daily', label: 'Kunlik' },
    { value: 'staff', label: isAdmin ? 'Top xodimlar' : 'Natijalarim' }, { value: 'products', label: 'Top mahsulotlar' },
    { value: 'categories', label: 'Kategoriyalar' },
    ...(isAdmin ? [{ value: 'debts', label: 'Qarzlar' }, { value: 'stock', label: 'Zaxira' }, { value: 'campaigns', label: 'Aksiyalar' }, { value: 'turnover', label: 'Aylanish' }] : [])];
  const activeTab = tabs.some(item => item.value === tab) ? tab : 'overview';
  function changeFilters(values) {
    setSearch({ from: values.from, to: values.to, ...(values.seller ? { seller: values.seller } : {}) }, { replace: true });
    setDownloadError(null);
  }
  async function exportCsv() {
    if (!data || error || downloading) return;
    setDownloadError(null); setDownloading(true);
    try { await downloadApi(`reports/export?${new URLSearchParams(params)}`, token, `Gilam-${period.from}-${period.to}.csv`); }
    catch (downloadFailure) { setDownloadError(downloadFailure); }
    finally { setDownloading(false); }
  }
  const summary = data?.summary || {};
  const loading = report.isLoading || (report.isFetching && !data);
  return <div className="stack page-stack reports-page">
    <ReportFilters period={period} seller={seller} isAdmin={isAdmin} employees={employees} onChange={changeFilters}
      onExport={exportCsv} downloading={downloading} ready={!error && Boolean(data)} refreshing={report.isFetching} onRefresh={report.refetch} error={error} />
    <Feedback error={downloadError} />
    {!error && <Pending loading={loading} error={report.error} retry={report.refetch}>
      {data && <>
        <div className="stat-grid colored-stats reports-summary-cards">
          {isAdmin ? <>
            <Stat label="Sotildi" value={money(summary.netSales)} detail={`${number(summary.salesCount)} ta sotuv · qaytarishlar ayrilgan`} icon={ShoppingBag} tone="rose" />
            <Stat label="Qaytarilgan mahsulotlar" value={money(summary.returns)} detail={`${number(summary.returnCount)} ta qaytarish amali`} icon={RotateCcw} tone="green" />
            <Stat label="Sotilgan mahsulotlar tannarxi" value={money(summary.cost)} icon={Package} tone="amber" />
            <Stat label="Foyda" value={money(summary.grossProfit)} detail="Sotildi − tannarx" icon={ChartNoAxesCombined} tone="purple" />
            <Stat label="Olingan to‘lovlar" value={money(summary.received)} detail="Savdo, qarz va bron to‘lovlari" icon={Wallet} tone="green" />
            <Stat label="Mijozlar qarzi" value={money(summary.customerDebt)} detail="Hozirgi ochiq qoldiq · davrdan mustaqil" icon={HandCoins} tone="rose" />
            <Stat label="Tashkilotlar qarzi" value={money(summary.organizationDebt)} detail="Hozirgi ochiq qoldiq · davrdan mustaqil" icon={Building2} tone="green" />
            <Stat label="Xarajatlar" value={money(summary.expenses)} icon={Banknote} tone="amber" />
            <Stat label="Berilgan oylik" value={money(summary.paidSalaryPeriod)} detail="Tanlangan davrda to‘langan" icon={CircleDollarSign} tone="purple" />
          </> : <>
            <Stat label="Sof savdo" value={money(summary.netSales)} detail={`${number(summary.salesCount)} ta sotuv · ${number(summary.returnCount)} ta qaytarish`} icon={ShoppingBag} tone="rose" />
            <Stat label="Sof tushum" value={money(summary.collections)} detail="Qaytarilgan pul ayrilgan" icon={Wallet} tone="green" />
            <Stat label="KPI" value={money(data.bySeller.reduce((sum, row) => sum + row.kpi, 0))} detail="Qaytarishlar hisobga olingan" icon={ChartNoAxesCombined} tone="purple" />
            <Stat label="O‘rtacha sotuv" value={money(summary.averageCheck)} detail="Yalpi savdo ÷ sotuvlar soni" icon={Banknote} tone="amber" />
          </>}
        </div>
        <div className="report-tabs"><Segmented aria-label="Hisobot bo‘limi" options={tabs} value={activeTab} onChange={setTab} /></div>
        {activeTab === 'overview' && <Overview data={data} isAdmin={isAdmin} />}
        {activeTab === 'daily' && <DailyReport data={data} isAdmin={isAdmin} />}
        {activeTab === 'staff' && <StaffReport rows={data.bySeller} />}
        {activeTab === 'products' && <ProductsReport rows={data.topProducts} bestSellingProducts={data.bestSellingProducts} />}
        {activeTab === 'categories' && <CategorySalesReport rows={data.categorySales} />}
        {isAdmin && ['debts', 'stock', 'campaigns', 'turnover'].includes(activeTab) && <OwnerInsights data={data} activeTab={activeTab} />}
        {seller && <p className="report-note">Savdo va qaytarishlar sotuv egasi, pul tushumi esa pulni qabul qilgan xodim bo‘yicha hisoblanadi.</p>}
      </>}
    </Pending>}
  </div>;
}

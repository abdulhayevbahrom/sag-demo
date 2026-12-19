import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DatePicker } from 'antd';
import uzDatePickerLocale from 'antd/es/date-picker/locale/uz_UZ';
import dayjs from 'dayjs';
import 'dayjs/locale/uz-latn';
import { BadgePercent, Banknote, Building2, ChartNoAxesCombined, HandCoins, Package, RotateCcw, ShoppingBag, Users, Wallet, Warehouse } from 'lucide-react';
import { useReportQuery } from '../api';
import { Button, DataTable, dateShort, Empty, money, number, Panel, Pending, todayISO } from '../ui';
import { PaymentChart, SalesChart, Stat } from './ReportCharts';
import { groupReportDays, reportPresets, reportRange } from './report-utils';
import './dashboard.css';

const dashboardPresets = ['today', 'yesterday', 'week', 'month', 'year'];
const calendarLocale = { ...uzDatePickerLocale, lang: { ...uzDatePickerLocale.lang, locale: 'uz-latn' } };
const StatLink = ({ to, ...props }) => <Link to={to} className="dashboard-stock-card-link"><Stat {...props} /></Link>;

function StockOverview({ data, showCounters = true }) {
  const summary = data.summary;
  return <Panel title="Ombor holati" className="dashboard-stock-panel">
    {showCounters && <div className="stat-grid colored-stats dashboard-stock-totals">
      {'stockCost' in summary && <Link to="/mahsulotlar" className="dashboard-stock-card-link"><Stat label="Jami" value={money(summary.stockCost)} detail="Ombordagi qoldiq qiymati" icon={Banknote} tone="stock-cost" /></Link>}
      <Link to="/mahsulotlar" className="dashboard-stock-card-link"><Stat label="Faol mahsulotlar" value={number(summary.stockCount)} icon={Warehouse} tone="stock-active" /></Link>
      <Link to="/mahsulotlar" className="dashboard-stock-card-link"><Stat label="Kam qolgan" value={number(summary.lowStockCount)} icon={Package} tone="stock-low" /></Link>
      <Link to="/mahsulotlar" className="dashboard-stock-card-link"><Stat label="Erkin qoldiq yo‘q" value={number(summary.outOfStockCount)} icon={ShoppingBag} tone="stock-empty" /></Link>
    </div>}
  </Panel>;
}

function PeriodStats({ data, admin }) {
  const summary = data.summary;
  return <>
      <StatLink to="/sotuv" label="Sotuvlar" value={`${number(summary.salesCount)} ta`} icon={ShoppingBag} tone="sales-count" />
      <StatLink to="/sotuv" label="O‘rtacha sotuv" value={money(summary.averageCheck)} icon={Banknote} tone="average-sale" />
      <StatLink to="/sotuv" label="Qaytarilgan mahsulotlar" value={money(summary.returns)} icon={RotateCcw} tone="returns" />
      <StatLink to={admin ? '/xarajatlar' : '/sotuv'} label={admin ? 'Xarajatlar' : 'Mijozlarga qaytarilgan pul'} value={money(admin ? summary.expenses : summary.refunded)} icon={Wallet} tone="period-expenses" />
  </>;
}

function StaffOverview({ rows }) {
  return <Panel title="Xodimlar savdosi" actions={<Link className="btn btn-secondary btn-sm" to="/hisobotlar">Hisobotlar</Link>}>
    {rows.length ? <DataTable rows={rows.slice(0, 5)} rowKey={row => row.seller} columns={[
      { key: 'name', label: 'Xodim', render: row => <strong>{row.name || 'Xodim'}</strong> },
      { key: 'sales', label: 'Sotuvlar', align: 'end', render: row => number(row.sales) },
      { key: 'netSales', label: 'Sof savdo', align: 'end', render: row => money(row.netSales) },
      { key: 'kpi', label: 'KPI', align: 'end', render: row => money(row.kpi) },
    ]} /> : <Empty title="Bu davrda xodimlar savdosi yo‘q" />}
    {rows.length > 5 && <p className="dashboard-note">Sof savdo bo‘yicha birinchi 5 ta xodim ko‘rsatilgan.</p>}
  </Panel>;
}

function DashboardTrend({ series, summary, period }) {
  const interval = series.length > 90 ? 'month' : series.length > 31 ? 'week' : 'day';
  const points = useMemo(() => groupReportDays(series, interval), [series, interval]);
  const title = interval === 'month' ? 'Yillik dinamika' : series.length > 7 ? 'Oylik dinamika' : series.length > 1 ? 'Haftalik dinamika' : 'Kunlik dinamika';
  const periodLabel = period.from.slice(0, 7) === period.to.slice(0, 7) ? period.from.slice(0, 7)
    : interval === 'month' && period.from.slice(0, 4) === period.to.slice(0, 4) ? period.from.slice(0, 4)
      : `${dateShort(period.from)} — ${dateShort(period.to)}`;
  return <section className="panel dashboard-trend-panel" aria-labelledby="dashboard-trend-title">
    <header className="dashboard-trend-header">
      <div><h2 id="dashboard-trend-title">{title}</h2>
        <div className="dashboard-trend-legend"><span><i className="dashboard-sales-dot" />Sof savdo</span><span><i className="dashboard-expenses-dot" />Xarajat</span></div>
      </div>
      <span className="dashboard-trend-period">{periodLabel}</span>
    </header>
    <div className="dashboard-trend-body">
      <div className="dashboard-trend-totals"><span>Jami savdo: {money(summary.netSales)}</span><span>Jami xarajat: {money(summary.expenses)}</span></div>
      <SalesChart series={points} showExpenses />
    </div>
  </section>;
}

function DashboardContent({ data, user }) {
  const summary = data.summary;
  const admin = user.role === 'admin';
  if (user.role === 'warehouse') return <>
    <div className="stat-grid colored-stats">
      <StatLink to="/mahsulotlar" label="Faol mahsulotlar" value={number(summary.stockCount)} icon={Warehouse} tone="rose" />
      <StatLink to="/mahsulotlar" label="Kam qolgan mahsulotlar" value={number(summary.lowStockCount)} icon={Package} tone="amber" />
      <StatLink to="/mahsulotlar" label="Erkin qoldiq yo‘q" value={number(summary.outOfStockCount)} icon={ShoppingBag} tone="purple" />
      <StatLink to="/mahsulotlar" label="Bronlangan mahsulotlar" value={number(summary.reservedProductCount)} icon={HandCoins} tone="green" />
    </div>
    <StockOverview data={data} showCounters={false} />
  </>;
  return <>
    <div className={`stat-grid colored-stats${admin ? ' dashboard-finance-stats' : ''}`}>
      {admin ? <>
        <StatLink to="/sotuv" label="Qilingan savdo" value={money(summary.netSales)} icon={ShoppingBag} tone="net-sales" />
        <StatLink to="/hisobotlar" label="Foyda" value={money(summary.grossProfit)} detail="Sotuv − tannarx" icon={ChartNoAxesCombined} tone="profit" />
        <StatLink to="/qarzdorlar" label="Mijozlar qarzi" value={money(summary.customerDebt)} detail="Davr savdolaridan qolgan" icon={HandCoins} tone="debt" />
        <StatLink to="/qarzdorlar" label="Tashkilot qarzi" value={money(summary.organizationDebt)} detail="Davr savdolaridan qolgan" icon={Building2} tone="collections" />
        <StatLink to="/qarzdorlar" label="Umumiy qarz" value={money(summary.outstanding)} detail="Mijozlar + tashkilotlar" icon={HandCoins} tone="debt-total" />
        <StatLink to="/sotuv" label="Sotuv soni" value={`${number(summary.salesCount)} ta`} icon={Users} tone="sales-count" />
        <StatLink to="/xarajatlar" label="Xarajat" value={money(summary.expenses)} icon={Wallet} tone="period-expenses" />
        <StatLink to="/hisobotlar" label="Balans" value={money(summary.balance)} detail={`Davrdagi o‘zgarish: ${summary.balanceChange > 0 ? '+' : ''}${money(summary.balanceChange)}`} icon={Banknote} tone="average-sale" />
        <StatLink to="/oylik" label="Berilgan oylik" value={money(summary.paidSalary)} detail={`${summary.salaryMonth?.slice(5, 7)}.${summary.salaryMonth?.slice(0, 4)} · Qolgani: ${money(summary.salaryRemaining)}`} icon={Banknote} tone="returns" />
      </> : <>
        <StatLink to="/sotuv" label="Sof savdo" value={money(summary.netSales)} detail={`${number(summary.salesCount)} ta sotuv`} icon={ShoppingBag} tone="net-sales" />
        <StatLink to="/hisobotlar" label="Sof tushum" value={money(summary.collections)} detail="Qaytarilgan pul ayrilgan" icon={Wallet} tone="collections" />
        <StatLink to="/hisobotlar" label="KPI" value={money(data.bySeller.reduce((sum, row) => sum + row.kpi, 0))} detail="Qaytarishlar hisobga olingan" icon={BadgePercent} tone="profit" />
        <StatLink to="/qarzdorlar" label="Mijozlar qarzi" value={money(summary.customerDebt)} icon={HandCoins} tone="debt" />
        <PeriodStats data={data} admin={false} />
      </>}
    </div>
    <div className="dashboard-detail-grid">
      <StockOverview data={data} />
      <Panel title="To‘lov usullari" className="payment-breakdown-panel"><PaymentChart items={data.byPayment} /></Panel>
    </div>
    <DashboardTrend series={data.series} summary={summary} period={data.period} />
    {admin ? <StaffOverview rows={data.bySeller} /> : <Panel title="Tezkor amallar">
        <div className="dashboard-quick-links">
          <Link to="/qarzdorlar"><HandCoins size={18} /><span>Qarzdorlar</span></Link>
          <Link to="/bron"><Package size={18} /><span>Bronlar</span></Link>
          <Link to="/hisobotlar"><Banknote size={18} /><span>Mening hisobotim</span></Link>
        </div>
      </Panel>}
  </>;
}

export default function DashboardPage({ user }) {
  const [preset, setPreset] = useState('month');
  const [selectedDay, setSelectedDay] = useState(() => todayISO());
  const [selectedMonth, setSelectedMonth] = useState(() => todayISO().slice(0, 7));
  const warehouse = user.role === 'warehouse';
  const today = todayISO();
  const monthStart = `${selectedMonth}-01`;
  const monthEnd = new Date(Date.UTC(Number(selectedMonth.slice(0, 4)), Number(selectedMonth.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const selectedRange = preset === 'customDay' ? { from: selectedDay, to: selectedDay }
    : preset === 'customMonth' ? { from: monthStart, to: selectedMonth === today.slice(0, 7) ? today : monthEnd }
      : reportRange(preset, today);
  const params = warehouse ? { view: 'dashboard' } : { ...selectedRange, view: 'dashboard' };
  const report = useReportQuery(params, { refetchOnReconnect: true, refetchOnFocus: true });
  const data = report.currentData;
  return <div className="stack page-stack dashboard-page">
    <Panel className="dashboard-toolbar">
      {!warehouse && <div className="dashboard-presets" aria-label="Dashboard davri">
        {dashboardPresets.map(key => <Button key={key} variant={preset === key ? 'primary' : 'secondary'} aria-pressed={preset === key} onClick={() => setPreset(key)}>{reportPresets[key]}</Button>)}
        <DatePicker className={`dashboard-calendar ${preset === 'customDay' ? 'active' : ''}`} size="small" locale={calendarLocale} format="DD.MM.YYYY" value={dayjs(selectedDay).locale('uz-latn')} allowClear={false} inputReadOnly aria-label="Kun tanlash" disabledDate={date => date.isAfter(dayjs(today), 'day')} onChange={value => { if (value) { setSelectedDay(value.format('YYYY-MM-DD')); setPreset('customDay'); } }} />
        <DatePicker className={`dashboard-calendar ${preset === 'customMonth' ? 'active' : ''}`} size="small" picker="month" locale={calendarLocale} format="MM.YYYY" value={dayjs(`${selectedMonth}-01`).locale('uz-latn')} allowClear={false} inputReadOnly aria-label="Oy tanlash" disabledDate={date => date.isAfter(dayjs(today), 'month')} onChange={value => { if (value) { setSelectedMonth(value.format('YYYY-MM')); setPreset('customMonth'); } }} />
      </div>}
      {warehouse && <div className="dashboard-toolbar-actions">
        <Link to="/mahsulotlar" className="btn btn-primary" aria-label="Mahsulotlar" title="Mahsulotlar">
          <Package size={15} /><span className="dashboard-action-label">Mahsulotlar</span>
        </Link>
      </div>}
    </Panel>
    <Pending loading={report.isLoading || (report.isFetching && !data)} error={report.error} retry={report.refetch}>
      {data && <DashboardContent data={data} user={user} />}
    </Pending>
  </div>;
}

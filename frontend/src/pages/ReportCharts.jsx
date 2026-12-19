import { useEffect, useId, useRef, useState } from 'react';
import { dateLong, dateShort, Empty, money, number, paymentNames } from '../ui';
import './ReportCharts.css';

const paymentColors = { cash: '#6B2E8A', card: '#E8B84B', transfer: '#368C78' };

export function Stat({ label, value, detail, icon: Icon, tone }) {
  return <article className="stat-card" data-tone={tone}>
    <div className="stat-top"><span className={`stat-icon tone-${tone}`}><Icon size={19} aria-hidden /></span><span>{label}</span></div>
    <strong>{value}</strong>
    {detail && <small>{detail}</small>}
  </article>;
}

export function SalesChart({ series = [], showExpenses = false }) {
  const gradientId = useId();
  const container = useRef(null);
  const [width, setWidth] = useState(1000);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const resize = () => setWidth(Math.max(280, Math.round(element.getBoundingClientRect().width)));
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const narrow = width < 600;
  const height = narrow ? 230 : 280;
  const left = narrow ? 60 : 80;
  const right = width - 18;
  const top = 18;
  const bottom = height - 35;
  const values = series.flatMap(point => showExpenses ? [point.sales || 0, point.expenses || 0] : [point.sales || 0]);
  const peak = Math.max(...values, 1);
  const floor = Math.min(...values, 0);
  const ticks = Array.from({ length: 6 }, (_, index) => peak - (peak - floor) * index / 5);
  const scale = Math.max(Math.abs(peak), Math.abs(floor));
  const divisor = scale >= 1e9 ? 1e9 : scale >= 1e6 ? 1e6 : scale >= 1e3 ? 1e3 : 1;
  const suffix = divisor === 1e9 ? 'mlrd' : divisor === 1e6 ? 'mln' : divisor === 1e3 ? 'ming' : '';
  const tickLabel = value => Math.abs(value) < 1e-9 ? '0' : suffix ? `${(value / divisor).toFixed(1)} ${suffix}` : new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 1 }).format(value);
  const x = index => series.length === 1 ? (left + right) / 2 : left + index * (right - left) / (series.length - 1);
  const y = value => top + (peak - value) / (peak - floor) * (bottom - top);
  const points = field => series.map((point, index) => `${x(index)},${y(point[field] || 0)}`).join(' ');
  const oneMonth = series.length > 0 && series[0].date.slice(0, 7) === series.at(-1).date.slice(0, 7);
  const limit = narrow ? (oneMonth ? 8 : 5) : width < 1000 ? (oneMonth ? 16 : 10) : (oneMonth ? 31 : 16);
  const labelCount = Math.min(series.length, limit);
  const labels = new Set(Array.from({ length: labelCount }, (_, index) => labelCount === 1 ? 0 : Math.round(index * (series.length - 1) / (labelCount - 1))));
  const dayLabel = point => point.to && point.to !== point.date ? `${dateShort(point.date)} — ${dateShort(point.to)}` : dateLong(point.date);

  return <div className="sales-chart dashboard-line-chart" ref={container}>
    {!series.length ? <Empty title="Bu davrda ma’lumot yo‘q" /> : <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={showExpenses ? 'Sof savdo va xarajatlar dinamikasi' : 'Sof savdo dinamikasi'}>
      <defs><linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1"><stop stopColor="#2C847E" stopOpacity=".16" /><stop offset="100%" stopColor="#2C847E" stopOpacity=".025" /></linearGradient></defs>
      {ticks.map((tick, index) => <g key={index}>
        <line x1={left} x2={right} y1={y(tick)} y2={y(tick)} className="chart-gridline" />
        <text x={left - 12} y={y(tick) + 4} textAnchor="end">{tickLabel(tick)}</text>
      </g>)}
      {series.length > 1 && <polygon points={`${left},${y(0)} ${points('sales')} ${right},${y(0)}`} fill={`url(#${gradientId})`} />}
      <polyline points={points('sales')} className="chart-sales" />
      {showExpenses && <polyline points={points('expenses')} className="chart-expenses" />}
      {series.map((point, index) => <g key={point.date}>
        <circle cx={x(index)} cy={y(point.sales || 0)} r={narrow ? 2.8 : 3.5} className="chart-point"><title>{`${dayLabel(point)} · Sof savdo: ${money(point.sales)}`}</title></circle>
        {showExpenses && <circle cx={x(index)} cy={y(point.expenses || 0)} r={narrow ? 2.8 : 3.5} className="chart-expense-point"><title>{`${dayLabel(point)} · Xarajat: ${money(point.expenses)}`}</title></circle>}
        {labels.has(index) && <text x={x(index)} y={height - 8} textAnchor="middle">{oneMonth ? Number(point.date.slice(-2)) : dateShort(point.date)}</text>}
      </g>)}
    </svg>}
  </div>;
}

export function PaymentChart({ items = [] }) {
  const active = items.filter(item => item.received || item.refunded || item.amount);
  const totalReceived = active.reduce((sum, item) => sum + (item.received ?? Math.max(0, item.amount)), 0);
  const total = active.reduce((sum, item) => sum + item.amount, 0);
  if (!active.length) return <Empty title="To‘lovlar hali yo‘q" />;
  let position = 0;
  const stops = active.map(item => {
    const start = position;
    position += totalReceived ? 100 * (item.received ?? Math.max(0, item.amount)) / totalReceived : 0;
    return `${paymentColors[item.method] || '#9b8c85'} ${start}% ${position}%`;
  });
  return <div className="payment-chart">
    <div className="donut" style={{ background: totalReceived ? `conic-gradient(${stops.join(', ')})` : 'var(--line)' }} role="img" aria-label={`Qabul qilingan pul ${money(totalReceived)}`}>
      <div><small>Qabul qilindi</small><strong>{number(totalReceived)}</strong></div>
    </div>
    <div className="payment-rows">
      {active.map(({ method, amount, refunded }) => <div key={method}>
        <span><i style={{ backgroundColor: paymentColors[method] || '#9b8c85' }} />{paymentNames[method] || method}</span>
        <div className="payment-amount"><strong>{money(amount)}</strong>{refunded > 0 && <small>Qaytarildi: {money(refunded)}</small>}</div>
      </div>)}
      <div className="payment-total"><span>Sof tushum</span><strong>{money(total)}</strong></div>
    </div>
  </div>;
}

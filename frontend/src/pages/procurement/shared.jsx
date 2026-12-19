import 'dayjs/locale/uz-latn';
import { SearchSelect as AntSelect } from '../../search-ranking.jsx';
import { useEffect, useState } from 'react';
import { DatePicker, Dropdown, Pagination } from 'antd';
import uzDatePickerLocale from 'antd/es/date-picker/locale/uz_UZ';
import dayjs from 'dayjs';
import { FormattedNumberInput } from '../../form-controls.jsx';
import { Badge, money, number } from '../../ui.jsx';
import { localDay, newKey, productArea, qty, tashkentIso } from '../commerceShared.jsx';

export const calendarLocale = { ...uzDatePickerLocale, lang: { ...uzDatePickerLocale.lang, locale: 'uz-latn' } };

export const today = () => dayjs(localDay()).locale('uz-latn');

export const iso = value => value ? tashkentIso(`${value.format('YYYY-MM-DD')}T12:00`) : undefined;

export const emptyProduct = (unit = 'dona') => ({ name: '', barcode: '', color: '', unit, category: '', width: null, length: null, lowStock: 0, salePrice: null });

export const newLine = (product, goodsType = 'carpet') => ({ key: newKey(), mode: goodsType === 'cotton' && !product ? 'new' : 'existing', newProduct: emptyProduct(goodsType === 'cotton' ? 'kg' : 'dona'), category: goodsType === 'cotton' ? 'cotton' : product?.category ?? '', product: product?._id ?? '', baleCount: goodsType === 'cotton' ? 1 : undefined, baleWeight: goodsType === 'cotton' ? 25 : undefined, quantity: goodsType === 'cotton' ? 25 : null, cost: product?.cost ?? null });

export const kinds = { purchase: 'Xarid', production: 'O‘z ishlab chiqarishi' };

export const supplierLabel = record => record.supplier?.name ?? record.supplierName ?? 'Ko‘rsatilmagan';

export const supplierPaymentMethods = { cash: 'Naqd', card: 'Karta', transfer: 'Bank' };

export const statementTypes = { purchase: 'Xarid', purchase_cancel: 'Xarid bekor qilindi', payment: 'To‘lov', legacy_payment: 'Avvalgi to‘lov', payment_reverse: 'To‘lov qaytarildi' };

export const accountTypes = { opening: 'Boshlang‘ich qoldiq', funding: 'Mablag‘ kiritildi', supplier_payment: 'Yetkazib beruvchiga to‘lov', supplier_reversal: 'To‘lov qaytarildi' };

export const dollarAmount = new Intl.NumberFormat('uz-UZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const dollars = value => value == null ? '—' : `$${dollarAmount.format(value)}`;

export const receiptUsd = (amount, receipt) => receipt.currency === 'USD' && receipt.exchangeRate > 0 ? dollars(amount / receipt.exchangeRate) : '—';

export const receiptUnitPrice = (product, cost, kind) => product && cost != null && (kind !== 'purchase' || product.unit === 'kg' || productArea(product, 1))
  ? Math.round(((kind === 'purchase' && product.unit !== 'kg' ? productArea(product, 1) : 1) * cost + Number.EPSILON) * 100) / 100 : null;

export const receiptOriginalTotal = (product, quantity, cost, kind) => {
  const unitPrice = receiptUnitPrice(product, cost, kind);
  return unitPrice != null && quantity > 0 ? Math.round((unitPrice * quantity + Number.EPSILON) * 100) / 100 : null;
};

export const receiptShownTotal = (product, quantity, cost, kind, currency) => {
  const total = receiptOriginalTotal(product, quantity, cost, kind);
  return total;
};

export const receiptUnitLabel = product => product?.unit === 'kg' ? '1 to‘y kelgan narxi' : '1 birlik kelgan narxi';

export const receiptProductOptionLabel = product => {
  if (product.unit === 'kg') return `${product.name} · ${qty(product.stock)} kg`;
  const size = product.unit === 'metr'
    ? product.width ? `Eni ${qty(product.width)} m` : ''
    : product.width && product.length ? `${qty(product.width)} × ${qty(product.length)} m` : '';
  return [product.name, product.color?.trim(), size].filter(Boolean).join(' · ');
};

const widthSuggestions = [4, 3.7, 3.5, 3.2, 3, 2.5, 2, 1.5, 1.2, 1, 0.8];

export function SuggestedWidthInput({ value, onChange }) {
  const [open, setOpen] = useState(false);
  return <Dropdown open={open} onOpenChange={next => { if (!next) setOpen(false); }} trigger={[]}
    menu={{ items: widthSuggestions.map(width => ({ key: String(width), label: String(width).replace('.', ',') })),
      onClick: ({ key }) => { onChange(Number(key)); setOpen(false); }, style: { maxHeight: 240, overflowY: 'auto' } }}>
    <span className="receipt-width-choice"><FormattedNumberInput aria-label="Eni (m)" placeholder="Eni" value={value}
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={next => { onChange(next); setOpen(false); }}
      onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }} min={0.001} max={10000} step={.001} /></span>
  </Dropdown>;
}

export function Calendar({ value, onChange, label, optional = false, ...props }) {
  return <DatePicker value={value} onChange={onChange} locale={calendarLocale} format="DD.MM.YYYY"
    inputReadOnly allowClear={optional} aria-label={label} {...props} />;
}

export function SearchSelect({ value, onChange, options, placeholder, loading, disabled, label }) {
  return <AntSelect showSearch optionFilterProp="label" value={value || undefined} onChange={onChange} options={options}
    placeholder={placeholder ?? 'Tanlang'} loading={loading} disabled={disabled} aria-label={label ?? placeholder} />;
}

export function Pager({ query, onChange }) {
  useEffect(() => {
    const data = query.data;
    if (data && data.page > 1 && (data.page - 1) * data.pageSize >= data.total) onChange(Math.max(1, Math.ceil(data.total / data.pageSize)));
  }, [query.data, onChange]);
  return query.data?.total > query.data?.pageSize ? <Pagination current={query.data.page} pageSize={query.data.pageSize}
    total={query.data.total} onChange={onChange} showSizeChanger={false} showTotal={total => `Jami ${total} ta`} /> : null;
}

export function Balance({ value }) {
  return <Badge tone={value > 0 ? 'warning' : value < 0 ? 'success' : 'neutral'}>{value > 0 ? `${money(value)} qarz` : value < 0 ? `${money(-value)} avans` : 'Hisob yopilgan'}</Badge>;
}

export function Summary({ items, currency = true, usdRate }) {
  return <div className="commerce-summary procurement-summary">{items.map(([label, value, description, tone]) => <div className={`commerce-summary-card${tone ? ` receipt-summary-${tone}` : ''}`} key={label}>
    <span>{label}</span><strong>{usdRate !== undefined ? usdRate > 0 ? dollars(value / usdRate) : '—' : currency ? money(value) : number(value)}</strong>{usdRate !== undefined && <small className="receipt-summary-uzs">{number(value)} so‘m</small>}{description && <small>{description}</small>}
  </div>)}</div>;
}

export function useSearchPage() {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => { const timer = setTimeout(() => { setDebounced(search); setPage(1); }, 250); return () => clearTimeout(timer); }, [search]);
  return { search, setSearch, page, setPage, params: { search: debounced, page } };
}

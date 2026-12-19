import { FormattedNumberInput, FormInput } from '../form-controls.jsx';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Modal as AntModal } from 'antd';
import { AlertCircle, CheckCircle2, Image as ImageIcon, LoaderCircle, Search } from 'lucide-react';
import { apiBase, requestKey } from '../api.js';
import { Button, Empty, money } from '../ui.jsx';
import { useModalDraft } from '../modal-draft.js';
export { DataTable } from '../ui.jsx';

export const qty = (value) => new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 3 }).format(Number(value) || 0);
export const idOf = (value) => typeof value === 'object' ? value?._id : value;
export const byId = (rows, id) => rows.find((row) => idOf(row) === id);
export const localDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' }).format(new Date());
export const sum = (rows, select) => rows.reduce((total, row) => total + (Number(select(row)) || 0), 0);
export function useDebouncedValue(value, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
export const payMethods = { cash: 'Naqd', card: 'Karta', transfer: 'O‘tkazma' };
export const unitNames = { piece: 'dona', meter: 'm', metr: 'm', sqm: 'm²', m2: 'm²', m: 'm', dona: 'dona', kg: 'kg' };
export const prettyUnit = (unit) => unitNames[unit] ?? unit ?? 'dona';
export const errorText = (error) => error?.status === 413 ? 'So‘rov hajmi server chegarasidan oshdi. Rasmlarni kichraytiring yoki ma’lumotni bir necha qismga bo‘ling.' : error?.data?.message ?? error?.message ?? 'Ulanishda xatolik yuz berdi. Qayta urinib ko‘ring.';
export const newKey = requestKey;
const ModalCloseContext = createContext(null);

export function Notice({ children, kind = 'error' }) {
  if (!children) return null;
  const Icon = kind === 'success' ? CheckCircle2 : AlertCircle;
  return <div className={`commerce-notice commerce-notice--${kind}`} role={kind === 'error' ? 'alert' : 'status'}><Icon size={17} aria-hidden="true" /><div>{children}</div></div>;
}

export function SearchBox({ value, onChange, placeholder = 'Qidirish', label = placeholder, inputRef, onKeyDown, loading = false }) {
  return <label className="commerce-search">
    <Search size={18} aria-hidden="true" />
    <FormInput ref={inputRef} type="search" variant="borderless" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown} placeholder={placeholder} />
    {loading && <span className="commerce-search-loading" role="status" aria-label="Qidirilmoqda"><LoaderCircle size={16} aria-hidden="true" /></span>}
  </label>;
}

export function DataBlock({ query, rows, children, empty = 'Ma’lumot topilmadi', detail }) {
  if (query?.isLoading) return <p className="commerce-loading" role="status"><LoaderCircle size={18} aria-hidden /> Yuklanmoqda…</p>;
  if (query?.isError) return <div className="commerce-stack"><Notice>{errorText(query.error)}</Notice>{query.refetch && <div><Button variant="secondary" onClick={() => query.refetch()}>Qayta yuklash</Button></div>}</div>;
  if (rows?.length === 0) return <Empty title={empty} description={detail} />;
  return children;
}

export function Modal({ title, description, onClose, children, wide = false, busy = false, width, className = '', draftId = '' }) {
  const [open, setOpen] = useState(true);
  const draft = useModalDraft(title, draftId);
  return <AntModal
    open={open}
    title={title}
    onCancel={() => !busy && setOpen(false)}
    closable={!busy}
    keyboard={!busy}
    maskClosable={!busy}
    afterClose={() => draft.close(onClose)}
    footer={null}
    width={width ?? (wide ? 880 : 592)}
    centered
    className={`commerce-modal ${className}`}
    styles={{ body: { maxHeight: 'calc(100dvh - 190px)', overflowY: 'auto' } }}
  >
    <div ref={draft.root} onClickCapture={draft.onClickCapture} onChangeCapture={draft.onChangeCapture} onInputCapture={draft.onInputCapture} onSubmitCapture={draft.onSubmitCapture}>
      <ModalCloseContext.Provider value={() => setOpen(false)}>
        {description && <p className="commerce-modal-description">{description}</p>}
        {children}
      </ModalCloseContext.Provider>
    </div>
  </AntModal>;
}

export function useRequest() {
  const [state, setState] = useState({});
  const inFlight = useRef(false);
  const retry = useRef(null);
  async function run(trigger, payload, { idempotent = false, message, onSuccess } = {}) {
    if (inFlight.current) return;
    const body = idempotent ? structuredClone(payload) : payload;
    if (idempotent) {
      const signature = JSON.stringify(body);
      if (retry.current?.signature !== signature) retry.current = { signature, requestId: newKey() };
      if (body.body) body.body.requestId ??= retry.current.requestId;
      else body.requestId ??= retry.current.requestId;
    }
    inFlight.current = true;
    setState({ busy: true });
    try {
      const data = await trigger(body).unwrap();
      retry.current = null;
      setState({ success: message });
      onSuccess?.(data);
      return data;
    } catch (error) {
      setState({ error: errorText(error) });
    } finally {
      inFlight.current = false;
    }
  }
  return { ...state, run, clear: () => setState({}) };
}

export function FormActions({ request, onCancel, label = 'Saqlash', disabled = false }) {
  const closeModal = useContext(ModalCloseContext);
  return <>
    <Notice>{request.error}</Notice>
    <Notice kind="success">{request.success}</Notice>
    <div className="commerce-form-actions">
      {onCancel && <button type="button" className="btn btn-secondary" onClick={closeModal || onCancel} disabled={request.busy}>Bekor qilish</button>}
      <button type="submit" className="btn btn-primary" disabled={request.busy || disabled}>{request.busy ? 'Saqlanmoqda…' : label}</button>
    </div>
  </>;
}

export function ProductImage({ product, className = '' }) {
  const [failedSource, setFailedSource] = useState(null);
  const source = product.image?.startsWith('product-images/') ? `${apiBase}/${product.image}` : product.image;
  if (source && source !== failedSource) return <img className={`commerce-product-image ${className}`} src={source} alt={`${product.name} rasmi`} loading="lazy" onError={() => setFailedSource(source)} />;
  return <div className={`commerce-product-image commerce-image-placeholder ${className}`} aria-label={`${product.name} rasmi mavjud emas`}><ImageIcon size={22} aria-hidden="true" /></div>;
}

export function PaymentFields({ values, onChange, max }) {
  return <div className="commerce-payment-fields">{Object.entries(payMethods).map(([method, label]) => <label className="field" key={method}>
    <span>{label}</span><FormattedNumberInput min={0} max={max} step={1} inputMode="numeric" placeholder="0" value={values[method] === '' ? null : values[method] ?? null} onChange={(value) => onChange({ ...values, [method]: value ?? '' })} />
  </label>)}</div>;
}
export const readPayments = (values) => Object.keys(payMethods).map((method) => ({ method, amount: Number(values[method]) || 0 })).filter((item) => item.amount > 0);

export function InlineTotal({ label, amount, emphasize = false, plain = false }) {
  return <div className={`commerce-total${emphasize ? ' commerce-total--primary' : ''}`}><span>{label}</span><strong>{plain ? qty(amount) : money(amount)}</strong></div>;
}

export function productMatches(product, search) {
  const value = search.trim().toLocaleLowerCase();
  return [product.name, product.barcode, product.color, productSize(product)].filter(Boolean).some((field) => String(field).toLocaleLowerCase().includes(value));
}

export function productArea(product, quantity = 1) {
  if (!product || product.unit === 'kg' || !(Number(quantity) > 0)) return null;
  const area = product.unit === 'm2' || product.unit === 'sqm' ? Number(quantity)
    : product.unit === 'metr' || product.unit === 'meter' ? Number(product.width) * Number(quantity)
      : Number(product.width) * Number(product.length) * Number(quantity);
  return Number.isFinite(area) && area > 0 ? Math.round(area * 1000) / 1000 : null;
}
export const areaLabel = (product, quantity = 1) => {
  const area = productArea(product, quantity);
  return area == null ? '' : `${qty(area)} m²`;
};
export const productSize = (product) => {
  if (!product) return '';
  const dimensions = product.width && product.length ? `${qty(product.width)} × ${qty(product.length)} m` : product.width ? `Eni ${qty(product.width)} m` : '';
  return [dimensions, areaLabel(product)].filter(Boolean).join(' · ');
};
export const productStock = (product) => product.available ?? product.stock ?? 0;
export const customerBalance = (customer) => customer?.bonusBalance ?? customer?.bonus ?? 0;
export const activeAt = (campaign, now = new Date().toISOString()) => campaign.active !== false && new Date(campaign.startAt) <= new Date(now) && (campaign.endAt == null || new Date(campaign.endAt) > new Date(now));
export function useCampaignClock(campaigns) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const boundaries = campaigns.flatMap((campaign) => [campaign.startAt, campaign.endAt]).filter(Boolean).map((date) => new Date(date).getTime()).filter((date) => date > now);
    const delay = Math.min(60_000, Math.max(10, Math.min(...boundaries) - Date.now() + 10));
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [campaigns, now]);
  return now;
}
export function campaignFor(product, campaigns) {
  return campaigns.filter((campaign) => activeAt(campaign) && campaign.products?.some((item) => idOf(item) === idOf(product)))
    .sort((a, b) => b.discountPercent - a.discountPercent || new Date(b.startAt) - new Date(a.startAt) || String(a._id).localeCompare(String(b._id)))[0];
}
export const discountedPrice = (product, campaign) => {
  const base = product.employeePrice ?? product.price;
  return campaign ? Math.round(base * (100 - campaign.discountPercent) / 100) : base;
};
export const promotionPrice = (product, category) => category?.promotionSquareMeterPrice ?? product?.employeePrice ?? product?.price;
export const isSameId = (left, right) => idOf(left) === idOf(right);
export const quantityStep = (unit) => unit === 'dona' ? '1' : '.001';
export const rowsOrEmpty = (query) => Array.isArray(query.data) ? query.data : [];
export const dateInputAt = (day, clock = '12:00') => `${day}T${clock}`;
export const tashkentIso = (value) => value ? new Date(`${value}+05:00`).toISOString() : undefined;
export const tashkentInput = (value) => value ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent', dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)).replace(' ', 'T') : '';

export function allocateAmount(value, weights) {
  const total = sum(weights, (weight) => weight);
  if (!total || !value) return weights.map(() => 0);
  const divisor = BigInt(total) * 2n;
  let cumulative = 0;
  let previousShare = 0;
  return weights.map((weight) => {
    cumulative += weight;
    const nextShare = Number((BigInt(value) * BigInt(cumulative) * 2n + BigInt(total)) / divisor);
    const share = nextShare - previousShare;
    previousShare = nextShare;
    return share;
  });
}

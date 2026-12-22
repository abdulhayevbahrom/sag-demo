import { SearchSelect as AntSelect } from '../search-ranking.jsx';
import { FormattedNumberInput, FormInput, FormTextArea } from '../form-controls.jsx';
import { useEffect, useRef, useState } from 'react';
import { DatePicker, Image } from 'antd';
import uzDatePickerLocale from 'antd/es/date-picker/locale/uz_UZ';
import dayjs from 'dayjs';
import 'dayjs/locale/uz-latn';
import { ArrowLeft, BadgePercent, CreditCard, Download, HandCoins, ListFilter, LoaderCircle, Plus, Printer, ReceiptText, RotateCcw, ShoppingBag, ShoppingCart, Trash2, UserPlus, Wallet } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useEmployeesQuery, useReceiptSettingsQuery } from '../api.js';
import { apiBase, downloadApi } from '../api.js';
import { useAuth } from '../auth.js';
import { Badge, Button, dateShort, dateTime, dateTimeNumeric, Field, money, number, PageHeader, Panel, Pending, Select, TableAction } from '../ui.jsx';
import {
  useAddCustomerMutation, useAddOrganizationMutation, useAddSaleMutation, useCampaignsQuery, useCustomersQuery, useDebtPaymentMutation, useDebtPaymentsQuery, useDebtsPageQuery,
  useOrganizationsQuery, useProductsPageInfiniteQuery, useProductsQuery, useReservationsQuery, useReturnSaleMutation, useSalePaymentsQuery, useSaleReturnsQuery, useSalesQuery, useSalesPageQuery, useSoldItemsPageQuery, useSoldProductsQuery,
} from './commerceApi.js';
import {
  allocateAmount, byId, campaignFor, customerBalance, DataBlock, DataTable, FormActions, idOf, InlineTotal, localDay,
  Modal, Notice, errorText, PaymentFields, payMethods, prettyUnit, ProductImage, productSize, productStock, areaLabel,
  productArea, promotionPrice, qty, quantityStep, readPayments, rowsOrEmpty, SearchBox, sum, tashkentIso, useCampaignClock, useDebouncedValue, useRequest,
} from './commerceShared.jsx';
import SalePrint from './SalePrint.jsx';
import { usePriceCatalogQuery } from './priceCatalogApi.js';
import { readSessionDraft, writeSessionDraft } from './useSessionDraft.js';

const initialFilters = { from: '', to: '', seller: '' };
const initialItemFilters = () => { const month = localDay().slice(0, 7); return { from: `${month}-01`, to: dayjs(`${month}-01`).endOf('month').format('YYYY-MM-DD'), category: '', unit: '', seller: '' }; };
const calendarLocale = { ...uzDatePickerLocale, lang: { ...uzDatePickerLocale.lang, locale: 'uz-latn' } };
const lineKey = (product, roll) => `${product}:${roll || ''}`;
const sellerLabel = (sale) => sale.sellerName ?? sale.seller?.name ?? '—';
const clientLabel = (sale) => sale.customer?.name ?? sale.customerName ?? 'Ismi kiritilmagan';
const debtorLabel = (sale) => sale.debtParty === 'organization' ? sale.organization?.name ?? sale.organizationName ?? 'Tashkilot' : clientLabel(sale);
const clientPhone = (sale) => sale.customer?.phone ?? sale.customerPhone;
const organizationPhone = (sale) => sale.organization?.phone ?? sale.organizationPhone;
const saleProductLabel = (line) => line.product?.name ?? line.name ?? 'Mahsulot';
const soldDimensions = (line) => {
  const width = line.width ?? line.product?.width;
  const length = line.unit === 'metr' ? line.quantity : line.length ?? line.product?.length;
  return Number(width) > 0 && Number(length) > 0 ? `${qty(width)} × ${qty(length)} m` : '—';
};
const soldArea = (line) => Number(line.areaQuantity) > 0 ? `${qty(line.areaQuantity)} m²`
  : areaLabel({ ...line, width: line.width ?? line.product?.width, length: line.length ?? line.product?.length }, line.quantity) || '—';
const soldSquareMeterPrice = (line) => {
  if (line.unit === 'kg') return number(Math.round(Number(line.price) || 0));
  const area = Number(line.areaQuantity) > 0 ? Number(line.areaQuantity) : productArea({ ...line, width: line.width ?? line.product?.width, length: line.length ?? line.product?.length }, line.quantity);
  const subtotal = line.subtotal ?? Number(line.price) * Number(line.areaQuantity ?? line.quantity);
  return Number(area) > 0 && Number.isFinite(subtotal) ? number(Math.round(subtotal / area / 10) * 10) : '—';
};
const saleNumber = (sale) => sale.number ?? sale._id?.slice(-7).toUpperCase();
const cottonBaleGroups = product => {
  const groups = new Map();
  for (const roll of product.rolls ?? []) {
    const weight = Number(roll.baleWeight) || 25;
    const count = Math.floor((productStock(roll) + 0.000001) / weight);
    if (count > 0) groups.set(weight, (groups.get(weight) ?? 0) + count);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([weight, count]) => ({ weight, count }));
};
const cottonBaleCount = product => cottonBaleGroups(product).reduce((count, group) => count + group.count, 0);
const saleProductSize = (product) => product?.unit === 'kg' ? `${(product.rolls ?? []).reduce((count, roll) => count + Math.floor((productStock(roll) + 0.000001) / (roll.baleWeight || 25)), 0)} to‘y · ${qty(productStock(product))} kg`
  : product?.unit === 'metr'
  ? [product.width ? `Eni ${qty(product.width)} m` : '', `Uzunligi ${qty(productStock(product))} m`].filter(Boolean).join(' · ')
  : productSize(product);
const pieceDimensions = (product) => Number(product?.width) > 0 && Number(product?.length) > 0
  ? `${qty(product.width)} × ${qty(product.length)}` : '—';
const saleStockLabel = (product) => product?.unit === 'metr' ? `${qty(Number(productStock(product)) * Number(product.width))} m²` : `${qty(productStock(product))} ${prettyUnit(product.unit)}`;
function saleState(sale) {
  if (sale.status === 'returned') return <Badge>Qaytarilgan</Badge>;
  if (sale.debt > 0) return <Badge tone="warning">Qarzda</Badge>;
  if (sale.returnedTotal > 0) return <Badge tone="warning">Qisman qaytarilgan</Badge>;
  return <Badge tone="success">To‘langan</Badge>;
}

export function CustomerModal({ customer, onClose, onSaved, edit }) {
  const [addCustomer] = useAddCustomerMutation();
  const request = useRequest();
  function save(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const body = { name: values.get('name').trim(), phone: values.get('phone').trim(), note: values.get('note').trim() };
    request.run(customer ? edit : addCustomer, customer ? { id: customer._id, body } : body, { onSuccess: onSaved });
  }
  return <Modal title={customer ? 'Mijozni tahrirlash' : 'Yangi mijoz'} draftId={customer?._id} onClose={onClose}>
    <form className="commerce-form" onSubmit={save}>
      <Field label="Ism va familiya"><FormInput name="name" autoComplete="name" autoFocus required minLength="2" maxLength="120" defaultValue={customer?.name} /></Field>
      <Field label="Telefon raqami"><FormInput name="phone" autoComplete="tel" type="tel" placeholder="+998 90 123 45 67" maxLength="25" defaultValue={customer?.phone} /></Field>
      <Field label="Izoh"><FormTextArea name="note" rows="2" maxLength="500" defaultValue={customer?.note} /></Field>
      <FormActions request={request} onCancel={onClose} />
    </form>
  </Modal>;
}

function OrganizationModal({ onClose, onSaved }) {
  const [addOrganization] = useAddOrganizationMutation();
  const request = useRequest();
  function save(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    request.run(addOrganization, { name: values.get('name').trim(), phone: values.get('phone').trim() }, { onSuccess: onSaved });
  }
  return <Modal title="Yangi tashkilot" onClose={onClose}>
    <form className="commerce-form" onSubmit={save}>
      <Field label="Tashkilot nomi"><FormInput name="name" autoFocus required maxLength="120" /></Field>
      <Field label="Telefon raqami"><FormInput name="phone" type="tel" maxLength="30" /></Field>
      <FormActions request={request} onCancel={onClose} />
    </form>
  </Modal>;
}

// Avtomatik sotuv summasi (backend/src/controllers/commerce-sales.js dagi autoSaleTotal bilan bir xil formula).
const autoSaleTotal = (product, category, line, campaign, area) => {
  if (!category || product.unit === 'kg') return '';
  const discounted = (price) => typeof price === 'number' && Number.isFinite(price) && price >= 0 ? Math.round(price * (100 - (campaign?.discountPercent ?? 0)) / 100) : null;
  const quantity = Number(line.quantity);
  if (!(quantity > 0)) return '';
  if (product.promotionPiece) return area > 0 && typeof category.promotionSquareMeterPrice === 'number' ? Math.round(area * category.promotionSquareMeterPrice) : '';
  if (product.unit === 'metr' && category.meterPrice != null) {
    const price = discounted(category.meterPrice);
    const width = Number(line.saleWidth ?? product.width);
    return price == null || !(width > 0) || !(Number(product.width) > 0) ? '' : Math.round(price * quantity * (width / Number(product.width)));
  }
  const price = discounted(category.squareMeterPrice);
  return price == null || !(area > 0) ? '' : Math.round(price * area);
};

const saleCategoryPriceAvailable = (product, category) => {
  const price = product.unit === 'kg' ? product.price : product.promotionPiece ? category?.promotionSquareMeterPrice
    : product.unit === 'metr' && category?.meterPrice != null ? category.meterPrice : category?.squareMeterPrice;
  return typeof price === 'number' && Number.isFinite(price) && price >= 0;
};

function ProductCard({ product, campaign, category, onChoose, onRemove, disabled, selectedQuantity, selected = false, showImage = false }) {
  if (product.unit === 'kg') {
    const groups = cottonBaleGroups(product);
    return <div className={`commerce-product-card sales-pos-cotton-card${selected ? ' sales-pos-product-selected' : ''}`}>
      {selected && <div className="sales-pos-product-actions">{onRemove && <button className="sales-pos-product-remove" type="button" onClick={onRemove} aria-label={`${product.name}ni savatdan olib tashlash`}><Trash2 size={15} aria-hidden="true" /></button>}<span className="sales-pos-cart-indicator"><ShoppingCart size={15} aria-hidden="true" />{qty(selectedQuantity)} to‘y</span></div>}
      <button className="commerce-product-card-choice" type="button" onClick={onChoose} disabled={disabled || !saleCategoryPriceAvailable(product, category)} aria-label={`${product.name}, omborda ${cottonBaleCount(product)} to‘y`}>
        <div className="commerce-product-card-body"><strong className="sales-pos-cotton-name">{product.name}</strong><span className="sales-pos-cotton-stock">Omborda: <strong>{cottonBaleCount(product)} to‘y</strong></span>
          <div className="sales-pos-cotton-groups">{groups.map(({ weight, count }) => <div key={weight}><span>1 to‘y: <strong>{qty(weight)} kg</strong></span>{groups.length > 1 && <span>{count} ta</span>}<span>1 to‘y narxi: <strong>{number(Math.round(weight * Number(product.price)))}</strong></span></div>)}</div>
        </div>
      </button>
    </div>;
  }
  const imageSource = product.image?.startsWith('product-images/') ? `${apiBase}/${product.image}` : product.image;
  const hasCategory = Boolean(category);
  const priceAvailable = saleCategoryPriceAvailable(product, category);
  const useMeterPrice = category?.meterPrice != null && product.unit === 'metr';
  const shownPrice = priceAvailable ? product.unit === 'kg' ? product.price : product.promotionPiece ? promotionPrice(product, category) : Math.round((useMeterPrice ? category.meterPrice : category.squareMeterPrice) * (100 - (campaign?.discountPercent ?? 0)) / 100) : null;
  const priceSuffix = product.unit === 'kg' ? ' / kg' : product.promotionPiece ? ' / m²' : useMeterPrice ? ' / m' : ' / m²';
  return <div className={`commerce-product-card${selected ? ' sales-pos-product-selected' : ''}`}>
    {selected && <div className="sales-pos-product-actions">{onRemove && <button className="sales-pos-product-remove" type="button" onClick={onRemove} aria-label={`${product.name}ni savatdan olib tashlash`} title="Savatdan olib tashlash"><Trash2 size={15} aria-hidden="true" /></button>}<span className="sales-pos-cart-indicator" aria-label={selectedQuantity > 0 ? `Savatda ${qty(selectedQuantity)} ${product.unit === 'metr' ? 'm²' : prettyUnit(product.unit)}` : 'Savatga qo‘shilgan'}><ShoppingCart size={15} aria-hidden="true" />{selectedQuantity > 0 ? qty(selectedQuantity) : '✓'}</span></div>}
    {showImage && <div className="commerce-product-card-media">{imageSource ? <><div className="sales-pos-product-image-backdrop" style={{ backgroundImage: `url(${JSON.stringify(imageSource)})` }} aria-hidden="true" /><Image src={imageSource} alt={`${product.name} rasmi`} /></> : <ProductImage product={product} />}</div>}
    <button className="commerce-product-card-choice" type="button" onClick={onChoose} disabled={disabled || !priceAvailable} aria-label={`${product.name}, ${priceAvailable ? `${qty(shownPrice)}${priceSuffix}` : hasCategory ? 'kategoriya narxi belgilanmagan' : 'kategoriya belgilanmagan'}${selectedQuantity ? `, savatda ${qty(selectedQuantity)} ${product.unit === 'metr' ? 'm²' : prettyUnit(product.unit)}` : ''}`}>
    <div className="commerce-product-card-body">
      <div className="sales-pos-product-head"><div className="sales-pos-product-title"><strong>{product.name}</strong><span className="commerce-mini-label sales-pos-product-code">#{product.barcode}</span></div>{priceAvailable && <span className="commerce-product-price sales-pos-product-head-price">{qty(shownPrice)}{priceSuffix}</span>}</div>
      <span className="sales-pos-product-meta"><span className={`commerce-mini-label sales-pos-product-category${priceAvailable ? '' : ' sales-pos-product-category-warning'}`}>{product.unit === 'kg' ? 'Paxta' : category?.name ?? 'Belgilanmagan'}{hasCategory && !priceAvailable ? ' · narx belgilanmagan' : ''}</span>{product.color && <span className="commerce-mini-label sales-pos-product-color">{product.color}</span>}</span>
      <span className="commerce-mini-label">{saleProductSize(product)}</span>
      {priceAvailable && <div className="sales-pos-product-pricing">{campaign && !product.promotionPiece && <><s className="commerce-mini-label">{qty(useMeterPrice ? category.meterPrice : category.squareMeterPrice)}</s><Badge tone="warning">−{campaign.discountPercent}%</Badge></>}<span className="commerce-product-price">{qty(shownPrice)}{priceSuffix}</span></div>}
      {product.bonusEligible && <div className="sales-pos-product-badges"><Badge tone="success">Bonus</Badge></div>}
      <span className="commerce-mini-label sales-pos-product-stock">{saleStockLabel(product)} mavjud</span>
    </div>
    </button>
  </div>;
}

function createCartLine(product, roll, quantity = product.unit === 'metr' ? '' : product.unit === 'kg' ? roll?.baleWeight || 25 : 1) {
  return { key: lineKey(product._id, roll?._id), product: product._id, roll: roll?._id, backedProduct: product, backedRoll: roll, quantity, saleWidth: product.unit === 'metr' ? product.width : undefined };
}

function CottonCartList({ lines, onQuantityChange, onRemove }) {
  return <div className="sales-pos-cotton-cart-list"><table className="sales-pos-cotton-cart-table"><thead><tr><th>Paxta turi</th><th>1 to‘y</th><th>1 to‘y narxi</th><th>Sotiladigan</th><th>Jami</th><th><span className="commerce-sr">Amal</span></th></tr></thead><tbody>{lines.map(line => {
    const weight = Number(line.rollInfo?.baleWeight) || 25;
    const available = Math.floor((line.limit + 0.000001) / weight);
    return <tr key={line.key}>
      <td data-label="Paxta turi"><strong>{line.item.name}</strong></td>
      <td data-label="1 to‘y">{qty(weight)} kg</td>
      <td data-label="1 to‘y narxi">{number(Math.round(weight * Number(line.item.price)))}</td>
      <td data-label="Sotiladigan">{line.reserved ? <strong>{qty(Number(line.quantity) / weight)} ta</strong> : <FormInput aria-label={`${line.item.name} to‘ylar soni`} type="number" min="1" max={available} step="1" inputMode="numeric" required value={line.quantity === '' ? '' : Number(line.quantity) / weight} onChange={event => onQuantityChange(line.key, event.target.value === '' ? '' : Number(event.target.value) * weight)} />}</td>
      <td data-label="Jami"><strong>{number(line.total)}</strong></td>
      <td className="sales-pos-cotton-cart-action">{!line.reserved && <button type="button" className="sales-pos-cart-delete" aria-label={`${line.item.name}ni olib tashlash`} onClick={() => onRemove(line.key)}><Trash2 size={16} /></button>}</td>
    </tr>;
  })}</tbody></table></div>;
}

export function PosPage() {
  const { user } = useAuth();
  const [draft] = useState(() => readSessionDraft('sale', user._id));
  const receiptSettings = useReceiptSettingsQuery();
  const categoriesQuery = usePriceCatalogQuery();
  const [params, setParams] = useSearchParams();
  const reservationId = params.get('bron') ?? '';
  const addToCartId = params.get('savat') ?? '';
  const productsQuery = useProductsQuery(undefined, { skip: !reservationId && !addToCartId });
  const campaignsQuery = useCampaignsQuery({ active: 'true' });
  const customersQuery = useCustomersQuery();
  const organizationsQuery = useOrganizationsQuery();
  const reservationsQuery = useReservationsQuery();
  const [submitSale] = useAddSaleMutation();
  const [search, setSearch] = useState(() => params.get('gilam') ?? '');
  const [productFilter, setProductFilter] = useState(() => params.get('tab') === 'campaign' ? 'campaign' : 'all');
  const [cart, setCart] = useState(() => draft.cart ?? []);
  const [mobileStep, setMobileStep] = useState(() => draft.mobileStep ?? 'catalog');
  const [lineTotals, setLineTotals] = useState(() => draft.lineTotals ?? {});
  const [clientId, setClientId] = useState(() => draft.clientId ?? '');
  const [newClient, setNewClient] = useState(false);
  const [savedClient, setSavedClient] = useState(null);
  const [debtParty, setDebtParty] = useState(() => draft.debtParty ?? 'customer');
  const [organizationId, setOrganizationId] = useState(() => draft.organizationId ?? '');
  const [savedOrganization, setSavedOrganization] = useState(null);
  const [newOrganization, setNewOrganization] = useState(false);
  const [payments, setPayments] = useState(() => draft.payments ?? {});
  const [creditChecked, setCreditChecked] = useState(() => draft.creditChecked ?? false);
  const [discount, setDiscount] = useState(() => draft.discount ?? '');
  const [bonus, setBonus] = useState(() => draft.bonus ?? '');
  const [mobileDiscountsOpen, setMobileDiscountsOpen] = useState(false);
  const [due, setDue] = useState(() => draft.due ?? '');
  const [receipt, setReceipt] = useState(null);
  const [printSale, setPrintSale] = useState(null);
  const [showSavedMessage, setShowSavedMessage] = useState(false);
  useEffect(() => {
    if (!showSavedMessage) return undefined;
    const timer = setTimeout(() => setShowSavedMessage(false), 3000);
    return () => clearTimeout(timer);
  }, [showSavedMessage]);
  useEffect(() => {
    writeSessionDraft('sale', user._id, { cart, mobileStep, lineTotals, clientId, debtParty, organizationId, payments, creditChecked, discount, bonus, due });
  }, [user._id, cart, mobileStep, lineTotals, clientId, debtParty, organizationId, payments, creditChecked, discount, bonus, due]);
  const cartRef = useRef(null);
  const catalogRef = useRef(null);
  const catalogLoader = useRef(null);
  const searchRef = useRef(null);
  const autoAddedId = useRef('');
  const request = useRequest();
  const debouncedSearch = useDebouncedValue(search.trim());
  const catalogQuery = useProductsPageInfiniteQuery({ search: debouncedSearch, status: 'active', stock: 'available', promotion: productFilter === 'campaign' ? 'active' : 'regular', type: productFilter === 'cotton' ? 'kg' : 'carpet' });
  const catalogProducts = catalogQuery.currentData?.pages.flatMap((page) => page.items) ?? [];
  const products = reservationId ? rowsOrEmpty(productsQuery) : catalogProducts;
  useEffect(() => {
    if (!catalogQuery.hasNextPage || catalogQuery.isError || !catalogLoader.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !catalogQuery.isFetching) catalogQuery.fetchNextPage();
    }, { rootMargin: '350px 0px' });
    observer.observe(catalogLoader.current);
    return () => observer.disconnect();
  }, [catalogQuery.hasNextPage, catalogQuery.isError, catalogQuery.isFetching, catalogQuery.fetchNextPage, catalogProducts.length]);
  const campaigns = rowsOrEmpty(campaignsQuery);
  useCampaignClock(campaigns);
  const customers = rowsOrEmpty(customersQuery);
  const organizations = rowsOrEmpty(organizationsQuery);
  const reservations = rowsOrEmpty(reservationsQuery).filter((row) => row.status === 'active' && new Date(row.expiresAt) > new Date());
  const reservation = byId(reservations, reservationId);
  const exchangeFor = params.get('almashtirish') || undefined;
  const exchangeCustomer = exchangeFor && params.get('mijoz') || '';
  const deposit = reservation?.deposit?.amount ?? 0;
  const selected = clientId || idOf(reservation?.customer) || exchangeCustomer;
  const allCustomers = savedClient ? [savedClient, ...customers.filter((item) => item._id !== savedClient._id)] : customers;
  const customer = byId(allCustomers, selected);
  const allOrganizations = savedOrganization && !byId(organizations, savedOrganization._id) ? [savedOrganization, ...organizations] : organizations;
  const reservedLines = (reservation?.lines ?? []).flatMap((line) => {
    const product = byId(products, idOf(line.product));
    if (!product) return [];
    const roll = byId(product.rolls ?? [], idOf(line.roll));
    return [{ ...createCartLine(product, roll, line.quantity), reserved: true }];
  });
  const priceMode = receiptSettings.data?.salePriceMode ?? 'manual';
  const lines = (reservation ? reservedLines : cart).map((line) => {
    const product = byId(products, line.product) ?? line.backedProduct;
    const roll = line.roll ? byId(product.rolls ?? [], line.roll) ?? line.backedRoll : undefined;
    const campaign = campaignFor(product, campaigns);
    const limit = line.reserved ? Number(line.quantity) : productStock(roll ?? product);
    const areaQuantity = !line.reserved && product.unit === 'metr' && Number(line.saleWidth) > 0 && Number(line.quantity) > 0
      ? Math.round(Number(line.saleWidth) * Number(line.quantity) * 1000) / 1000 : line.areaQuantity;
    const area = product.unit === 'metr' ? Number(areaQuantity ?? Number(product.width) * Number(line.quantity))
      : Number(product.width) * Number(product.length) * Number(line.quantity);
    const category = (categoriesQuery.data ?? []).find((item) => item._id === product.category);
    const autoTotal = autoSaleTotal(product, category, { ...line, saleWidth: line.saleWidth || undefined }, campaign, area);
    const totalInput = product.unit === 'kg' ? Math.round(Number(line.quantity) * Number(product.price))
      : priceMode === 'auto' ? autoTotal
        : lineTotals[line.key] ?? (priceMode === 'auto_edit' ? autoTotal : product.promotionPiece && area > 0 ? Math.round(area * promotionPrice(product, category)) : '');
    const total = Number(totalInput);
    return { ...line, areaQuantity, item: product, rollInfo: roll, limit, totalInput, total, squareMeterPrice: product.unit === 'kg' && Number(line.quantity) > 0 ? total / Number(line.quantity) : area > 0 ? total / area : null, campaign };
  });
  const shown = catalogProducts.slice()
    .filter((product) => productStock(product) > 0)
    .filter((product) => productFilter === 'cotton' ? product.unit === 'kg' : productFilter !== 'campaign' ? product.unit !== 'kg' : product.promotionPiece)
    .filter((product) => product.unit !== 'kg' || cottonBaleCount(product) > 0)
    .sort((a, b) => {
      const term = search.trim().toLocaleLowerCase();
      const rank = (item) => !term ? 0 : item.barcode === term ? 0 : item.name.toLocaleLowerCase() === term ? 1 : item.name.toLocaleLowerCase().startsWith(term) ? 2 : String(item.barcode ?? '').startsWith(term) ? 3 : 4;
      return rank(a) - rank(b) || a.name.localeCompare(b.name, 'uz');
    });
  const subtotal = sum(lines, (line) => line.total);
  const manualDiscount = Number(discount) || 0;
  const discountLimit = user.role === 'admin' ? subtotal : Math.floor(subtotal * 0.05);
  const discountShares = allocateAmount(Math.trunc(Math.max(0, Math.min(subtotal, manualDiscount))), lines.map((line) => line.total));
  const availableBonus = lines.reduce((acc, line, index) => acc + (line.item.bonusEligible ? line.total - discountShares[index] : 0), 0);
  const bonusLimit = Math.max(0, Math.min(customerBalance(customer), availableBonus));
  const bonusUsed = Number(bonus) || 0;
  const total = Math.max(0, subtotal - manualDiscount - bonusUsed);
  const split = readPayments(payments);
  const paid = deposit + sum(split, (payment) => payment.amount);
  const remaining = Math.max(0, total - deposit);
  const debt = Math.max(0, total - paid);
  const paymentEntered = paid > 0;
  const showDebt = debt > 0 && (paymentEntered || creditChecked);
  const invalidLines = lines.some((line) => !saleCategoryPriceAvailable(line.item, (categoriesQuery.data ?? []).find(category => category._id === line.item.category)) || !Number(line.quantity) || Number(line.quantity) > line.limit || (line.item.unit === 'kg' && Math.abs(Number(line.quantity) / (line.rollInfo?.baleWeight || 25) - Math.round(Number(line.quantity) / (line.rollInfo?.baleWeight || 25))) > 0.000001) || (line.item.unit === 'metr' && !line.reserved && (!(Number(line.saleWidth) > 0) || Number(line.saleWidth) > Number(line.item.width) || !(line.areaQuantity > 0))) || line.item.active === false || (line.item.unit === 'dona' && !Number.isInteger(Number(line.quantity))) || (line.item.promotionPiece && !(Number(line.item.width) > 0 && (line.item.unit === 'metr' || Number(line.item.length) > 0))) || line.totalInput === '' || !Number.isSafeInteger(line.total) || line.total < 0 || line.total > 1_000_000_000_000);
  const invalidReservation = Boolean(reservationId && !reservation && !reservationsQuery.isFetching);
  const pendingPrice = productsQuery.isFetching || (catalogQuery.isFetching && !catalogQuery.isFetchingNextPage) || campaignsQuery.isFetching || categoriesQuery.isFetching;
  const blocked = !lines.length || invalidLines || invalidReservation || pendingPrice || receiptSettings.isLoading || campaignsQuery.isError || catalogQuery.isError || productsQuery.isError || paid > total || Boolean(exchangeFor && reservation) || manualDiscount > discountLimit || bonusUsed > bonusLimit || (total > 0 && !paymentEntered && !creditChecked) || (showDebt && debtParty === 'organization' && !organizationId);

  function choose(product) {
    if (!saleCategoryPriceAvailable(product, (categoriesQuery.data ?? []).find(category => category._id === product.category))) return;
    setCart((previous) => {
      const roll = ['metr', 'kg'].includes(product.unit) ? [...(product.rolls ?? [])]
        .sort((a, b) => product.unit === 'metr' ? productStock(a) - productStock(b) : productStock(b) - productStock(a))
        .find((item) => productStock(item) >= (product.unit === 'kg' ? item.baleWeight || 25 : 0.001) && !previous.some((line) => line.roll === item._id)) : undefined;
      if (['metr', 'kg'].includes(product.unit) && !roll) return previous;
      const key = lineKey(product._id, roll?._id);
      const limit = productStock(roll ?? product);
      if (limit <= 0) return previous;
      const existing = previous.find((line) => line.key === key);
      if (!existing) return [...previous, createCartLine(product, roll)];
      if (['metr', 'kg'].includes(product.unit)) return previous;
      return previous.map((line) => line.key === key ? { ...line, quantity: Math.min(limit, Number(line.quantity) + 1) } : line);
    });
  }

  useEffect(() => {
    if (!addToCartId) { autoAddedId.current = ''; return; }
    if (autoAddedId.current === addToCartId || reservationId || productsQuery.isFetching || categoriesQuery.isFetching) return;
    const product = rowsOrEmpty(productsQuery).find(item => item._id === addToCartId);
    if (!product || productStock(product) <= 0 || !saleCategoryPriceAvailable(product, (categoriesQuery.data ?? []).find(category => category._id === product.category))) return;
    autoAddedId.current = addToCartId;
    if (!cart.some(line => line.product === product._id)) choose(product);
    setSearch('');
    setMobileStep('cart');
    setParams(previous => { const next = new URLSearchParams(previous); next.delete('savat'); return next; }, { replace: true });
  }, [addToCartId, reservationId, productsQuery.data, productsQuery.isFetching, categoriesQuery.isFetching, categoriesQuery.data, cart, setParams]);

  // Rulonni almashtirish: savat kaliti rulonga bog‘liq, shuning uchun qo‘lda kiritilgan summa ham yangi kalitga ko‘chiriladi.
  function applyRoll(line, patch, nextRoll) {
    const nextKey = lineKey(line.product, nextRoll?._id ?? line.roll);
    setCart((previous) => previous.map((item) => item.key === line.key
      ? { ...item, ...patch, ...(nextRoll ? { roll: nextRoll._id, backedRoll: nextRoll, key: nextKey } : {}) } : item));
    if (nextRoll && nextKey !== line.key) setLineTotals((previous) => {
      if (!(line.key in previous)) return previous;
      const { [line.key]: moved, ...rest } = previous;
      return { ...rest, [nextKey]: moved };
    });
  }
  function usedRolls(line) {
    return new Set(cart.filter((item) => item.key !== line.key && item.product === line.product).map((item) => item.roll));
  }
  function changeMeterLength(line, value) {
    const product = line.item;
    const length = Number(value);
    const current = byId(product.rolls ?? [], line.roll);
    if (!(length > 0) || !current || length <= productStock(current)) return applyRoll(line, { quantity: value });
    // Kiritilgan uzunlik rulon qoldig‘idan ortiq bo‘lsa, sig‘adigan eng kichik rulonga o‘tamiz.
    const used = usedRolls(line);
    const fit = (product.rolls ?? []).filter((item) => !used.has(item._id) && productStock(item) >= length)
      .sort((a, b) => productStock(a) - productStock(b))[0];
    applyRoll(line, { quantity: value }, fit);
  }
  function changePieceQuantity(key, next, limit) {
    setCart((previous) => previous.map((line) => line.key === key ? { ...line, quantity: Math.max(1, Math.min(limit, next)) } : line));
  }
  function removeProduct(productId) {
    const removedKeys = cart.filter((line) => line.product === productId).map((line) => line.key);
    setCart((previous) => previous.filter((line) => line.product !== productId));
    setLineTotals((previous) => {
      const next = { ...previous };
      removedKeys.forEach((key) => delete next[key]);
      return next;
    });
  }
  function goMobileStep(step) {
    setMobileStep(step);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function chooseReservation(value) {
    setClientId('');
    setBonus('');
    setPayments({});
    setLineTotals({});
    setCreditChecked(false);
    setDiscount('');
    setDue('');
    setDebtParty('customer');
    setOrganizationId('');
    if (value) setParams({ bron: value });
    else setParams({});
  }

  function save(event) {
    event.preventDefault();
    if (blocked) return;
    request.run(submitSale, {
      items: lines.map((line) => ({ product: line.product, roll: line.roll, quantity: Number(line.quantity), saleWidth: line.item.unit === 'metr' && !line.reserved ? Number(line.saleWidth) : undefined, areaQuantity: line.areaQuantity == null ? undefined : Number(line.areaQuantity), total: line.total })),
      payments: split, customer: selected || undefined, discount: manualDiscount, bonusUsed,
      debtParty: debt > 0 ? debtParty : undefined, organization: debt > 0 && debtParty === 'organization' ? organizationId : undefined,
      dueDate: debt > 0 && due ? tashkentIso(`${due}T00:00`) : undefined, reservation: reservation?._id, exchangeFor, expectedTotal: total, expectedPaid: paid,
    }, { idempotent: true, message: 'Sotuv saqlandi.', onSuccess: (sale) => {
      setShowSavedMessage(true);
      setReceipt(sale);
      if (receiptSettings.data?.autoPrintReceipt !== false) setPrintSale(sale);
      setCart([]);
      setMobileStep('catalog');
      chooseReservation('');
    } });
  }
  return <div className={`commerce-stack sales-pos-workspace sales-pos-step-${mobileStep}`}>
    <PageHeader title="Yangi sotuv" description={productFilter === 'cotton' ? 'Paxta turini va sotiladigan to‘ylar sonini tanlang.' : 'Gilamlarni tanlang va mijozdan olgan to‘lovni kiriting.'} />
    <Notice>{invalidReservation && 'Bu bron mavjud emas yoki muddati tugagan. Davom etish uchun bronni olib tashlang.'}</Notice>
    {categoriesQuery.isError && <Notice>Kategoriya narxlari yuklanmadi. Qayta urinib ko‘ring.</Notice>}
    {exchangeFor && <Notice kind="info">Almashtirish uchun yangi gilamni tanlang. <Link to="/sotuv">Savdo tarixiga qaytish</Link>.</Notice>}
    <Notice kind="success">{showSavedMessage && request.success}</Notice>
    <div className="commerce-pos">
      <div ref={catalogRef} className="commerce-catalog"><Panel className="commerce-stack">
        <div className="commerce-toolbar">
          <SearchBox inputRef={searchRef} value={search} onChange={setSearch} onKeyDown={(event) => {
            if (event.key !== 'Enter' || search.trim() !== debouncedSearch || !shown.length) return;
            event.preventDefault();
            const product = shown.find((item) => item.barcode === search.trim()) ?? shown[0];
            if (reservation || productStock(product) <= 0) return;
            choose(product);
            setSearch('');
          }} placeholder={productFilter === 'cotton' ? 'Paxta turi nomi' : 'Nomi, rangi, o‘lchami yoki shtrix-kodi'} />
          <Button className="commerce-pos-jump sales-pos-cart-jump" variant="secondary" aria-label={`Savatga o‘tish, ${lines.length} tur`} onClick={() => { goMobileStep('cart'); cartRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }}><ShoppingCart size={17} /><span>Savat ({lines.length})</span></Button>
        </div>
        <div className="commerce-tabs" aria-label="Mahsulot turi">
          <button type="button" className="commerce-tab" aria-pressed={productFilter === 'all'} onClick={() => setProductFilter('all')}>Barcha</button>
          <button type="button" className="commerce-tab" aria-pressed={productFilter === 'campaign'} onClick={() => setProductFilter('campaign')}>Aksiya</button><button type="button" className="commerce-tab" aria-pressed={productFilter === 'cotton'} onClick={() => setProductFilter('cotton')}>Paxta</button>
        </div>
        {productFilter !== 'campaign' && campaignsQuery.isError && <DataBlock query={campaignsQuery} />}
        <DataBlock query={{ ...catalogQuery, ...(productFilter === 'campaign' && campaignsQuery.isError ? campaignsQuery : {}), isLoading: search.trim() !== debouncedSearch || catalogQuery.isLoading || catalogQuery.isFetching && !catalogQuery.isFetchingNextPage || categoriesQuery.isFetching || productFilter === 'campaign' && campaignsQuery.isLoading }} rows={shown} empty={productFilter === 'campaign' ? 'Aksiyadagi mahsulot topilmadi' : productFilter === 'cotton' ? 'Paxta topilmadi' : 'Gilam topilmadi'} detail={productFilter === 'campaign' && !search.trim() ? 'Hozir amaldagi aksiyaga kirgan mahsulot yo‘q.' : 'Qidiruv so‘zini o‘zgartirib ko‘ring.'}>
          <div className="commerce-product-grid">{shown.map((product) => <ProductCard key={product._id} product={product} category={(categoriesQuery.data ?? []).find(item => item._id === product.category)} campaign={campaignFor(product, campaigns)} showImage={productFilter === 'campaign'} selected={lines.some((line) => line.product === product._id)} selectedQuantity={sum(lines.filter((line) => line.product === product._id), (line) => product.unit === 'kg' ? Number(line.quantity) / (product.rolls?.find(roll => roll._id === line.roll)?.baleWeight || 25) : product.unit === 'metr' ? Number(line.areaQuantity ?? Number(line.quantity) * Number(product.width)) : Number(line.quantity))} disabled={Boolean(reservation) || productStock(product) <= 0} onChoose={() => choose(product)} onRemove={reservation ? undefined : () => removeProduct(product._id)} />)}</div>
          <div ref={catalogLoader} className="commerce-catalog-loader" role={catalogQuery.isFetchingNextPage ? 'status' : undefined} aria-live="polite">{catalogQuery.isFetchingNextPage ? <><LoaderCircle size={18} aria-hidden="true" /> Yana {productFilter === 'cotton' ? 'paxtalar' : 'gilamlar'} yuklanmoqda…</> : catalogQuery.hasNextPage ? 'Pastga aylantiring' : ''}</div>
        </DataBlock>
      </Panel></div>
      <div ref={cartRef} className="commerce-pos-cart">
        <Panel title="Savat" actions={<div className="commerce-actions"><Badge>{lines.length} tur</Badge><Button className="commerce-pos-jump" variant="secondary" onClick={() => catalogRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>{productFilter === 'cotton' ? 'Paxtalar' : 'Gilamlar'}</Button></div>}>
          <form className="commerce-form" onSubmit={save}>
            <button type="button" className="sales-pos-cart-back" onClick={() => goMobileStep(mobileStep === 'payment' ? 'cart' : 'catalog')}><ArrowLeft size={16} /> {mobileStep === 'payment' ? 'Savatga qaytish' : 'Mahsulotlarga qaytish'}</button>
            {!exchangeFor && (reservations.length > 0 || reservationId) && <div className="sales-pos-reservation"><Field label="Bron bo‘yicha sotish"><Select value={reservationId} onChange={(event) => chooseReservation(event.target.value)}>
              <option value="">Bronsiz savdo</option>{invalidReservation && <option value={reservationId}>Mavjud bo‘lmagan bron</option>}{reservations.map((row) => <option key={row._id} value={row._id}>{row.customer?.name ?? row.customerName ?? 'Mijoz'} · {dateShort(row.expiresAt)}</option>)}
            </Select></Field></div>}
            {lines.length ? <>{lines.some(line => line.item.unit === 'kg') && <CottonCartList lines={lines.filter(line => line.item.unit === 'kg')} onQuantityChange={(key, quantity) => setCart(previous => previous.map(item => item.key === key ? { ...item, quantity } : item))} onRemove={key => { setCart(previous => previous.filter(item => item.key !== key)); setLineTotals(previous => { const next = { ...previous }; delete next[key]; return next; }); }} />}{lines.some(line => line.item.unit !== 'kg') && <div className="sales-pos-cart-table-wrap"><table className="sales-pos-cart-table"><thead><tr><th>Mahsulot</th><th>Rulon</th><th>O‘lcham / miqdor</th><th>m²</th><th>Sotuv summasi</th><th>Birlik narxi</th><th><span className="commerce-sr">Amal</span></th></tr></thead><tbody>{lines.filter(line => line.item.unit !== 'kg').map((line) => <tr key={line.key} className={line.item.unit === 'metr' ? 'sales-pos-meter-line' : 'sales-pos-piece-line'}>
              <td className="sales-pos-cart-name"><strong>{line.item.name}</strong>{line.item.unit === 'metr' && !line.reserved && (line.item.rolls ?? []).length > 0 ? null : line.rollInfo?.label && <span className="commerce-mini-label">{line.rollInfo.label}</span>}</td>
              <td className="sales-pos-cart-roll">{line.item.unit === 'metr' && !line.reserved && (line.item.rolls ?? []).length > 0 ? <Select size="small" aria-label={`${line.item.name} rulonini tanlash`} value={line.roll ?? ''} onChange={(event) => { const next = byId(line.item.rolls ?? [], event.target.value); if (next) applyRoll(line, {}, next); }}>{(line.item.rolls ?? []).filter((item) => (productStock(item) > 0 && !usedRolls(line).has(item._id)) || item._id === line.roll).map((item) => <option key={item._id} value={item._id}>{item.label} · {qty(productStock(item))} m</option>)}</Select> : null}</td>
              <td>{line.reserved ? <span>{line.item.unit === 'metr' ? `${qty(line.item.width)} × ${qty(line.quantity)} m` : <>{pieceDimensions(line.item)} · {qty(line.quantity)} {prettyUnit(line.item.unit)}</>}</span> : line.item.unit === 'kg' ? <div className="sales-pos-meter"><span>1 to‘y = {qty(line.rollInfo?.baleWeight || 25)} kg · {Math.floor((line.limit + 0.000001) / (line.rollInfo?.baleWeight || 25))} ta mavjud</span><FormInput aria-label={`${line.item.name} to‘ylar soni`} type="number" min="1" max={Math.floor((line.limit + 0.000001) / (line.rollInfo?.baleWeight || 25))} step="1" inputMode="numeric" required value={Number(line.quantity) / (line.rollInfo?.baleWeight || 25)} onChange={event => setCart(previous => previous.map(item => item.key === line.key ? { ...item, quantity: event.target.value === '' ? '' : Number(event.target.value) * (line.rollInfo?.baleWeight || 25) } : item))} /></div> : line.item.unit === 'metr' ? <div className="sales-pos-meter"><label className="sales-pos-meter-field"><span className="sales-pos-mobile-field-label">Eni (m)</span><FormInput aria-label={`${line.item.name} eni (m)`} type="number" min="0.001" max={line.item.width} step="0.001" inputMode="decimal" placeholder="Eni" required value={line.saleWidth ?? ''} onChange={(event) => setCart((previous) => previous.map((item) => item.key === line.key ? { ...item, saleWidth: event.target.value } : item))} /></label><span>×</span><label className="sales-pos-meter-field"><span className="sales-pos-mobile-field-label">Bo‘yi (m)</span><FormInput aria-label={`${line.item.name} bo‘yi (m)`} type="number" min="0.001" max={line.limit} step="0.001" inputMode="decimal" placeholder="Bo‘yi" required value={line.quantity} onChange={(event) => changeMeterLength(line, event.target.value)} /></label></div> : <div className="sales-pos-piece-quantity"><span>{pieceDimensions(line.item)}</span><span className="sales-pos-mobile-field-label">Soni (dona)</span><div className="sales-pos-stepper"><button type="button" aria-label={`${line.item.name} miqdorini kamaytirish`} disabled={Number(line.quantity) <= 1} onClick={() => changePieceQuantity(line.key, Number(line.quantity) - 1, line.limit)}>−</button><output aria-label={`${line.item.name} miqdori`}>{line.quantity}</output><button type="button" aria-label={`${line.item.name} miqdorini oshirish`} disabled={Number(line.quantity) >= line.limit} onClick={() => changePieceQuantity(line.key, Number(line.quantity) + 1, line.limit)}>+</button></div></div>}</td>
              <td className="sales-pos-cart-area"><span>{line.item.unit === 'kg' ? `${qty(line.quantity)} kg` : line.item.unit === 'metr' ? line.areaQuantity > 0 ? `${qty(line.areaQuantity)} m²` : line.reserved ? areaLabel(line.item, line.quantity) : '—' : areaLabel(line.item, line.quantity) || '—'}</span></td>
              <td><div className="sales-pos-price-cell">{line.item.unit === 'kg' ? <strong>{number(line.total)} so‘m</strong> : priceMode === 'auto' ? <strong>{line.totalInput === '' ? '—' : `${number(line.total)} so‘m`}</strong> : <FormattedNumberInput aria-label={`${line.item.name} sotuv summasi`} min={0} max={1_000_000_000_000} step={1} inputMode="numeric" value={line.totalInput === '' ? null : line.totalInput} onChange={(value) => setLineTotals((previous) => ({ ...previous, [line.key]: value ?? '' }))} />}</div></td>
              <td className="sales-pos-cart-amount">{line.totalInput !== '' && line.squareMeterPrice != null ? <>{number(Math.round(line.squareMeterPrice / 10) * 10)}<small className="sales-pos-unit-suffix">so‘m / {line.item.unit === 'kg' ? 'kg' : 'm²'}</small></> : '—'}</td>
              <td>{!line.reserved && <button type="button" className="sales-pos-cart-delete" aria-label={`${line.item.name}ni olib tashlash`} title="Savatdan olib tashlash" onClick={() => { setCart((previous) => previous.filter((item) => item.key !== line.key)); setLineTotals((previous) => { const next = { ...previous }; delete next[line.key]; return next; }); }}><Trash2 size={16} /></button>}</td>
            </tr>)}</tbody></table></div>}</> : <div className="sales-pos-cart-empty"><span className="sales-pos-cart-empty-icon"><ShoppingCart size={30} strokeWidth={1.8} aria-hidden="true" /></span><strong>Savat bo‘sh</strong><span>Mahsulot tanlang va savatga qo‘shing.</span></div>}
            {lines.length > 0 && <>
            {invalidLines && <div className="sales-pos-cart-notice"><Notice kind="info">Miqdor va sotuv summasini kiriting, mavjud qoldiqdan oshirmang.</Notice></div>}
            <div className="sales-pos-cart-totals">
              {manualDiscount > 0 || bonusUsed > 0 ? <InlineTotal label="Mahsulotlar summasi" amount={subtotal} plain /> : null}
              {manualDiscount > 0 && <InlineTotal label="Qo‘shimcha chegirma" amount={-manualDiscount} plain />}
              {bonusUsed > 0 && <InlineTotal label="Ishlatilgan bonus" amount={-bonusUsed} plain />}
              <InlineTotal label="Jami" amount={total} emphasize plain />
            </div>
            <div className="sales-pos-payment-stage"><div className="commerce-cart-heading"><h3 className="commerce-section-heading">To‘lov usullari</h3></div>
            {deposit > 0 && <InlineTotal label="Oldindan olingan avans" amount={deposit} plain />}
            <PaymentFields values={payments} onChange={setPayments} max={remaining} />
            <label className="sales-pos-credit-check"><FormInput type="checkbox" checked={creditChecked} onChange={(event) => setCreditChecked(event.target.checked)} /><span>Qarzga sotish</span><small>To‘lov olinmasa belgilang.</small></label>
            {paid > total && <Notice>{deposit > total ? 'Avans savdo summasidan katta. Bron bo‘limida hisobni tekshiring.' : 'To‘lov savdo summasidan oshib ketdi.'}</Notice>}
            {showDebt && <>
              <div className="sales-pos-debt-balance"><InlineTotal label="Qarz qoldig‘i" amount={debt} plain /></div>
              <div className="sales-pos-debt-source"><span>Qarz kimdan olinadi?</span><div className="sales-pos-debt-buttons"><button type="button" aria-pressed={debtParty === 'customer'} onClick={() => setDebtParty('customer')}>Mijozdan</button><button type="button" aria-pressed={debtParty === 'organization'} onClick={() => setDebtParty('organization')}>Tashkilotdan</button></div></div>
              {debtParty === 'organization' && <>
                <div className="commerce-cart-heading"><h3 className="commerce-section-heading">Tashkilot</h3><Button type="button" variant="secondary" onClick={() => setNewOrganization(true)}><Plus size={16} /> Yangi</Button></div>
                {organizationsQuery.isError && <DataBlock query={organizationsQuery} />}
                <Field label="To‘lov olinadigan tashkilot"><Select value={organizationId} onChange={(event) => setOrganizationId(event.target.value)}><option value="">Tashkilotni tanlang</option>{allOrganizations.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</Select></Field>
                <Notice kind="info">Qarz tashkilot hisobida turadi. Xaridor ma’lumotini aksiya va bonuslar uchun yuqorida saqlashingiz mumkin.</Notice>
              </>}
            </>}
            {customersQuery.isError && <DataBlock query={customersQuery} />}
            <div className="sales-pos-customer-row"><Field label="Haridor (ixtiyoriy)" hint={customer ? `Bonus qoldig‘i ${qty(customerBalance(customer))}` : 'Aksiya va bonuslar uchun saqlanadi.'}>
              <Select value={selected} disabled={Boolean(reservation || exchangeCustomer)} onChange={(event) => { setClientId(event.target.value); setBonus(''); }}>
                <option value="">Mijoz kiritilmagan</option>{allCustomers.map((item) => <option key={item._id} value={item._id}>{item.name}{item.phone ? ` · ${item.phone}` : ''}</option>)}
              </Select>
            </Field><Button type="button" variant="secondary" disabled={Boolean(reservation || exchangeCustomer)} onClick={() => setNewClient(true)}><UserPlus size={16} /> Yangi</Button></div>
            {showDebt && <Field label="To‘lov muddati (ixtiyoriy)"><DatePicker size="small" locale={calendarLocale} format="DD.MM.YYYY" placeholder="Sanani tanlang" value={due ? dayjs(due).locale('uz-latn') : null} minDate={dayjs(localDay())} onChange={(value) => setDue(value?.format('YYYY-MM-DD') ?? '')} /></Field>}
            <div className={`sales-pos-discounts${mobileDiscountsOpen || manualDiscount > 0 || bonusUsed > 0 ? ' is-open' : ''}`}><button className="sales-pos-discounts-toggle" type="button" aria-expanded={mobileDiscountsOpen || manualDiscount > 0 || bonusUsed > 0} onClick={() => setMobileDiscountsOpen(value => !value)}>Chegirma va bonus <span>{mobileDiscountsOpen || manualDiscount > 0 || bonusUsed > 0 ? '−' : '+'}</span></button><div className="form-grid">
              <Field label="Qo‘shimcha chegirma" hint={user.role === 'admin' ? undefined : 'Sotuvchi uchun ko‘pi bilan 5%'}><FormInput type="number" inputMode="numeric" min="0" step="1" max={discountLimit} value={discount} onChange={(event) => setDiscount(event.target.value)} placeholder="0" /></Field>
              <Field label="Ishlatiladigan bonus" hint={bonusLimit > 0 ? `Ko‘pi bilan ${qty(bonusLimit)}` : 'Bonusli gilam va mijoz kerak'}><FormInput type="number" inputMode="numeric" min="0" step="1" max={bonusLimit} disabled={!bonusLimit && !bonus} value={bonus} onChange={(event) => setBonus(event.target.value)} placeholder="0" /></Field>
            </div></div>
            <div className="sales-pos-mobile-footer sales-pos-payment-footer"><div><span>Jami</span><strong>{money(total)}</strong></div><button type="submit" disabled={blocked || request.busy}>{request.busy ? 'Saqlanmoqda…' : 'Sotuvni saqlash'}</button></div>
            <FormActions request={{ ...request, success: null }} disabled={blocked} label="Sotuvni saqlash" /></div>
            </>}
          </form>
        </Panel>
        {lines.length > 0 && <div className="sales-pos-mobile-footer sales-pos-cart-footer"><div><span>Jami</span><strong>{money(total)}</strong></div><Button onClick={() => goMobileStep('payment')} disabled={invalidLines || pendingPrice || invalidReservation}>To‘lovga o‘tish</Button></div>}
      </div>
    </div>
    {newClient && <CustomerModal onClose={() => setNewClient(false)} onSaved={(item) => { setSavedClient(item); setClientId(item._id); setNewClient(false); }} />}
    {newOrganization && <OrganizationModal onClose={() => setNewOrganization(false)} onSaved={(item) => { setSavedOrganization(item); setOrganizationId(item._id); setNewOrganization(false); }} />}
    {receipt && <ReceiptModal sale={receipt} onClose={() => setReceipt(null)} onPrint={() => setPrintSale(receipt)} />}
    {printSale && (receiptSettings.data || receiptSettings.isError) && <SalePrint sale={printSale} settings={receiptSettings.data} onDone={() => setPrintSale(null)} />}
  </div>;
}

export function ReceiptModal({ sale, onClose, onPrint, debtHistory = false }) {
  const { user } = useAuth();
  const salePayments = useSalePaymentsQuery(sale._id, { skip: debtHistory });
  const debtPayments = useDebtPaymentsQuery(sale._id, { skip: !debtHistory });
  const payments = debtHistory ? debtPayments : salePayments;
  const returns = useSaleReturnsQuery(sale._id, { skip: debtHistory && user.role !== 'admin' && idOf(sale.seller) !== user._id });
  const entries = rowsOrEmpty(payments);
  const returned = rowsOrEmpty(returns);
  return <Modal title={`Savdo ${saleNumber(sale)}`} description={dateTimeNumeric(sale.createdAt)} onClose={onClose} width={900} className="sale-detail-modal">
    <div className="commerce-stack sale-detail-content">
      <div className="sale-detail-parties">
        <div><span>Sotuvchi</span><strong>{sellerLabel(sale)}</strong></div>
        {(sale.customer || sale.customerName) && <div><span>Xaridor</span><strong>{clientLabel(sale)}</strong>{clientPhone(sale) && <small>{clientPhone(sale)}</small>}</div>}
        {sale.debtParty === 'organization' && <div><span>Qarz tashkiloti</span><strong>{debtorLabel(sale)}</strong>{organizationPhone(sale) && <small>{organizationPhone(sale)}</small>}</div>}
        {!sale.customer && !sale.customerName && sale.debtParty !== 'organization' && <div><span>Xaridor</span><strong>Kiritilmagan</strong></div>}
      </div>
      <section className="sale-detail-section"><h3 className="commerce-section-heading">Mahsulotlar</h3><DataTable caption="Savdo mahsulotlari" columns={[
        { key: 'category', label: 'Kategoriya', render: (line) => line.product?.category?.name || '—' },
        { key: 'name', label: 'Gilam', render: (line) => <><strong>{saleProductLabel(line)}</strong>{line.rollLabel && <span className="commerce-mini-label">{line.rollLabel}</span>}</> },
        { key: 'barcode', label: 'Mahsulot kodi', render: (line) => line.barcode ?? line.product?.barcode ?? '—' },
        { key: 'color', label: 'Rangi', render: (line) => line.color || line.product?.color || '—' },
        { key: 'size', label: 'Eni × bo‘yi', render: soldDimensions },
        { key: 'area', label: 'Sotilgan m²', render: soldArea },
        { key: 'price', label: '1 m² narxi', align: 'end', render: soldSquareMeterPrice }, { key: 'total', label: 'Jami', align: 'end', render: (line) => number(line.total) },
        { key: 'returnedQuantity', label: 'Qaytgan', render: (line) => `${qty(line.returnedQuantity ?? 0)} ${prettyUnit(line.unit)}` },
      ]} rows={sale.lines ?? []} /></section>
      <div className="sale-detail-totals">
        <InlineTotal label="Savdo summasi" amount={sale.total} />
        {sale.discount > 0 && <InlineTotal label="Qo‘shimcha chegirma" amount={-sale.discount} />}
        {sale.bonusUsed > 0 && <InlineTotal label="Ishlatilgan bonus" amount={-sale.bonusUsed} />}
        {sale.returnedTotal > 0 && <InlineTotal label="Qaytarilgan mahsulotlar" amount={sale.returnedTotal} />}
        {sale.deposit > 0 && <InlineTotal label="Bron avansi" amount={sale.deposit} />}
        <InlineTotal label="To‘langan" amount={sale.paid} />
        {sale.debt > 0 && <div className="sale-detail-debt"><InlineTotal label="Qarz qoldig‘i" amount={sale.debt} emphasize /></div>}
        {sale.kpiTotal > 0 && <InlineTotal label="Xodim KPI" amount={sale.kpiTotal} />}
      </div>
      <section className="sale-detail-section"><h3 className="commerce-section-heading">To‘lovlar</h3>
      {payments.isLoading ? <DataBlock query={payments} /> : payments.isError ? <DataBlock query={payments} /> : entries.length ? <DataTable columns={[
        { key: 'createdAt', label: 'Vaqt', render: (item) => dateTime(item.createdAt) }, { key: 'type', label: 'Amal', render: (item) => ({ sale: 'Savdo', refund: 'Pul qaytarish', debt_payment: 'Qarz to‘lovi', reservation_deposit: 'Bron avansi' })[item.type] ?? item.type },
        { key: 'method', label: 'Usul', render: (item) => payMethods[item.method] ?? item.method }, { key: 'amount', label: 'Summa', render: (item) => money(item.amount) },
      ]} rows={entries} /> : <p className="sale-detail-empty">To‘lov hali olinmagan.</p>}</section>
      {returned.length > 0 && <section className="sale-detail-section"><h3 className="commerce-section-heading">Qaytarish tarixi</h3><DataTable columns={[
        { key: 'createdAt', label: 'Vaqt', render: (item) => dateTime(item.createdAt) }, { key: 'reason', label: 'Sabab' },
        { key: 'amount', label: 'Mahsulot summasi', render: (item) => money(item.amount) }, { key: 'refund', label: 'Qaytarilgan pul', render: (item) => money(item.refund) },
        { key: 'exchange', label: 'Almashtirish', render: (item) => <TableAction as={Link} action="exchange" label="Yangi gilam tanlash" to={exchangeLink(item, sale)} /> },
      ]} rows={returned} /></section>}
      {returns.isError && <DataBlock query={returns} />}
      <div className="commerce-form-actions">{onPrint && <Button variant="secondary" onClick={onPrint}><Printer size={16} /> Chekni chiqarish</Button>}<Button onClick={onClose}>Yopish</Button></div>
    </div>
  </Modal>;
}

function exchangeLink(result, sale) {
  const params = new URLSearchParams({ almashtirish: result._id });
  if (idOf(sale.customer)) params.set('mijoz', idOf(sale.customer));
  return `/sotuv/yangi?${params}`;
}

function ReturnModal({ sale, onClose }) {
  const [returnSale] = useReturnSaleMutation();
  const request = useRequest();
  const [quantities, setQuantities] = useState({});
  const [result, setResult] = useState(null);
  const lines = (sale.lines ?? []).filter((line) => line.quantity > (line.returnedQuantity ?? 0));
  const items = lines.flatMap((line) => Number(quantities[line._id]) > 0 ? [{ line: line._id, quantity: Number(quantities[line._id]) }] : []);
  function save(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    request.run(returnSale, { id: sale._id, body: { items, reason: values.get('reason').trim(), refundMethod: values.get('refundMethod') || undefined } }, { idempotent: true, onSuccess: setResult });
  }
  return <Modal title={result ? 'Qaytarish saqlandi' : 'Gilamni qaytarish'} description={`Savdo ${saleNumber(sale)} · ${clientLabel(sale)}`} onClose={onClose}>
    {result ? <div className="commerce-stack">
      <Notice kind="success">Mahsulot qoldig‘i va savdo hisobi yangilandi.</Notice>
      <InlineTotal label="Qaytgan mahsulot qiymati" amount={result.amount} />
      <InlineTotal label="Mijozga qaytarilgan pul" amount={result.refund} emphasize />
      {result.bonusRestored > 0 && <InlineTotal label="Mijozga tiklangan bonus" amount={result.bonusRestored} />}
      <div className="commerce-form-actions"><Button variant="secondary" onClick={onClose}>Yopish</Button><Link className="btn btn-primary" to={exchangeLink(result, sale)}>Almashtirishni davom ettirish</Link></div>
    </div> : <form className="commerce-form" onSubmit={save}>
      {lines.map((line) => <Field key={line._id} label={`${saleProductLabel(line)} (${prettyUnit(line.unit)})`} hint={`${qty(line.quantity - (line.returnedQuantity ?? 0))} ${prettyUnit(line.unit)} qaytarish mumkin`}>
        <FormInput type="number" min="0" max={line.quantity - (line.returnedQuantity ?? 0)} step={quantityStep(line.unit)} inputMode={line.unit === 'dona' ? 'numeric' : 'decimal'} placeholder="0" value={quantities[line._id] ?? ''}
          onInvalid={(event) => {
            const input = event.currentTarget;
            const available = qty(line.quantity - (line.returnedQuantity ?? 0));
            input.setCustomValidity(input.validity.rangeOverflow ? `Ko‘pi bilan ${available} ${prettyUnit(line.unit)} qaytarish mumkin.`
              : input.validity.rangeUnderflow ? 'Miqdor manfiy bo‘lmasligi kerak.'
                : input.validity.stepMismatch ? line.unit === 'dona' ? 'Miqdorni butun dona bilan kiriting.' : 'Miqdorni 0,001 aniqlikda kiriting.'
                  : 'To‘g‘ri miqdor kiriting.');
          }}
          onChange={(event) => { event.currentTarget.setCustomValidity(''); setQuantities({ ...quantities, [line._id]: event.target.value }); }} />
      </Field>)}
      <Field label="Sabab"><FormTextArea name="reason" minLength="2" maxLength="500" required rows="2"
        onInvalid={(event) => event.currentTarget.setCustomValidity(event.currentTarget.validity.valueMissing ? 'Qaytarish sababini kiriting.' : 'Sabab kamida 2 ta belgidan iborat bo‘lsin.')}
        onChange={(event) => event.currentTarget.setCustomValidity('')} /></Field>
      <Field label="Pul qaytarish usuli"><Select name="refundMethod" defaultValue="cash">{Object.entries(payMethods).map(([method, label]) => <option key={method} value={method}>{label}</option>)}</Select></Field>
      <FormActions request={request} onCancel={onClose} label="Qaytarishni saqlash" disabled={!items.length} />
    </form>}
  </Modal>;
}

export function SalesPage() {
  const { user, token } = useAuth();
  const receiptSettings = useReceiptSettingsQuery();
  const admin = user.role === 'admin';
  const [filters, setFilters] = useState(initialFilters);
  const [modelFilters, setModelFilters] = useState(() => { const month = localDay().slice(0, 7); return { from: `${month}-01`, to: dayjs(`${month}-01`).endOf('month').format('YYYY-MM-DD'), seller: '' }; });
  const [itemFilters, setItemFilters] = useState(initialItemFilters);
  const [itemSearch, setItemSearch] = useState('');
  const [itemPage, setItemPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [historyTab, setHistoryTab] = useState('sales');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [returning, setReturning] = useState(null);
  const [printSale, setPrintSale] = useState(null);
  const [exportError, setExportError] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const validPeriod = !filters.from || !filters.to || filters.from <= filters.to;
  const query = useSalesPageQuery({ from: filters.from || undefined, to: filters.to || undefined, seller: admin ? filters.seller || undefined : undefined, search: debouncedSearch || undefined, page }, { skip: !validPeriod });
  const validModelPeriod = !modelFilters.from || !modelFilters.to || modelFilters.from <= modelFilters.to;
  const productSummary = useSoldProductsQuery({ from: modelFilters.from, to: modelFilters.to, seller: admin ? modelFilters.seller || undefined : undefined }, { skip: !modelFilters.from || !modelFilters.to || !validModelPeriod });
  const validItemPeriod = !itemFilters.from || !itemFilters.to || itemFilters.from <= itemFilters.to;
  const debouncedItemSearch = useDebouncedValue(itemSearch);
  const soldItemsQuery = useSoldItemsPageQuery({
    from: itemFilters.from || undefined, to: itemFilters.to || undefined,
    category: itemFilters.category || undefined, unit: itemFilters.unit || undefined,
    seller: admin ? itemFilters.seller || undefined : undefined,
    search: debouncedItemSearch || undefined, page: itemPage,
  }, { skip: historyTab !== 'items' || !validItemPeriod });
  const categoriesQuery = usePriceCatalogQuery(undefined, { skip: historyTab !== 'items' });
  const employeesQuery = useEmployeesQuery(undefined, { skip: !admin });
  const today = localDay();
  const dailyQuery = useSalesQuery({ from: today, to: today, limit: 500 });
  const daily = rowsOrEmpty(dailyQuery);
  const rows = validPeriod ? query.currentData?.items ?? [] : [];
  const sellers = (employeesQuery.data || []).filter(employee => employee.role === 'seller' || employee.role === 'admin');
  const total = query.currentData?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 50));
  const dailyNet = sum(daily, sale => sale.total - (sale.returnedTotal ?? 0));
  const dailyPaid = sum(daily, sale => sale.paid);
  const dailyDebt = sum(daily, sale => sale.debt);
  const soldModels = productSummary.currentData?.items ?? [];
  const soldItems = soldItemsQuery.currentData?.items ?? [];
  const setItemFilter = (key, value) => { setItemFilters(previous => ({ ...previous, [key]: value })); setItemPage(1); };
  function exportSoldModels() {
    const params = new URLSearchParams({ from: modelFilters.from, to: modelFilters.to });
    if (admin && modelFilters.seller) params.set('seller', modelFilters.seller);
    downloadApi(`sales/products-summary/export?${params}`, token, `Gilam-sotilgan-gilamlar-${modelFilters.from}-${modelFilters.to}.xlsx`).catch(error => setExportError(error.message));
  }
  function exportFilteredSales() {
    const params = new URLSearchParams();
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    if (admin && filters.seller) params.set('seller', filters.seller);
    if (search.trim()) params.set('search', search.trim());
    downloadApi(`sales/export?${params}`, token, `Gilam-savdolar-${filters.from || 'boshi'}-${filters.to || 'hozir'}.xlsx`).catch(error => setExportError(error.message));
  }
  const sellerFilter = admin && <Field label="Xodim" className="product-filter sales-seller-filter"><Select size="small" value={filters.seller} onChange={event => { setFilters(previous => ({ ...previous, seller: event.target.value })); setPage(1); }}><option value="">Barcha xodimlar</option>{sellers.map(employee => <option key={employee._id} value={employee._id}>{employee.name}</option>)}</Select></Field>;
  const dateFilter = <Field label="Sana oralig‘i" className="product-filter sales-date-filter"><DatePicker.RangePicker size="small" locale={calendarLocale} format="DD.MM.YYYY" placeholder={['Dan', 'Gacha']} aria-label="Savdo sanalari oralig‘i" inputReadOnly allowClear classNames={{ popup: { root: 'expenses-calendar' } }}
      value={filters.from && filters.to ? [dayjs(filters.from).locale('uz-latn'), dayjs(filters.to).locale('uz-latn')] : null}
      onChange={value => { setFilters(previous => ({ ...previous, from: value?.[0]?.format('YYYY-MM-DD') || '', to: value?.[1]?.format('YYYY-MM-DD') || '' })); setPage(1); }} /></Field>;
  const filterControls = () => <>
    {sellerFilter}
    {dateFilter}
    <Button variant="secondary" disabled={!validPeriod} onClick={exportFilteredSales}><Download size={16} /> Yuklab olish</Button>
  </>;
  return <div className="commerce-stack sales-workspace">
    <div className="commerce-summary sales-summary" aria-busy={dailyQuery.isFetching}>
      <div className="commerce-summary-card sales-stat sales-stat--purple"><ShoppingBag size={20} /><span>Bugungi savdo</span><strong>{dailyQuery.isFetching || dailyQuery.isError ? '—' : money(dailyNet)}</strong></div>
      <div className="commerce-summary-card sales-stat sales-stat--blue"><ReceiptText size={20} /><span>Savdolar soni</span><strong>{dailyQuery.isFetching || dailyQuery.isError ? '—' : `${qty(daily.length)} ta`}</strong></div>
      <div className="commerce-summary-card sales-stat sales-stat--green"><Wallet size={20} /><span>Olingan to‘lov</span><strong>{dailyQuery.isFetching || dailyQuery.isError ? '—' : money(dailyPaid)}</strong></div>
      <div className="commerce-summary-card sales-stat sales-stat--amber"><HandCoins size={20} /><span>Qarz qoldig‘i</span><strong>{dailyQuery.isFetching || dailyQuery.isError ? '—' : money(dailyDebt)}</strong></div>
    </div>
    <div className="commerce-tabs" aria-label="Savdo tarixi bo‘limlari">
      <button type="button" className="commerce-tab" aria-pressed={historyTab === 'sales'} onClick={() => setHistoryTab('sales')}>Savdolar</button>
      <button type="button" className="commerce-tab" aria-pressed={historyTab === 'models'} onClick={() => setHistoryTab('models')}>Ko‘p sotilganlar</button>
      <button type="button" className="commerce-tab" aria-pressed={historyTab === 'items'} onClick={() => setHistoryTab('items')}>Sotilgan mahsulotlar</button>
    </div>
    {historyTab === 'sales' && <Panel className="commerce-stack sales-history-panel">
      <Notice>{exportError}</Notice>
      <div className="sales-history-filters">
        <SearchBox value={search} onChange={value => { setSearch(value); setPage(1); }} placeholder="Savdo raqami, mijoz yoki xodim" />
        <div className="sales-history-desktop-filters">{filterControls()}</div>
        <Button className="btn-sm sales-history-filter-trigger" variant="secondary" aria-label="Filtrlarni ochish" onClick={() => setFiltersOpen(true)}><ListFilter size={18} /></Button>
        <Link to="/sotuv/yangi" className="btn btn-primary btn-sm"><Plus size={16} /> Yangi sotuv</Link>
      </div>
      {!validPeriod && <Notice>Tugash sanasi boshlanish sanasidan oldin bo‘lishi mumkin emas.</Notice>}
      {validPeriod && <DataBlock query={{ ...query, isLoading: query.isFetching }} rows={rows} empty="Savdo topilmadi"><DataTable caption="Savdo tarixi" rows={rows} columns={[
        { key: 'number', label: 'Savdo', render: (sale) => <strong className="commerce-sales-id">{saleNumber(sale)}</strong> },
        { key: 'createdAt', label: 'Sana', render: sale => dateTimeNumeric(sale.createdAt) },
        { key: 'category', label: 'Kategoriya', render: sale => [...new Set((sale.lines ?? []).map(line => line.product?.category?.name).filter(Boolean))].join(', ') || '—' },
        { key: 'customer', label: 'Xaridor / qarzdor', render: (sale) => <div><strong>{sale.debtParty === 'organization' ? debtorLabel(sale) : clientLabel(sale)}</strong>{sale.debtParty === 'organization' && (sale.customer || sale.customerName) && <span className="commerce-mini-label">Xaridor: {clientLabel(sale)}</span>}</div> }, { key: 'seller', label: 'Sotuvchi', render: sellerLabel }, { key: 'total', label: 'Summa', render: (sale) => money(sale.total - (sale.returnedTotal ?? 0)) },
        { key: 'status', label: 'Holat', render: saleState },
        { key: 'actions', label: 'Amallar', render: (sale) => <div className="commerce-actions">
          <TableAction label="Tafsilotlar" onClick={() => setSelected(sale)} />
          <Button variant="secondary" className="btn-sm" onClick={() => downloadApi(`sales/${sale._id}/export`, token, `Gilam-savdo-${saleNumber(sale)}.xlsx`).catch(error => setExportError(error.message))} aria-label={`${saleNumber(sale)} — Excelga yuklash`}><Download size={15} /> Excel</Button>
          <TableAction action="print" label={`${saleNumber(sale)} chekini qayta chiqarish`} onClick={() => setPrintSale(sale)} />
          {sale.lines?.some((line) => line.quantity > (line.returnedQuantity ?? 0)) && (user.role === 'admin' || idOf(sale.seller) === user._id) && <TableAction action="return" label="Qaytarish" onClick={() => setReturning(sale)} />}
        </div> },
      ]} /></DataBlock>}
      <div className="sales-history-footer"><span>{qty(total)} ta savdo</span>
        {(search || filters.from || filters.to || filters.seller) && <Button variant="secondary" className="btn-sm" onClick={() => { setSearch(''); setFilters(initialFilters); setPage(1); }}><RotateCcw size={14} /> Filtrlarni tozalash</Button>}</div>
      {totalPages > 1 && <div className="sales-history-pages"><Button variant="secondary" className="btn-sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Oldingi</Button><span>{page} / {totalPages}</span><Button variant="secondary" className="btn-sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Keyingi</Button></div>}
    </Panel>}
    {historyTab === 'items' && <Panel className="commerce-stack sales-items-panel">
      <div className="sales-models-heading"><div><h2>Sotilgan mahsulotlar</h2><p>Har bir savdodagi mahsulot alohida qator sifatida ko‘rsatiladi.</p></div></div>
      <div className="sales-items-filters">
        <Field label="Mahsulot, o‘lcham yoki rang" className="sales-items-search"><SearchBox value={itemSearch} onChange={value => { setItemSearch(value); setItemPage(1); }} placeholder="Masalan: zili 3x4 seriy" /></Field>
        <Field label="Sana oralig‘i" className="sales-items-date"><DatePicker.RangePicker size="small" locale={calendarLocale} format="DD.MM.YYYY" inputReadOnly allowClear value={itemFilters.from && itemFilters.to ? [dayjs(itemFilters.from).locale('uz-latn'), dayjs(itemFilters.to).locale('uz-latn')] : null} onChange={value => { setItemFilters(previous => ({ ...previous, from: value?.[0]?.format('YYYY-MM-DD') || '', to: value?.[1]?.format('YYYY-MM-DD') || '' })); setItemPage(1); }} /></Field>
        <Field label="Kategoriya"><AntSelect size="small" showSearch optionFilterProp="label" value={itemFilters.category} onChange={value => setItemFilter('category', value)} options={[{ value: '', label: 'Barcha kategoriyalar' }, ...(categoriesQuery.data ?? []).map(category => ({ value: category._id, label: category.name }))]} /></Field>
        <Field label="Turi"><Select size="small" value={itemFilters.unit} onChange={event => setItemFilter('unit', event.target.value)}><option value="">Barchasi</option><option value="dona">Dona</option><option value="metr">Rulon</option></Select></Field>
        {admin && <Field label="Xodim"><Select size="small" value={itemFilters.seller} onChange={event => setItemFilter('seller', event.target.value)}><option value="">Barcha xodimlar</option>{sellers.map(employee => <option key={employee._id} value={employee._id}>{employee.name}</option>)}</Select></Field>}
        <Button variant="secondary" className="btn-sm" onClick={() => { setItemFilters(initialItemFilters()); setItemSearch(''); setItemPage(1); }}><RotateCcw size={14} /> Tozalash</Button>
      </div>
      {!validItemPeriod ? <Notice>Tugash sanasi boshlanish sanasidan oldin bo‘lishi mumkin emas.</Notice> : <DataBlock query={soldItemsQuery} rows={soldItems} empty="Sotilgan mahsulot topilmadi"><DataTable caption="Sotilgan mahsulotlar tarixi" rows={soldItems} rowKey={item => `${item.saleId}-${item.lineId}`} columns={[
        { key: 'createdAt', label: 'Sana', render: item => dateTimeNumeric(item.createdAt) },
        { key: 'category', label: 'Kategoriya', render: item => item.categoryName || '—' },
        { key: 'name', label: 'Mahsulot', render: item => <strong>{item.name}</strong> },
        { key: 'size', label: 'O‘lcham', render: item => item.unit === 'kg' ? 'To‘y' : item.unit === 'metr' ? `${qty(item.width)} m eni` : `${qty(item.width)} × ${qty(item.length)} m` },
        { key: 'quantity', label: 'Sotilgan miqdor', align: 'end', render: item => `${qty(Math.max(0, (item.quantity ?? 0) - (item.returnedQuantity ?? 0)))} ${prettyUnit(item.unit)}` },
        { key: 'area', label: 'Maydon', align: 'end', render: item => item.unit === 'kg' ? '—' : `${qty(item.areaQuantity ?? Number(item.width || 0) * (item.unit === 'metr' ? Number(item.quantity || 0) : Number(item.length || 0) * Number(item.quantity || 0)))} m²` },
        { key: 'total', label: 'Summa', align: 'end', render: item => money(item.total) },
        { key: 'seller', label: 'Xodim', render: item => item.sellerName || '—' },
      ]} /></DataBlock>}
      {soldItemsQuery.currentData?.total > soldItemsQuery.currentData?.pageSize && <div className="sales-history-pages"><Button variant="secondary" className="btn-sm" disabled={itemPage === 1} onClick={() => setItemPage(itemPage - 1)}>Oldingi</Button><span>{itemPage} / {Math.ceil(soldItemsQuery.currentData.total / soldItemsQuery.currentData.pageSize)}</span><Button variant="secondary" className="btn-sm" disabled={itemPage * soldItemsQuery.currentData.pageSize >= soldItemsQuery.currentData.total} onClick={() => setItemPage(itemPage + 1)}>Keyingi</Button></div>}
    </Panel>}
    {historyTab === 'models' && <Panel className="commerce-stack sales-models-panel">
      <Notice>{exportError}</Notice>
      <div className="sales-models-heading"><div><h2>Eng ko‘p sotilgan gilamlar</h2><p>Tanlangan sanalar bo‘yicha model va o‘lcham kesimida. Qaytarilgan miqdor ayrilgan.</p></div></div>
      <div className="sales-models-filters">{admin && <Field label="Xodim" className="product-filter sales-seller-filter"><Select size="small" value={modelFilters.seller} onChange={event => setModelFilters(previous => ({ ...previous, seller: event.target.value }))}><option value="">Barcha xodimlar</option>{sellers.map(employee => <option key={employee._id} value={employee._id}>{employee.name}</option>)}</Select></Field>}<Field label="Sana oralig‘i" className="product-filter sales-date-filter"><DatePicker.RangePicker size="small" locale={calendarLocale} format="DD.MM.YYYY" placeholder={['Dan', 'Gacha']} aria-label="Sotilgan gilamlar sana oralig‘i" inputReadOnly allowClear classNames={{ popup: { root: 'expenses-calendar' } }} value={modelFilters.from && modelFilters.to ? [dayjs(modelFilters.from).locale('uz-latn'), dayjs(modelFilters.to).locale('uz-latn')] : null} onChange={value => setModelFilters(previous => ({ ...previous, from: value?.[0]?.format('YYYY-MM-DD') || '', to: value?.[1]?.format('YYYY-MM-DD') || '' }))} /></Field><Button variant="secondary" disabled={!modelFilters.from || !modelFilters.to || !validModelPeriod || productSummary.isFetching} onClick={exportSoldModels}><Download size={16} /> Gilamlarni yuklab olish</Button></div>
      {!validModelPeriod ? <Notice>Tugash sanasi boshlanish sanasidan oldin bo‘lishi mumkin emas.</Notice> : !modelFilters.from || !modelFilters.to ? <Notice kind="info">Natijani ko‘rish uchun boshlanish va tugash sanasini tanlang.</Notice>
        : productSummary.isError ? <Notice>{errorText(productSummary.error)}</Notice>
          : productSummary.isFetching ? <Pending loading />
            : soldModels.length ? <DataTable caption="Sotilgan gilamlar reytingi" rows={soldModels} columns={[
              { key: 'rank', label: '№', render: (_item, index) => index + 1 },
              { key: 'category', label: 'Kategoriya', render: item => item.category || '—' },
              { key: 'name', label: 'Gilam nomi', render: item => <strong>{item.name}</strong> },
              { key: 'size', label: 'Model / o‘lcham', render: item => item.unit === 'metr' ? `${qty(item.width)} m eni` : `${qty(item.width)} × ${qty(item.length)} m` },
              { key: 'quantity', label: 'Sotilgan miqdor', align: 'end', render: item => `${qty(item.quantity)} ${prettyUnit(item.unit)}` },
              { key: 'area', label: 'Sotilgan maydon', align: 'end', render: item => `${qty(item.area)} m²` },
              { key: 'salesCount', label: 'Savdolar', align: 'end', render: item => item.salesCount },
            ]} /> : <p>Tanlangan davrda sotilgan gilam topilmadi.</p>}
    </Panel>}
    {filtersOpen && <Modal title="Savdo filtrlari" className="sales-history-filter-modal" onClose={() => setFiltersOpen(false)}><div className="sales-history-modal-filters">{filterControls()}<Button onClick={() => setFiltersOpen(false)}>Natijalarni ko‘rish</Button></div></Modal>}
    {selected && <ReceiptModal sale={byId(rows, selected._id) ?? selected} onClose={() => setSelected(null)} onPrint={() => setPrintSale(byId(rows, selected._id) ?? selected)} />}
    {returning && <ReturnModal sale={returning} onClose={() => setReturning(null)} />}
    {printSale && (receiptSettings.data || receiptSettings.isError) && <SalePrint sale={printSale} settings={receiptSettings.data} onDone={() => setPrintSale(null)} />}
  </div>;
}

function DebtModal({ sale, onClose, onSaved }) {
  const [payment] = useDebtPaymentMutation();
  const request = useRequest();
  const [amount, setAmount] = useState(sale.debt);
  const [method, setMethod] = useState('cash');
  function save(event) {
    event.preventDefault();
    if (!Number.isInteger(amount) || amount < 1 || amount > sale.debt) return;
    request.run(payment, { id: sale._id, body: { method, amount } }, { idempotent: true, onSuccess: onSaved });
  }
  return <Modal title="Qarz to‘lovini olish" description={`${debtorLabel(sale)} · Savdo ${saleNumber(sale)}`} onClose={onClose} className="debt-payment-modal">
    <form className="commerce-form debt-payment-form" onSubmit={save}>
      <div className="debt-payment-balance"><InlineTotal label="Qarz qoldig‘i" amount={sale.debt} plain /></div>
      <Field label="Olingan summa"><FormattedNumberInput min={1} max={sale.debt} step={1} inputMode="numeric" autoFocus value={amount} onChange={(value) => setAmount(value ?? 0)} /></Field>
      <div className="debt-payment-method"><span>To‘lov usuli</span><div role="group" aria-label="To‘lov usuli">{Object.entries(payMethods).map(([key, label]) => <button type="button" key={key} aria-pressed={method === key} onClick={() => setMethod(key)}>{label}</button>)}</div></div>
      <FormActions request={request} onCancel={onClose} label="To‘lovni saqlash" disabled={!Number.isInteger(amount) || amount < 1 || amount > sale.debt} />
    </form>
  </Modal>;
}

export function DebtsPage() {
  const receiptSettings = useReceiptSettingsQuery();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [payment, setPayment] = useState(null);
  const [selected, setSelected] = useState(null);
  const [printSale, setPrintSale] = useState(null);
  const [success, setSuccess] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const debts = useDebtsPageQuery({ page, party: filter, search: debouncedSearch || undefined });
  const rows = debts.currentData?.items ?? [];
  const summary = debts.currentData?.summary ?? {};
  const total = debts.currentData?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 50));
  const isOverdue = (row) => row.dueDate && localDay() > new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' }).format(new Date(row.dueDate));
  const tabs = [{ key: 'all', label: 'Barchasi', count: summary.count ?? 0 }, { key: 'customer', label: 'Mijozlar', count: summary.customerCount ?? 0 }, { key: 'organization', label: 'Tashkilotlar', count: summary.organizationCount ?? 0 }, { key: 'overdue', label: 'Muddati o‘tgan', count: summary.overdueCount ?? 0 }];
  return <div className="commerce-stack debts-page">
    <PageHeader title="Qarzdorlar" description="Ochiq qarzlar va olingan to‘lovlar" />
    <div className="commerce-summary debts-summary">
      <div className="commerce-summary-card debts-summary-card debts-summary-card--total"><HandCoins size={20} /><span>Jami qarz</span><strong>{money(summary.amount ?? 0)}</strong><small>{qty(summary.count)} ta ochiq savdo</small></div>
      <div className="commerce-summary-card debts-summary-card debts-summary-card--customer"><ReceiptText size={20} /><span>Mijozlardan</span><strong>{money(summary.customerAmount ?? 0)}</strong><small>{qty(summary.customerCount)} ta savdo</small></div>
      <div className="commerce-summary-card debts-summary-card debts-summary-card--organization"><HandCoins size={20} /><span>Tashkilotlardan</span><strong>{money(summary.organizationAmount ?? 0)}</strong><small>{qty(summary.organizationCount)} ta savdo</small></div>
      <div className="commerce-summary-card debts-summary-card debts-summary-card--overdue"><BadgePercent size={20} /><span>Muddati o‘tgan</span><strong>{money(summary.overdueAmount ?? 0)}</strong><small>{qty(summary.overdueCount)} ta savdo</small></div>
    </div>
    <Notice kind="success">{success}</Notice>
    <Panel className="commerce-stack debts-panel">
      <div className="debts-toolbar"><SearchBox value={search} onChange={value => { setSearch(value); setPage(1); }} placeholder="Mijoz, tashkilot, telefon yoki savdo raqami" /><div className="debts-tabs" aria-label="Qarz turi">{tabs.map((tab) => <button key={tab.key} type="button" aria-pressed={filter === tab.key} onClick={() => { setFilter(tab.key); setPage(1); }}>{tab.label}<span>{qty(tab.count)}</span></button>)}</div></div>
      <DataBlock query={debts} rows={rows} empty="Qarzdor savdo topilmadi"><DataTable caption="Ochiq qarzlar" rows={rows} columns={[
        { key: 'customer', label: 'Qarzdor', render: (row) => <div className="debts-person"><strong>{debtorLabel(row)}</strong><span className="commerce-mini-label">{row.debtParty === 'organization' ? row.customer ? `Xaridor: ${clientLabel(row)}` : organizationPhone(row) || 'Tashkilot qarzi' : clientPhone(row) || 'Mijoz qarzi'}</span></div> },
        { key: 'sale', label: 'Savdo', render: (row) => <span className="commerce-sales-id">{saleNumber(row)}</span> },
        { key: 'date', label: 'Sana', render: (row) => dateTimeNumeric(row.createdAt) },
        { key: 'dueDate', label: 'To‘lov muddati', render: (row) => <span className="debts-due">{row.dueDate ? dayjs(row.dueDate).format('DD.MM.YYYY') : 'Belgilanmagan'}{isOverdue(row) && <Badge tone="warning">Muddati o‘tgan</Badge>}</span> },
        { key: 'paid', label: 'To‘langan', align: 'end', render: (row) => money(row.paid) },
        { key: 'debt', label: 'Qoldiq', align: 'end', render: (row) => <strong className="debts-amount">{money(row.debt)}</strong> },
        { key: 'actions', label: 'Amallar', render: (row) => <div className="commerce-actions debts-actions"><TableAction action="history" label="Tarix" onClick={() => setSelected(row)} /><TableAction action="payment" label="To‘lov" onClick={() => { setSuccess(''); setPayment(row); }} /></div> },
      ]} /></DataBlock>
      <div className="debts-footer"><span>{qty(total)} ta qarz</span><strong>Ushbu sahifa qoldig‘i: {money(sum(rows, (row) => row.debt))}</strong></div>
      {totalPages > 1 && <div className="sales-history-pages"><Button variant="secondary" className="btn-sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Oldingi</Button><span>{page} / {totalPages}</span><Button variant="secondary" className="btn-sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Keyingi</Button></div>}
    </Panel>
    {payment && <DebtModal sale={payment} onClose={() => setPayment(null)} onSaved={() => { setPayment(null); setSuccess('Qarz to‘lovi saqlandi.'); }} />}
    {selected && <ReceiptModal sale={byId(rows, selected._id) ?? selected} onClose={() => setSelected(null)} onPrint={() => setPrintSale(byId(rows, selected._id) ?? selected)} debtHistory />}
    {printSale && (receiptSettings.data || receiptSettings.isError) && <SalePrint sale={printSale} settings={receiptSettings.data} onDone={() => setPrintSale(null)} />}
  </div>;
}

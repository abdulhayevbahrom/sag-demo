import { SearchSelect as AntSelect, rankSearchResults } from '../search-ranking.jsx';
import { FormattedNumberInput, FormInput, FormTextArea } from '../form-controls.jsx';
import { parseNumberInput } from '../number-format.js';
import { useEffect, useRef, useState } from 'react';
import { Button as AntButton, Col, ConfigProvider, DatePicker, Image, Input, notification, Popconfirm, Row, Segmented, Tag, Upload } from 'antd';
import uzDatePickerLocale from 'antd/es/date-picker/locale/uz_UZ';
import dayjs from 'dayjs';
import 'dayjs/locale/uz-latn';
import { ClipboardCheck, CloudUpload, Download, ListFilter, LoaderCircle, PackagePlus, Plus, Search, Trash2 } from 'lucide-react';
import { prepareProductImage } from '../product-image.js';
import { apiBase, downloadApi } from '../api.js';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth.js';
import { Badge, Button, dateTime, Field, money, PageHeader, Panel, Select, TableAction } from '../ui.jsx';
import {
  useAddCountMutation, useAddProductMutation, useAddReservationMutation, useApproveCountMutation, useCancelCountMutation,
  useCancelReservationMutation, useCountsQuery, useCustomersQuery, useEditProductMutation, useEditReservationMutation, useMovementsQuery,
  useProductsPageInfiniteQuery, useProductsQuery, useRefundReservationMutation, useReservationsQuery,
} from './commerceApi.js';
import {
  byId, DataBlock, DataTable, dateInputAt, FormActions, idOf, InlineTotal, localDay, Modal, newKey, Notice, payMethods, prettyUnit,
  ProductImage, productSize, productStock, promotionPrice, areaLabel, qty, quantityStep, rowsOrEmpty, SearchBox, tashkentIso, useRequest,
} from './commerceShared.jsx';
import { CustomerModal } from './commerceSales.jsx';
import { usePriceCatalogQuery } from './priceCatalogApi.js';
import { PriceItemForm } from './Prices.jsx';
import { PromotionPieceModal } from './commerceStore.jsx';
import { RollsPanel } from './RollsModal.jsx';

const unitChoice = { dona: 'Dona', metr: 'Rulon (metr)', kg: 'Paxta (kg)' };
const movementLabels = { receipt: 'Kirim', sale: 'Sotuv', return: 'Qaytgan', count: 'Sanoq', promotion_out: 'Aksiyaga o‘tkazildi', promotion_in: 'Aksiyaga qabul qilindi' };
const countStates = { pending: ['Tasdiq kutilmoqda', 'warning'], approved: ['Tasdiqlangan', 'success'], cancelled: ['Bekor qilingan', 'neutral'] };
const reservationStates = { active: ['Band', 'success'], converted: ['Sotilgan', 'neutral'], fulfilled: ['Sotilgan', 'neutral'], sold: ['Sotilgan', 'neutral'], expired: ['Muddati tugagan', 'warning'], cancelled: ['Bekor qilingan', 'neutral'] };
const tableNumberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });
const tableNumber = (value) => tableNumberFormat.format(Number(value) || 0).replaceAll(',', ' ');
const isOutOfStock = (product) => productStock(product) <= 0;
const isLowStock = (product) => productStock(product) > 0 && productStock(product) <= (product.lowStock ?? 0);
const tableProductLength = (product) => product.unit === 'metr' ? productStock(product) : product.length;
const tableProductQuantity = (product) => product.unit === 'metr'
  ? (product.rolls ?? []).filter(roll => productStock(roll) > 0).length
  : tableNumber(productStock(product));
const cottonBaleWeight = roll => Number(roll.baleWeight) > 0 ? Number(roll.baleWeight) : 25;
const cottonBaleCount = product => (product.rolls ?? []).reduce((count, roll) => count + Math.floor((productStock(roll) + 0.000001) / cottonBaleWeight(roll)), 0);
const cottonBaleWeights = product => {
  const rolls = (product.rolls ?? []).filter(roll => productStock(roll) > 0);
  const source = rolls.length ? rolls : (product.rolls ?? []).slice(-1);
  return [...new Set(source.map(cottonBaleWeight))].sort((a, b) => a - b);
};
function statusBadge(status, options) {
  const [label, tone] = options[status] ?? [status || '—', 'neutral'];
  return <Badge tone={tone}>{label}</Badge>;
}
function ProductCell({ product }) {
  if (product.unit === 'kg') return <div className="commerce-product-cell"><strong>{product.name}</strong>{product.active === false && <Badge>Arxiv</Badge>}</div>;
  const imageSource = product.image?.startsWith('product-images/') ? `${apiBase}/${product.image}` : product.image;
  return <div className="commerce-product-cell">
    <div className="commerce-product-thumb">{imageSource
      ? <Image src={imageSource} alt={`${product.name} rasmi`} className="commerce-product-image" />
      : <ProductImage product={product} />}</div>
    <div><strong>{product.name}</strong>{product.active === false && <Badge>Arxiv</Badge>}{product.barcode && <span className="commerce-mini-label">{product.barcode}</span>}</div>
  </div>;
}
const productLabel = (line) => line.product?.name ?? line.productName ?? line.name ?? 'Gilam';
const rollLabel = (line) => line.rollLabel ?? line.roll?.label;
const rowProduct = (line) => <>{productLabel(line)}{rollLabel(line) && <span className="commerce-mini-label">{rollLabel(line)}</span>}</>;

function CottonProductModal({ product, onClose, onSaved }) {
  const [edit] = useEditProductMutation();
  const request = useRequest();
  const [name, setName] = useState(product.name);
  const [cost, setCost] = useState(product.cost ?? 0);
  const [salePrice, setSalePrice] = useState(product.price ?? 0);
  const weights = cottonBaleWeights(product);
  function save(event) {
    event.preventDefault();
    if (name.trim().length < 2 || !Number.isInteger(cost) || cost < 0 || !Number.isInteger(salePrice) || salePrice <= 0) return;
    request.run(edit, { id: product._id, body: { name: name.trim(), cost, price: salePrice, employeePriceMode: 'fixed', employeePriceValue: salePrice } }, { onSuccess: onSaved });
  }
  return <Modal title="Paxta turini tahrirlash" draftId={product._id} onClose={onClose} busy={request.busy}>
    <ConfigProvider componentSize="small"><form className="commerce-form product-form cotton-product-form" onSubmit={save}>
      <div className="product-form-grid">
        <Field label="Paxta nomi"><FormInput value={name} onChange={event => setName(event.target.value)} minLength={2} maxLength={120} autoFocus required /></Field>
        <Field label="Miqdor (to‘y)"><FormInput value={`${cottonBaleCount(product)} ta`} readOnly /></Field>
        <Field label="1 to‘y vazni"><FormInput value={weights.length ? weights.map(weight => `${tableNumber(weight)} kg`).join(' · ') : '—'} readOnly /></Field>
        <Field label="1 kg tannarx"><FormattedNumberInput value={cost} onChange={setCost} min={0} max={1_000_000_000} step={1} precision={0} required /></Field>
        <Field label="1 kg sotuv narxi"><FormattedNumberInput value={salePrice} onChange={setSalePrice} min={1} max={1_000_000_000} step={1} precision={0} required /></Field>
        <Field label="1 to‘y sotuv narxi"><FormInput value={weights.map(weight => `${weights.length > 1 ? `${tableNumber(weight)} kg: ` : ''}${tableNumber(Math.round((salePrice || 0) * weight))}`).join(' · ')} readOnly /></Field>
      </div>
      <p className="cotton-product-edit-note">To‘ylar soni va vazni <Link to="/kirimlar" onClick={onClose}>kirim hujjatida</Link> o‘zgartiriladi.</p>
      <FormActions request={request} onCancel={onClose} disabled={name.trim().length < 2 || !Number.isInteger(cost) || cost < 0 || !Number.isInteger(salePrice) || salePrice <= 0} />
    </form></ConfigProvider>
  </Modal>;
}

function ProductModal({ product, initialUnit = 'dona', onClose, onSaved }) {
  const categoriesQuery = usePriceCatalogQuery();
  const [category, setCategory] = useState(product?.category ?? '');
  const [addingCategory, setAddingCategory] = useState(false);
  const [add] = useAddProductMutation();
  const [edit] = useEditProductMutation();
  const [unit, setUnit] = useState(product?.unit ?? initialUnit);
  const [width, setWidth] = useState(product?.width ?? null);
  const [length, setLength] = useState(product?.length ?? null);
  const [employeePriceMode, setEmployeePriceMode] = useState(product?.employeePriceMode ?? 'fixed');
  const [imageData, setImageData] = useState(undefined);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState('');
  const [imageName, setImageName] = useState('');
  const imageInFlight = useRef(false);
  const request = useRequest();
  const previewImage = imageData === null ? '' : imageData ?? product?.image;
  async function selectImage(file) {
    if (imageInFlight.current) return false;
    imageInFlight.current = true;
    setImageBusy(true);
    setImageError('');
    try { setImageData(await prepareProductImage(file)); setImageName(file.name); }
    catch (error) { setImageError(error.message); }
    finally { setImageBusy(false); imageInFlight.current = false; }
    return false;
  }
  function save(event) {
    event.preventDefault();
    if (imageBusy) return;
    if (!category && unit !== 'kg') { request.clear(); return; }
    const values = new FormData(event.currentTarget);
    const body = {
      name: values.get('name').trim(), barcode: values.get('barcode').trim(), color: values.get('color').trim(), unit, category: category || undefined,
      width: values.get('width') ? Number(parseNumberInput(values.get('width'))) : undefined,
      length: unit !== 'metr' && unit !== 'kg' && values.get('length') ? Number(parseNumberInput(values.get('length'))) : undefined,
      cost: Number(parseNumberInput(values.get('cost'))),
      employeePriceMode, employeePriceValue: Number(parseNumberInput(values.get('employeePriceValue'))),
      lowStock: Number(parseNumberInput(values.get('lowStock'))),
      imageData,
    };
    body.price = employeePriceMode === 'percent'
      ? Math.round(body.cost * (100 + body.employeePriceValue) / 100)
      : body.employeePriceValue;
    request.run(product ? edit : add, product ? { id: product._id, body } : body, { onSuccess: onSaved });
  }
  return <Modal title={product ? 'Mahsulotni tahrirlash' : 'Yangi mahsulot'} draftId={product?._id} onClose={onClose} wide busy={request.busy || imageBusy}>
    <ConfigProvider componentSize="small">
    <form className="commerce-form product-form" onSubmit={save}>
      {unit !== 'kg' && <div className="product-image-editor">
        <div className="product-image-preview"><ProductImage product={{ ...product, name: product?.name ?? 'Mahsulot', image: previewImage }} /></div>
        <div className="product-image-upload">
          <div className="product-image-upload-heading"><strong>Mahsulot rasmi</strong>
            {previewImage && <button type="button" className="product-image-remove" disabled={imageBusy || request.busy} onClick={() => { setImageData(null); setImageName(''); setImageError(''); }}><Trash2 size={14} aria-hidden="true" /> Olib tashlash</button>}
          </div>
          <Upload.Dragger className="product-image-uploader" accept="image/jpeg,image/png,image/webp" multiple={false} maxCount={1} showUploadList={false} disabled={imageBusy || request.busy} beforeUpload={selectImage} aria-label="Mahsulot rasmini yuklash">
            <div className="product-image-upload-content">
              <span className={`product-image-upload-icon${imageBusy ? ' is-loading' : ''}`}>{imageBusy ? <LoaderCircle size={24} aria-hidden="true" /> : <CloudUpload size={24} aria-hidden="true" />}</span>
              <span className="product-image-upload-copy"><strong role={imageBusy ? 'status' : undefined}>{imageBusy ? 'Rasm tayyorlanmoqda…' : previewImage ? 'Rasmni almashtirish' : 'Rasm yuklash'}</strong><span title={imageName || undefined}>{imageName || 'Bosing yoki rasmni shu yerga tashlang'}</span></span>
            </div>
          </Upload.Dragger>
          <small className="product-image-upload-hint">JPG, PNG yoki WebP · 3 MB gacha</small>
          <Notice>{imageError}</Notice>
        </div>
      </div>}
      <div className="product-form-grid">
        <Field label="Mahsulot nomi"><FormInput name="name" required autoFocus minLength="2" maxLength="120" defaultValue={product?.name} /></Field>
        {unit !== 'kg' && <div className="procurement-supplier-row"><Field label="Kategoriya"><AntSelect showSearch optionFilterProp="label" value={category || undefined} onChange={setCategory} options={(categoriesQuery.data ?? []).map(item => ({ value: item._id, label: item.name }))} placeholder="Kategoriyani tanlang" /></Field><Button className="btn-sm" variant="secondary" onClick={() => setAddingCategory(true)}><Plus size={14} /> Yangi</Button></div>}
        <Field label="Shtrix-kod" hint={product ? undefined : 'Bo‘sh qoldirsangiz, 4 xonali kod avtomatik beriladi.'}><FormInput name="barcode" inputMode="numeric" pattern="[0-9]{4}" maxLength="4" placeholder={product ? undefined : 'Avtomatik'} required={Boolean(product)} defaultValue={product?.barcode} /></Field>
        <Field label="Rang (ixtiyoriy)"><FormInput name="color" maxLength="80" defaultValue={product?.color} /></Field>
        <Field label="Turi" className="product-form-type" hint={product?.stock || product?.reserved ? 'Kirim tarixi bo‘lsa, turini o‘zgartirib bo‘lmaydi.' : undefined}>
          <Segmented block value={unit} disabled={Boolean(product?.stock || product?.reserved)} onChange={setUnit} options={[...Object.entries(unitChoice).map(([value, label]) => ({ value, label })), ...(unit === 'm2' ? [{ value: 'm2', label: 'Kvadrat metr' }] : [])]} />
        </Field>
        {unit !== 'kg' && <div className="product-form-size">
          <div className={`product-form-size-inputs${unit === 'metr' ? ' product-form-size-inputs--width-only' : ''}`}>
            <Field label="Eni (m)"><FormattedNumberInput name="width" inputMode="decimal" min={0.001} step={0.001} value={width} onChange={setWidth} /></Field>
            {unit !== 'metr' && <><span aria-hidden="true" className="product-form-times">×</span>
              <Field label="Bo‘yi (m)"><FormattedNumberInput name="length" inputMode="decimal" min={0.001} step={0.001} value={length} onChange={setLength} /></Field></>}
          </div>
        </div>}
        <Field label="Kam qoldiq chegarasi"><FormattedNumberInput name="lowStock" inputMode="decimal" min={0} step={quantityStep(unit)} defaultValue={product?.lowStock ?? 0} /></Field>
        <Field label={unit === 'kg' ? '1 kg boshlang‘ich tannarx (so‘m)' : 'Tan narxi (so‘m)'}><FormattedNumberInput name="cost" inputMode="numeric" min={0} step={1} required defaultValue={product?.cost ?? 0} /></Field>
        {(unit === 'kg' || !category) && <div className="product-form-price-row">
          <Field label="Xodim narxi usuli" className="product-form-type"><Segmented block value={employeePriceMode} onChange={setEmployeePriceMode} options={[{ value: 'fixed', label: 'Belgilangan summa' }, { value: 'percent', label: 'Foizli ustama' }]} /></Field>
          <Field label={employeePriceMode === 'percent' ? 'Tan narxiga ustama (%)' : unit === 'kg' ? '1 kg sotuv narxi (so‘m)' : 'Xodim narxi (so‘m)'}><FormattedNumberInput key={employeePriceMode} name="employeePriceValue" inputMode="decimal" min={0} max={employeePriceMode === 'percent' ? 1000 : undefined} step={1} required defaultValue={employeePriceMode === product?.employeePriceMode ? product?.employeePriceValue : employeePriceMode === 'percent' ? 0 : product?.employeePrice ?? product?.price ?? 0} /></Field>
        </div>}
      </div>
      {unit !== 'kg' && <Field label="Maydoni"><FormInput value={areaLabel({ unit, width, length })} placeholder="O‘lcham kiriting" readOnly /></Field>}
      <FormActions request={request} onCancel={onClose} disabled={imageBusy || (unit !== 'kg' && !category)} />
    </form>
    </ConfigProvider>
    {addingCategory && <PriceItemForm onClose={() => setAddingCategory(false)} onSaved={data => { setCategory(data._id); setAddingCategory(false); }} />}
  </Modal>;
}

export function ProductsPage() {
  const { user, token } = useAuth();
  const [notify, notificationHolder] = notification.useNotification();
  const admin = user.role === 'admin';
  const [changeArchive] = useEditProductMutation();
  const archiveRequest = useRequest();
  const [search, setSearch] = useState('');
  const [productTab, setProductTab] = useState('carpet');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filters, setFilters] = useState({ status: 'all', stock: 'all', type: 'all', bonus: 'all', category: 'all' });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const categoriesQuery = usePriceCatalogQuery();
  const [edit, setEdit] = useState(null);
  const [campaignProduct, setCampaignProduct] = useState(null);
  const [openRolls, setOpenRolls] = useState(() => new Set());
  const toggleRolls = (id) => setOpenRolls((previous) => { const next = new Set(previous); if (!next.delete(id)) next.add(id); return next; });
  const [success, setSuccess] = useState('');
  const [exportError, setExportError] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const loader = useRef(null);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const pageQuery = useProductsPageInfiniteQuery({ search: debouncedSearch, ...filters, type: productTab === 'cotton' ? 'kg' : filters.type === 'all' ? 'carpet' : filters.type });
  const searchPending = search.trim() !== debouncedSearch;
  const listLoading = searchPending || (!pageQuery.isError && !pageQuery.currentData && (pageQuery.isLoading || pageQuery.isFetching));
  const products = pageQuery.currentData?.pages.flatMap((page) => page.items) ?? [];
  const loadedPieceCount = products.reduce((total, product) => total + (product.unit === 'dona' ? productStock(product) : 0), 0);
  useEffect(() => {
    if (!pageQuery.hasNextPage || pageQuery.isError || !loader.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !pageQuery.isFetching) pageQuery.fetchNextPage();
    }, { rootMargin: '350px 0px' });
    observer.observe(loader.current);
    return () => observer.disconnect();
  }, [pageQuery.hasNextPage, pageQuery.isError, pageQuery.isFetching, pageQuery.fetchNextPage, products.length]);
  const setFilter = (key, value) => setFilters((previous) => ({ ...previous, [key]: value }));
  const filterControls = () => <>
    {productTab === 'carpet' && <div className="product-filter"><span>Kategoriya</span><AntSelect size="small" showSearch optionFilterProp="label" value={filters.category} onChange={(value) => setFilter('category', value)} options={[{ value: 'all', label: 'Barchasi' }, ...(categoriesQuery.data ?? []).map((category) => ({ value: category._id, label: category.name }))]} aria-label="Kategoriya bo‘yicha filtrlash" /></div>}
    <label className="product-filter"><span>Holat</span><Select size="small" value={filters.status} onChange={(event) => setFilter('status', event.target.value)}><option value="all">Barchasi</option><option value="active">Faol</option><option value="inactive">Arxiv</option></Select></label>
    <label className="product-filter"><span>Qoldiq</span><Select size="small" value={filters.stock} onChange={(event) => setFilter('stock', event.target.value)}><option value="all">Barchasi</option><option value="available">Mavjud</option><option value="empty">Tugagan</option><option value="low">Kam qolgan</option></Select></label>
    {productTab === 'carpet' && <label className="product-filter"><span>Turi</span><Select size="small" value={filters.type} onChange={(event) => setFilter('type', event.target.value)}><option value="all">Barchasi</option><option value="dona">Dona</option><option value="metr">Rulon</option></Select></label>}
    {productTab === 'carpet' && <label className="product-filter"><span>Bonus</span><Select size="small" value={filters.bonus} onChange={(event) => setFilter('bonus', event.target.value)}><option value="all">Barchasi</option><option value="yes">Bonusli</option><option value="no">Bonussiz</option></Select></label>}
  </>;
  function setArchived(product, archived) {
    archiveRequest.run(changeArchive, { id: product._id, body: { active: !archived } }, {
      onSuccess: () => setSuccess(archived ? `${product.name} arxivlandi.` : `${product.name} arxivdan chiqarildi.`),
    });
  }
  async function exportFilteredProducts() {
    setExportBusy(true);
    setExportError('');
    try {
      const params = new URLSearchParams({ search: search.trim(), ...filters });
      await downloadApi(`products/export?${params}`, token, 'Gilam-mahsulotlar.xlsx');
    } catch (error) { setExportError(error.message); }
    finally { setExportBusy(false); }
  }
  return <div className="commerce-stack products-page">
    {notificationHolder}
    <Notice kind="success">{success}</Notice>
    <Notice>{archiveRequest.error}</Notice>
    <Notice>{exportError}</Notice>
    <div className="commerce-tabs" aria-label="Mahsulot bo‘limlari"><button type="button" className="commerce-tab" aria-pressed={productTab === 'carpet'} onClick={() => setProductTab('carpet')}>Gilamlar</button><button type="button" className="commerce-tab" aria-pressed={productTab === 'cotton'} onClick={() => setProductTab('cotton')}>Paxtalar</button></div>
    <Panel className={`commerce-stack product-catalog-panel${admin ? ' product-catalog-panel--admin' : ''}${productTab === 'cotton' ? ' product-catalog-panel--cotton' : ''}`}>
      <div className="product-filter-bar">
        <SearchBox value={search} onChange={setSearch} placeholder={productTab === 'cotton' ? 'Paxta turi nomi' : 'Nomi, kategoriyasi, o‘lchami, rangi yoki shtrix-kodi'} />
        <div className="product-desktop-filters">{filterControls()}</div>
        <Button className="btn-sm product-filter-trigger" variant="secondary" aria-label="Filtrlarni ochish" onClick={() => setFiltersOpen(true)}><ListFilter size={18} /></Button>
        <Button className="btn-sm product-export-trigger" variant="secondary" onClick={exportFilteredProducts} disabled={exportBusy} aria-label="Filtr natijasini Excelga yuklash"><Download size={16} /><span>{exportBusy ? 'Yuklanmoqda…' : 'Excelga yuklash'}</span></Button>
      </div>
      <DataBlock query={{ isLoading: listLoading, isError: pageQuery.isError && !products.length, error: pageQuery.error, refetch: pageQuery.refetch }} rows={products} empty="Mahsulot topilmadi"><DataTable rows={products} footer={productTab === 'carpet' ? { available: <strong title={pageQuery.hasNextPage ? 'Hozir yuklangan mahsulotlar jami' : 'Filtrdagi mahsulotlar jami'}>{pageQuery.hasNextPage ? 'Yuklanganlar: ' : 'Jami: '}{tableNumber(loadedPieceCount)} dona</strong> } : undefined} rowClassName={(product) => isOutOfStock(product) ? 'product-row-out-of-stock' : isLowStock(product) ? 'product-row-low-stock' : undefined} columns={[
        ...(productTab === 'carpet' ? [{ key: 'category', label: 'Kategoriya', render: (product) => (categoriesQuery.data ?? []).find(item => item._id === product.category)?.name ?? '—' }] : []),
        { key: 'name', label: productTab === 'cotton' ? 'Paxta turi' : 'Gilam', render: (product) => <ProductCell product={product} /> },
        ...(productTab === 'carpet' ? [{ key: 'color', label: 'Rangi', render: product => product.color || '—' }] : []),
        ...(productTab === 'carpet' ? [{ key: 'width', label: 'Eni', render: product => <><span className="product-width-desktop">{product.width ? tableNumber(product.width) : '—'}</span><span className="product-size-mobile">{product.width && tableProductLength(product) ? `${tableNumber(product.width)} × ${tableNumber(tableProductLength(product))}` : product.width ? tableNumber(product.width) : '—'}</span></> },
        { key: 'dimensionSeparator', label: '', render: product => product.width && tableProductLength(product) ? '×' : '' },
        { key: 'length', label: 'Bo‘yi', render: product => tableProductLength(product) ? tableNumber(tableProductLength(product)) : '—' },
        ] : []),
        ...(productTab === 'cotton' ? [{ key: 'bales', label: 'Miqdor (to‘y)', render: product => <div className="cotton-bales"><strong>{cottonBaleCount(product)} ta</strong></div> },
          { key: 'baleWeight', label: '1 to‘y vazni', render: product => cottonBaleWeights(product).length ? cottonBaleWeights(product).map(weight => `${tableNumber(weight)} kg`).join(' · ') : '—' }] : []),
        ...(productTab === 'carpet' ? [{ key: 'available', label: 'Miqdor', render: (product) => <div className="product-stock-cell"><span>{tableProductQuantity(product)}</span><Tag className={`product-stock-unit-tag ${product.unit === 'metr' ? 'product-stock-unit-roll' : 'product-stock-unit-piece'}`}>{product.unit === 'metr' ? 'rulon' : prettyUnit(product.unit)}</Tag>{isOutOfStock(product) ? <Badge tone="warning">Tugagan</Badge> : isLowStock(product) && <Badge tone="warning">Kam qoldi</Badge>}</div> }] : []),
        ...(productTab === 'carpet' ? [{ key: 'area', label: 'Jami kv.m', render: (product) => areaLabel(product, productStock(product)) || '—' }] : []),
        ...(admin ? [{ key: 'cost', label: productTab === 'cotton' ? '1 kg tannarx (so‘m)' : 'Tan narxi (so‘m)', render: (product) => typeof product.cost === 'number' ? tableNumber(product.cost) : '—' }] : []),
        { key: 'salePrice', label: productTab === 'cotton' ? '1 kg sotuv narxi' : 'Sotuv narxi', render: (product) => { const category = (categoriesQuery.data ?? []).find(item => item._id === product.category); return product.unit === 'kg' ? tableNumber(product.price) : product.promotionPiece ? `${tableNumber(promotionPrice(product, category))} / m²` : category ? `${tableNumber(product.unit === 'metr' && category.meterPrice != null ? category.meterPrice : category.squareMeterPrice)} ${product.unit === 'metr' && category.meterPrice != null ? '/ m' : '/ m²'}` : tableNumber(product.employeePrice ?? product.price); } },
        ...(productTab === 'cotton' ? [{ key: 'balePrice', label: '1 to‘y sotuv narxi', render: (product) => { const weights = cottonBaleWeights(product); return <div className="cotton-bale-prices">{weights.map(weight => <span key={weight}>{weights.length > 1 && `${tableNumber(weight)} kg: `}{tableNumber(Math.round(Number(product.price || 0) * weight))}</span>)}</div>; } }] : []),
        { key: 'actions', label: 'Amallar', render: (product) => <div className="commerce-actions product-row-actions">
          {['metr', 'kg'].includes(product.unit) && <TableAction action="rolls" label={openRolls.has(product._id) ? `${product.unit === 'kg' ? 'To‘ylar' : 'Rulonlar'}ni yopish` : `${product.unit === 'kg' ? 'To‘ylar' : 'Rulonlar'} bo‘yicha qoldiq`} aria-expanded={openRolls.has(product._id)} className={openRolls.has(product._id) ? 'is-active' : ''} onClick={() => toggleRolls(product._id)} />}
          {admin && <TableAction action="edit" label="Tahrirlash" onClick={() => { setSuccess(''); setEdit(product); }} />}
          {admin && product.active !== false && !product.promotionPiece && ['dona', 'metr'].includes(product.unit) && productStock(product) > 0 && <TableAction action="campaign" label="Qoldiqni aksiyaga o‘tkazish" aria-label={`${product.name}: qoldiqni aksiyaga o‘tkazish`} onClick={() => { setSuccess(''); setCampaignProduct(product); }} />}
          {admin && <Popconfirm title={product.active === false ? 'Mahsulotni arxivdan chiqarasizmi?' : 'Mahsulotni arxivlaysizmi?'} description={product.active === false ? 'Mahsulot yana sotuvda ko‘rinadi.' : 'Arxivdagi mahsulot qayta sotilmaydi.'} okText={product.active === false ? 'Chiqarish' : 'Arxivlash'} cancelText="Bekor qilish" onConfirm={() => setArchived(product, product.active !== false)}>
            <TableAction action={product.active === false ? 'restore' : 'archive'} label={product.active === false ? 'Arxivdan chiqarish' : 'Arxivlash'} disabled={archiveRequest.busy} />
          </Popconfirm>}
        </div> },
      ]} expandedRow={(product) => openRolls.has(product._id) && ['metr', 'kg'].includes(product.unit) ? <RollsPanel product={product} /> : null} /></DataBlock>
      {!listLoading && pageQuery.hasNextPage && <div ref={loader} className="product-page-loader" role="status">
        {pageQuery.isFetchingNextPage ? <><LoaderCircle size={16} aria-hidden /> Yana 50 ta mahsulot yuklanmoqda…</> : pageQuery.isError ? <><span>Keyingi mahsulotlar yuklanmadi.</span><Button variant="secondary" onClick={() => pageQuery.fetchNextPage()}>Qayta urinish</Button></> : null}
      </div>}
    </Panel>
    {filtersOpen && <Modal title="Mahsulot filtrlari" className="product-filter-modal" onClose={() => setFiltersOpen(false)}><div className="product-modal-filters">{filterControls()}<Button onClick={() => setFiltersOpen(false)}>Natijalarni ko‘rish</Button></div></Modal>}
    {edit && (edit.unit === 'kg' ? <CottonProductModal product={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setSuccess('Paxta turi saqlandi.'); }} /> : <ProductModal product={edit._id ? edit : null} initialUnit="dona" onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setSuccess('Mahsulot ma’lumotlari saqlandi.'); }} />)}
    {campaignProduct && <PromotionPieceModal product={campaignProduct} onClose={() => setCampaignProduct(null)} onSaved={() => { setCampaignProduct(null); notify.success({ message: 'Mahsulot qoldig‘i alohida aksiya mahsulotiga o‘tkazildi.', style: { backgroundColor: '#f6ffed', border: '1px solid #b7eb8f' } }); }} />}
  </div>;
}

const blankRow = () => ({ key: newKey(), product: '', roll: '', quantity: '' });
function StockLines({ lines, setLines, products, count = false, compact = false, editing = false, addLabel = 'Qator qo‘shish' }) {
  const duplicate = lines.some((line, index) => line.product && lines.some((other, otherIndex) => index !== otherIndex && other.product === line.product && other.roll === line.roll));
  function update(key, delta) {
    setLines((previous) => previous.map((line) => line.key === key ? { ...line, ...delta } : line));
  }
  return <div className="commerce-stock-lines">
    {lines.map((line, index) => {
      const product = byId(products, line.product);
      const roll = byId(product?.rolls ?? [], line.roll);
      const limit = ['metr', 'kg'].includes(product?.unit) ? productStock(roll ?? {}) : productStock(product ?? {});
      const rolls = product?.rolls?.filter((item) => count || productStock(item) > 0 || editing && idOf(item) === line.roll) ?? [];
      const step = quantityStep(product?.unit);
      return <div key={line.key} className="commerce-stock-line">
        <Field label={`Gilam ${index + 1}`}><Select size={compact ? 'small' : undefined} showSearch={compact} optionFilterProp="label" value={line.product} required onChange={(event) => update(line.key, { product: event.target.value, roll: '', quantity: '' })}>
          <option value="">Gilam tanlang</option>{products.filter((item) => count || item.active !== false && (productStock(item) > 0 || editing && item._id === line.product)).map((item) => <option key={item._id} value={item._id}>{item.name}{productSize(item) ? ` · ${productSize(item)}` : ''}</option>)}
        </Select></Field>
        {['metr', 'kg'].includes(product?.unit) && <Field label={product?.unit === 'kg' ? 'To‘y' : 'Rulon'} hint={!rolls.length ? 'Rulon topilmadi.' : undefined}><Select size={compact ? 'small' : undefined} showSearch={compact} optionFilterProp="label" value={line.roll} required onChange={(event) => update(line.key, { roll: event.target.value, quantity: '' })}>
          <option value="">Rulonni tanlang</option>{rolls.map((item) => <option key={item._id} value={item._id}>{item.label} · {qty(count ? item.stock : productStock(item))} {prettyUnit(product?.unit)}</option>)}
        </Select></Field>}
        <Field label={`${count ? 'Sanalgan qoldiq' : 'Miqdor'} (${prettyUnit(product?.unit)})`} hint={product && product.unit !== 'metr' ? `${qty(count ? product.stock : limit)} ${prettyUnit(product.unit)} hisobda` : undefined}><FormInput size={compact ? 'small' : undefined} required type="number" inputMode="decimal" min={count ? 0 : step} max={count || compact || editing ? undefined : limit} step={step} value={line.quantity} disabled={!product || ['metr', 'kg'].includes(product.unit) && !roll} onChange={(event) => update(line.key, { quantity: event.target.value })} /></Field>
        <button className="commerce-icon-button" type="button" aria-label={`${index + 1}-qatorni olib tashlash`} disabled={lines.length === 1} onClick={() => setLines((previous) => previous.filter((item) => item.key !== line.key))}><Trash2 size={17} /></button>
      </div>;
    })}
    {duplicate && <Notice>Bir mahsulot yoki rulon faqat bir marta kiritiladi.</Notice>}
    <div><Button variant="secondary" className={compact ? 'btn-sm' : ''} onClick={() => setLines((previous) => [...previous, blankRow()])}><Plus size={17} /> {addLabel}</Button></div>
  </div>;
}
function readLines(lines) {
  if (lines.some((line) => !line.product || line.quantity === '')) return null;
  const keys = lines.map((line) => `${line.product}:${line.roll}`);
  if (new Set(keys).size !== keys.length) return null;
  return lines.map((line) => ({ product: line.product, roll: line.roll || undefined, quantity: Number(line.quantity) }));
}

function CountModal({ products, onClose, onSaved }) {
  const [lines, setLines] = useState([blankRow()]);
  const [add] = useAddCountMutation();
  const request = useRequest();
  const values = readLines(lines);
  const difference = values?.some((line) => {
    const product = byId(products, line.product);
    const current = line.roll ? byId(product?.rolls ?? [], line.roll) : product;
    return line.quantity !== current?.stock;
  });
  function save(event) {
    event.preventDefault();
    if (!values) return;
    const form = new FormData(event.currentTarget);
    request.run(add, { lines: values, note: form.get('note').trim() }, { onSuccess: onSaved });
  }
  return <Modal title="Mahsulot sanoq hujjati" description="Amalda sanalgan qoldiqni kiriting. Tasdiqlangandan keyin mahsulot qoldig‘i yangilanadi." onClose={onClose} wide>
    <form className="commerce-form" onSubmit={save}>
      <StockLines lines={lines} setLines={setLines} products={products} count />
      <Field label="Izoh yoki farq sababi" hint={difference ? 'Sanalgan va dasturdagi miqdor farq qilsa, sababini yozing.' : undefined}><FormTextArea name="note" rows="2" maxLength="500" required={difference} /></Field>
      <FormActions request={request} onCancel={onClose} label="Sanoqni yuborish" disabled={!values} />
    </form>
  </Modal>;
}

function CountReview({ count, admin, onClose, onSaved }) {
  const [approve] = useApproveCountMutation();
  const [cancel] = useCancelCountMutation();
  const request = useRequest();
  const [mode, setMode] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  return <Modal title="Sanoq tafsilotlari" description={`${count.actorName ?? 'Xodim'} · ${dateTime(count.createdAt)}`} onClose={onClose} wide>
    <div className="commerce-stack">
      <div>{statusBadge(count.status, countStates)}</div>
      {count.note && <p>{count.note}</p>}
      <DataTable rows={count.lines ?? []} columns={[
        { key: 'product', label: 'Gilam', render: rowProduct }, { key: 'stockAtCount', label: 'Dasturda', render: (line) => qty(line.stockAtCount) },
        { key: 'quantity', label: 'Sanalgan', render: (line) => qty(line.quantity) },
        { key: 'difference', label: 'Farq', render: (line) => qty(line.difference ?? line.quantity - line.stockAtCount) },
      ]} />
      <Notice>{request.error}</Notice>
      {mode && <Notice kind="info">{mode === 'approve' ? 'Sanalgan miqdor tasdiqlanadi va qoldiqqa qo‘llanadi.' : 'Bu sanoq hujjati bekor qilinadi.'}</Notice>}
      {mode === 'cancel' && <Field label="Bekor qilish sababi"><FormTextArea value={cancelReason} onChange={event => setCancelReason(event.target.value)} rows={2} maxLength={600} required placeholder="Nima uchun sanoq bekor qilinmoqda?" /></Field>}
      {admin && count.status === 'pending' && <div className="commerce-form-actions">
        {mode ? <><Button variant="secondary" onClick={() => setMode('')} disabled={request.busy}>Orqaga</Button><Button disabled={request.busy || mode === 'cancel' && !cancelReason.trim()} onClick={() => request.run(mode === 'approve' ? approve : cancel, { id: count._id, body: mode === 'cancel' ? { reason: cancelReason.trim() } : {} }, { onSuccess: () => onSaved(mode) })}>{request.busy ? 'Saqlanmoqda…' : 'Tasdiqlash'}</Button></> : <>
          <Button variant="secondary" onClick={() => setMode('cancel')}>Bekor qilish</Button><Button onClick={() => setMode('approve')}>Sanoqni tasdiqlash</Button>
        </>}
      </div>}
    </div>
  </Modal>;
}

function ProductActivity() {
  const { user } = useAuth();
  const admin = user.role === 'admin';
  const [tab, setTab] = useState('movements');
  const products = useProductsQuery();
  const movements = useMovementsQuery(undefined, { skip: tab !== 'movements' });
  const counts = useCountsQuery(undefined, { skip: tab !== 'counts' });
  const [mode, setMode] = useState('');
  const [count, setCount] = useState(null);
  const [success, setSuccess] = useState('');
  return <div className="commerce-stack">
    <div className="commerce-actions">
      <Button variant="secondary" onClick={() => { setMode('count'); setSuccess(''); }}><ClipboardCheck size={18} /> Yangi sanoq</Button>
      {admin && <><Link className="btn btn-primary" to="/kirimlar"><PackagePlus size={18} /> Kirim hujjatlari</Link><Link className="btn btn-secondary" to="/yetkazib-beruvchilar">Yetkazib beruvchilar hisobi</Link></>}
    </div>
    <Notice kind="success">{success}</Notice>
    <Panel className="commerce-stack">
      <div className="commerce-tabs" aria-label="Ombor harakati">{Object.entries({ movements: 'Mahsulot harakati', counts: 'Sanoq hujjatlari' }).map(([key, label]) => <button type="button" className="commerce-tab" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div>
      {tab === 'movements' && <DataBlock query={movements} rows={rowsOrEmpty(movements)} empty="Mahsulot harakati yo‘q"><DataTable rows={rowsOrEmpty(movements)} columns={[
        { key: 'product', label: 'Gilam', render: rowProduct }, { key: 'type', label: 'Amal', render: item => item.cancelledAt ? 'Bekor qilingan kirim' : movementLabels[item.type] ?? item.type },
        { key: 'quantity', label: 'Miqdor', render: item => `${item.quantity > 0 ? '+' : ''}${qty(item.quantity)}` },
        { key: 'stockAfter', label: 'Keyingi qoldiq', render: item => qty(item.stockAfter) },
        ...(admin ? [{ key: 'unitCost', label: 'Tannarxi', render: item => typeof item.unitCost === 'number' ? money(item.unitCost) : '—' }] : []),
        { key: 'actorName', label: 'Xodim' }, { key: 'createdAt', label: 'Vaqt', render: item => dateTime(item.createdAt) },
      ]} /></DataBlock>}
      {tab === 'counts' && <DataBlock query={counts} rows={rowsOrEmpty(counts)} empty="Sanoq hujjati yo‘q"><DataTable rows={rowsOrEmpty(counts)} columns={[
        { key: 'createdAt', label: 'Sana', render: item => dateTime(item.createdAt) }, { key: 'actorName', label: 'Xodim' },
        { key: 'lines', label: 'Mahsulotlar', render: item => qty(item.lines?.length) }, { key: 'status', label: 'Holat', render: item => statusBadge(item.status, countStates) },
        { key: 'actions', label: 'Amallar', render: item => <TableAction label="Tafsilotlar" onClick={() => setCount(item)} /> },
      ]} /></DataBlock>}
    </Panel>
    {mode === 'count' && <CountModal products={rowsOrEmpty(products)} onClose={() => setMode('')} onSaved={() => { setMode(''); setTab('counts'); setSuccess('Sanoq hujjati yuborildi.'); }} />}
    {count && <CountReview count={count} admin={admin} onClose={() => setCount(null)} onSaved={action => { setCount(null); setSuccess(action === 'approve' ? 'Sanoq tasdiqlandi.' : 'Sanoq bekor qilindi.'); }} />}
  </div>;
}

function ReservationModal({ products, customers, reservation, onClose, onSaved }) {
  const editing = Boolean(reservation);
  const [lines, setLines] = useState(() => reservation?.lines?.map((line) => ({ key: newKey(), product: idOf(line.product), roll: idOf(line.roll) || '', quantity: String(line.quantity) })) ?? [blankRow()]);
  const [customer, setCustomer] = useState(() => idOf(reservation?.customer) || '');
  const [savedClient, setSavedClient] = useState(null);
  const [newClient, setNewClient] = useState(false);
  const [deposit, setDeposit] = useState('');
  const [depositMethod, setDepositMethod] = useState('cash');
  const [expiresAt, setExpiresAt] = useState(() => reservation ? dayjs(reservation.expiresAt) : dayjs(dateInputAt(localDay(), '23:59')));
  const [add] = useAddReservationMutation();
  const [edit] = useEditReservationMutation();
  const request = useRequest();
  const payload = readLines(lines);
  const insufficientLine = lines.map(line => {
    const product = byId(products, line.product);
    if (!product || !line.quantity || ['metr', 'kg'].includes(product.unit) && !line.roll) return false;
    const roll = ['metr', 'kg'].includes(product.unit) ? byId(product.rolls ?? [], line.roll) : null;
    const previous = reservation?.lines?.find(item => idOf(item.product) === line.product && (idOf(item.roll) || '') === (line.roll || ''));
    const available = productStock(roll ?? product) + Number(previous?.quantity ?? 0);
    return Number(line.quantity) > available + 0.000001 ? { name: product.name, available, unit: product.unit } : false;
  }).find(Boolean);
  const clients = savedClient && !byId(customers, savedClient._id) ? [savedClient, ...customers] : customers;
  function save(event) {
    event.preventDefault();
    if (!payload || insufficientLine || !expiresAt || new Date(tashkentIso(expiresAt.format('YYYY-MM-DDTHH:mm'))) <= new Date()) return;
    const values = new FormData(event.currentTarget);
    const body = {
      lines: payload, customer, expiresAt: tashkentIso(expiresAt.format('YYYY-MM-DDTHH:mm')), note: values.get('note').trim(),
      ...(!editing && Number(deposit) > 0 ? { deposit: { method: depositMethod, amount: Number(deposit) } } : {}),
    };
    request.run(editing ? edit : add, editing ? { id: reservation._id, body } : body, { idempotent: !editing, onSuccess: onSaved });
  }
  return <>
    <Modal title={editing ? 'Bronni tahrirlash' : 'Gilamni bron qilish'} draftId={reservation?._id} description={editing ? `Bron qilgan xodim: ${reservation.sellerName || '—'}` : 'Bron qilingan miqdor muddat tugaguncha erkin qoldiqdan ajratiladi.'} onClose={onClose} width={700} className="reservation-modal">
      <form className="commerce-form reservation-form" onSubmit={save}>
        <Row gutter={[12, 12]} align="bottom">
          <Col xs={24} sm={16}><Field label="Mijoz"><Select size="small" showSearch optionFilterProp="label" value={customer} required onChange={(event) => setCustomer(event.target.value)}><option value="">Tanlang</option>{clients.map((item) => <option key={item._id} value={item._id}>{item.name}{item.phone ? ` · ${item.phone}` : ''}</option>)}</Select></Field></Col>
          <Col xs={24} sm={8}><AntButton block size="small" icon={<Plus size={16} />} onClick={() => setNewClient(true)}>Mijoz qo‘shish</AntButton></Col>
          <Col span={24}><Field label="Bron qachongacha" hint="Toshkent vaqti"><DatePicker size="small" locale={uzDatePickerLocale} showTime={{ format: 'HH:mm' }} format="DD.MM.YYYY HH:mm" value={expiresAt} onChange={setExpiresAt} style={{ width: '100%' }} /></Field></Col>
        </Row>
        <StockLines lines={lines} setLines={setLines} products={products} compact editing={editing} addLabel="Yana mahsulot tanlash" />
        {insufficientLine && <Notice>“{insufficientLine.name}” gilamidan faqat {qty(insufficientLine.available)} {prettyUnit(insufficientLine.unit)} mavjud. Bron miqdorini {qty(insufficientLine.available)} {prettyUnit(insufficientLine.unit)} yoki undan kam qilib kiriting.</Notice>}
        {editing ? reservation.deposit?.amount > 0 && <InlineTotal label={`Olingan avans · ${payMethods[reservation.deposit.method]}`} amount={reservation.deposit.amount} /> : <Row gutter={[12, 12]} align="top">
          <Col xs={24} sm={Number(deposit) > 0 ? 12 : 24}><Field label="Avans (so‘m)" hint="Ixtiyoriy"><FormattedNumberInput size="small" inputMode="numeric" min={0} step={1} placeholder="0" value={deposit} onChange={(value) => setDeposit(value ?? '')} /></Field></Col>
          {Number(deposit) > 0 && <Col xs={24} sm={12}><Field label="Avans usuli"><Segmented block className="reservation-payment-method" value={depositMethod} onChange={setDepositMethod} options={Object.entries(payMethods).map(([value, label]) => ({ value, label }))} /></Field></Col>}
        </Row>}
        <Field label="Izoh"><FormTextArea size="small" name="note" rows="2" maxLength="500" defaultValue={reservation?.note ?? ''} /></Field>
        <FormActions request={request} onCancel={onClose} label={editing ? 'O‘zgarishlarni saqlash' : 'Bronni saqlash'} disabled={!payload || insufficientLine || !customer || !expiresAt || new Date(tashkentIso(expiresAt.format('YYYY-MM-DDTHH:mm'))) <= new Date()} />
      </form>
    </Modal>
    {newClient && <CustomerModal onClose={() => setNewClient(false)} onSaved={(item) => { setSavedClient(item); setCustomer(item._id); setNewClient(false); }} />}
  </>;
}

function ReservationDetails({ reservation, onClose, onSaved, onEdit, initialCancel = false }) {
  const [cancel] = useCancelReservationMutation();
  const [refund] = useRefundReservationMutation();
  const [confirm, setConfirm] = useState(initialCancel);
  const [cancelReason, setCancelReason] = useState('');
  const [refundMethod, setRefundMethod] = useState(reservation.deposit?.method ?? 'cash');
  const request = useRequest();
  const open = reservation.status === 'active' && new Date(reservation.expiresAt) > new Date();
  const refundable = ['cancelled', 'expired'].includes(reservation.status) && reservation.deposit?.amount > 0 && !reservation.depositRefundedAt;
  const client = reservation.customer?.name ?? reservation.customerName ?? 'Mijoz';
  return <Modal title={`Bron · ${client}`} description={`Muddat ${dateTime(reservation.expiresAt)}`} onClose={onClose}>
    <div className="commerce-stack">
      <div>{statusBadge(reservation.status === 'active' && !open ? 'expired' : reservation.status, reservationStates)}</div>
      <div className="reservation-meta">
        <div><small>Mijoz telefoni</small><strong>{reservation.customer?.phone || '—'}</strong></div>
        <div><small>Bron qilgan xodim</small><strong>{reservation.sellerName || '—'}</strong></div>
        <div><small>Yaratilgan vaqt</small><strong>{dateTime(reservation.createdAt)}</strong></div>
      </div>
      <DataTable rows={reservation.lines ?? []} columns={[
        { key: 'product', label: 'Gilam', render: rowProduct }, { key: 'quantity', label: 'Miqdor', render: (line) => `${qty(line.quantity)}${line.product?.unit ? ` ${prettyUnit(line.product.unit)}` : ''}` },
      ]} />
      {reservation.note && <p>{reservation.note}</p>}
      {reservation.deposit?.amount > 0 && <InlineTotal label={`Olingan avans · ${payMethods[reservation.deposit.method]}`} amount={reservation.deposit.amount} />}
      {reservation.depositRefundedAt && <Notice kind="success">Avans qaytarildi {dateTime(reservation.depositRefundedAt)}.</Notice>}
      {reservation.status === 'active' && !open && reservation.deposit?.amount > 0 && !reservation.depositRefundedAt && <Notice kind="info">Bron muddati tugagan. Avansni qaytarish uchun ma’lumotlarni yangilang.</Notice>}
      <Notice>{request.error}</Notice>
      {refundable && <>
        <Field label="Avansni qaytarish usuli"><Select value={refundMethod} onChange={(event) => setRefundMethod(event.target.value)}>{Object.entries(payMethods).map(([method, label]) => <option value={method} key={method}>{label}</option>)}</Select></Field>
        <Button disabled={request.busy} onClick={() => request.run(refund, { id: reservation._id, body: { method: refundMethod } }, { idempotent: true, onSuccess: () => onSaved('refunded') })}>{request.busy ? 'Saqlanmoqda…' : 'Avansni qaytarish'}</Button>
      </>}
      {open && confirm && <Field label="Bekor qilish sababi"><FormTextArea value={cancelReason} onChange={event => setCancelReason(event.target.value)} rows={2} maxLength={600} required placeholder="Nima uchun bron bekor qilinmoqda?" /></Field>}
      {open && <div className="commerce-form-actions">{confirm ? <>
        <Button variant="secondary" onClick={() => setConfirm(false)}>Orqaga</Button><Button disabled={request.busy || !cancelReason.trim()} onClick={() => request.run(cancel, { id: reservation._id, body: { reason: cancelReason.trim() } }, { onSuccess: () => onSaved('cancelled') })}>Bronni bekor qilish</Button>
      </> : <>
        <Button variant="secondary" onClick={onEdit}>Tahrirlash</Button><Button variant="secondary" onClick={() => setConfirm(true)}>Bekor qilish</Button><Link className="btn btn-primary" to={`/sotuv/yangi?bron=${reservation._id}`}>Bron bo‘yicha sotish</Link>
      </>}</div>}
    </div>
  </Modal>;
}

export function ReservationsPage() {
  const { user } = useAuth();
  const query = useReservationsQuery();
  const products = useProductsQuery();
  const customers = useCustomersQuery();
  const [newReservation, setNewReservation] = useState(false);
  const [selected, setSelected] = useState(null);
  const [cancelSelected, setCancelSelected] = useState(false);
  const [editing, setEditing] = useState(null);
  const [status, setStatus] = useState('active');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [seller, setSeller] = useState('');
  const [deposit, setDeposit] = useState('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [success, setSuccess] = useState('');
  const rows = rowsOrEmpty(query);
  const isOpen = (row) => row.status === 'active' && new Date(row.expiresAt) > new Date();
  const canManage = (row) => user?.role === 'admin' || idOf(row.seller) === user?._id;
  const stateOf = (row) => row.status === 'active' && !isOpen(row) ? 'expired' : row.status;
  const counts = { all: rows.length, active: rows.filter(isOpen).length, sold: rows.filter((row) => row.status === 'sold').length, closed: rows.filter((row) => ['cancelled', 'expired'].includes(stateOf(row))).length };
  const sellers = [...new Set(rows.map((row) => row.sellerName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const needle = search.trim().toLocaleLowerCase();
  const shown = rankSearchResults(rows.filter((row) => {
    const state = stateOf(row);
    const matchesStatus = status === 'all' || status === 'active' && state === 'active' || status === 'sold' && state === 'sold' || status === 'closed' && ['cancelled', 'expired'].includes(state);
    const matchesSearch = !needle || [row.customer?.name, row.customer?.phone, row.customerName, row.sellerName, ...(row.lines ?? []).map(productLabel)].some((value) => value?.toLocaleLowerCase().includes(needle));
    const expiryDay = row.expiresAt ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' }).format(new Date(row.expiresAt)) : '';
    const matchesDate = (!dateFrom || expiryDay >= dateFrom) && (!dateTo || expiryDay <= dateTo);
    const matchesSeller = !seller || row.sellerName === seller;
    const hasDeposit = Number(row.deposit?.amount) > 0;
    const matchesDeposit = deposit === 'all' || (deposit === 'yes' ? hasDeposit : !hasDeposit);
    return matchesStatus && matchesSearch && matchesDate && matchesSeller && matchesDeposit;
  }), search, row => row.customer?.name || row.customerName || row.sellerName);
  const clearFilters = () => { setDateFrom(''); setDateTo(''); setSeller(''); setDeposit('all'); };
  const filterControls = () => <>
    <AntSelect size="small" className="reservation-select-filter reservation-status-filter" value={status} onChange={setStatus} aria-label="Bron holati" options={[["active", "Amaldagi"], ["all", "Barchasi"], ["sold", "Sotilgan"], ["closed", "Yopilgan"]].map(([value, label]) => ({ value, label: `${label} · ${counts[value]}` }))} />
    <DatePicker.RangePicker size="small" className="reservation-date-filter" locale={uzDatePickerLocale} format="DD.MM.YYYY" value={[dateFrom ? dayjs(dateFrom) : null, dateTo ? dayjs(dateTo) : null]} onChange={(dates) => { setDateFrom(dates?.[0]?.format('YYYY-MM-DD') ?? ''); setDateTo(dates?.[1]?.format('YYYY-MM-DD') ?? ''); }} placeholder={['Muddat boshi', 'Muddat oxiri']} />
    <AntSelect size="small" className="reservation-select-filter" value={seller || undefined} onChange={setSeller} placeholder="Barcha xodimlar" allowClear options={sellers.map((name) => ({ value: name, label: name }))} />
    <AntSelect size="small" className="reservation-select-filter reservation-deposit-filter" value={deposit} onChange={setDeposit} options={[{ value: 'all', label: 'Barcha avanslar' }, { value: 'yes', label: 'Avansli' }, { value: 'no', label: 'Avanssiz' }]} />
    {(dateFrom || dateTo || seller || deposit !== 'all') && <AntButton size="small" onClick={clearFilters}>Tozalash</AntButton>}
  </>;
  return <div className="commerce-stack">
    <PageHeader title="Bronlar" description="Mijoz uchun gilamni ma’lum muddatga band qiling." />
    <Notice kind="success">{success}</Notice>
    <Panel className="commerce-stack">
      <div className="reservation-filters">
        <div className="reservation-toolbar">
          <Input size="small" className="reservation-search" prefix={<Search size={16} />} aria-label="Bronlarni qidirish" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Mijoz, telefon, gilam yoki xodim" allowClear />
          <div className="reservation-desktop-filters">{filterControls()}</div>
          <Button className="btn-sm reservation-filter-trigger" variant="secondary" aria-label="Filtrlarni ochish" onClick={() => setFiltersOpen(true)}><ListFilter size={18} /></Button>
          <Button className="btn-sm" onClick={() => { setSuccess(''); setNewReservation(true); }}><Plus size={16} /> Yangi bron</Button>
        </div>
      </div>
      <DataBlock query={query} rows={shown} empty={rows.length ? 'Filtrga mos bron topilmadi' : 'Hozircha bron yo‘q'}><DataTable rows={shown} columns={[
        { key: 'customer', label: 'Mijoz', render: (item) => <div className="reservation-customer"><strong>{item.customer?.name ?? item.customerName ?? 'Mijoz'}</strong>{item.customer?.phone && <small>{item.customer.phone}</small>}</div> },
        { key: 'sellerName', label: 'Bron qilgan xodim', render: (item) => item.sellerName || '—' },
        { key: 'lines', label: 'Gilamlar', render: (item) => <span title={(item.lines ?? []).map(productLabel).join(', ')}>{(item.lines ?? []).map(productLabel).slice(0, 2).join(', ')}{item.lines?.length > 2 ? ` +${item.lines.length - 2}` : ''}</span> },
        { key: 'deposit', label: 'Avans', render: (item) => item.deposit ? money(item.deposit.amount) : '—' },
        { key: 'expiresAt', label: 'Bron muddati', render: (item) => dateTime(item.expiresAt) },
        { key: 'status', label: 'Holat', render: (item) => statusBadge(stateOf(item), reservationStates) },
        { key: 'actions', label: 'Amallar', render: (item) => <div className="commerce-actions"><TableAction label="Tafsilotlar" onClick={() => { setCancelSelected(false); setSelected(item); }} />{isOpen(item) && canManage(item) && <><TableAction action="edit" label="Tahrirlash" onClick={() => setEditing(item)} /><TableAction action="delete" label="Bekor qilish" onClick={() => { setCancelSelected(true); setSelected(item); }} /></>}{isOpen(item) && <TableAction as={Link} action="sale" label="Sotish" to={`/sotuv/yangi?bron=${item._id}`} />}</div> },
      ]} /></DataBlock>
    </Panel>
    {filtersOpen && <Modal title="Bron filtrlari" className="reservation-filter-modal" onClose={() => setFiltersOpen(false)}><div className="reservation-modal-filters">{filterControls()}<Button onClick={() => setFiltersOpen(false)}>Natijalarni ko‘rish</Button></div></Modal>}
    {newReservation && <ReservationModal products={rowsOrEmpty(products)} customers={rowsOrEmpty(customers)} onClose={() => setNewReservation(false)} onSaved={() => { setNewReservation(false); setSuccess('Bron saqlandi.'); }} />}
    {editing && <ReservationModal reservation={byId(rows, editing._id) ?? editing} products={rowsOrEmpty(products)} customers={rowsOrEmpty(customers)} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setSuccess('Bron yangilandi.'); }} />}
    {selected && <ReservationDetails reservation={byId(rows, selected._id) ?? selected} initialCancel={cancelSelected} onClose={() => setSelected(null)} onEdit={() => { setEditing(selected); setSelected(null); }} onSaved={(result) => { setSelected(null); setSuccess(result === 'refunded' ? 'Bron avansi qaytarildi.' : 'Bron bekor qilindi.'); }} />}
  </div>;
}

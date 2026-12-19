import 'dayjs/locale/uz-latn';
import { useEffect, useRef, useState } from 'react';
import { Segmented, Switch, Upload } from 'antd';
import dayjs from 'dayjs';
import { ArrowLeft, Building2, CloudUpload, Factory, Plus, Trash2 } from 'lucide-react';
import { prepareProductImage } from '../../product-image.js';
import { FormattedNumberInput, FormInput, FormTextArea } from '../../form-controls.jsx';
import { useAuth } from '../../auth.js';
import { readSessionDraft, writeSessionDraft } from '../useSessionDraft.js';
import { Button, dateLong, Field, number } from '../../ui.jsx';
import { useProductsQuery } from '../commerceApi.js';
import { usePriceCatalogQuery } from '../priceCatalogApi.js';
import { PriceItemForm } from '../Prices.jsx';
import { DataTable, FormActions, Modal, Notice, prettyUnit, areaLabel, qty, rowsOrEmpty, useRequest } from '../commerceShared.jsx';
import { useSupplierOptionsQuery, useCreateSupplierMutation, useUpdateSupplierMutation, useCreateReceiptDocumentMutation, useExchangeRateQuery } from '../procurementApi.js';
import { Calendar, SearchSelect, SuggestedWidthInput, dollars, emptyProduct, iso, kinds, newLine, receiptOriginalTotal, receiptProductOptionLabel, receiptShownTotal, receiptUnitLabel, receiptUnitPrice, today } from './shared.jsx';

export function SupplierModal({ supplier, onClose, onSaved }) {
  const [create] = useCreateSupplierMutation();
  const [update] = useUpdateSupplierMutation();
  const [opening, setOpening] = useState(0);
  const [openingType, setOpeningType] = useState('debt');
  const [openingDate, setOpeningDate] = useState(today);
  const [preferred, setPreferred] = useState(supplier?.preferred ?? false);
  const request = useRequest();
  function save(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const body = { name: values.get('name').trim(), phone: values.get('phone').trim(), note: values.get('note').trim(), preferred };
    if (!supplier) Object.assign(body, { openingBalance: (Number(opening) || 0) * (openingType === 'advance' ? -1 : 1), openingDate: iso(openingDate) });
    request.run(supplier ? update : create, supplier ? { id: supplier._id, body } : body, { idempotent: !supplier, onSuccess: onSaved });
  }
  return <Modal title={supplier ? 'Yetkazib beruvchini tahrirlash' : 'Yangi yetkazib beruvchi'} draftId={supplier?._id} onClose={onClose} busy={request.busy}>
    <form className="commerce-form procurement-form" onSubmit={save}>
      <Field label="Nomi"><FormInput name="name" required autoFocus maxLength={120} defaultValue={supplier?.name} /></Field>
      <Field label="Telefon"><FormInput name="phone" maxLength={30} defaultValue={supplier?.phone} /></Field>
      <label className="procurement-switch"><Switch checked={preferred} onChange={setPreferred} /><span>Asosiy yetkazib beruvchi</span></label>
      {!supplier && <div className="procurement-inset commerce-stack">
        <strong>Boshlang‘ich hisob</strong>
        <p className="commerce-mini-label">Hisobni boshlashdan oldingi qoldiq. Keyin alohida o‘tkaziladigan eski kirimlarni bu summaga qo‘shmang.</p>
        <Segmented className="supplier-opening-type" block value={openingType} onChange={setOpeningType} options={[{ value: 'debt', label: 'Bizning qarzimiz' }, { value: 'advance', label: 'Berilgan avans' }]} />
        <div className="form-grid"><Field label="Summa (so‘m)"><FormattedNumberInput value={opening} onChange={setOpening} min={0} max={1e12} precision={0} /></Field>
          <Field label="Hisob boshlanish sanasi"><Calendar value={openingDate} onChange={setOpeningDate} label="Hisob boshlanish sanasi" maxDate={today()} /></Field></div>
      </div>}
      <Field label="Izoh"><FormTextArea name="note" rows={2} maxLength={600} defaultValue={supplier?.note} /></Field>
      <FormActions request={request} onCancel={onClose} />
    </form>
  </Modal>;
}

function NewReceiptProduct({ value, onChange, onImageBusyChange, categories, colors, onNewCategory, cost, onCostChange, currency, kind, quantity, onQuantityChange, baleCount, onBaleCountChange, baleWeight, onBaleWeightChange }) {
  const [newColor, setNewColor] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState('');
  const imageInFlight = useRef(false);
  const set = (field, next) => onChange({ ...value, [field]: next });
  async function selectImage(file) {
    if (imageInFlight.current) return false;
    imageInFlight.current = true;
    setImageBusy(true);
    onImageBusyChange(true);
    setImageError('');
    try { set('imageData', await prepareProductImage(file)); }
    catch (error) { setImageError(error.message); }
    finally { imageInFlight.current = false; setImageBusy(false); onImageBusyChange(false); }
    return false;
  }
  return <div className="form-grid procurement-new-product">
    {value.unit !== 'kg' && <div className="product-image-editor">
      <div className="product-image-preview">{value.imageData ? <img className="commerce-product-image" src={value.imageData} alt="Yangi gilam rasmi" /> : <span>Rasm tanlanmagan</span>}</div>
      <div className="product-image-upload"><div className="product-image-upload-heading"><strong>Gilam rasmi</strong>{value.imageData && <button type="button" className="product-image-remove" onClick={() => set('imageData', undefined)} disabled={imageBusy}><Trash2 size={14} /> Olib tashlash</button>}</div>
        <Upload.Dragger className="product-image-uploader" accept="image/jpeg,image/png,image/webp" multiple={false} maxCount={1} showUploadList={false} disabled={imageBusy} beforeUpload={selectImage} aria-label="Gilam rasmini yuklash"><div className="product-image-upload-content"><CloudUpload size={24} /><span className="product-image-upload-copy"><strong>{imageBusy ? 'Rasm tayyorlanmoqda…' : value.imageData ? 'Rasmni almashtirish' : 'Rasm yuklash'}</strong><span>Bosing yoki rasmni shu yerga tashlang</span></span></div></Upload.Dragger>
        <small className="product-image-upload-hint">JPG, PNG yoki WebP · 3 MB gacha</small><Notice>{imageError}</Notice>
      </div>
    </div>}
    {value.unit !== 'kg' && <div className="field receipt-category-field"><span>Kategoriya</span><div className="receipt-category-controls"><SearchSelect value={value.category} onChange={next => set('category', next)} options={categories.map(item => ({ value: item._id, label: item.name }))} label="Kategoriya" /><Button variant="secondary" onClick={onNewCategory}><Plus size={16} /> Yangi</Button></div></div>}
    <Field label="Mahsulot nomi"><FormInput value={value.name} onChange={e => set('name', e.target.value)} required maxLength={120} /></Field>
    <Field label={<>Shtrix-kod <small>(Bo‘sh qoldirilsa, avtomatik yaratiladi.)</small></>}><FormInput value={value.barcode} onChange={e => set('barcode', e.target.value.replace(/\D/g, '').slice(0, 4))} pattern="[0-9]{4}" maxLength={4} inputMode="numeric" placeholder="Avtomatik" /></Field>
    {value.unit !== 'kg' && <Field label="Mahsulot turi"><Segmented block aria-label="Mahsulot turi" value={value.unit} onChange={next => onChange({ ...value, unit: next, length: next === 'metr' ? null : value.length })} options={[{ value: 'dona', label: 'Dona' }, { value: 'metr', label: 'Metr' }]} /></Field>}
    {value.unit !== 'kg' && <div className="field receipt-category-field"><span>Rang (ixtiyoriy)</span><div className="receipt-category-controls">
      {newColor ? <FormInput autoFocus aria-label="Yangi rang" value={value.color} onChange={e => set('color', e.target.value)} maxLength={80} placeholder="Yangi rangni kiriting" />
        : <SearchSelect value={value.color} onChange={next => set('color', next)} options={colors.map(color => ({ value: color, label: color }))} label="Rang" placeholder="Rangni tanlang" />}
      {!newColor && <Button variant="secondary" onClick={() => { set('color', ''); setNewColor(true); }}><Plus size={16} /> Yangi</Button>}
    </div></div>}
    {value.unit !== 'kg' && <Field label={<span className="receipt-pair-labels"><span>Eni (m)</span><span>{value.unit === 'dona' ? 'Bo‘yi (m)' : 'Uzunligi (m)'}</span></span>}><div className="receipt-dimensions">
      <SuggestedWidthInput value={value.width} onChange={next => set('width', next)} />
      {value.unit === 'dona' ? <FormattedNumberInput aria-label="Bo‘yi (m)" placeholder="Bo‘yi" value={value.length} onChange={next => set('length', next)} min={0.001} max={10000} step={.001} />
        : <FormattedNumberInput aria-label="Uzunligi (m)" placeholder="Uzunligi" value={quantity} onChange={onQuantityChange} min={.001} max={1e6} step={.001} precision={3} required />}
    </div></Field>}
    {value.unit === 'kg' ? <><Field label="To‘ylar soni"><FormattedNumberInput value={baleCount} onChange={onBaleCountChange} min={1} max={10000} step={1} precision={0} required /></Field><Field label="1 to‘y vazni (kg)"><FormattedNumberInput value={baleWeight} onChange={onBaleWeightChange} min={.001} max={1000} step={.001} precision={3} required /></Field><Field label="Jami vazn (kg)"><FormInput value={quantity ? number(quantity) : ''} readOnly /></Field><Field label="1 kg sotuv narxi (so‘m)"><FormattedNumberInput value={value.salePrice} onChange={next => set('salePrice', next)} min={0} max={1e9} step={1} precision={0} required /></Field></> : value.unit === 'dona' ? <Field label={<span className="receipt-pair-labels"><span>Miqdor (dona)</span><span>Maydon (m²)</span></span>}><div className="receipt-dimensions">
      <FormattedNumberInput aria-label="Miqdor (dona)" placeholder="Miqdor" value={quantity} onChange={onQuantityChange} min={1} max={1e6} step={1} precision={0} required />
      <FormInput aria-label="Maydon" value={quantity > 0 ? areaLabel(value, quantity) : ''} placeholder="Maydon" readOnly />
    </div></Field> : <Field label="Jami kelgan m²"><FormInput value={quantity > 0 ? areaLabel(value, quantity) : ''} placeholder="Avtomatik" readOnly /></Field>}
    <Field label="Ogohlantirish soni"><FormattedNumberInput value={value.lowStock} onChange={next => set('lowStock', next)} min={0} max={1e6} precision={value.unit === 'dona' ? 0 : 3} /></Field>
    <Field label={`${value.unit === 'kg' ? '1 kg xarid narxi' : kind === 'purchase' ? '1 m² narxi' : 'Tannarxi'} (${currency === 'USD' ? 'USD' : 'so‘m'})`}><FormattedNumberInput value={cost} onChange={onCostChange} min={0} max={1e9} precision={currency === 'USD' ? 2 : 0} placeholder="0" required /></Field>
    <Field label={kind === 'purchase' ? <span className="receipt-pair-labels"><span>{receiptUnitLabel(value)} ({currency === 'USD' ? 'USD' : 'so‘m'})</span><span>Kirim summasi ({currency === 'USD' ? 'USD' : 'so‘m'})</span></span> : `Kirim summasi (${currency === 'USD' ? 'USD' : 'so‘m'})`} hint={currency === 'UZS' && receiptShownTotal(value, quantity, cost, kind, currency) != null ? `Hisobga olinadi: ${number(Math.round(receiptShownTotal(value, quantity, cost, kind, currency)))} so‘m` : undefined}>
      <div className={kind === 'purchase' ? 'receipt-dimensions' : undefined}>
        {kind === 'purchase' && <FormInput aria-label={receiptUnitLabel(value)} value={cost == null ? '' : number(value.unit === 'kg' ? cost * baleWeight : receiptUnitPrice(value, cost, kind))} readOnly placeholder="1 birlik narxi" />}
        <FormInput aria-label="Kirim summasi" value={receiptShownTotal(value, quantity, cost, kind, currency) == null ? '' : number(receiptShownTotal(value, quantity, cost, kind, currency))} readOnly placeholder="Kirim summasi" />
      </div>
    </Field>
  </div>;
}

export function ReceiptPageSection({ children }) {
  return <section className="commerce-stack receipt-page">{children}</section>;
}

export function ReceiptForm({ onClose, onSaved, onBusyChange }) {
  const { user } = useAuth();
  const [draft] = useState(() => readSessionDraft('receipt', user._id));
  const productsQuery = useProductsQuery();
  const categoriesQuery = usePriceCatalogQuery();
  const rateQuery = useExchangeRateQuery();
  const suppliersQuery = useSupplierOptionsQuery();
  const [create] = useCreateReceiptDocumentMutation();
  const products = rowsOrEmpty(productsQuery);
  const colors = [...new Map(products.map(product => product.color?.trim()).filter(Boolean).map(color => [color.toLocaleLowerCase(), color])).values()].sort((a, b) => a.localeCompare(b));
  const categories = rowsOrEmpty(categoriesQuery);
  const [newCategoryLine, setNewCategoryLine] = useState(null);
  const suppliers = rowsOrEmpty(suppliersQuery);
  const [kind, setKind] = useState(() => draft.kind ?? 'purchase');
  const [goodsType, setGoodsType] = useState(() => draft.goodsType === 'cotton' || draft.lines?.[0]?.newProduct?.unit === 'kg' || draft.lines?.[0]?.category === 'cotton' ? 'cotton' : 'carpet');
  const currency = goodsType === 'cotton' ? 'UZS' : 'USD';
  const [supplier, setSupplier] = useState(() => draft.supplier ?? '');
  const [lines, setLines] = useState(() => draft.lines?.map(line => ({ ...line, ...(draft.goodsType === 'cotton' ? { baleWeight: line.baleWeight || 25, baleCount: line.baleCount || Math.max(1, Math.round((line.quantity || 25) / (line.baleWeight || 25))) } : {}), cost: draft.currency === (draft.goodsType === 'cotton' ? 'UZS' : 'USD') ? line.cost : null })) ?? [newLine(undefined, draft.goodsType)]);
  const linesByGoodsType = useRef({ [goodsType]: lines });
  const [receivedAt, setReceivedAt] = useState(() => draft.receivedAt ? dayjs(draft.receivedAt) : today());
  const [note, setNote] = useState(() => draft.note ?? '');
  const [newSupplier, setNewSupplier] = useState(false);
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const imageBusyLines = useRef(new Set());
  const request = useRequest();
  useEffect(() => {
    writeSessionDraft('receipt', user._id, { kind, goodsType, currency, supplier, lines: lines.map(line => ({ ...line, newProduct: { ...line.newProduct, imageData: undefined } })), receivedAt: receivedAt?.format('YYYY-MM-DD'), note });
  }, [user._id, kind, goodsType, currency, supplier, lines, receivedAt, note]);
  useEffect(() => {
    onBusyChange?.(Boolean(request.busy));
    return () => onBusyChange?.(false);
  }, [request.busy, onBusyChange]);
  useEffect(() => { if (!supplier && suppliers.length) setSupplier((suppliers.find(item => item.preferred) ?? suppliers[0])._id); }, [suppliers, supplier]);
  const findProduct = id => products.find(item => item._id === id);
  const lineProduct = line => line.mode === 'new' ? line.newProduct : findProduct(line.product);
  useEffect(() => {
    if (productsQuery.isSuccess && !products.length) setLines(old => old.map(line => !line.product && line.mode === 'existing' ? { ...line, mode: 'new' } : line));
  }, [productsQuery.isSuccess, products.length]);
  const selectedSupplier = suppliers.find(item => item._id === supplier);
  function updateLine(key, values) { setLines(old => old.map(line => line.key === key ? { ...line, ...values } : line)); setError(''); }
  function updateBales(key, field, value) { setLines(old => old.map(line => line.key === key ? { ...line, [field]: value, quantity: Math.round((field === 'baleCount' ? value : line.baleCount) * (field === 'baleWeight' ? value : line.baleWeight) * 1000) / 1000 || null } : line)); setError(''); }
  function changeGoodsType(next) {
    if (next === goodsType) return;
    linesByGoodsType.current[goodsType] = lines;
    setGoodsType(next);
    setLines(linesByGoodsType.current[next] ?? [newLine(undefined, next)]);
    setReview(null);
    setError('');
  }
  function submit(event) {
    event.preventDefault();
    if (imageBusyLines.current.size) { setError('Rasm tayyorlanishini kuting.'); return; }
    if (review) { request.run(create, review, { idempotent: true, onSuccess: data => {
      const freshLines = [newLine(undefined, goodsType)];
      linesByGoodsType.current = { [goodsType]: freshLines };
      setLines(freshLines);
      setNote('');
      setReview(null);
      setError('');
      writeSessionDraft('receipt', user._id, {});
      onSaved(data);
    } }); return; }
    if (kind === 'purchase' && !supplier) { setError('Yetkazib beruvchini tanlang yoki yangisini qo‘shing.'); return; }
    if (currency === 'USD' && !rateQuery.data?.rate) { setError('Dollar kursi yuklanmadi. Qayta urinib ko‘ring.'); return; }
    if (!receivedAt) { setError('Kirim sanasini tekshiring.'); return; }
    const keys = new Set();
    for (const line of lines) {
      const product = lineProduct(line);
      if (!product || (goodsType === 'cotton') !== (product.unit === 'kg')) { setError('Mahsulot turi tanlangan bo‘limga mos emas.'); return; }
      if (line.mode === 'new' && !product.name.trim()) { setError('Yangi mahsulot nomini kiriting.'); return; }
      if (line.mode === 'new' && product.unit === 'kg' && (!Number.isInteger(product.salePrice) || product.salePrice <= 0)) { setError('1 kg sotuv narxini kiriting.'); return; }
      if (product.unit === 'kg' && (!Number.isInteger(line.baleCount) || line.baleCount < 1 || !(line.baleWeight > 0) || !(line.quantity > 0))) { setError('To‘ylar soni va 1 to‘y vaznini tekshiring.'); return; }
      if (line.mode === 'new' && product.unit !== 'kg' && !categories.some(item => item._id === product.category)) { setError('Yangi mahsulot kategoriyasini tanlang.'); return; }
      if (!product || product.active === false || !(line.quantity > 0) || line.cost == null || line.cost < 0 || Math.abs(Math.round(line.cost * (currency === 'USD' ? 100 : 1)) - line.cost * (currency === 'USD' ? 100 : 1)) > 0.000001) { setError('Har bir qatorda mahsulot, musbat miqdor va tannarx kiriting.'); return; }
      if (product.unit === 'dona' && !Number.isInteger(line.quantity)) { setError(`${product.name} uchun butun dona kiriting.`); return; }
      if (kind === 'purchase' && product.unit !== 'kg' && !areaLabel(product, line.quantity)) { setError(`${product.name} uchun maydonni hisoblashga o‘lcham kiriting.`); return; }
      const key = line.mode === 'new' || product.unit === 'kg' ? `line:${line.key}` : line.product;
      if (keys.has(key)) { setError('Bir xil mahsulot yoki rulon ikki marta kiritilgan.'); return; } keys.add(key);
    }
    const total = lines.reduce((sum, line) => sum + (receiptShownTotal(lineProduct(line), line.quantity, line.cost, kind, currency) ?? 0), 0);
    if (!Number.isFinite(total) || total > 1e12) { setError('Jami summa chegaradan oshgan.'); return; }
    setReview({ kind, currency, supplier: kind === 'purchase' ? supplier : undefined, expectedSupplierRevision: kind === 'purchase' ? selectedSupplier?.revision : undefined, receivedAt: iso(receivedAt), note: note.trim(),
      lines: lines.map(({ mode, newProduct, product, quantity, baleWeight, cost, rollLabel }) => ({
        ...(mode === 'new' ? { newProduct: { name: newProduct.name.trim(), barcode: newProduct.barcode,
          color: newProduct.color, unit: newProduct.unit, category: newProduct.unit === 'kg' ? undefined : newProduct.category, width: newProduct.width ?? undefined,
          length: newProduct.length ?? undefined, lowStock: newProduct.lowStock ?? 0, price: newProduct.unit === 'kg' ? newProduct.salePrice : 0, imageData: newProduct.unit === 'kg' ? undefined : newProduct.imageData } } : { product }),
        quantity, baleWeight: ((mode === 'new' && newProduct.unit === 'kg') || (mode === 'existing' && findProduct(product)?.unit === 'kg')) ? baleWeight : undefined, cost, rollLabel: ((mode === 'new' && newProduct.unit === 'kg') || (mode === 'existing' && findProduct(product)?.unit === 'kg')) ? (rollLabel?.trim() || undefined) : undefined })) });
  }
  return <ReceiptPageSection>
    <form className="commerce-form procurement-form" onSubmit={submit}>
      <div hidden={Boolean(review)} className="commerce-stack">
        <div className="receipt-meta">
        <Field label="Mahsulot guruhi" className="receipt-choice-field"><Segmented className="receipt-goods-type" block aria-label="Mahsulot guruhi" value={goodsType} onChange={changeGoodsType} options={[{ value: 'carpet', label: 'Gilam' }, { value: 'cotton', label: 'Paxta' }]} /></Field>
        <Field label="Kirim manbasi" className="receipt-choice-field"><Segmented className="receipt-kind" block value={kind} onChange={setKind} options={[{ value: 'purchase', icon: <Building2 size={16} />, label: 'Yetkazib beruvchidan' }, { value: 'production', icon: <Factory size={16} />, label: 'Ishlab chiqarish' }]} /></Field>
        {kind === 'purchase' ? <div className="procurement-supplier-row"><Field label="Yetkazib beruvchi">
          <SearchSelect value={supplier} onChange={setSupplier} options={suppliers.map(item => ({ value: item._id, label: `${item.name}${item.preferred ? ' · asosiy' : ''}` }))} loading={suppliersQuery.isLoading} label="Yetkazib beruvchi" />
        </Field><Button variant="secondary" onClick={() => setNewSupplier(true)}><Plus size={16} /> Yangi</Button></div> : null}
        <Field label="Kelgan sana"><Calendar value={receivedAt} onChange={setReceivedAt} label="Kelgan sana" maxDate={today()} /></Field>
        {kind === 'production' && <Notice kind="info">Bu kirim ombor qoldig‘i va qiymatini oshiradi. Yetkazib beruvchiga qarz va kassadan pul chiqimi yaratilmaydi.</Notice>}
        {suppliersQuery.isError && kind === 'purchase' && <Notice>Yetkazib beruvchilar yuklanmadi. <button type="button" onClick={suppliersQuery.refetch}>Qayta urinish</button></Notice>}
        {categoriesQuery.isError && <Notice>Kategoriyalar yuklanmadi. <button type="button" onClick={categoriesQuery.refetch}>Qayta urinish</button></Notice>}
        </div>
        <div className="procurement-lines">{lines.map((line, index) => {
          const product = lineProduct(line);
          const selectedCategory = line.category || (findProduct(line.product)?.unit === 'kg' ? 'cotton' : findProduct(line.product)?.category) || '';
          return <div className={`procurement-line${line.mode === 'new' && goodsType === 'carpet' ? ' receipt-new-carpet' : ''}`} key={line.key}>
            <div className="procurement-line-heading"><strong>{index + 1}-mahsulot</strong><Button variant="icon" aria-label={`${index + 1}-qatorni olib tashlash`} disabled={lines.length === 1} onClick={() => setLines(old => old.filter(item => item.key !== line.key))}><Trash2 size={16} /></Button></div>
            <div className="field receipt-product-mode-field">
              <span>Mahsulot tanlovi</span>
              <Segmented className="receipt-product-mode" aria-label="Mahsulot tanlovi" block value={line.mode} onChange={mode => updateLine(line.key, { mode, ...(mode === 'new' ? { newProduct: emptyProduct(goodsType === 'cotton' ? 'kg' : 'dona'), baleCount: goodsType === 'cotton' ? 1 : undefined, baleWeight: goodsType === 'cotton' ? 25 : undefined, quantity: goodsType === 'cotton' ? 25 : null } : {}) })} options={[{ value: 'existing', label: 'Mavjud' }, { value: 'new', label: 'Yangi' }]} />
            </div>
            {line.mode === 'new' ? <NewReceiptProduct value={line.newProduct} onChange={newProduct => updateLine(line.key, { newProduct })} onImageBusyChange={busy => { if (busy) imageBusyLines.current.add(line.key); else imageBusyLines.current.delete(line.key); }} categories={categories} colors={colors} onNewCategory={() => setNewCategoryLine(line.key)} cost={line.cost} onCostChange={cost => updateLine(line.key, { cost })} currency={currency} kind={kind} quantity={line.quantity} onQuantityChange={quantity => updateLine(line.key, { quantity })} baleCount={line.baleCount} onBaleCountChange={value => updateBales(line.key, 'baleCount', value)} baleWeight={line.baleWeight} onBaleWeightChange={value => updateBales(line.key, 'baleWeight', value)} /> : <>
              {goodsType === 'carpet' && <Field label="Kategoriya"><SearchSelect value={selectedCategory} onChange={category => updateLine(line.key, { category, product: '', cost: null, price: null, quantity: null })}
                options={categories.map(item => ({ value: item._id, label: item.name }))} loading={categoriesQuery.isLoading} label={`${index + 1}-kategoriya`} /></Field>}
              <Field label={goodsType === 'cotton' ? 'Paxta turi' : 'Mahsulot'}><SearchSelect value={line.product} onChange={id => updateLine(line.key, { product: id, cost: null, price: null, quantity: findProduct(id)?.unit === 'kg' ? (line.baleCount || 1) * (line.baleWeight || 25) : null })}
                options={products.filter(item => item.active !== false && (goodsType === 'cotton' ? item.unit === 'kg' : item.unit !== 'kg' && item.category === selectedCategory)).map(item => ({ value: item._id, label: receiptProductOptionLabel(item) }))} loading={productsQuery.isLoading} disabled={goodsType === 'carpet' && !selectedCategory} placeholder={goodsType === 'cotton' || selectedCategory ? 'Mahsulotni tanlang' : 'Avval kategoriyani tanlang'} label={`${index + 1}-mahsulot`} /></Field>
            </>}
            {line.mode !== 'new' && <div className="procurement-line-values">{product?.unit === 'kg' ? <><Field label="To‘ylar soni"><FormattedNumberInput value={line.baleCount} onChange={value => updateBales(line.key, 'baleCount', value)} min={1} max={10000} step={1} precision={0} required /></Field><Field label="1 to‘y vazni (kg)"><FormattedNumberInput value={line.baleWeight} onChange={value => updateBales(line.key, 'baleWeight', value)} min={.001} max={1000} step={.001} precision={3} required /></Field><Field label="Jami vazn (kg)"><FormInput value={line.quantity ? number(line.quantity) : ''} readOnly /></Field></> : <Field label={product?.unit === 'metr' ? 'Uzunligi (m)' : `Miqdor (${prettyUnit(product?.unit)})`}><FormattedNumberInput value={line.quantity} onChange={value => updateLine(line.key, { quantity: value })}
              min={product?.unit === 'dona' ? 1 : .001} max={1e6} step={product?.unit === 'dona' ? 1 : .001} precision={product?.unit === 'dona' ? 0 : 3} placeholder={product ? 'Miqdor' : 'Avval mahsulotni tanlang'} required disabled={!product} /></Field>}
              {product?.unit !== 'kg' && <Field label="Jami kelgan m²"><FormInput value={product && line.quantity > 0 ? areaLabel(product, line.quantity) : ''} placeholder="Avtomatik" readOnly /></Field>}
              <Field label={`${product?.unit === 'kg' ? '1 kg xarid narxi' : kind === 'purchase' ? '1 m² narxi' : 'Tannarxi'} (${currency === 'USD' ? 'USD' : 'so‘m'})`}><FormattedNumberInput value={line.cost} onChange={value => updateLine(line.key, { cost: value })} min={0} max={1e9} precision={currency === 'USD' ? 2 : 0} placeholder={product ? '0' : 'Avval mahsulotni tanlang'} required disabled={!product} /></Field>
              <Field label={kind === 'purchase' ? <span className="receipt-pair-labels"><span>{receiptUnitLabel(product)} ({currency === 'USD' ? 'USD' : 'so‘m'})</span><span>Kirim summasi ({currency === 'USD' ? 'USD' : 'so‘m'})</span></span> : `Kirim summasi (${currency === 'USD' ? 'USD' : 'so‘m'})`} hint={currency === 'UZS' && receiptShownTotal(product, line.quantity, line.cost, kind, currency) != null ? `Hisobga olinadi: ${number(Math.round(receiptShownTotal(product, line.quantity, line.cost, kind, currency)))} so‘m` : undefined}>
                <div className={kind === 'purchase' ? 'receipt-dimensions' : undefined}>
                  {kind === 'purchase' && <FormInput aria-label={receiptUnitLabel(product)} value={line.cost == null ? '' : number(product?.unit === 'kg' ? line.cost * line.baleWeight : receiptUnitPrice(product, line.cost, kind))} readOnly placeholder="1 birlik narxi" />}
                  <FormInput aria-label="Kirim summasi" value={receiptShownTotal(product, line.quantity, line.cost, kind, currency) == null ? '' : number(receiptShownTotal(product, line.quantity, line.cost, kind, currency))} readOnly placeholder="Kirim summasi" />
                </div>
              </Field>
            </div>}
          </div>;
        })}</div>
        {productsQuery.isError && <Notice>Mahsulotlar yuklanmadi. <button type="button" onClick={productsQuery.refetch}>Qayta urinish</button></Notice>}
        <div><Button variant="secondary" onClick={() => setLines(old => [...old, newLine(undefined, goodsType)])} disabled={lines.length >= 100}><Plus size={16} /> {goodsType === 'cotton' ? 'To‘y qo‘shish' : 'Mahsulot qo‘shish'}</Button></div>
        <Field label="Izoh"><FormTextArea name="note" rows={2} maxLength={600} value={note} onChange={event => setNote(event.target.value)} /></Field>
      </div>
      {review && <div className="commerce-stack">
        <div className="receipt-review-head"><div><span>Amal</span><strong>{kinds[kind]}</strong></div><div><span>{kind === 'purchase' ? 'Yetkazib beruvchi' : 'Manba'}</span><strong>{kind === 'purchase' ? selectedSupplier?.name : 'Omborga tayyor mahsulot kirimi'}</strong></div><div><span>Kelgan sana</span><strong>{dateLong(review.receivedAt)}</strong></div><div><span>Pozitsiyalar</span><strong>{lines.length} ta</strong></div></div>
        <DataTable rows={lines} columns={[{ key: 'category', label: 'Kategoriya', render: line => lineProduct(line)?.unit === 'kg' ? 'Paxta' : categories.find(category => category._id === lineProduct(line)?.category)?.name ?? '—' }, { key: 'name', label: 'Mahsulot', render: line => lineProduct(line)?.name }, ...(goodsType === 'carpet' ? [{ key: 'color', label: 'Rangi', render: line => lineProduct(line)?.color || '—' }, { key: 'width', label: 'Eni', render: line => lineProduct(line)?.width ? `${qty(lineProduct(line).width)} m` : '—' }, ...(lines.some(line => lineProduct(line)?.unit === 'dona') ? [{ key: 'length', label: 'Bo‘yi', render: line => lineProduct(line)?.unit === 'dona' && lineProduct(line)?.length ? `${qty(lineProduct(line).length)} m` : '—' }] : [])] : []), { key: 'quantity', label: goodsType === 'cotton' ? 'Vazn' : 'Miqdor', render: line => goodsType === 'cotton' ? `${line.baleCount} to‘y × ${qty(line.baleWeight)} kg = ${qty(line.quantity)} kg` : `${qty(line.quantity)} ${prettyUnit(lineProduct(line)?.unit)}` }, ...(goodsType === 'carpet' ? [{ key: 'area', label: 'Jami kelgan m²', render: line => areaLabel(lineProduct(line), line.quantity) || '—' }] : []), { key: 'cost', label: goodsType === 'cotton' ? '1 kg xarid narxi (so‘m)' : kind === 'purchase' ? '1 m² narxi ($)' : 'Birlik tannarxi ($)', render: line => goodsType === 'cotton' ? `${number(line.cost)} so‘m` : dollars(line.cost) }, ...(goodsType === 'cotton' ? [{ key: 'salePrice', label: '1 kg sotuv narxi (so‘m)', render: line => number(lineProduct(line)?.salePrice ?? lineProduct(line)?.price ?? 0) }] : []), ...(kind === 'purchase' ? [{ key: 'unitCost', label: goodsType === 'cotton' ? '1 to‘y narxi (so‘m)' : '1 birlik kelgan narxi ($)', render: line => goodsType === 'cotton' ? `${number(receiptShownTotal(lineProduct(line), line.quantity, line.cost, kind, currency))} so‘m` : dollars(receiptUnitPrice(lineProduct(line), line.cost, kind)) }] : []), { key: 'total', label: goodsType === 'cotton' ? 'Jami (so‘m)' : 'Jami ($)', render: line => goodsType === 'cotton' ? `${number(receiptShownTotal(lineProduct(line), line.quantity, line.cost, kind, currency))} so‘m` : dollars(receiptShownTotal(lineProduct(line), line.quantity, line.cost, kind, currency)) }]} />
        {currency === 'UZS' && <Notice kind="info">Hisoblangan summa: {number(lines.reduce((sum, line) => sum + receiptOriginalTotal(lineProduct(line), line.quantity, line.cost, kind), 0))} so‘m. Moliyaviy hisobga har bir qator butun so‘mga yaxlitlanib yoziladi.</Notice>}
        {review.note && <p>{review.note}</p>}
        <Notice kind="info">Tasdiqlangandan so‘ng mahsulotlar omborga qo‘shiladi{kind === 'purchase' ? ' va yetkazib beruvchi hisobi yangilanadi. Pul to‘lovi alohida qayd etiladi.' : '. Ushbu amal pul chiqimini yaratmaydi.'}</Notice>
      </div>}
      <Notice>{error}</Notice>
      <div className={review ? 'receipt-review-actions' : undefined}>
      {review && <Button variant="secondary" disabled={request.busy} onClick={() => { setReview(null); request.clear(); }}><ArrowLeft size={16} aria-hidden="true" /> Ma’lumotlarni o‘zgartirish</Button>}
      <FormActions request={request} onCancel={onClose} label={review ? 'Kirimni tasdiqlash' : 'Tekshirishga o‘tish'} disabled={productsQuery.isLoading || (kind === 'purchase' && suppliersQuery.isFetching)} />
      </div>
    </form>
    {newSupplier && <SupplierModal onClose={() => setNewSupplier(false)} onSaved={data => { setSupplier(data._id); setNewSupplier(false); }} />}
    {newCategoryLine && <PriceItemForm onClose={() => setNewCategoryLine(null)} onSaved={data => { setLines(old => old.map(line => line.key === newCategoryLine ? { ...line, newProduct: { ...line.newProduct, category: data._id } } : line)); setNewCategoryLine(null); }} />}
  </ReceiptPageSection>;
}

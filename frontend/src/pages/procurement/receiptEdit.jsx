import 'dayjs/locale/uz-latn';
import { SearchSelect as AntSelect } from '../../search-ranking.jsx';
import { useState } from 'react';
import { Segmented, Upload } from 'antd';
import dayjs from 'dayjs';
import { Building2, CloudUpload, Download, Factory } from 'lucide-react';
import { prepareProductImage } from '../../product-image.js';
import { FormattedNumberInput, FormInput, FormTextArea } from '../../form-controls.jsx';
import { useAuth } from '../../auth.js';
import { downloadApi } from '../../api.js';
import { Badge, Button, dateTime, Field, money, number } from '../../ui.jsx';
import { useProductsQuery } from '../commerceApi.js';
import { usePriceCatalogQuery } from '../priceCatalogApi.js';
import { DataBlock, DataTable, FormActions, Modal, Notice, payMethods, prettyUnit, areaLabel, qty, rowsOrEmpty, ProductImage, useRequest } from '../commerceShared.jsx';
import { useSupplierOptionsQuery, useReceiptDocumentQuery, useUpdateReceiptDocumentMutation, useCancelReceiptDocumentMutation, useExchangeRateQuery } from '../procurementApi.js';
import { Calendar, SearchSelect, Summary, dollars, iso, kinds, receiptOriginalTotal, receiptUnitLabel, receiptUnitPrice, receiptUsd, supplierLabel, supplierPaymentMethods, today } from './shared.jsx';
import { ReceiptPageSection } from './receiptCreate.jsx';
import { SupplierPaymentModal } from './payments.jsx';

export function ReasonModal({ title, description, onClose, trigger, id, onSaved }) {
  const request = useRequest();
  return <Modal title={title} description={description} onClose={onClose} busy={request.busy}>
    <form className="commerce-form" onSubmit={event => { event.preventDefault(); request.run(trigger, { id, body: { reason: new FormData(event.currentTarget).get('reason').trim() } }, { idempotent: true, onSuccess: onSaved }); }}>
      <Field label="Sababi"><FormTextArea name="reason" required rows={3} maxLength={600} autoFocus /></Field>
      <FormActions request={request} onCancel={onClose} label="Tasdiqlash" />
    </form>
  </Modal>;
}

export function ReceiptEditForm({ document, onCancel, onSaved }) {
  const detail = useReceiptDocumentQuery(document._id);
  if (detail.isLoading) return <DataBlock query={detail} />;
  if (detail.isError) return <DataBlock query={detail} />;
  return <ReceiptEditFields key={detail.data.updatedAt} document={detail.data} onCancel={onCancel} onSaved={onSaved} />;
}

function ReceiptEditFields({ document, onCancel, onSaved }) {
  const productsQuery = useProductsQuery();
  const categoriesQuery = usePriceCatalogQuery();
  const suppliersQuery = useSupplierOptionsQuery();
  const categoryName = line => line.product?.category?.name ?? (categoriesQuery.data ?? []).find(category => category._id === rowsOrEmpty(productsQuery).find(product => product._id === line.product)?.category)?.name ?? '—';
  const [update] = useUpdateReceiptDocumentMutation();
  const request = useRequest();
  const [receivedAt, setReceivedAt] = useState(() => dayjs(document.receivedAt));
  const [kind, setKind] = useState(document.kind);
  const [supplier, setSupplier] = useState(() => document.supplier?._id ?? document.supplier ?? '');
  const [note, setNote] = useState(document.note ?? '');
  const [lines, setLines] = useState(() => document.lines.map(line => ({ id: line._id, name: line.product?.name ?? line.name, color: line.product?.color ?? '', category: line.product?.category?._id ?? line.product?.category ?? null, barcode: line.product?.barcode ?? '', lowStock: line.product?.lowStock ?? 0, imageData: undefined, quantity: line.quantity, width: line.width ?? line.product?.width ?? null, length: line.length ?? line.product?.length ?? null, cost: line.originalCost ?? line.cost })));
  const [imageError, setImageError] = useState('');
  const [imageBusy, setImageBusy] = useState(false);
  const [review, setReview] = useState(null);
  const originalLine = id => document.lines.find(line => line._id === id);
  const setLine = (id, field, value) => {
    const productId = String(originalLine(id)?.product?._id ?? originalLine(id)?.product);
    setLines(old => old.map(line => {
      const sameProduct = ['name', 'color', 'category', 'barcode', 'lowStock', 'imageData'].includes(field) && String(originalLine(line.id)?.product?._id ?? originalLine(line.id)?.product) === productId;
      return line.id === id || sameProduct ? { ...line, [field]: value } : line;
    }));
  };
  const lineTotal = line => Math.round(receiptOriginalTotal({ ...originalLine(line.id), width: line.width, length: line.length }, line.quantity, line.cost, kind) * (document.exchangeRate ?? 1));
  function save(event) {
    event.preventDefault();
    if (!review) {
      if (!receivedAt || kind === 'purchase' && !supplier) return;
      setReview({ expectedUpdatedAt: document.updatedAt, receivedAt: iso(receivedAt), kind, supplier: kind === 'purchase' ? supplier : undefined,
        note: note.trim(), lines: lines.map(line => ({ id: line.id, name: line.name.trim(), color: line.color.trim(), category: line.category, barcode: line.barcode, lowStock: line.lowStock ?? 0, ...(line.imageData !== undefined ? { imageData: line.imageData } : {}), quantity: line.quantity, cost: line.cost,
          ...(line.width != null ? { width: line.width } : {}), ...(line.length != null ? { length: line.length } : {}) })) });
      return;
    }
    request.run(update, { id: document._id, body: review }, { onSuccess: onSaved });
  }
  return <ReceiptPageSection>
    <div className="procurement-page-heading"><div><h2>{document.number} — kirimni tahrirlash</h2><p>Saqlangan kirim ma’lumotlarini yangilang.</p></div><Button variant="secondary" onClick={onCancel}>Kirim tarixiga qaytish</Button></div>
    <form className="commerce-form procurement-form" onSubmit={save}>
      {!review ? <div className="commerce-stack">
        <div className="receipt-meta">
          <Field label="Mahsulot guruhi" className="receipt-choice-field"><Segmented className="receipt-goods-type" block disabled value={document.lines.every(line => line.unit === 'kg') ? 'cotton' : 'carpet'} options={[{ value: 'carpet', label: 'Gilam' }, { value: 'cotton', label: 'Paxta' }]} /></Field>
          <Field label="Kirim manbasi" className="receipt-choice-field"><Segmented className="receipt-kind" block value={kind} onChange={setKind} options={[{ value: 'purchase', icon: <Building2 size={16} />, label: 'Yetkazib beruvchidan' }, { value: 'production', icon: <Factory size={16} />, label: 'Ishlab chiqarish' }]} /></Field>
          {kind === 'purchase' && <Field label="Yetkazib beruvchi"><SearchSelect value={supplier} onChange={setSupplier} options={[...rowsOrEmpty(suppliersQuery).map(item => ({ value: item._id, label: item.name })), ...(!rowsOrEmpty(suppliersQuery).some(item => item._id === supplier) && supplier ? [{ value: supplier, label: supplierLabel(document) }] : [])]} loading={suppliersQuery.isLoading} label="Yetkazib beruvchi" /></Field>}
          <Field label="Kelgan sana"><Calendar value={receivedAt} onChange={setReceivedAt} label="Kelgan sana" maxDate={today()} /></Field>
          <div className="receipt-edit-currency">Kirim valyutasi: <strong>{document.currency === 'USD' ? 'Dollar (USD)' : 'So‘m (UZS)'}</strong></div>
        </div>
        <Notice kind="info">Mahsulot nomini o‘zgartirish ombordagi shu mahsulot nomini ham yangilaydi. Kirim manbasi yoki yetkazib beruvchi o‘zgarsa, qarz hisobi qayta hisoblanadi; avvalgi to‘lovlar eski yetkazib beruvchida qoladi. Valyuta saqlanadi. Keyingi ombor harakatidan so‘ng kirim manbasini, en, bo‘y va narxni o‘zgartirib bo‘lmaydi.</Notice>
        <div className="procurement-lines">{lines.map((line, index) => { const original = originalLine(line.id); return <div className={`procurement-line${original.unit !== 'kg' ? ` receipt-edit-carpet${original.unit === 'dona' ? ' receipt-edit-piece' : ''}` : ''}`} key={line.id}>
          <div className="procurement-line-heading"><strong>{index + 1}-mahsulot</strong></div>
          {original.unit !== 'kg' && <Field className="receipt-edit-mode" label="Mahsulot tanlovi"><Segmented className="receipt-product-mode" aria-label="Mahsulot tanlovi" block disabled value="existing" options={[{ value: 'existing', label: 'Mavjud' }, { value: 'new', label: 'Yangi' }]} /></Field>}
          <Field className="receipt-edit-name" label="Mahsulot nomi"><FormInput value={line.name} onChange={event => setLine(line.id, 'name', event.target.value)} required maxLength={120} /></Field>
          {original.unit !== 'kg' && <Field className="receipt-edit-category" label="Kategoriya"><AntSelect value={line.category} onChange={value => setLine(line.id, 'category', value)} options={(categoriesQuery.data ?? []).map(category => ({ value: category._id, label: category.name }))} aria-label="Kategoriya" /></Field>}
          <Field className="receipt-edit-barcode" label="Shtrix-kod"><FormInput value={line.barcode} onChange={event => setLine(line.id, 'barcode', event.target.value.replace(/\D/g, '').slice(0, 4))} pattern="[0-9]{4}" maxLength={4} inputMode="numeric" required /></Field>
          {original.unit !== 'kg' && <Field className="receipt-edit-color" label="Rang"><FormInput value={line.color} onChange={event => setLine(line.id, 'color', event.target.value)} maxLength={80} /></Field>}
          <Field className="receipt-edit-low-stock" label="Ogohlantirish soni"><FormattedNumberInput value={line.lowStock} onChange={value => setLine(line.id, 'lowStock', value)} min={0} max={1e6} precision={original.unit === 'dona' ? 0 : 3} /></Field>
          {original.unit !== 'kg' && <div className="product-image-editor"><div className="product-image-preview">{line.imageData === null ? <span>Rasm tanlanmagan</span> : line.imageData ? <img className="commerce-product-image" src={line.imageData} alt="Gilam rasmi" /> : <ProductImage product={original.product ?? { name: line.name }} />}</div><div className="product-image-upload"><div className="product-image-upload-heading"><strong>Gilam rasmi</strong><button type="button" className="product-image-remove" onClick={() => setLine(line.id, 'imageData', null)}>Olib tashlash</button></div><Upload.Dragger className="product-image-uploader" accept="image/jpeg,image/png,image/webp" multiple={false} maxCount={1} showUploadList={false} disabled={imageBusy} beforeUpload={async file => { setImageBusy(true); setImageError(''); try { setLine(line.id, 'imageData', await prepareProductImage(file)); } catch (error) { setImageError(error.message); } finally { setImageBusy(false); } return false; }}><div className="product-image-upload-content"><CloudUpload size={24} /><strong>{imageBusy ? 'Rasmni yuklash…' : 'Rasmni almashtirish'}</strong></div></Upload.Dragger><small className="product-image-upload-hint">JPG, PNG yoki WebP · 3 MB gacha</small><Notice>{imageError}</Notice></div></div>}
          <Field className="receipt-edit-type" label="Mahsulot turi"><FormInput value={original.unit === 'kg' ? 'Paxta (kg)' : original.unit === 'dona' ? 'Dona' : 'Metr'} readOnly /></Field>
          {original.unit !== 'kg' && <Field className="receipt-edit-size" label={<span className="receipt-pair-labels"><span>Eni (m)</span><span>{original.unit === 'dona' ? 'Bo‘yi (m)' : 'Uzunligi (m)'}</span></span>}><div className="receipt-dimensions"><FormattedNumberInput aria-label="Eni (m)" value={line.width} onChange={value => setLine(line.id, 'width', value)} min={.001} max={10000} step={.001} precision={3} required />{original.unit === 'dona' ? <FormattedNumberInput aria-label="Bo‘yi (m)" value={line.length} onChange={value => setLine(line.id, 'length', value)} min={.001} max={10000} step={.001} precision={3} required /> : <FormattedNumberInput aria-label="Uzunligi (m)" value={line.quantity} onChange={value => setLine(line.id, 'quantity', value)} min={.001} max={1e6} step={.001} precision={3} required />}</div></Field>}
          {original.unit === 'kg' ? <><Field label="To‘ylar soni"><FormattedNumberInput value={line.quantity / (original.baleWeight || 25)} onChange={value => setLine(line.id, 'quantity', value == null ? null : Math.round(value * (original.baleWeight || 25) * 1000) / 1000)} min={1} max={10000} step={1} precision={0} required /></Field><Field label="1 to‘y vazni (kg)"><FormInput value={number(original.baleWeight || 25)} readOnly /></Field><Field label="Jami vazn (kg)"><FormInput value={number(line.quantity)} readOnly /></Field></> : original.unit === 'dona' ? <Field className="receipt-edit-quantity" label={<span className="receipt-pair-labels"><span>Miqdor (dona)</span><span>Maydon (m²)</span></span>}><div className="receipt-dimensions"><FormattedNumberInput aria-label="Miqdor (dona)" value={line.quantity} onChange={value => setLine(line.id, 'quantity', value)} min={1} max={1e6} step={1} precision={0} required /><FormInput aria-label="Maydon (m²)" value={line.quantity > 0 ? areaLabel({ ...original, width: line.width, length: line.length }, line.quantity) : ''} placeholder="Maydon" readOnly /></div></Field> : <Field className="receipt-edit-area" label="Jami kelgan m²"><FormInput value={line.quantity > 0 ? areaLabel({ ...original, width: line.width, length: line.length }, line.quantity) : ''} placeholder="Avtomatik" readOnly /></Field>}
          <Field className="receipt-edit-cost" label={`${original.unit === 'kg' ? '1 kg xarid narxi' : kind === 'purchase' ? '1 m² narxi' : 'Tannarxi'} (${document.currency === 'USD' ? 'USD' : 'so‘m'})`}><FormattedNumberInput value={line.cost} onChange={value => setLine(line.id, 'cost', value)} min={0} max={1e9} precision={document.currency === 'USD' ? 2 : 0} required /></Field>
          <Field className="receipt-edit-total" label={kind === 'purchase' ? <span className="receipt-pair-labels"><span>{receiptUnitLabel(original)} ({document.currency === 'USD' ? 'USD' : 'so‘m'})</span><span>Kirim summasi (so‘m)</span></span> : 'Kirim summasi (so‘m)'}>
            <div className={kind === 'purchase' ? 'receipt-dimensions' : undefined}>
              {kind === 'purchase' && <FormInput aria-label={receiptUnitLabel(original)} value={line.cost == null ? '' : number(original.unit === 'kg' ? line.cost * (original.baleWeight || 25) : receiptUnitPrice({ ...original, width: line.width, length: line.length }, line.cost, kind))} readOnly placeholder="1 birlik narxi" />}
              <FormInput aria-label="Kirim summasi" value={number(lineTotal(line))} readOnly placeholder="Kirim summasi" />
            </div>
          </Field>
        </div>; })}</div>
        <Field label="Izoh"><FormTextArea value={note} onChange={event => setNote(event.target.value)} rows={2} maxLength={600} /></Field>
      </div> : <div className="commerce-stack">
        <div className="procurement-inset"><strong>Kirim manbasi: {kinds[kind]}</strong>{kind === 'purchase' && <p>Yetkazib beruvchi: {rowsOrEmpty(suppliersQuery).find(item => item._id === supplier)?.name ?? supplierLabel(document)}</p>}</div>
        <Summary currency={false} items={[["Yangi jami qiymat", lines.reduce((sum, line) => sum + lineTotal(line), 0), null, 'purchase']]} />
        <DataTable rows={lines} columns={[
          { key: 'category', label: 'Kategoriya', render: line => categoryName(originalLine(line.id)) },
          { key: 'name', label: 'Mahsulot', render: line => line.name },
          { key: 'color', label: 'Rang', render: line => line.color || '—' },
          { key: 'quantity', label: 'Miqdor', render: line => `${qty(line.quantity)} ${prettyUnit(originalLine(line.id).unit)}` },
          ...(document.currency === 'USD' ? [{ key: 'area', label: 'Jami kelgan m²', render: line => areaLabel({ ...originalLine(line.id), width: line.width, length: line.length }, line.quantity) || '—' }] : []),
          { key: 'cost', label: document.currency === 'USD' ? 'Narx ($)' : '1 kg narxi (so‘m)', render: line => document.currency === 'USD' ? dollars(line.cost) : `${number(line.cost)} so‘m` },
          ...(kind === 'purchase' && document.currency === 'USD' ? [{ key: 'unitCost', label: '1 birlik kelgan narxi ($)', render: line => dollars(receiptUnitPrice({ ...originalLine(line.id), width: line.width, length: line.length }, line.cost, kind)) }] : []),
          { key: 'total', label: document.currency === 'USD' ? 'Jami ($)' : 'Jami (so‘m)', render: line => document.currency === 'USD' ? dollars(receiptOriginalTotal({ ...originalLine(line.id), width: line.width, length: line.length }, line.quantity, line.cost, kind)) : `${number(lineTotal(line))} so‘m` },
        ]} />
        <Button variant="secondary" onClick={() => setReview(null)}>Ma’lumotlarni o‘zgartirish</Button>
      </div>}
      <FormActions request={request} onCancel={onCancel} label={review ? 'O‘zgarishlarni saqlash' : 'Tekshirishga o‘tish'} disabled={!receivedAt || imageBusy || kind === 'purchase' && !supplier} />
    </form>
  </ReceiptPageSection>;
}

export function ReceiptDetails({ id, onClose, onEdit, supplierContext = false }) {
  const { token } = useAuth();
  const [exportError, setExportError] = useState('');
  const query = useReceiptDocumentQuery(id);
  const rateQuery = useExchangeRateQuery(undefined, { skip: query.data?.currency === 'USD' });
  const [cancel] = useCancelReceiptDocumentMutation();
  const [cancelling, setCancelling] = useState(false);
  const [paying, setPaying] = useState(false);
  const document = query.data;
  const usdRate = document?.currency === 'USD' ? document.exchangeRate : rateQuery.data?.rate;
  const usdDescription = amount => document?.currency !== 'USD' ? null : usdRate > 0 ? `≈ ${number(Math.round(amount / usdRate * 100) / 100)} USD` : 'USD kursi mavjud emas';
  return <Modal title={document?.number ?? 'Kirim hujjati'} onClose={onClose} width={1180} className="receipt-details-modal">
    <DataBlock query={query} rows={document ? [document] : []}>
      {document && <div className={`commerce-stack receipt-details${supplierContext ? ' receipt-details--supplier' : ''}`}>
        {!supplierContext && <><div><Button variant="secondary" onClick={() => downloadApi(`procurement/receipts/${id}/export`, token, `Gilam-kirim-${document.number}.xlsx`).catch(error => setExportError(error.message))}><Download size={16} /> Excelga yuklash</Button></div><Notice>{exportError}</Notice></>}
        <div className="receipt-details-heading"><span>Kirim hujjati tafsilotlari</span>
          <Badge tone={document.status === 'cancelled' ? 'danger' : 'success'}>{document.status === 'cancelled' ? 'Bekor qilingan' : 'Tasdiqlangan'}</Badge></div>
        {!supplierContext && <dl className="receipt-details-meta">
          <div><dt>Kirim turi</dt><dd>{kinds[document.kind]}</dd></div>
          <div><dt>Valyuta</dt><dd>{document.currency === 'USD' ? `USD · 1 USD = ${number(document.exchangeRate)} so‘m` : 'So‘m'}</dd></div>
          {document.kind === 'purchase' && <div><dt>Yetkazib beruvchi</dt><dd>{supplierLabel(document)}</dd></div>}
          <div><dt>Kirim sanasi</dt><dd>{dayjs(document.receivedAt).format('DD.MM.YYYY')}</dd></div>
          <div><dt>Kirim qilgan xodim</dt><dd>{document.actorName || 'Ko‘rsatilmagan'}</dd></div>
          {document.dueAt && <div><dt>To‘lov muddati</dt><dd>{dayjs(document.dueAt).format('DD.MM.YYYY')}</dd></div>}
          {document.reference && <div><dt>Yetkazib beruvchi hujjati</dt><dd>{document.reference}</dd></div>}
        </dl>}
        <Summary currency={false} items={[["Kirimning jami qiymati", document.total, usdDescription(document.total), 'purchase'], ...(document.kind === 'purchase' ? [['To‘langan / qoplangan', document.settled, document.currency === 'USD' ? `To‘lovlar va avans hisobidan · ${usdDescription(document.settled)}` : 'To‘lovlar va avans hisobidan', 'production'], ['To‘lanishi kerak', document.status === 'posted' ? Math.max(0, document.total - document.settled) : 0, usdDescription(document.status === 'posted' ? Math.max(0, document.total - document.settled) : 0), 'debt']] : [])]} />
        {document.currency === 'UZS' && document.originalTotal !== document.total && <p>Hisoblangan kirim summasi: <strong>{number(document.originalTotal)} so‘m</strong>. Moliyaviy hisobda butun so‘mga yaxlitlangan.</p>}
        {document.currency === 'USD' && <p>Asl kirim summasi: <strong>{number(document.originalTotal)} USD</strong>. Hisob va to‘lovlar so‘mda yuritiladi.</p>}
        {supplierContext && <p className="receipt-details-rate">Valyuta: <strong>{document.currency === 'USD' ? `USD · 1 USD = ${number(document.exchangeRate)} so‘m` : 'So‘m'}</strong>{document.reference && <> · Yetkazib beruvchi hujjati: <strong>{document.reference}</strong></>}</p>}
        <section className="receipt-details-section"><h3>Mahsulotlar</h3>
        <DataTable rows={document.lines} columns={[
          { key: 'category', label: 'Kategoriya', render: line => line.product?.category?.name ?? '—' },
          { key: 'name', label: 'Mahsulot', render: line => <strong>{line.product?.name ?? line.name}</strong> },
          { key: 'color', label: 'Rangi', render: line => line.product?.color || '—' },
          { key: 'width', label: 'Eni', render: line => (line.width ?? line.product?.width) ? `${qty(line.width ?? line.product?.width)} m` : '—' },
          { key: 'length', label: 'Bo‘yi', render: line => line.unit === 'dona' && (line.length ?? line.product?.length) ? `${qty(line.length ?? line.product?.length)} m` : '—' },
          { key: 'quantity', label: 'Miqdor', render: line => `${qty(line.quantity)} ${prettyUnit(line.unit)}` },
          { key: 'area', label: 'Jami kelgan m²', render: line => areaLabel({ ...line, width: line.width ?? line.product?.width, length: line.length ?? line.product?.length }, line.quantity) || '—' },
          ...(document.kind === 'purchase' ? [{ key: 'unitCost', label: document.currency === 'USD' ? '1 birlik kelgan narxi ($)' : '1 kg xarid narxi (so‘m)', align: 'end', render: line => line.originalCost != null ? document.currency === 'USD' ? dollars(receiptUnitPrice({ ...line, width: line.width ?? line.product?.width, length: line.length ?? line.product?.length }, line.originalCost, document.kind)) : `${number(line.originalCost)} so‘m` : '—' }] : []),
        ]} /></section>
        {document.note && <section className="receipt-details-note"><h3>Izoh</h3><p>{document.note}</p></section>}
        {document.status === 'cancelled' && <Notice kind="info">Bekor qilingan: {dateTime(document.cancelledAt)}. {document.cancelReason}</Notice>}
        {document.kind === 'purchase' && <section className="receipt-details-section"><h3>Ushbu kirim uchun to‘lovlar</h3>
          {document.payments?.length > 0 ? <DataTable rows={document.payments} columns={[{ key: 'number', label: 'To‘lov hujjati', render: payment => payment.number }, { key: 'paidAt', label: 'Sana', render: payment => dayjs(payment.paidAt).format('DD.MM.YYYY') }, { key: 'amount', label: 'Ushbu kirimga ajratilgan ($)', align: 'end', render: payment => receiptUsd(payment.allocations.filter(item => item.document === id).reduce((sum, item) => sum + item.amount, 0), payment) }, { key: 'method', label: 'To‘lov usuli', render: payment => supplierPaymentMethods[payment.method] ?? 'Ko‘rsatilmagan' }]} /> : <p className="receipt-details-empty">Bu kirim uchun alohida to‘lov hali qayd etilmagan.</p>}
          {document.openingAdvanceApplied > 0 && <p className="receipt-details-advance">Oldindan berilgan avansdan qoplangan: <strong>{number(document.openingAdvanceApplied)}</strong></p>}
        </section>}
        {document.legacyPayments?.length > 0 && <><h3 className="commerce-section-heading">Avvalgi to‘lovlar tafsiloti</h3><DataTable rows={document.legacyPayments} columns={[{ key: 'paidAt', label: 'Sana', render: payment => dateTime(payment.paidAt) }, { key: 'amount', label: 'Summa', render: payment => money(payment.amount) }, { key: 'method', label: 'Usul', render: payment => payMethods[payment.method] }, { key: 'note', label: 'Izoh' }]} /></>}
        <div className="commerce-actions receipt-details-actions">{document.status === 'posted' && <>
          {document.kind === 'purchase' && document.total > document.settled && <Button onClick={() => setPaying(true)}>To‘lov qilish</Button>}
          {!document.legacyReceipt && <>{onEdit && <Button variant="secondary" onClick={() => onEdit(document)}>Tahrirlash</Button>}<Button variant="secondary" onClick={() => setCancelling(true)}>Kirimni bekor qilish</Button></>}
        </>}<Button variant="secondary" onClick={onClose}>Yopish</Button></div>
      </div>}
    </DataBlock>
    {cancelling && <ReasonModal title="Kirimni bekor qilish" description="Keyingi ombor harakati yoki bron mavjud bo‘lsa, bekor qilishga ruxsat berilmaydi. Qoplangan summa yetkazib beruvchi hisobida qoladi va boshqa qarzlarga yoki avansga o‘tadi." id={id} trigger={cancel} onClose={() => setCancelling(false)} onSaved={() => setCancelling(false)} />}
    {paying && <SupplierPaymentModal document={document} onClose={() => setPaying(false)} onSaved={() => setPaying(false)} />}
  </Modal>;
}

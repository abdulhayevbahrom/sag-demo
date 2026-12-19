import { SearchSelect as AntSelect, rankSearchResults } from '../search-ranking.jsx';
import { FormattedNumberInput, FormInput, FormTextArea } from '../form-controls.jsx';
import { parseNumberInput } from '../number-format.js';
import { useState } from 'react';
import { ConfigProvider, DatePicker, Image, notification, Pagination, Segmented } from 'antd';
import uzDatePickerLocale from 'antd/es/date-picker/locale/uz_UZ';
import dayjs from 'dayjs';
import 'dayjs/locale/uz-latn';
import { BadgePercent, Banknote, CreditCard, ListFilter, Plus, ReceiptText, RotateCcw, ShoppingCart, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiBase } from '../api.js';
import { useAuth } from '../auth.js';
import { Badge, Button, dateTime, dateTimeNumeric, Field, money, number, PageHeader, Panel, Select, TableAction } from '../ui.jsx';
import {
  useAddCampaignMutation, useAddPromotionPieceMutation, useAddExpenseMutation, useCampaignsQuery,
  useCustomerBonusesQuery, useCustomersPageQuery, useEditCampaignMutation, useEditCustomerMutation, useDeleteCustomerMutation, useExpensesQuery,
  useProductsQuery, useEditExpenseMutation, useDeleteExpenseMutation,
} from './commerceApi.js';
import {
  activeAt, byId, campaignFor, customerBalance, DataBlock, DataTable, dateInputAt, discountedPrice, FormActions, idOf, InlineTotal,
  localDay, Modal, Notice, payMethods, prettyUnit, ProductImage, productMatches, productSize, productStock, promotionPrice,
  qty, rowsOrEmpty, SearchBox, sum, tashkentInput, tashkentIso, useCampaignClock, useDebouncedValue, useRequest,
} from './commerceShared.jsx';
import { CustomerModal } from './commerceSales.jsx';
import { usePriceCatalogQuery } from './priceCatalogApi.js';

const calendarLocale = { ...uzDatePickerLocale, lang: { ...uzDatePickerLocale.lang, locale: 'uz-latn' } };
const bonusActions = { earn: 'Bonus yig‘ildi', redeem: 'Bonus ishlatildi', restore: 'Bonus tiklandi', reverse: 'Bonus qaytarib olindi' };

export function PromotionPieceModal({ product, onClose, onSaved }) {
  const isRoll = product.unit === 'metr';
  const categories = usePriceCatalogQuery();
  const [addPiece] = useAddPromotionPieceMutation();
  const request = useRequest();
  const category = (categories.data ?? []).find((item) => item._id === product.category);
  const price = category?.promotionSquareMeterPrice;
  const hasSize = Number(product.width) > 0 && (isRoll || Number(product.length) > 0);
  function save(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    request.run(addPiece, { id: product._id, body: { quantity: Number(data.get('quantity')) } }, { onSuccess: onSaved });
  }
  return <Modal title="Mahsulotni aksiyaga o‘tkazish" onClose={onClose} busy={request.busy}>
    <form className="commerce-form" onSubmit={save}>
      <p><strong>{product.name}</strong>{isRoll ? ` · eni ${qty(product.width)} m` : ''} · {qty(productStock(product))} {isRoll ? 'm' : 'dona'} erkin qoldiq.</p>
      <Field label={`Aksiyaga o‘tkaziladigan miqdor (${isRoll ? 'm' : 'dona'})`}><FormInput name="quantity" type="number" inputMode="decimal" required min={isRoll ? '0.001' : '1'} max={productStock(product)} step={isRoll ? '0.001' : '1'} /></Field>
      <p className="commerce-mini-label">Kategoriya: {category?.name ?? 'Belgilanmagan'} · aksiya narxi: {price == null ? 'Narxlar bo‘limida kiritilmagan' : `${money(price)} / m²`}</p>
      {!hasSize && <Notice>1 m² narxini hisoblash uchun mahsulotning enini va bo‘yini kiriting.</Notice>}
      <FormActions request={request} onCancel={onClose} label="Aksiyaga o‘tkazish" disabled={price == null || !hasSize} />
    </form>
  </Modal>;
}
function Stat({ icon: Icon, label, children, className = '' }) {
  return <div className={`commerce-summary-card ${className}`}><Icon size={20} aria-hidden="true" /><span>{label}</span><strong>{children}</strong></div>;
}

function CustomerDetails({ customer, onClose }) {
  const query = useCustomerBonusesQuery(customer._id);
  const entries = rowsOrEmpty(query);
  return <Modal title={customer.name} description={customer.phone || 'Telefon raqami kiritilmagan'} onClose={onClose}>
    <div className="commerce-stack">
      {customer.note && <p>{customer.note}</p>}
      <InlineTotal label="Bonus qoldig‘i" amount={customerBalance(customer)} emphasize />
      <h3 className="commerce-section-heading">Bonus tarixi</h3>
      <DataBlock query={query} rows={entries} empty="Bonus yozuvi yo‘q"><DataTable rows={entries} columns={[
        { key: 'type', label: 'Amal', render: (row) => <strong>{bonusActions[row.type] ?? row.type}</strong> },
        { key: 'amount', label: 'Summa', render: (row) => <span>{row.amount > 0 ? '+' : ''}{money(row.amount)}</span> },
        { key: 'createdAt', label: 'Vaqt', render: (row) => dateTime(row.createdAt) },
      ]} /></DataBlock>
      <Button onClick={onClose}>Yopish</Button>
    </div>
  </Modal>;
}

export function ClientsPage() {
  const [editCustomer] = useEditCustomerMutation();
  const [deleteCustomer] = useDeleteCustomerMutation();
  const deleteRequest = useRequest();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [selected, setSelected] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [success, setSuccess] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const query = useCustomersPageQuery({ page, search: debouncedSearch || undefined });
  const customers = query.currentData?.items ?? [];
  const total = query.currentData?.total ?? 0;
  return <div className="commerce-stack clients-page">
    <PageHeader title="Mijozlar" description="Mijozlarni toping, telefonini yangilang va bonus tarixini ko‘ring." />
    <Notice kind="success">{success}</Notice>
    <Panel className="commerce-stack clients-panel">
      <div className="clients-toolbar"><SearchBox value={search} onChange={value => { setSearch(value); setPage(1); }} placeholder="Mijoz ismi yoki telefon raqami" />
        <Button className="btn-sm" onClick={() => { setSuccess(''); setEditing({}); }}><Plus size={16} /> Yangi mijoz</Button>
        {search && <Button variant="secondary" className="btn-sm" onClick={() => { setSearch(''); setPage(1); }}><RotateCcw size={14} /> Tozalash</Button>}
      </div>
      <DataBlock query={{ ...query, isLoading: query.isLoading || search.trim() !== debouncedSearch.trim() }} rows={customers} empty="Mijoz topilmadi"><DataTable caption="Mijozlar ro‘yxati" rows={customers} columns={[
        { key: 'name', label: 'Mijoz', render: (customer) => <strong>{customer.name}</strong> },
        { key: 'phone', label: 'Telefon', render: (customer) => customer.phone ? <a href={`tel:${customer.phone}`}>{customer.phone}</a> : '—' },
        { key: 'bonus', label: 'Bonus', render: (customer) => <Badge tone={customerBalance(customer) > 0 ? 'success' : 'neutral'}>{money(customerBalance(customer))}</Badge> },
        { key: 'actions', label: 'Amallar', render: (customer) => <div className="commerce-actions"><TableAction action="gift" label="Bonus tarixi" onClick={() => setSelected(customer)} /><TableAction action="edit" label="Tahrirlash" onClick={() => { setSuccess(''); setEditing(customer); }} /><TableAction action="delete" label="O‘chirish" onClick={() => { setSuccess(''); deleteRequest.clear(); setDeleting(customer); }} /></div> },
      ]} /></DataBlock>
      <div className="clients-footer"><span>{qty(total)} ta mijoz</span><span>Har sahifada 50 ta</span></div>
      {total > 50 && <Pagination size="small" current={page} pageSize={50} total={total} showSizeChanger={false} onChange={setPage} />}
    </Panel>
    {editing && <CustomerModal customer={editing._id ? editing : null} edit={editCustomer} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setSuccess('Mijoz ma’lumotlari saqlandi.'); }} />}
    {selected && <CustomerDetails customer={byId(customers, selected._id) ?? selected} onClose={() => setSelected(null)} />}
    {deleting && <Modal title="Mijozni o‘chirish" onClose={() => setDeleting(null)} busy={deleteRequest.busy}><div className="commerce-stack"><p><strong>{deleting.name}</strong> mijozini o‘chirasizmi? Savdo, bron yoki bonus tarixiga bog‘langan mijozni o‘chirib bo‘lmaydi.</p><Notice>{deleteRequest.error}</Notice><div className="commerce-actions"><Button variant="secondary" onClick={() => setDeleting(null)}>Bekor qilish</Button><Button variant="danger" disabled={deleteRequest.busy} onClick={() => deleteRequest.run(deleteCustomer, { id: deleting._id }, { onSuccess: () => { setDeleting(null); if (customers.length === 1 && page > 1) setPage(page - 1); setSuccess('Mijoz o‘chirildi.'); } })}>O‘chirish</Button></div></div></Modal>}
  </div>;
}

function ExpenseModal({ expense, categories = [], onClose, onSaved }) {
  const [add] = useAddExpenseMutation();
  const [edit] = useEditExpenseMutation();
  const [category, setCategory] = useState(expense?.category);
  const [categorySearch, setCategorySearch] = useState('');
  const [method, setMethod] = useState(expense?.method ?? 'cash');
  const request = useRequest();
  const categoryOptions = [...new Set(['Ijara', 'Kommunal', 'Ofis', 'Ta’mirlash', 'Boshqa', ...categories, category, categorySearch.trim().slice(0, 80)].filter(Boolean))].map((value) => ({ value, label: value }));
  function save(event) {
    event.preventDefault();
    if (!category) return;
    const values = new FormData(event.currentTarget);
    const body = { title: values.get('title').trim(), category, method, amount: Number(parseNumberInput(values.get('amount'))), note: values.get('note').trim() };
    request.run(expense ? edit : add, expense ? { id: expense._id, body: { ...body, expectedRevision: expense.revision ?? 0 } } : body, { idempotent: !expense, onSuccess: onSaved });
  }
  return <Modal title={expense ? 'Xarajatni tahrirlash' : 'Yangi xarajat'} draftId={expense?._id} onClose={onClose} busy={request.busy}>
    <ConfigProvider componentSize="small"><form className="commerce-form expense-form" onSubmit={save}>
      <Field label="Xarajat nomi"><FormInput size="small" name="title" required maxLength="120" autoFocus defaultValue={expense?.title} placeholder="Masalan, elektr to‘lovi" /></Field>
      <div className="form-grid">
        <Field label="Toifa"><AntSelect size="small" aria-label="Xarajat toifasi" aria-required="true" placeholder="Toifani tanlang" value={category} options={categoryOptions}
          showSearch={{ optionFilterProp: 'label', onSearch: setCategorySearch }} onChange={(value) => { setCategory(value); setCategorySearch(''); }} /></Field>
        <Field label="Summa (so‘m)"><FormattedNumberInput size="small" name="amount" min={1} max={1e12} step={1} precision={0} inputMode="numeric" defaultValue={expense?.amount} required /></Field>
      </div>
      <Field label="To‘lov usuli"><Segmented size="small" block className="expense-payment-method" aria-label="To‘lov usuli" value={method} onChange={setMethod} options={Object.entries(payMethods).map(([value, label]) => ({ value, label }))} /></Field>
      <Field label="Izoh"><FormTextArea size="small" name="note" rows="2" maxLength="600" defaultValue={expense?.note} /></Field>
      <FormActions request={request} onCancel={onClose} disabled={!category} label="Xarajatni saqlash" />
    </form></ConfigProvider>
  </Modal>;
}

export function ExpensesPage() {
  const { user } = useAuth();
  const [notify, notificationHolder] = notification.useNotification();
  const [filters, setFilters] = useState({ from: '', to: '', category: '', method: '' });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [remove] = useDeleteExpenseMutation();
  const deleteRequest = useRequest();
  const validPeriod = !filters.from || !filters.to || filters.from <= filters.to;
  const query = useExpensesQuery({ from: filters.from || undefined, to: filters.to || undefined, limit: 500 }, { skip: !validPeriod });
  const expenses = validPeriod && Array.isArray(query.currentData) ? query.currentData : [];
  const categories = [...new Set(expenses.map((row) => row.category).filter(Boolean).concat(filters.category || []))].sort((a, b) => a.localeCompare(b, 'uz'));
  const term = search.trim().toLocaleLowerCase();
  const shown = rankSearchResults(expenses.filter((row) => (!filters.category || row.category === filters.category) && (!filters.method || row.method === filters.method)
    && [row.title, row.category, row.actorName, row.sellerName, row.updatedByName, row.note].filter(Boolean).some((value) => value.toLocaleLowerCase().includes(term))), search, row => row.title);
  const pageSize = 20;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(shown.length / pageSize)));
  const pageRows = shown.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const loading = query.isFetching;
  const summaryValue = (value) => loading || query.isError || !validPeriod ? '—' : value;
  const hasFilters = Boolean(search || Object.values(filters).some(Boolean));
  function setFilter(key, value) {
    setFilters((previous) => ({ ...previous, [key]: value }));
    setPage(1);
  }
  const filterControls = () => <>
    <Field label="Toifa" className="product-filter"><Select size="small" value={filters.category} onChange={(event) => setFilter('category', event.target.value)}><option value="">Barcha toifalar</option>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</Select></Field>
    <Field label="To‘lov usuli" className="product-filter"><Select size="small" value={filters.method} onChange={(event) => setFilter('method', event.target.value)}><option value="">Barchasi</option>{Object.entries(payMethods).map(([method, label]) => <option key={method} value={method}>{label}</option>)}</Select></Field>
    <Field label="Sana oralig‘i" className="product-filter expenses-date-filter"><DatePicker.RangePicker size="small" locale={calendarLocale} format="DD.MM.YYYY" placeholder={['Dan', 'Gacha']} aria-label="Xarajat sanalari oralig‘i" inputReadOnly allowClear classNames={{ popup: { root: 'expenses-calendar' } }}
      value={filters.from && filters.to ? [dayjs(filters.from).locale('uz-latn'), dayjs(filters.to).locale('uz-latn')] : null}
      onChange={(value) => { setFilters((previous) => ({ ...previous, from: value?.[0]?.format('YYYY-MM-DD') || '', to: value?.[1]?.format('YYYY-MM-DD') || '' })); setPage(1); }} /></Field>
  </>;
  return <div className="commerce-stack expenses-workspace">
    {notificationHolder}
    <Notice>{deleteRequest.error}</Notice>
    <div className="commerce-summary expenses-summary" aria-busy={loading}>
      <Stat icon={Wallet} label="Jami xarajat" className="expense-stat expense-stat--purple">{summaryValue(money(sum(shown, (row) => row.amount)))}</Stat>
      <Stat icon={ReceiptText} label="Xarajatlar soni" className="expense-stat expense-stat--blue">{summaryValue(`${qty(shown.length)} ta`)}</Stat>
      <Stat icon={Banknote} label="Naqd to‘lovlar" className="expense-stat expense-stat--green">{summaryValue(money(sum(shown.filter((row) => row.method === 'cash'), (row) => row.amount)))}</Stat>
      <Stat icon={CreditCard} label="Karta va o‘tkazma" className="expense-stat expense-stat--amber">{summaryValue(money(sum(shown.filter((row) => row.method === 'card' || row.method === 'transfer'), (row) => row.amount)))}</Stat>
    </div>
    <Panel className="commerce-stack expenses-panel">
      <div className="product-filter-bar expenses-filter-bar">
        <SearchBox value={search} onChange={(value) => { setSearch(value); setPage(1); }} placeholder="Xarajat, xodim yoki izoh" />
        <div className="expenses-desktop-filters">{filterControls()}</div>
        <Button className="btn-sm expenses-filter-trigger" variant="secondary" aria-label="Filtrlarni ochish" onClick={() => setFiltersOpen(true)}><ListFilter size={18} /></Button>
        <Button className="btn-sm expenses-add" onClick={() => setAdding(true)}><Plus size={16} /> Yangi xarajat</Button>
      </div>
      {!validPeriod && <Notice>Tugash sanasi boshlanish sanasidan oldin bo‘lishi mumkin emas.</Notice>}
      {validPeriod && <DataBlock query={{ ...query, isLoading: loading }} rows={shown} empty="Xarajat topilmadi" detail={hasFilters ? 'Qidiruv yoki filtrlarni o‘zgartirib ko‘ring.' : 'Yangi xarajat tugmasi orqali birinchi yozuvni kiriting.'}><DataTable caption="Xarajatlar ro‘yxati" rows={pageRows} columns={[
        { key: 'title', label: 'Xarajat', render: (row) => <div className="expense-title"><strong>{row.title}</strong></div> },
        { key: 'category', label: 'Toifa', render: (row) => <Badge className="expense-category">{row.category}</Badge> },
        { key: 'amount', label: 'Summa', align: 'end', render: (row) => <strong className="expense-amount">{number(row.amount)}</strong> },
        { key: 'method', label: 'To‘lov usuli', render: (row) => <Badge className={`expense-method expense-method--${row.method}`}>{payMethods[row.method] ?? row.method}</Badge> },
        { key: 'createdAt', label: 'Sana', render: (row) => dateTimeNumeric(row.createdAt) },
        { key: 'actor', label: 'Kiritgan xodim', render: (row) => row.actorName || row.sellerName || '—' },
        { key: 'note', label: 'Izoh', render: (row) => <div className="expense-note">{row.note || '—'}</div> },
        { key: 'actions', label: 'Amallar', render: (row) => (user.role === 'admin' || idOf(row.seller) === user._id) && <div className="commerce-actions">
          <TableAction action="edit" label="Tahrirlash" disabled={deleteRequest.busy} onClick={() => setEditing(row)} />
          <TableAction action="delete" label="O‘chirish" className="expense-delete" disabled={deleteRequest.busy} onClick={() => { setDeleting(row); setDeleteReason(''); }} />
        </div> },
      ]} /></DataBlock>}
      <div className="expenses-footer">
        <span>{!loading && !query.isError && validPeriod ? `${qty(shown.length)} ta xarajat · Kartalar filtrlangan ro‘yxat bo‘yicha` : 'Xarajatlar ro‘yxati'}{expenses.length === 500 && ' · So‘nggi 500 ta yozuv, davrni qisqartirib ko‘ring'}</span>
        {hasFilters && <Button variant="secondary" className="btn-sm" onClick={() => { setSearch(''); setFilters({ from: '', to: '', category: '', method: '' }); setPage(1); }}><RotateCcw size={14} /> Filtrlarni tozalash</Button>}
      </div>
      {validPeriod && !loading && !query.isError && shown.length > pageSize && <Pagination size="small" current={currentPage} pageSize={pageSize} total={shown.length} onChange={setPage} showSizeChanger={false} />}
    </Panel>
    {filtersOpen && <Modal title="Xarajat filtrlari" className="expenses-filter-modal" onClose={() => setFiltersOpen(false)}><div className="expenses-modal-filters">{filterControls()}<Button onClick={() => setFiltersOpen(false)}>Natijalarni ko‘rish</Button></div></Modal>}
    {adding && <ExpenseModal categories={categories} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); notify.success({ message: 'Xarajat saqlandi.' }); }} />}
    {editing && <ExpenseModal expense={editing} categories={categories} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); notify.success({ message: 'Xarajat yangilandi.' }); }} />}
    {deleting && <Modal title="Xarajatni o‘chirish" onClose={() => setDeleting(null)} busy={deleteRequest.busy}><div className="commerce-stack"><p>{deleting.title} — {money(deleting.amount)}. O‘chirish sababini kiriting.</p><Field label="O‘chirish sababi"><FormTextArea value={deleteReason} onChange={(event) => setDeleteReason(event.target.value)} rows={3} maxLength={600} autoFocus /></Field><Notice>{deleteRequest.error}</Notice><div className="commerce-actions"><Button variant="secondary" onClick={() => setDeleting(null)}>Bekor qilish</Button><Button disabled={deleteRequest.busy || !deleteReason.trim()} onClick={() => deleteRequest.run(remove, { id: deleting._id, body: { expectedRevision: deleting.revision ?? 0, reason: deleteReason.trim() } }, { onSuccess: () => { setDeleting(null); setDeleteReason(''); notify.success({ message: 'Xarajat o‘chirildi.' }); } })}>O‘chirish</Button></div></div></Modal>}
  </div>;
}

export function CampaignModal({ products, campaign, initialProduct, onClose, onSaved }) {
  const [add] = useAddCampaignMutation();
  const [edit] = useEditCampaignMutation();
  const [selected, setSelected] = useState((campaign?.products ?? (initialProduct ? [initialProduct] : [])).map(idOf));
  const [timed, setTimed] = useState(Boolean(campaign?.endAt));
  const [startInput, setStartInput] = useState(() => campaign ? tashkentInput(campaign.startAt) : dateInputAt(localDay(), '00:00'));
  const [endInput, setEndInput] = useState(() => campaign?.endAt ? tashkentInput(campaign.endAt) : dateInputAt(localDay(), '23:59'));
  const [search, setSearch] = useState('');
  const request = useRequest();
  const [validation, setValidation] = useState('');
  const productIds = initialProduct ? [idOf(initialProduct)] : selected;
  const shown = rankSearchResults(products.filter((product) => productMatches(product, search) && (product.active !== false || selected.includes(product._id))), search);
  function toggle(id) {
    setSelected((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]);
  }
  function save(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const startAt = tashkentIso(startInput);
    const endAt = timed ? tashkentIso(endInput) : null;
    if (!startAt || (timed && (!endAt || endAt <= startAt))) {
      setValidation('Tugash vaqti boshlanish vaqtidan keyin bo‘lishi kerak.');
      return;
    }
    setValidation('');
    const selectedProducts = initialProduct ? [initialProduct] : products.filter((product) => productIds.includes(idOf(product)));
    const missingSize = selectedProducts.find((product) => product.unit !== 'm2' && (!(Number(product.width) > 0) || (product.unit !== 'metr' && !(Number(product.length) > 0))));
    if (missingSize) {
      setValidation(`${missingSize.name} o‘lchamini kiriting: aksiya bonusini m² bo‘yicha hisoblash uchun en${missingSize.unit === 'metr' ? '' : ' va bo‘y'} kerak.`);
      return;
    }
    const body = {
      name: campaign?.name || `${selectedProducts.map((product) => product.name).join(', ') || 'Mahsulot'} aksiyasi`.slice(0, 120), products: productIds,
      discountPercent: Number(data.get('discountPercent')), startAt, endAt, active: data.has('active'),
    };
    request.run(campaign ? edit : add, campaign ? { id: campaign._id, body } : body, { onSuccess: onSaved });
  }
  return <Modal title={campaign ? 'Aksiyani tahrirlash' : initialProduct ? 'Mahsulotni aksiyaga qo‘yish' : 'Yangi aksiya'} draftId={campaign?._id ?? initialProduct?._id} wide onClose={onClose} busy={request.busy}>
    <form className="commerce-form campaign-form" onSubmit={save}>
      <div className="form-grid">
        <Field label="Chegirma (%)"><FormInput name="discountPercent" type="number" required autoFocus min="0" max="100" step="0.01" inputMode="decimal" defaultValue={campaign?.discountPercent ?? 0} /></Field>
        <Field label="Boshlanishi"><DatePicker aria-label="Boshlanishi" locale={calendarLocale} format="DD.MM.YYYY HH:mm" showTime={{ format: 'HH:mm' }} allowClear={false} value={startInput ? dayjs(startInput).locale('uz-latn') : null} onChange={(value) => { setStartInput(value?.format('YYYY-MM-DDTHH:mm') ?? ''); setValidation(''); }} /></Field>
        <Field label="Aksiya muddati"><Segmented block value={timed ? 'timed' : 'manual'} onChange={(value) => { setTimed(value === 'timed'); setValidation(''); }} options={[{ value: 'manual', label: 'O‘chirilguncha' }, { value: 'timed', label: 'Belgilangan vaqtgacha' }]} /></Field>
        {timed && <Field label="Tugashi"><DatePicker aria-label="Tugashi" locale={calendarLocale} format="DD.MM.YYYY HH:mm" showTime={{ format: 'HH:mm' }} allowClear={false} value={endInput ? dayjs(endInput).locale('uz-latn') : null} onChange={(value) => { setEndInput(value?.format('YYYY-MM-DDTHH:mm') ?? ''); setValidation(''); }} /></Field>}
      </div>
      {initialProduct ? <div className="commerce-stack">
        <strong>Aksiyadagi mahsulot</strong>
        <div className="commerce-product-cell"><div className="commerce-product-thumb"><ProductImage product={initialProduct} /></div><div><strong>{initialProduct.name}</strong><span className="commerce-mini-label">{productSize(initialProduct)}</span></div></div>
      </div> : <>
        <div className="commerce-cart-heading"><strong>Aksiyadagi gilamlar</strong><Badge>{selected.length} ta tanlandi</Badge></div>
        <SearchBox value={search} onChange={setSearch} placeholder="Gilam nomi yoki artikuli" />
        <div className="commerce-checkbox-list">
          {shown.length ? shown.map((product) => <label className="commerce-check" key={product._id}><FormInput type="checkbox" checked={selected.includes(product._id)} onChange={() => toggle(product._id)} /><div className="commerce-product-thumb"><ProductImage product={product} /></div><span>{product.name}{productSize(product) ? ` · ${productSize(product)}` : ''}</span></label>) : <p className="commerce-mini-label">Mahsulot topilmadi.</p>}
        </div>
      </>}
      <label className="commerce-check"><FormInput name="active" type="checkbox" defaultChecked={campaign?.active ?? true} /><span>Aksiya faol bo‘lsin</span></label>
      <Notice>{validation}</Notice>
      <FormActions request={request} onCancel={onClose} label="Aksiyani saqlash" disabled={productIds.length === 0 || productIds.length > 200} />
    </form>
  </Modal>;
}

function campaignState(campaign) {
  if (!campaign.active) return <Badge>O‘chirilgan</Badge>;
  if (activeAt(campaign)) return <Badge tone="success">Amalda</Badge>;
  if (new Date(campaign.startAt) > new Date()) return <Badge tone="warning">Rejalashtirilgan</Badge>;
  return <Badge>Tugagan</Badge>;
}
function CampaignPrice({ category, area }) {
  const oldUnitPrice = Number(category?.squareMeterPrice);
  const newUnitPrice = Number(category?.promotionSquareMeterPrice);
  if (category?.promotionSquareMeterPrice == null || !(newUnitPrice >= 0) || !Number.isFinite(area) || area <= 0) return null;
  const oldPrice = category?.squareMeterPrice != null && oldUnitPrice > newUnitPrice ? Math.round(oldUnitPrice * area) : null;
  const newPrice = Math.round(newUnitPrice * area);
  const discount = oldPrice != null ? Math.round((1 - newUnitPrice / oldUnitPrice) * 100) : null;
  return <div className="campaign-card-pricing">
    <div className="campaign-price-main"><div className="campaign-price-values">{oldPrice != null && <s className="campaign-price-old">{qty(oldPrice)} so‘m</s>}<div className="campaign-card-total"><strong>{qty(newPrice)}</strong><span>so‘m</span></div></div>{discount != null && <span className="campaign-discount-seal" aria-label={`${discount} foiz chegirma`}>−{discount}%</span>}</div>
  </div>;
}

export function CampaignsPage() {
  const { user } = useAuth();
  const admin = user.role === 'admin';
  const query = useCampaignsQuery();
  const products = useProductsQuery();
  const categories = usePriceCatalogQuery();
  const [changeCampaign] = useEditCampaignMutation();
  const toggleRequest = useRequest();
  const [tab, setTab] = useState('gallery');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [unitFilter, setUnitFilter] = useState('');
  const [stockFilter, setStockFilter] = useState('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [pieceSource, setPieceSource] = useState(null);
  const [selectingPiece, setSelectingPiece] = useState(false);
  const [success, setSuccess] = useState('');
  const campaigns = rowsOrEmpty(query);
  useCampaignClock(campaigns);
  const active = campaigns.filter((campaign) => activeAt(campaign));
  const items = [...new Map(active.flatMap((campaign) => (campaign.products ?? []).filter((product) => typeof product === 'object' && product.active !== false && product.promotionPiece).map((product) => [product._id, byId(rowsOrEmpty(products), product._id) ?? product]))).values()];
  const categoryFor = product => (categories.data ?? []).find(item => item._id === product.category);
  const shown = rankSearchResults(items.filter(product => {
    const category = categoryFor(product);
    const term = search.trim().toLocaleLowerCase();
    return (!term || productMatches(product, search) || category?.name?.toLocaleLowerCase().includes(term))
      && (!categoryFilter || product.category === categoryFilter)
      && (!unitFilter || product.unit === unitFilter)
      && (stockFilter === 'all' || (stockFilter === 'available' ? productStock(product) > 0 : productStock(product) <= 0));
  }), search);
  const galleryFilters = () => <>
    <AntSelect size="small" showSearch optionFilterProp="label" value={categoryFilter} onChange={setCategoryFilter} aria-label="Aksiya kategoriyasi" options={[{ value: '', label: 'Barcha kategoriyalar' }, ...(categories.data ?? []).map(item => ({ value: item._id, label: item.name }))]} />
    <AntSelect size="small" value={unitFilter} onChange={setUnitFilter} aria-label="Mahsulot turi" options={[{ value: '', label: 'Barcha turlar' }, { value: 'dona', label: 'Donali' }, { value: 'metr', label: 'Rulonli' }]} />
    <AntSelect size="small" value={stockFilter} onChange={setStockFilter} aria-label="Aksiya qoldig‘i" options={[{ value: 'all', label: 'Barcha qoldiqlar' }, { value: 'available', label: 'Mavjud' }, { value: 'empty', label: 'Tugagan' }]} />
  </>;
  return <div className="commerce-stack campaigns-page">
    <Notice kind="success">{success}</Notice>
    <Notice>{toggleRequest.error}</Notice>
    {admin && <div className="commerce-tabs" aria-label="Aksiya bo‘limlari">
      <button type="button" className="commerce-tab" aria-pressed={tab === 'gallery'} onClick={() => setTab('gallery')}>Aksiya galereyasi</button>
      <button type="button" className="commerce-tab" aria-pressed={tab === 'manage'} onClick={() => setTab('manage')}>Aksiyalarni boshqarish</button>
    </div>}
    {tab === 'gallery' ? <Panel className="commerce-stack">
      <div className="campaign-gallery-toolbar"><SearchBox value={search} onChange={setSearch} placeholder="Mahsulot yoki kategoriyani qidiring" /><div className="campaign-gallery-desktop-filters">{galleryFilters()}</div><Button className="campaign-gallery-filter-trigger" variant="secondary" aria-label="Aksiya filtrlarini ochish" onClick={() => setFiltersOpen(true)}><ListFilter size={16} /></Button>{admin && <Button className="btn-sm" onClick={() => { setSuccess(''); setSelectingPiece(true); }}><Plus size={15} /> Qoldiqni aksiyaga o‘tkazish</Button>}</div>
      <DataBlock query={{ ...query, isLoading: query.isLoading || products.isLoading || categories.isLoading, isError: query.isError || products.isError || categories.isError, error: query.error ?? products.error ?? categories.error, refetch: () => { query.refetch(); products.refetch(); categories.refetch(); } }} rows={shown} empty="Aksiyadagi gilam topilmadi"><div className="commerce-product-grid commerce-gallery">{shown.map((product) => {
        const campaign = campaignFor(product, active);
        const category = categoryFor(product);
        const imageSource = product.image?.startsWith('product-images/') ? `${apiBase}/${product.image}` : product.image;
        const length = product.unit === 'metr' ? productStock(product) : Number(product.length);
        const area = Number(product.width) * length;
        return <article key={product._id} className="commerce-product-card">
          <div className="commerce-product-card-media">{imageSource && <div className="campaign-card-image-backdrop" style={{ backgroundImage: `url(${JSON.stringify(imageSource)})` }} aria-hidden="true" />}{imageSource ? <Image src={imageSource} alt={`${product.name} rasmi`} /> : <ProductImage product={product} />}<div className="commerce-product-card-badges"><Badge tone="warning"><BadgePercent size={13} /> Aksiya</Badge></div></div>
          <div className="commerce-product-card-body"><div className="campaign-card-head"><strong>{product.name} · {category?.name ?? 'Belgilanmagan'}</strong><span className="campaign-card-size">{product.width && length ? `${qty(product.width)} × ${qty(length)} m · ${qty(area)} m²` : 'O‘lcham ko‘rsatilmagan'}</span></div>
            <CampaignPrice category={category} area={area} />
            {user.role !== 'warehouse' && productStock(product) > 0 && category?.promotionSquareMeterPrice != null && <Link to={`/sotuv/yangi?tab=campaign&savat=${encodeURIComponent(product._id)}`} className="btn campaign-price-action"><ShoppingCart size={17} aria-hidden="true" /> AKSIYA</Link>}
          </div>
        </article>;
      })}</div></DataBlock>
    </Panel> : <Panel title="Barcha aksiyalar" actions={admin && <Button className="btn-sm" onClick={() => { setSuccess(''); setSelectingPiece(true); }}><Plus size={15} /> Qoldiqni aksiyaga o‘tkazish</Button>}>
      <DataBlock query={query} rows={campaigns.filter((row) => row.products?.some((product) => product?.promotionPiece))} empty="Aksiya yaratilmagan"><DataTable rows={campaigns.filter((row) => row.products?.some((product) => product?.promotionPiece))} columns={[
        { key: 'name', label: 'Aksiya', render: (row) => <div><strong>{row.name}</strong>{row.description && <span className="commerce-mini-label">{row.description}</span>}</div> },
        { key: 'products', label: 'Mahsulotlar', render: (row) => qty(row.products?.length) }, { key: 'price', label: 'Aksiya narxi', render: (row) => `${money(promotionPrice(row.products?.[0], (categories.data ?? []).find((item) => item._id === row.products?.[0]?.category)))} / m²` },
        { key: 'startAt', label: 'Muddat', render: (row) => <>{dateTime(row.startAt)}<span className="commerce-mini-label">{row.endAt ? `${dateTime(row.endAt)} gacha` : 'O‘chirilguncha'}</span></> },
        { key: 'status', label: 'Holat', render: campaignState }, { key: 'actions', label: 'Amallar', render: (row) => <div className="commerce-actions"><Button variant="secondary" className="btn-sm" disabled={toggleRequest.busy} onClick={() => toggleRequest.run(changeCampaign, { id: row._id, body: { active: !row.active } }, { onSuccess: () => setSuccess(row.active ? 'Aksiya o‘chirildi.' : 'Aksiya yoqildi.') })}>{row.active ? 'O‘chirish' : 'Yoqish'}</Button></div> },
      ]} /></DataBlock>
    </Panel>}
    {filtersOpen && <Modal title="Aksiya filtrlari" className="campaign-gallery-filter-modal" onClose={() => setFiltersOpen(false)}><div className="commerce-stack">{galleryFilters()}<div className="commerce-actions"><Button variant="secondary" onClick={() => { setCategoryFilter(''); setUnitFilter(''); setStockFilter('all'); }}>Tozalash</Button><Button onClick={() => setFiltersOpen(false)}>Natijalarni ko‘rish</Button></div></div></Modal>}
    {editing && <CampaignModal products={rowsOrEmpty(products)} campaign={editing._id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setTab('manage'); setSuccess('Aksiya saqlandi.'); }} />}
    {selectingPiece && <Modal title="Mahsulotni tanlang" onClose={() => setSelectingPiece(false)}><div className="commerce-stack"><SearchBox value={search} onChange={setSearch} placeholder="Mahsulot qidiring" /><div className="commerce-checkbox-list">{rankSearchResults(rowsOrEmpty(products).filter((product) => !product.promotionPiece && product.active !== false && ['dona', 'metr'].includes(product.unit) && productStock(product) > 0 && productMatches(product, search)), search).map((product) => <Button key={product._id} variant="secondary" onClick={() => { setPieceSource(product); setSelectingPiece(false); }}>{product.name} · {qty(productStock(product))} {product.unit === 'metr' ? 'm' : 'dona'} qoldiq</Button>)}</div></div></Modal>}
    {pieceSource && <PromotionPieceModal product={pieceSource} onClose={() => setPieceSource(null)} onSaved={() => { setPieceSource(null); setSuccess('Mahsulot qoldig‘i aksiyaga o‘tkazildi.'); }} />}
  </div>;
}

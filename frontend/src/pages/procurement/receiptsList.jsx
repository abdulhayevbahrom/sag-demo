import 'dayjs/locale/uz-latn';
import { SearchSelect as AntSelect } from '../../search-ranking.jsx';
import { useState } from 'react';
import { ConfigProvider, DatePicker, message, Segmented } from 'antd';
import dayjs from 'dayjs';
import { Download, Eye, ListFilter } from 'lucide-react';
import { useAuth } from '../../auth.js';
import { downloadApi } from '../../api.js';
import { Button, dateLong, Field, money, number, TableAction } from '../../ui.jsx';
import { usePriceCatalogQuery } from '../priceCatalogApi.js';
import { DataBlock, DataTable, FormActions, Modal, Notice, prettyUnit, areaLabel, qty, rowsOrEmpty, SearchBox, useRequest } from '../commerceShared.jsx';
import { useSupplierOptionsQuery, useReceiptDocumentsQuery, useReceiptProductsQuery, useLegacyReceiptsQuery, useImportLegacyReceiptMutation, useExchangeRateQuery } from '../procurementApi.js';
import { Pager, SearchSelect, Summary, calendarLocale, dollars, kinds, receiptUnitPrice, receiptUsd, supplierLabel, useSearchPage } from './shared.jsx';
import { ReceiptDetails, ReceiptEditForm } from './receiptEdit.jsx';
import { ReceiptForm } from './receiptCreate.jsx';

function LegacyImportModal({ receipt, onClose, onSaved }) {
  const [kind, setKind] = useState('purchase');
  const [supplier, setSupplier] = useState('');
  const query = useSupplierOptionsQuery();
  const [importReceipt] = useImportLegacyReceiptMutation();
  const request = useRequest();
  return <Modal title="Avvalgi kirimni hisobga o‘tkazish" onClose={onClose} busy={request.busy}>
    <form className="commerce-form procurement-form" onSubmit={event => { event.preventDefault(); request.run(importReceipt, { id: receipt._id, body: { kind, supplier: kind === 'purchase' ? supplier : undefined } }, { idempotent: true, onSuccess: onSaved }); }}>
      <Notice kind="info">Ombor qoldig‘i o‘zgarmaydi. Avvalgi to‘lovlar qayta pul yechmasdan hisobga olinadi. Bu kirimni yetkazib beruvchining boshlang‘ich qarziga ham qo‘shmagan bo‘lishingiz kerak.</Notice>
      <strong>{receipt.product?.name ?? receipt.productName ?? 'Mahsulot'}</strong><Summary items={[["Kirim qiymati", receipt.totalCost], ['Avval to‘langan', receipt.paidAmount]]} />
      <Segmented block value={kind} onChange={setKind} options={[{ value: 'purchase', label: 'Xarid' }, { value: 'production', label: 'O‘z ishlab chiqarishi', disabled: receipt.paidAmount > 0 }]} />
      {kind === 'purchase' && <Field label="Yetkazib beruvchi"><SearchSelect value={supplier} onChange={setSupplier} options={rowsOrEmpty(query).map(item => ({ value: item._id, label: item.name }))} loading={query.isLoading} label="Yetkazib beruvchi" /></Field>}
      <FormActions request={request} onCancel={onClose} label="Hisobga o‘tkazish" disabled={kind === 'purchase' && !supplier} />
    </form>
  </Modal>;
}

function LegacyList() {
  const [page, setPage] = useState(1);
  const query = useLegacyReceiptsQuery({ page });
  const [selected, setSelected] = useState(null);
  return <div className="commerce-stack">
    <Notice kind="info">Eski kirimlar manbasi tekshirilmaguncha yangi yetkazib beruvchi qarzlariga qo‘shilmaydi. Har birini xarid yoki o‘z ishlab chiqarishi sifatida belgilang.</Notice>
    <DataBlock query={query} rows={query.data?.items} empty="Barcha avvalgi kirimlar ko‘rib chiqilgan."><DataTable rows={query.data?.items ?? []} columns={[
      { key: 'createdAt', label: 'Sana', render: row => dateLong(row.receivedAt ?? row.createdAt) }, { key: 'product', label: 'Mahsulot', render: row => row.product?.name ?? row.productName ?? '—' },
      { key: 'supplier', label: 'Avvalgi manba', render: row => row.supplier || 'Ko‘rsatilmagan' }, { key: 'quantity', label: 'Miqdor', render: row => qty(row.quantity) },
      { key: 'totalCost', label: 'Qiymat', render: row => row.totalCost == null ? 'Ma’lumot yo‘q' : money(row.totalCost) }, { key: 'actions', label: 'Amallar', render: row => <TableAction label="Ko‘rib chiqish" onClick={() => setSelected(row)} /> },
    ]} /></DataBlock><Pager query={query} onChange={setPage} />
    {selected && <LegacyImportModal receipt={selected} onClose={() => setSelected(null)} onSaved={() => setSelected(null)} />}
  </div>;
}

function ReceiptProductsTab() {
  const search = useSearchPage();
  const [dateRange, setDateRange] = useState(null);
  const [category, setCategory] = useState('');
  const [kind, setKind] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const categoriesQuery = usePriceCatalogQuery();
  const query = useReceiptProductsQuery({ ...search.params, category, kind, from: dateRange?.[0]?.format('YYYY-MM-DD'), to: dateRange?.[1]?.format('YYYY-MM-DD') });
  const filterControls = () => <>
    <DatePicker.RangePicker value={dateRange} onChange={value => { setDateRange(value); search.setPage(1); }} locale={calendarLocale} format="DD.MM.YYYY" placeholder={['Boshlanish sanasi', 'Tugash sanasi']} aria-label="Mahsulot kirim sanalari oralig‘i" allowClear inputReadOnly />
    <AntSelect value={category} onChange={value => { setCategory(value); search.setPage(1); }} showSearch optionFilterProp="label" options={[{ value: '', label: 'Barcha kategoriyalar' }, ...(categoriesQuery.data ?? []).map(item => ({ value: item._id, label: item.name }))]} aria-label="Mahsulot kategoriyasi" />
    <AntSelect value={kind} onChange={value => { setKind(value); search.setPage(1); }} options={[{ value: '', label: 'Barcha kirim turlari' }, ...Object.entries(kinds).map(([value, label]) => ({ value, label }))]} aria-label="Mahsulot kirim turi" />
  </>;
  return <section className="receipt-history" aria-label="Kirim qilingan mahsulotlar jadvali">
    <div className="receipt-history-filters receipt-products-filters"><SearchBox value={search.search} onChange={search.setSearch} placeholder="Nomi, kategoriya, o‘lcham yoki rang" />
      <div className="receipt-history-desktop-filters">{filterControls()}</div>
      <Button className="btn-sm receipt-history-filter-trigger" variant="secondary" aria-label="Mahsulot filtrlarini ochish" onClick={() => setFiltersOpen(true)}><ListFilter size={18} /></Button></div>
    <div className="receipt-products-table"><DataBlock query={{ ...query, isLoading: search.search !== search.params.search || query.isFetching }} rows={query.data?.items} empty="Kirim qilingan mahsulot topilmadi."><DataTable rows={query.data?.items ?? []} columns={[
      { key: 'receivedAt', label: 'Sana', render: row => dayjs(row.receivedAt).format('DD.MM.YYYY') },
      { key: 'category', label: 'Kategoriya', render: row => row.categoryName ?? '—' },
      { key: 'name', label: 'Mahsulot', render: row => <strong>{row.name}</strong> },
      { key: 'color', label: 'Rangi', render: row => row.color || '—' },
      { key: 'width', label: 'Eni', render: row => row.width ? qty(row.width) : '—' },
      { key: 'dimensionSeparator', label: '', render: row => row.width && (row.unit === 'metr' ? row.quantity : row.length) ? '×' : '' },
      { key: 'length', label: 'Bo‘yi', render: row => row.unit === 'metr' ? qty(row.quantity) : row.length ? qty(row.length) : '—' },
      { key: 'quantity', label: 'Miqdor', render: row => row.unit === 'metr' ? '1 rulon' : row.unit === 'kg' ? `${Math.round(row.quantity / (row.baleWeight || row.quantity))} to‘y · ${qty(row.quantity)} kg` : `${qty(row.quantity)} ${prettyUnit(row.unit)}` },
      { key: 'area', label: 'Jami kelgan m²', render: row => areaLabel(row, row.quantity) || '—' },
      { key: 'unitCost', label: 'Xarid narxi', render: row => row.kind !== 'purchase' || row.originalCost == null ? '—' : row.currency === 'USD' ? `${dollars(receiptUnitPrice(row, row.originalCost, row.kind))} / ${row.unit === 'metr' ? 'm' : 'dona'}` : `${number(row.originalCost)} so‘m / kg` },
    ]} /></DataBlock></div>
    <Pager query={query} onChange={search.setPage} />
    {filtersOpen && <Modal title="Mahsulot filtrlari" className="receipt-history-filter-modal" onClose={() => setFiltersOpen(false)}><div className="receipt-history-modal-filters">{filterControls()}<Button onClick={() => setFiltersOpen(false)}>Natijalarni ko‘rish</Button></div></Modal>}
  </section>;
}

export function ReceiptsPage() {
  const { token } = useAuth();
  const [messageApi, messageHolder] = message.useMessage();
  const search = useSearchPage();
  const [kind, setKind] = useState('');
  const [dateRange, setDateRange] = useState(null);
  const [paymentStatus, setPaymentStatus] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tab, setTab] = useState('create');
  const rateQuery = useExchangeRateQuery(undefined, { skip: tab !== 'documents' && tab !== 'create' });
  const [busy, setBusy] = useState(false);
  const [exportError, setExportError] = useState('');
  const [selected, setSelected] = useState(null);
  const [editing, setEditing] = useState(null);
  const query = useReceiptDocumentsQuery({ ...search.params, kind, paymentStatus, from: dateRange?.[0]?.format('YYYY-MM-DD'), to: dateRange?.[1]?.format('YYYY-MM-DD') });
  const summary = query.data?.summary ?? [];
  function exportFilteredReceipts() {
    const params = new URLSearchParams();
    if (dateRange?.[0]) params.set('from', dateRange[0].format('YYYY-MM-DD'));
    if (dateRange?.[1]) params.set('to', dateRange[1].format('YYYY-MM-DD'));
    if (kind) params.set('kind', kind);
    if (paymentStatus) params.set('paymentStatus', paymentStatus);
    if (search.search) params.set('search', search.search);
    const period = `${dateRange?.[0]?.format('YYYY-MM-DD') || 'boshi'}-${dateRange?.[1]?.format('YYYY-MM-DD') || 'hozir'}`;
    downloadApi(`procurement/receipts/export?${params}`, token, `Gilam-kirimlar-${period}.xlsx`).catch(error => setExportError(error.message));
  }
  const filterControls = () => <>
    <DatePicker.RangePicker value={dateRange} onChange={value => { setDateRange(value); search.setPage(1); }} locale={calendarLocale} format="DD.MM.YYYY" placeholder={['Boshlanish sanasi', 'Tugash sanasi']} aria-label="Kirim sanalari oralig‘i" allowClear inputReadOnly />
    <AntSelect value={kind} onChange={value => { setKind(value); search.setPage(1); }} options={[{ value: '', label: 'Barcha kirimlar' }, ...Object.entries(kinds).map(([value, label]) => ({ value, label }))]} aria-label="Kirim turi" />
    <AntSelect value={paymentStatus} onChange={value => { setPaymentStatus(value); search.setPage(1); }} options={[{ value: '', label: 'Barcha to‘lov holatlari' }, { value: 'unpaid', label: 'To‘lanmagan' }, { value: 'partial', label: 'Qisman to‘langan' }, { value: 'paid', label: 'To‘liq to‘langan' }]} aria-label="To‘lov holati" />
    <Button variant="secondary" onClick={exportFilteredReceipts}><Download size={16} /> Yuklab olish</Button>
  </>;
  return <ConfigProvider componentSize="small"><div className="commerce-stack receipt-workspace">
    {messageHolder}
    <Notice>{exportError}</Notice>
    <div className="commerce-stack"><div className="commerce-tabs" aria-label="Kirim bo‘limlari">
      <button type="button" className="commerce-tab" aria-pressed={tab === 'create' && !editing} disabled={busy} onClick={() => { setEditing(null); setTab('create'); }}>Kirim qilish</button>
      <button type="button" className="commerce-tab" aria-pressed={tab === 'products' && !editing} disabled={busy} onClick={() => { setEditing(null); setTab('products'); }}>Kirim mahsulotlari</button>
      <button type="button" className="commerce-tab" aria-pressed={tab === 'documents' && !editing} disabled={busy} onClick={() => { setEditing(null); setTab('documents'); }}>Kirim tarixi</button>
      {tab === 'create' && !editing && <div className="receipt-rate-chip" role="status" aria-label="Dollar kursi">{rateQuery.data ? <>1 USD = <strong>{number(rateQuery.data.rate)}</strong> so‘m</> : rateQuery.isError || rateQuery.isUninitialized ? <>Dollar kursi yuklanmadi <button type="button" onClick={rateQuery.refetch}>Qayta urinish</button></> : 'Dollar kursi yuklanmoqda…'}</div>}
    </div>
      {editing ? <ReceiptEditForm key={editing._id} document={editing} onCancel={() => { setEditing(null); setTab('documents'); }} onSaved={() => { messageApi.success(`${editing.number} — kirim yangilandi.`); setEditing(null); setTab('documents'); }} /> : tab === 'create' ? <ReceiptForm onBusyChange={setBusy} onClose={() => setTab('documents')} onSaved={data => { messageApi.success(`${data.number} — kirim saqlandi.`); }} /> : tab === 'products' ? <ReceiptProductsTab /> : <>
        <Summary currency={false} usdRate={rateQuery.data?.rate ?? 0} items={[
          ['O‘z ishlab chiqarishidan', summary.find(row => row._id === 'production')?.total ?? 0, null, 'production'],
          ['Xariddan kirim', summary.find(row => row._id === 'purchase')?.total ?? 0, null, 'purchase'],
          ['To‘lanmagan qarz', summary.find(row => row._id === 'purchase')?.outstanding ?? 0, null, 'debt'],
        ]} />
        <section className="receipt-history" aria-label="Kirim tarixi jadvali">
        <div className="receipt-history-filters"><SearchBox value={search.search} onChange={search.setSearch} loading={search.search !== search.params.search || query.isFetching} placeholder="Hujjat, kategoriya, yetkazib beruvchi yoki mahsulot" />
          <div className="receipt-history-desktop-filters">{filterControls()}</div>
          <Button className="btn-sm receipt-history-filter-trigger" variant="secondary" aria-label="Filtrlarni ochish" onClick={() => setFiltersOpen(true)}><ListFilter size={18} /></Button></div>
        <DataBlock query={query} rows={query.data?.items} empty="Kirim hujjati topilmadi."><DataTable rows={query.data?.items ?? []} columns={[
          { key: 'number', label: 'Hujjat', render: row => <strong>{row.number}</strong> },
          { key: 'category', label: 'Kategoriya', render: row => row.categoryNames?.join(', ') || '—' },
          { key: 'receivedAt', label: 'Sana', render: row => dayjs(row.receivedAt).format('DD.MM.YYYY') }, { key: 'supplierName', label: 'Yetkazib beruvchi', render: row => <strong>{row.kind === 'purchase' ? supplierLabel(row) : kinds[row.kind]}</strong> },
          { key: 'debt', label: 'Qolgan qarz', align: 'end', render: row => row.kind === 'production' || row.status !== 'posted' ? '—' : <strong className={row.total > row.settled ? 'receipt-history-debt' : ''}>{row.currency === 'USD' ? receiptUsd(row.total - row.settled, row) : `${number(row.total - row.settled)} so‘m`}</strong> },
          { key: 'actions', label: 'Amallar', align: 'end', render: row => <div className="receipt-history-actions"><Button variant="secondary" onClick={() => setSelected(row._id)} aria-label={`${row.number} — Ko‘rish`}><Eye size={16} /> Ko‘rish</Button><Button variant="secondary" onClick={() => downloadApi(`procurement/receipts/${row._id}/export`, token, `Gilam-kirim-${row.number}.xlsx`).catch(error => setExportError(error.message))} aria-label={`${row.number} — Excelga yuklash`}><Download size={16} /> Excel</Button>{row.status === 'posted' && !row.legacyReceipt && <Button variant="secondary" onClick={() => setEditing(row)} aria-label={`${row.number} — Tahrirlash`}>Tahrirlash</Button>}</div> },
        ]} /></DataBlock>
        <div className="receipt-history-footer"><span>Jami: {number(query.data?.total ?? 0)} ta hujjat</span></div>
        <Pager query={query} onChange={search.setPage} />
        </section>
      </>}
    </div>
    {selected && <ReceiptDetails id={selected} onClose={() => setSelected(null)} onEdit={document => { setSelected(null); setEditing(document); }} />}
    {filtersOpen && <Modal title="Kirim filtrlari" className="receipt-history-filter-modal" onClose={() => setFiltersOpen(false)}><div className="receipt-history-modal-filters">{filterControls()}<Button onClick={() => setFiltersOpen(false)}>Natijalarni ko‘rish</Button></div></Modal>}
  </div></ConfigProvider>;
}

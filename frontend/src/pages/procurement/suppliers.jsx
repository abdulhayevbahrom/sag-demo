import 'dayjs/locale/uz-latn';
import { SearchSelect as AntSelect } from '../../search-ranking.jsx';
import { useEffect, useState } from 'react';
import { DatePicker } from 'antd';
import dayjs from 'dayjs';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Building2, CheckCircle2, CreditCard, Download, Eye, Pencil, Phone, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../auth.js';
import { downloadApi } from '../../api.js';
import { Badge, Button, money, number, TableAction } from '../../ui.jsx';
import { DataBlock, DataTable, Notice, SearchBox, useRequest } from '../commerceShared.jsx';
import { useSuppliersQuery, useSupplierDetailQuery, useSupplierStatementQuery, useUpdateSupplierMutation, useCancelReceiptDocumentMutation, useReverseSupplierPaymentMutation, useExchangeRateQuery } from '../procurementApi.js';
import { Balance, Pager, Summary, calendarLocale, dollarAmount, kinds, statementTypes, supplierPaymentMethods, useSearchPage } from './shared.jsx';
import { PaymentEditModal, SupplierPaymentModal } from './payments.jsx';
import { ReasonModal, ReceiptDetails } from './receiptEdit.jsx';
import { SupplierModal } from './receiptCreate.jsx';

export function SupplierDetailsPage() {
  const { id } = useParams();
  const { token } = useAuth();
  const query = useSupplierDetailQuery(id);
  const [page, setPage] = useState(1);
  const [statementKind, setStatementKind] = useState('payments');
  const [statementDates, setStatementDates] = useState(null);
  const [statementSearch, setStatementSearch] = useState('');
  const [debouncedStatementSearch, setDebouncedStatementSearch] = useState('');
  const [statementStatus, setStatementStatus] = useState('');
  const [statementPaymentStatus, setStatementPaymentStatus] = useState('');
  useEffect(() => { const timer = setTimeout(() => { setDebouncedStatementSearch(statementSearch); setPage(1); }, 250); return () => clearTimeout(timer); }, [statementSearch]);
  const statement = useSupplierStatementQuery({ id, page, kind: statementKind, from: statementDates?.[0]?.format('YYYY-MM-DD'), to: statementDates?.[1]?.format('YYYY-MM-DD'), search: debouncedStatementSearch, status: statementKind === 'receipts' ? statementStatus : '', paymentStatus: statementKind === 'receipts' ? statementPaymentStatus : '' });
  const statementView = { ...statement, data: statement.currentData, isLoading: statement.isFetching };
  const [paying, setPaying] = useState(false);
  const [receiptPayment, setReceiptPayment] = useState(null);
  const [editingPayment, setEditingPayment] = useState(null);
  const [reversingPayment, setReversingPayment] = useState(null);
  const [reversePayment] = useReverseSupplierPaymentMutation();
  const [cancellingReceipt, setCancellingReceipt] = useState(null);
  const [cancelReceipt] = useCancelReceiptDocumentMutation();
  const [exportError, setExportError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const supplier = query.data;
  return <div className="commerce-stack supplier-account-page">
    <div className="supplier-account-heading">
      <div className="supplier-account-main"><Link className="btn btn-secondary supplier-account-back" to="/yetkazib-beruvchilar"><ArrowLeft size={16} /> Ortga</Link>
        <div className="supplier-account-identity"><span className="supplier-account-icon"><Building2 size={24} aria-hidden="true" /></span><h2>{supplier?.name ?? 'Yuklanmoqda...'}</h2></div></div>
      {supplier && <div className="supplier-account-side"><div className="supplier-account-meta"><span className="supplier-account-meta-item"><Phone size={16} aria-hidden="true" />{supplier.phone || 'Telefon kiritilmagan'}</span><span className="supplier-account-meta-item"><CheckCircle2 size={16} aria-hidden="true" /><Badge tone={supplier.active ? 'success' : 'neutral'}>{supplier.active ? 'Faol hamkor' : 'Arxivda'}</Badge></span></div>{supplier.active && <Button onClick={() => setPaying(true)}><ArrowUpRight size={16} /> To‘lov / avans</Button>}</div>}
    </div>
    <DataBlock query={query} rows={supplier ? [supplier] : []}>{supplier && <div className="commerce-stack supplier-details">
      <Summary currency={false} items={[["To‘lanmagan qarz", supplier.outstanding, 'Yetkazib beruvchiga hali to‘lanadi', 'debt'], ['Berilgan avans', supplier.advance, 'Keyingi xaridlarni qoplaydi', 'production'], ['Jami xaridlar', supplier.totalPurchases, null, 'purchase'], ['Jami to‘lovlar', supplier.totalPayments, null, 'purchase']]} />
      {supplier.note && <div className="supplier-details-note"><span>Izoh</span><p>{supplier.note}</p></div>}
      {!supplier.active && <Notice kind="info">Yetkazib beruvchi arxivda. Yangi xarid yoki to‘lov uchun uni qayta faollashtiring.</Notice>}
      <Notice>{exportError}</Notice>
      <section className="supplier-details-history"><div className="supplier-ledger-heading"><h3>Hisob harakatlari</h3>{statement.currentData?.total != null && <span>{number(statement.currentData.total)} ta yozuv</span>}</div>
      <div className="commerce-tabs supplier-ledger-tabs" aria-label="Hisob harakati turi"><button type="button" className="commerce-tab" aria-pressed={statementKind === 'payments'} onClick={() => { setStatementKind('payments'); setPage(1); }}>To‘lovlar</button><button type="button" className="commerce-tab" aria-pressed={statementKind === 'receipts'} onClick={() => { setStatementKind('receipts'); setPage(1); }}>Kirimlar</button></div>
      <div className={`supplier-ledger-filters${statementKind === 'receipts' ? ' supplier-ledger-filters--receipts' : ''}`}><SearchBox value={statementSearch} onChange={setStatementSearch} placeholder="Hujjat raqami yoki izoh" label="Hisob harakatlaridan qidirish" /><DatePicker.RangePicker size="small" value={statementDates} onChange={value => { setStatementDates(value); setPage(1); }} locale={calendarLocale} format="DD.MM.YYYY" placeholder={['Boshlanish', 'Tugash']} aria-label="Hisob harakatlari sanalari" allowClear inputReadOnly />{statementKind === 'receipts' && <><AntSelect size="small" value={statementStatus} onChange={value => { setStatementStatus(value); setPage(1); }} options={[{ value: '', label: 'Barcha holatlar' }, { value: 'posted', label: 'Tasdiqlangan' }, { value: 'cancelled', label: 'Bekor qilingan' }]} aria-label="Kirim holati" /><AntSelect size="small" value={statementPaymentStatus} onChange={value => { setStatementPaymentStatus(value); setPage(1); }} options={[{ value: '', label: 'Barcha to‘lovlar' }, { value: 'unpaid', label: 'To‘lanmagan' }, { value: 'partial', label: 'Qisman to‘langan' }, { value: 'paid', label: 'To‘liq to‘langan' }]} aria-label="Kirim to‘lov holati" /></>}</div>
      <DataBlock query={statementView} rows={statement.currentData?.items} empty={statementKind === 'payments' ? 'To‘lovlar yo‘q.' : 'Kirimlar yo‘q.'}><DataTable rows={statement.currentData?.items ?? []} columns={[
        { key: 'date', label: 'Sana', render: row => dayjs(row.date).format('DD.MM.YYYY') }, { key: 'type', label: 'Amal', render: row => <>{statementTypes[row.type]}<span className="commerce-mini-label">{row.number}</span></> },
        ...(statementKind === 'receipts' ? [
          { key: 'kind', label: 'Kirim turi', render: row => row.type === 'purchase' ? kinds[row.kind] ?? 'Xarid' : 'Bekor qilingan' },
          { key: 'actorName', label: 'Kirim qilgan xodim', render: row => row.actorName || '—' },
          { key: 'dueAt', label: 'To‘lov muddati', render: row => row.dueAt ? dayjs(row.dueAt).format('DD.MM.YYYY') : '—' },
          { key: 'settled', label: 'To‘langan (so‘m)', align: 'end', render: row => row.type === 'purchase_cancel' || row.status === 'cancelled' ? '—' : <strong className="procurement-credit">{number(row.settled ?? 0)}</strong> },
          { key: 'remaining', label: 'Qolgan qarz (so‘m)', align: 'end', render: row => row.type === 'purchase_cancel' || row.status === 'cancelled' ? '—' : <strong className="supplier-debt">{number(Math.max(0, row.total - (row.settled ?? 0)))}</strong> },
        ] : []),
        ...(statementKind === 'payments' ? [
          { key: 'currency', label: 'Valyuta', render: row => row.currency === 'USD' ? <>USD<span className="commerce-mini-label">1 USD = {number(row.exchangeRate)} so‘m</span></> : 'So‘m' },
          { key: 'paymentAmount', label: 'To‘lov summasi', align: 'end', render: row => <><strong className={row.type === 'payment_reverse' ? 'supplier-debt' : 'procurement-credit'}>{row.currency === 'USD' ? `${number(row.originalAmount)} USD` : `${number(Math.abs(row.amount))} so‘m`}</strong>{row.currency === 'USD' && <span className="commerce-mini-label">{number(Math.abs(row.amount))} so‘m</span>}</> },
          { key: 'method', label: 'To‘lov usuli', render: row => supplierPaymentMethods[row.method] ?? '—' },
          { key: 'allocation', label: 'To‘lovni taqsimlash', render: row => row.type === 'payment_reverse' ? '—' : <>{row.preferredAllocations?.length ? 'Tanlangan kirimga' : 'Eski qarzlardan boshlab'}<span className="commerce-mini-label">Qarzga: {number((row.allocations ?? []).reduce((sum, item) => sum + item.amount, 0))} · Avansga: {number(row.unallocated ?? 0)} so‘m</span></> },
          { key: 'debtAfter', label: 'Qolgan qarzimiz', align: 'end', render: row => <strong className="supplier-debt">{number(Math.max(0, row.balance))} so‘m</strong> },
          { key: 'advanceAfter', label: 'Berilgan avans', align: 'end', render: row => <strong className="procurement-credit">{number(Math.max(0, -row.balance))} so‘m</strong> },
        ] : [
          { key: 'amount', label: 'Qarzdagi o‘zgarish', align: 'end', render: row => <strong className={row.amount < 0 ? 'procurement-credit' : 'supplier-debt'}>{row.amount > 0 ? '+' : ''}{number(row.amount)}</strong> },
          { key: 'balance', label: 'Amaldan keyin', render: row => <Balance value={row.balance} /> },
        ]),
        { key: 'note', label: 'Izoh' },
        { key: 'actions', label: 'Amallar', render: row => <div className="commerce-actions supplier-receipt-actions">{row.document ? <><Button variant="secondary" className="btn-sm" onClick={() => setReceipt(row.document)} aria-label={`${row.number} — Ko‘rish`} title="Ko‘rish"><Eye size={16} /></Button><Button variant="secondary" className="btn-sm" onClick={() => downloadApi(`procurement/receipts/${row.document}/export`, token, `Gilam-kirim-${row.number}.xlsx`).catch(error => setExportError(error.message))} aria-label={`${row.number} — Excelga yuklash`} title="Excelga yuklash"><Download size={16} /></Button>{row.type === 'purchase' && row.status === 'posted' && row.total > row.settled && <Button className="btn-sm" onClick={() => setReceiptPayment(row)} aria-label={`${row.number} — To‘lash`} title="To‘lash"><CreditCard size={16} /></Button>}{row.type === 'purchase' && row.status === 'posted' && !row.legacyReceipt && <Button variant="secondary" className="btn-sm" onClick={() => setCancellingReceipt(row.document)} aria-label={`${row.number} — Bekor qilish`} title="Bekor qilish"><Trash2 size={16} /></Button>}</> : row.type !== 'payment_reverse' && row.status === 'posted' && row.sourceType !== 'legacy' ? <>{row.sourceType === 'recorded' && <Button variant="secondary" className="btn-sm" onClick={() => setEditingPayment({ ...row, amount: Math.abs(row.amount) })} aria-label={`${row.number} — Tahrirlash`} title="Tahrirlash"><Pencil size={16} /></Button>}<Button variant="secondary" className="btn-sm" onClick={() => setReversingPayment(row)} aria-label={`${row.number} — Bekor qilish`} title="Bekor qilish"><Trash2 size={16} /></Button></> : null}</div> },
      ]} rowClassName={row => statementKind === 'receipts' && (row.status === 'cancelled' || row.type === 'purchase_cancel') ? 'supplier-receipt-cancelled' : undefined} /></DataBlock><Pager query={statementView} onChange={setPage} /></section>
    </div>}</DataBlock>
    {paying && <SupplierPaymentModal supplier={supplier} onClose={() => setPaying(false)} onSaved={() => setPaying(false)} />}
    {receiptPayment && <SupplierPaymentModal document={{ _id: receiptPayment.document, supplier: id, total: receiptPayment.total, settled: receiptPayment.settled }} onClose={() => setReceiptPayment(null)} onSaved={() => setReceiptPayment(null)} />}
    {editingPayment && <PaymentEditModal payment={editingPayment} onClose={() => setEditingPayment(null)} onSaved={() => setEditingPayment(null)} />}
    {reversingPayment && <ReasonModal title="To‘lovni bekor qilish" description={reversingPayment.sourceType === 'recorded' ? 'To‘lov qaydi bekor qilinadi. Yetkazib beruvchiga qarz va avans qayta hisoblanadi.' : `Faqat xato qayd etilgan to‘lov yoki haqiqatda qaytgan pul uchun ishlating. ${money(Math.abs(reversingPayment.amount))} manba hisobiga qaytadi.`} id={reversingPayment._id} trigger={reversePayment} onClose={() => setReversingPayment(null)} onSaved={() => setReversingPayment(null)} />}
    {cancellingReceipt && <ReasonModal title="Kirimni bekor qilish" description="Keyingi ombor harakati yoki bron mavjud bo‘lsa, bekor qilishga ruxsat berilmaydi." id={cancellingReceipt} trigger={cancelReceipt} onClose={() => setCancellingReceipt(null)} onSaved={() => setCancellingReceipt(null)} />}
    {receipt && <ReceiptDetails id={receipt} onClose={() => setReceipt(null)} supplierContext />}
  </div>;
}

export function SuppliersPage() {
  const search = useSearchPage();
  const query = useSuppliersQuery(search.params);
  const rateQuery = useExchangeRateQuery();
  const [edit, setEdit] = useState(null);
  const [paying, setPaying] = useState(null);
  const [update] = useUpdateSupplierMutation();
  const request = useRequest();
  return <div className="commerce-stack suppliers-workspace">
    <Summary currency={false} items={[["Jami qarzimiz", query.data?.summary.outstanding ?? 0, rateQuery.data?.rate > 0 ? `≈ $${dollarAmount.format((query.data?.summary.outstanding ?? 0) / rateQuery.data.rate)}` : null, 'debt'], ['Berilgan avanslar', query.data?.summary.advance ?? 0, null, 'production']]} />
    <Notice>{request.error}</Notice>
    <section className="suppliers-table" aria-label="Yetkazib beruvchilar jadvali"><div className="suppliers-filters"><SearchBox value={search.search} onChange={search.setSearch} placeholder="Yetkazib beruvchi nomi yoki telefoni" /><Button className="suppliers-add-button" aria-label="Yetkazib beruvchi qo‘shish" onClick={() => setEdit({})}><Plus size={17} /><span>Yetkazib beruvchi qo‘shish</span></Button></div>
      <DataBlock query={query} rows={query.data?.items} empty="Yetkazib beruvchi topilmadi."><DataTable rows={query.data?.items ?? []} columns={[
        { key: 'name', label: 'Yetkazib beruvchi', render: row => <><strong>{row.name}</strong>{row.preferred && <span className="commerce-mini-label">Asosiy hamkor</span>}{!row.active && <Badge>Arxiv</Badge>}</> },
        { key: 'phone', label: 'Telefon', render: row => row.phone || '—' },
        { key: 'outstandingUsd', label: 'Qarzimiz ($)', align: 'end', render: row => rateQuery.data?.rate > 0
          ? <strong className="supplier-debt" title={`1 USD = ${number(rateQuery.data.rate)} so‘m`}>{dollarAmount.format(row.outstanding / rateQuery.data.rate)}</strong> : '—' },
        { key: 'outstanding', label: 'Qarzimiz', align: 'end', render: row => <strong className="supplier-debt">{number(row.outstanding)}</strong> },
        { key: 'advance', label: 'Avans', align: 'end', render: row => <strong className="supplier-advance">{number(row.advance)}</strong> },
        { key: 'actions', label: 'Amallar', align: 'end', render: row => <div className="suppliers-actions">
          <Link className="btn btn-secondary" to={`/yetkazib-beruvchilar/${row._id}`}><Eye size={16} /> Hisob</Link>
          {row.active && <Button variant="secondary" onClick={() => setPaying(row)}><CreditCard size={16} /> To‘lov / avans</Button>}
          <TableAction action="edit" label="Tahrirlash" onClick={() => setEdit(row)} />
          <TableAction action={row.active ? 'archive' : 'restore'} label={row.active ? 'Arxivlash' : 'Faollashtirish'} disabled={request.busy} onClick={() => request.run(update, { id: row._id, body: { active: !row.active } })} /></div> },
      ]} /></DataBlock><div className="suppliers-table-footer">Jami: {number(query.data?.total ?? 0)} ta yetkazib beruvchi</div><Pager query={query} onChange={search.setPage} />
    </section>
    {edit && <SupplierModal supplier={edit._id ? edit : null} onClose={() => setEdit(null)} onSaved={() => setEdit(null)} />}
    {paying && <SupplierPaymentModal supplier={paying} onClose={() => setPaying(null)} onSaved={() => setPaying(null)} />}
  </div>;
}

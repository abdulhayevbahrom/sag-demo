import 'dayjs/locale/uz-latn';
import { SearchSelect as AntSelect } from '../../search-ranking.jsx';
import { useState } from 'react';
import { ConfigProvider, DatePicker, Segmented } from 'antd';
import dayjs from 'dayjs';
import { ListFilter, Plus } from 'lucide-react';
import { FormattedNumberInput, FormInput, FormTextArea } from '../../form-controls.jsx';
import { Badge, Button, dateTime, Field, money, number, TableAction } from '../../ui.jsx';
import { DataBlock, DataTable, FormActions, Modal, Notice, rowsOrEmpty, SearchBox, useRequest } from '../commerceShared.jsx';
import { useSupplierOptionsQuery, useSupplierDetailQuery, useSupplierPaymentsQuery, useCreateSupplierPaymentMutation, useReverseSupplierPaymentMutation, useUpdateSupplierPaymentMutation, useDeleteSupplierPaymentMutation, useMoneyAccountsQuery, useCreateMoneyAccountMutation, useFundMoneyAccountMutation, useMoneyAccountEntriesQuery, useExchangeRateQuery } from '../procurementApi.js';
import { Calendar, Pager, SearchSelect, Summary, accountTypes, calendarLocale, iso, supplierLabel, supplierPaymentMethods, today, useSearchPage } from './shared.jsx';
import { ReasonModal } from './receiptEdit.jsx';

export function SupplierPaymentModal({ supplier: initial, document, onClose, onSaved }) {
  const rateQuery = useExchangeRateQuery();
  const suppliersQuery = useSupplierOptionsQuery();
  const [supplier, setSupplier] = useState(initial?._id ?? document?.supplier?._id ?? document?.supplier ?? '');
  const detail = useSupplierDetailQuery(supplier, { skip: !supplier });
  const [amount, setAmount] = useState(document ? document.total - document.settled : null);
  const [currency, setCurrency] = useState('UZS');
  const [method, setMethod] = useState('cash');
  const [paidAt, setPaidAt] = useState(today);
  const [target, setTarget] = useState(document?._id ?? 'auto');
  const [error, setError] = useState('');
  const [create] = useCreateSupplierPaymentMutation();
  const request = useRequest();
  const activeSupplier = detail.data;
  const outstanding = activeSupplier?.outstanding ?? 0;
  const selectedDocument = activeSupplier?.openDocuments.find(item => item._id === target);
  const suppliers = rowsOrEmpty(suppliersQuery);
  const amountUzs = currency === 'USD' ? Math.round((Number(amount) || 0) * (rateQuery.data?.rate ?? 0)) : Number(amount) || 0;
  function submit(event) {
    event.preventDefault();
    if (!supplier || !activeSupplier?.active || !paidAt || !['cash', 'card', 'transfer'].includes(method) || !(amount > 0) || currency === 'UZS' && !Number.isInteger(amount) || currency === 'USD' && (!rateQuery.data?.rate || Math.abs(Math.round(amount * 100) - amount * 100) > 0.000001)) { setError('Yetkazib beruvchi, to‘lov usuli, sana va summani tekshiring.'); return; }
    if (target !== 'auto' && (!selectedDocument || selectedDocument.total - selectedDocument.settled <= 0)) { setError('Xarid qarzi o‘zgargan. Taqsimlashni tekshiring.'); return; }
    setError('');
    const values = new FormData(event.currentTarget);
    request.run(create, { supplier, amount, currency, expectedExchangeRate: currency === 'USD' ? rateQuery.data.rate : undefined, method, expectedSupplierRevision: activeSupplier.revision,
      paidAt: iso(paidAt), note: values.get('note').trim(), allocations: target === 'auto' ? [] : [{ document: target, amount: Math.min(amountUzs, selectedDocument.total - selectedDocument.settled) }] }, { idempotent: true, onSuccess: onSaved });
  }
  return <Modal title="Yetkazib beruvchiga to‘lov" onClose={onClose} busy={request.busy} className="supplier-payment-modal">
    <form className="commerce-form procurement-form" onSubmit={submit}>
      <Field label="Yetkazib beruvchi"><SearchSelect value={supplier} onChange={value => { setSupplier(value); setTarget('auto'); }} options={suppliers.map(item => ({ value: item._id, label: item.name }))} loading={suppliersQuery.isLoading} disabled={request.busy || Boolean(document || initial)} label="To‘lov oluvchi" /></Field>
      {detail.isError && <Notice>Yetkazib beruvchi hisobi yuklanmadi. <button type="button" onClick={detail.refetch}>Qayta urinish</button></Notice>}
      {activeSupplier && <Summary usdRate={currency === 'USD' && rateQuery.data?.rate ? rateQuery.data.rate : undefined} items={[["Qolgan qarzimiz", outstanding], ['Berilgan avans', activeSupplier.advance]]} />}
      {suppliersQuery.isError && <Notice>Yetkazib beruvchilar yuklanmadi. Oynani qayta oching.</Notice>}
      <div className="form-grid payment-options">
        <Field label="Valyuta turi"><Segmented block value={currency} onChange={value => { setCurrency(value); setAmount(null); }} options={[{ value: 'UZS', label: 'So‘m' }, { value: 'USD', label: 'Dollar' }]} /></Field>
        <Field label="To‘lov usuli"><Segmented block aria-label="To‘lov usuli" value={method} onChange={setMethod} options={[{ value: 'cash', label: 'Naqd' }, { value: 'card', label: 'Karta' }, { value: 'transfer', label: 'Bank' }]} /></Field>
      </div>
      <div className="form-grid"><Field label={`Summa (${currency === 'USD' ? 'USD' : 'so‘m'})`}><FormattedNumberInput value={amount} onChange={setAmount} min={currency === 'USD' ? 0.01 : 1} max={1e12} precision={currency === 'USD' ? 2 : 0} required />
          {outstanding > 0 && <button type="button" className="payment-fill" onClick={() => setAmount(currency === 'USD' ? (rateQuery.data?.rate ? Math.round(outstanding / rateQuery.data.rate * 100) / 100 : null) : outstanding)}>Butun qarzni to‘lash</button>}</Field>
        <Field label="To‘lov sanasi"><Calendar value={paidAt} onChange={setPaidAt} label="To‘lov sanasi" maxDate={today()} /></Field></div>
      {currency === 'USD' && (rateQuery.data ? <p className="payment-rate"><span>Kurs: 1 USD = <strong>{number(rateQuery.data.rate)}</strong> so‘m</span><span>So‘mda: <strong>{number(amountUzs)}</strong> so‘m</span></p> : <Notice>Dollar kursi yuklanmadi.</Notice>)}
      {outstanding > 0 && <Field label="To‘lovni taqsimlash"><AntSelect value={target} onChange={setTarget} options={[{ value: 'auto', label: 'Muddati kelgan eski qarzlardan boshlab' }, ...(activeSupplier?.openDocuments ?? []).map(item => ({ value: item._id, label: `${item.number} · ${money(item.total - item.settled)}` }))]} /></Field>}
      <Field label="Izoh"><FormTextArea name="note" rows={2} maxLength={600} /></Field>
      {amountUzs > 0 && <Summary items={[["Qarzga yo‘naltiriladi", Math.min(amountUzs, outstanding)], ['Avansga qo‘shiladi', Math.max(0, amountUzs - outstanding)]]} />}
      <Notice>{error}</Notice>
      <FormActions request={request} onCancel={onClose} label="To‘lovni saqlash" disabled={!supplier || detail.isFetching || detail.isError} />
    </form>
  </Modal>;
}

function AccountModal({ account, onClose, onSaved }) {
  const [create] = useCreateMoneyAccountMutation();
  const [fund] = useFundMoneyAccountMutation();
  const [kind, setKind] = useState('cash');
  const [amount, setAmount] = useState(0);
  const request = useRequest();
  return <Modal title={account ? `${account.name} · mablag‘ kiritish` : 'Yangi pul hisobi'} onClose={onClose} busy={request.busy}>
    <form className="commerce-form procurement-form" onSubmit={event => {
      event.preventDefault(); const values = new FormData(event.currentTarget);
      request.run(account ? fund : create, account ? { id: account._id, body: { amount, note: values.get('note').trim() } } : { name: values.get('name').trim(), kind, openingBalance: amount }, { idempotent: true, onSuccess: onSaved });
    }}>
      {account ? <><Notice kind="info">Haqiqatan kelgan mablag‘ni kiriting. Bu amal sotuv yoki foyda sifatida hisoblanmaydi.</Notice><Summary items={[["Hozirgi qoldiq", account.balance]]} /></> : <>
        <Field label="Hisob nomi"><FormInput name="name" required maxLength={120} autoFocus placeholder="Masalan: Asosiy bank hisobi" /></Field>
        <Field label="Hisob turi"><Segmented block value={kind} onChange={setKind} options={[{ value: 'cash', label: 'Naqd pul' }, { value: 'bank', label: 'Bank hisobi' }]} /></Field>
      </>}
      <Field label={account ? 'Kiritiladigan summa (so‘m)' : 'Haqiqiy boshlang‘ich qoldiq (so‘m)'}><FormattedNumberInput value={amount} onChange={setAmount} required min={account ? 1 : 0} max={1e12} precision={0} /></Field>
      {account && <>
        <Field label="Mablag‘ manbasi va izoh"><FormTextArea name="note" required rows={2} maxLength={600} placeholder="Masalan: egasidan mablag‘ yoki kassadan inkassatsiya" /></Field></>}
      <FormActions request={request} onCancel={onClose} disabled={amount == null} label={account ? 'Mablag‘ni kiritish' : 'Hisobni ochish'} />
    </form>
  </Modal>;
}

function AccountDetails({ account, onClose }) {
  const [page, setPage] = useState(1);
  const query = useMoneyAccountEntriesQuery({ id: account._id, page });
  return <Modal title={`${account.name} · harakatlar`} onClose={onClose} wide>
    <div className="commerce-stack"><DataBlock query={query} rows={query.data?.items} empty="Hisob harakati yo‘q."><DataTable rows={query.data?.items ?? []} columns={[
      { key: 'createdAt', label: 'Sana', render: row => dateTime(row.createdAt) }, { key: 'type', label: 'Amal', render: row => accountTypes[row.type] }, { key: 'amount', label: 'Summa', render: row => `${row.amount > 0 ? '+' : ''}${money(row.amount)}` },
      { key: 'balanceAfter', label: 'Keyingi qoldiq', render: row => money(row.balanceAfter) }, { key: 'note', label: 'Izoh' }, { key: 'actorName', label: 'Xodim' },
    ]} /></DataBlock><Pager query={query} onChange={setPage} /></div>
  </Modal>;
}

function MoneyAccounts() {
  const query = useMoneyAccountsQuery();
  const [edit, setEdit] = useState(null);
  const [selected, setSelected] = useState(null);
  return <div className="commerce-stack"><div className="commerce-actions"><Button onClick={() => setEdit({})}><Plus size={16} /> Pul hisobi ochish</Button></div>
    <Notice kind="info">Bu hisoblar yetkazib beruvchiga to‘lov uchun ishlatiladi. Savdo kassasidan pul o‘tkazishda “O‘z ochiq kassamdan” tanlansa, kassa qoldig‘i ham kamayadi.</Notice>
    <DataBlock query={query} rows={rowsOrEmpty(query)} empty="Hali pul hisobi ochilmagan."><DataTable rows={rowsOrEmpty(query)} columns={[
      { key: 'name', label: 'Hisob' }, { key: 'kind', label: 'Turi', render: row => row.kind === 'cash' ? 'Naqd pul' : 'Bank hisobi' }, { key: 'balance', label: 'Qoldiq', render: row => <strong>{money(row.balance)}</strong> },
      { key: 'actions', label: 'Amallar', render: row => <div className="commerce-actions"><TableAction action="fund" label="Mablag‘ kiritish" onClick={() => setEdit(row)} /><TableAction action="history" label="Harakatlar" onClick={() => setSelected(row)} /></div> },
    ]} /></DataBlock>
    {edit && <AccountModal account={edit._id ? edit : null} onClose={() => setEdit(null)} onSaved={() => setEdit(null)} />}
    {selected && <AccountDetails account={selected} onClose={() => setSelected(null)} />}
  </div>;
}

export function SupplierPaymentsPage() {
  const search = useSearchPage();
  const [dateRange, setDateRange] = useState(null);
  const [methodFilter, setMethodFilter] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const query = useSupplierPaymentsQuery({ ...search.params, method: methodFilter, from: dateRange?.[0]?.format('YYYY-MM-DD'), to: dateRange?.[1]?.format('YYYY-MM-DD') });
  const [paying, setPaying] = useState(false);
  const [selected, setSelected] = useState(null);
  const [reversing, setReversing] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [reverse] = useReverseSupplierPaymentMutation();
  const [remove] = useDeleteSupplierPaymentMutation();
  const deleteRequest = useRequest();
  const filterControls = () => <>
    <DatePicker.RangePicker value={dateRange} onChange={value => { setDateRange(value); search.setPage(1); }} locale={calendarLocale} format="DD.MM.YYYY" placeholder={['Boshlanish sanasi', 'Tugash sanasi']} aria-label="To‘lov sanalari oralig‘i" allowClear inputReadOnly />
    <AntSelect value={methodFilter} onChange={value => { setMethodFilter(value); search.setPage(1); }} options={[{ value: '', label: 'Barcha usullar' }, { value: 'cash', label: 'Naqd' }, { value: 'card', label: 'Karta' }, { value: 'transfer', label: 'Bank' }]} aria-label="To‘lov usuli filtri" />
  </>;
  return <ConfigProvider componentSize="small"><div className="commerce-stack supplier-payments-workspace">
    <section className="supplier-payments-table" aria-label="To‘lovlar tarixi"><div className="supplier-payments-filters"><SearchBox value={search.search} onChange={search.setSearch} placeholder="Yetkazib beruvchi yoki to‘lov raqami" />
      <div className="supplier-payments-desktop-filters">{filterControls()}</div>
      <Button className="btn-sm supplier-payments-filter-trigger" variant="secondary" aria-label="Filtrlarni ochish" onClick={() => setFiltersOpen(true)}><ListFilter size={18} /></Button>
      <Button onClick={() => setPaying(true)}><Plus size={16} /> To‘lov / avans</Button></div>
        <DataBlock query={query} rows={query.data?.items} empty="Hali to‘lov qayd etilmagan."><DataTable rows={query.data?.items ?? []} columns={[
          { key: 'paidAt', label: 'Sana', render: row => dayjs(row.paidAt).format('DD.MM.YYYY') }, { key: 'number', label: 'To‘lov', render: row => <strong>{row.number}</strong> },
          { key: 'supplierName', label: 'Yetkazib beruvchi', render: supplierLabel }, { key: 'amount', label: 'Summa', align: 'end', render: row => <><strong>{number(row.amount)} so‘m</strong>{row.currency === 'USD' && <span className="commerce-mini-label">{number(row.originalAmount)} USD</span>}</> }, { key: 'method', label: 'To‘lov usuli', render: row => supplierPaymentMethods[row.method] ?? 'Ko‘rsatilmagan' },
          { key: 'status', label: 'Holat', render: row => <Badge tone={row.status === 'reversed' ? 'danger' : row.unallocated > 0 ? 'warning' : 'success'}>{row.status === 'reversed' ? 'Bekor qilingan' : row.unallocated > 0 ? `${number(row.unallocated)} avansda` : 'Qarzga yo‘naltirilgan'}</Badge> },
          { key: 'actions', label: 'Amallar', render: row => <div className="table-actions"><TableAction label="To‘lov tafsilotlari" onClick={() => setSelected(row)} />{row.status === 'posted' && row.sourceType === 'recorded' && <><TableAction action="edit" label="Tahrirlash" onClick={() => setEditing(row)} /><TableAction action="delete" label="O‘chirish" onClick={() => setDeleting(row)} /></>}</div> },
        ]} /></DataBlock><div className="supplier-payments-footer">Jami: {number(query.data?.total ?? 0)} ta to‘lov</div><Pager query={query} onChange={search.setPage} />
    </section>
    {filtersOpen && <Modal title="To‘lov filtrlari" className="supplier-payments-filter-modal" onClose={() => setFiltersOpen(false)}><div className="supplier-payments-modal-filters">{filterControls()}<Button onClick={() => setFiltersOpen(false)}>Natijalarni ko‘rish</Button></div></Modal>}
    {paying && <SupplierPaymentModal onClose={() => setPaying(false)} onSaved={data => { setPaying(false); setSelected(data); }} />}
    {editing && <PaymentEditModal payment={editing} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />}
    {deleting && <Modal title="To‘lovni o‘chirish" onClose={() => setDeleting(null)} busy={deleteRequest.busy}><div className="commerce-stack"><p>{deleting.number} — {number(deleting.amount)} miqdoridagi to‘lov o‘chiriladi. Yetkazib beruvchi qarzi va avansi qayta hisoblanadi.</p><Field label="O‘chirish sababi"><FormTextArea value={deleteReason} onChange={(event) => setDeleteReason(event.target.value)} rows={3} maxLength={600} autoFocus /></Field><Notice>{deleteRequest.error}</Notice><div className="commerce-actions"><Button variant="secondary" onClick={() => setDeleting(null)}>Bekor qilish</Button><Button disabled={deleteRequest.busy || !deleteReason.trim()} onClick={() => deleteRequest.run(remove, { id: deleting._id, body: { reason: deleteReason.trim() } }, { onSuccess: () => { setDeleting(null); setDeleteReason(''); } })}>O‘chirish</Button></div></div></Modal>}
    {selected && <PaymentDetails paymentId={selected._id} fallback={selected} onClose={() => { setSelected(null); setReversing(false); }} onReverse={() => setReversing(true)} />}
    {reversing && selected && <ReasonModal title="To‘lovni bekor qilish" description={selected.sourceType === 'recorded' || selected.sourceType === 'shift' ? 'To‘lov qaydi bekor qilinadi. Yetkazib beruvchiga qarz va avans qayta hisoblanadi.' : `Faqat xato qayd etilgan to‘lov yoki haqiqatda qaytgan pul uchun ishlating. ${money(selected.amount)} manba hisobiga qaytadi.`} id={selected._id} trigger={reverse} onClose={() => setReversing(false)} onSaved={() => { setReversing(false); setSelected(null); }} />}
  </div></ConfigProvider>;
}

export function PaymentEditModal({ payment, onClose, onSaved }) {
  const rateQuery = useExchangeRateQuery();
  const [currency, setCurrency] = useState(payment.currency ?? 'UZS');
  const [amount, setAmount] = useState(payment.originalAmount ?? payment.amount);
  const [method, setMethod] = useState(payment.method);
  const [paidAt, setPaidAt] = useState(dayjs(payment.paidAt));
  const [update] = useUpdateSupplierPaymentMutation();
  const request = useRequest();
  return <Modal title="To‘lovni tahrirlash" draftId={payment._id} onClose={onClose} busy={request.busy} className="supplier-payment-modal">
    <form className="commerce-form procurement-form" onSubmit={event => {
      event.preventDefault();
      const note = new FormData(event.currentTarget).get('note').trim();
      request.run(update, { id: payment._id, body: { amount, currency, expectedExchangeRate: currency === 'USD' ? rateQuery.data?.rate : undefined, method, paidAt: iso(paidAt), note } }, { onSuccess: onSaved });
    }}>
      <Field label="Yetkazib beruvchi"><FormInput value={supplierLabel(payment)} disabled /></Field>
      <Field label="Valyuta turi"><Segmented block value={currency} onChange={value => { setCurrency(value); setAmount(null); }} options={[{ value: 'UZS', label: 'So‘m' }, { value: 'USD', label: 'Dollar' }]} /></Field>
      <div className="form-grid"><Field label={`Summa (${currency === 'USD' ? 'USD' : 'so‘m'})`}><FormattedNumberInput value={amount} onChange={setAmount} min={currency === 'USD' ? 0.01 : 1} max={1e12} precision={currency === 'USD' ? 2 : 0} required /></Field>
        <Field label="To‘lov sanasi"><Calendar value={paidAt} onChange={setPaidAt} label="To‘lov sanasi" maxDate={today()} /></Field></div>
      {currency === 'USD' && <Notice kind="info">{rateQuery.data ? `1 USD = ${number(rateQuery.data.rate)} so‘m · ${number(Math.round((Number(amount) || 0) * rateQuery.data.rate))} so‘m` : 'Dollar kursi yuklanmadi.'}</Notice>}
      <Field label="To‘lov usuli"><Segmented block aria-label="To‘lov usuli" value={method} onChange={setMethod} options={[{ value: 'cash', label: 'Naqd' }, { value: 'card', label: 'Karta' }, { value: 'transfer', label: 'Bank' }]} /></Field>
      <Field label="Izoh"><FormTextArea name="note" rows={2} maxLength={600} defaultValue={payment.note} /></Field>
      <FormActions request={request} onCancel={onClose} label="Saqlash" disabled={currency === 'USD' && !rateQuery.data?.rate} />
    </form>
  </Modal>;
}

function PaymentDetails({ paymentId, fallback, onClose, onReverse }) {
  const query = useSupplierPaymentsQuery({ supplier: fallback.supplier?._id ?? fallback.supplier, search: fallback.number });
  const payment = query.data?.items.find(item => item._id === paymentId) ?? fallback;
  return <Modal title={payment.number} onClose={onClose} width={1080} className="payment-details-modal">
    <div className="commerce-stack receipt-details payment-details">
      <div className="receipt-details-heading"><span>To‘lov tafsilotlari</span><Badge tone={payment.status === 'reversed' ? 'danger' : 'success'}>{payment.status === 'reversed' ? 'Bekor qilingan' : 'Qayd etilgan'}</Badge></div>
      <dl className="receipt-details-meta">
        <div><dt>Yetkazib beruvchi</dt><dd>{supplierLabel(payment)}</dd></div>
        <div><dt>To‘lov sanasi</dt><dd>{dayjs(payment.paidAt).format('DD.MM.YYYY')}</dd></div>
        <div><dt>To‘lov usuli</dt><dd>{supplierPaymentMethods[payment.method] ?? 'Avvalgi to‘lov'}</dd></div>
        <div><dt>Valyuta</dt><dd>{payment.currency === 'USD' ? `${number(payment.originalAmount)} USD · 1 USD = ${number(payment.exchangeRate)} so‘m` : 'So‘m'}</dd></div>
        <div><dt>Qayd etgan xodim</dt><dd>{payment.actorName || 'Ko‘rsatilmagan'}</dd></div>
        {payment.accountName && <div><dt>Hisob</dt><dd>{payment.accountName}</dd></div>}
      </dl>
      <Summary currency={false} items={[["To‘lov summasi", payment.amount, null, 'purchase'], ['Qarzga ajratilgan', Math.max(0, payment.amount - (payment.unallocated ?? 0)), null, 'production'], ['Avansda qolgan', payment.unallocated ?? 0, null, 'debt']]} />
      {payment.status === 'reversed' && <Notice kind="info">Bekor qilingan: {dateTime(payment.reversedAt)}. {payment.reversalReason}</Notice>}
      {payment.note && <section className="receipt-details-note"><h3>Izoh</h3><p>{payment.note}</p></section>}
      <div className="commerce-actions receipt-details-actions">{payment.status === 'posted' && payment.sourceType !== 'legacy' && <Button variant="secondary" onClick={onReverse}>To‘lovni bekor qilish</Button>}<Button variant="secondary" onClick={onClose}>Yopish</Button></div>
    </div>
  </Modal>;
}

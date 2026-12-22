import { SearchSelect as AntSelect, rankSearchResults } from '../search-ranking.jsx';
import { FormattedNumberInput, FormInput } from '../form-controls.jsx';
import { formatNumberInput, parseNumberInput } from '../number-format.js';
import { auditChanges, auditOtherRows, auditSummary } from '../audit-format.js';
import { useEffect, useRef, useState } from 'react';
import { ConfigProvider, DatePicker, Input, notification, Popconfirm, Segmented, Switch } from 'antd';
import uzDatePickerLocale from 'antd/es/date-picker/locale/uz_UZ';
import dayjs from 'dayjs';
import 'dayjs/locale/uz-latn';
import { Download, Eye, EyeOff, ListFilter, Minus, Plus, Search } from 'lucide-react';
import { downloadApi } from '../api.js';
import {
  requestKey, useAuditQuery, useEmployeesQuery, useAttendanceQuery, useSetAttendanceMutation, useClearAttendanceMutation, usePayrollQuery, usePayrollHistoryQuery,
  usePaySalaryMutation, useEditSalaryPaymentMutation, useDeleteSalaryPaymentMutation, useAddPayrollAdjustmentMutation, useSaveEmployeeMutation, useSaveSettingsMutation,
  useSettingsQuery,
} from '../api';
import { useAuth } from '../auth';
import { sectionGroups, sectionsForRole } from '../sections';
import {
  Badge, Button, DataTable, dateTime, dateTimeNumeric, Dialog, Empty, Feedback, Field, money, number, PageHeader,
  Panel, paymentNames, Pending, roleNames, Select, TableAction, todayISO,
} from '../ui';

function EmployeeForm({ employee, onClose, onSaved }) {
  const [save, { isLoading, error }] = useSaveEmployeeMutation();
  const [active, setActive] = useState(employee?.active !== false);
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState(employee?.role || 'seller');
  const [sections, setSections] = useState(() => employee?.sections ?? sectionsForRole(employee?.role || 'seller'));
  function changeRole(nextRole) {
    setRole(nextRole);
  }
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = form.get('password');
    const body = {
      id: employee?._id,
      name: form.get('name').trim(),
      username: form.get('username').trim(),
      role,
      sections,
      baseSalary: Number(parseNumberInput(form.get('baseSalary'))),
      active,
    };
    if (password) body.password = password;
    try {
      await save(body).unwrap();
      onSaved();
    } catch {
      // Feedback below displays the response.
    }
  }
  return <Dialog title={employee ? 'Xodimni tahrirlash' : 'Yangi xodim'} draftId={employee?._id} onClose={onClose} className="employee-dialog">
    <ConfigProvider componentSize="small"><form onSubmit={submit} className="stack employee-form">
      <div className="form-grid">
        <Field label="Ism va familiya"><FormInput size="small" name="name" defaultValue={employee?.name} required maxLength="100" placeholder="Xodimning to‘liq ismi" /></Field>
        <Field label="Roli"><Select name="role" size="small" disabled={employee?.role === 'admin'} value={role} onChange={event => changeRole(event.target.value)}>{Object.entries(roleNames).filter(([key]) => key !== 'admin' || employee?.role === 'admin').map(([key, value]) => <option key={key} value={key}>{value}</option>)}</Select></Field>
        <Field label="Login"><FormInput size="small" name="username" autoComplete="off" autoCapitalize="none" defaultValue={employee?.username} required maxLength="40" placeholder="Masalan, aziz" /></Field>
        <Field label={employee ? 'Yangi parol' : 'Parol'} hint={employee ? 'O‘zgartirmaslik uchun bo‘sh qoldiring.' : 'Kamida 3 belgi.'}>
          <Input.Password size="small" name="password" autoComplete="new-password" minLength={3} required={!employee} visibilityToggle={{ visible: showPassword, onVisibleChange: setShowPassword }} iconRender={visible => visible ? <EyeOff size={16} /> : <Eye size={16} />} />
        </Field>
        <Field label="Asosiy oylik (so‘m)"><FormattedNumberInput size="small" name="baseSalary" min={0} max={1e12} precision={0} defaultValue={employee?.baseSalary ?? 0} required /></Field>
        <Field label="Hisob holati"><Segmented size="small" block disabled={employee?.role === 'admin'} className="employee-status" options={[{ label: 'Faol', value: true }, { label: 'Nofaol', value: false }]} value={active} onChange={setActive} /></Field>
      </div>
      <div className="employee-sections"><strong>Kira oladigan bo‘limlar</strong><div className="employee-sections-grid">
        {sectionGroups.map(group => <div className="employee-section-group" key={group.label}><span>{group.label}</span>{group.items.map(([path, label]) => {
          return <label key={path} className="employee-section-option"><input type="checkbox" checked={sections.includes(path)} onChange={event => setSections(current => event.target.checked ? [...current, path] : current.filter(value => value !== path))} />{label}</label>;
        })}</div>)}
      </div></div>
      <Feedback error={error} />
      <div className="employee-form-actions"><Button variant="secondary" onClick={onClose}>Bekor qilish</Button><Button type="submit" disabled={isLoading}>{isLoading ? 'Saqlanmoqda…' : 'Saqlash'}</Button></div>
    </form></ConfigProvider>
  </Dialog>;
}

export function EmployeesPage() {
  const { user } = useAuth();
  const employees = useEmployeesQuery();
  const [saveEmployee, { isLoading: archiveBusy }] = useSaveEmployeeMutation();
  const [edit, setEdit] = useState(undefined);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [notify, notificationHolder] = notification.useNotification();
  const items = employees.data || [];
  const shown = rankSearchResults(items.filter(employee => (status === 'all' ? employee.active !== false : (employee.active === false ? 'archive' : 'active') === status)
    && [employee.name, employee.username, roleNames[employee.role]].some(value => value?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))), search);
  async function setArchived(employee, archived) {
    try {
      await saveEmployee({ id: employee._id, active: !archived }).unwrap();
      notify.success({ message: archived ? 'Xodim arxivlandi.' : 'Xodim arxivdan chiqarildi.' });
    } catch (error) {
      notify.error({ message: error?.data?.message || 'Xodim holatini o‘zgartirib bo‘lmadi.' });
    }
  }
  return <div className="stack page-stack">
    {notificationHolder}
    <Panel className="employee-panel">
      <div className="employee-toolbar"><label className="employee-search"><Search size={16} aria-hidden /><FormInput size="small" type="search" aria-label="Xodimlarni qidirish" placeholder="Ism, login yoki rol bo‘yicha qidirish" value={search} onChange={event => setSearch(event.target.value)} /></label>
        <Select size="small" value={status} onChange={event => setStatus(event.target.value)}><option value="all">Faol xodimlar</option><option value="archive">Arxiv</option></Select>
        <Button onClick={() => setEdit(null)}><Plus size={16} /> Yangi xodim</Button>
      </div>
      <Pending loading={employees.isLoading} error={employees.error} retry={employees.refetch}>
        {shown.length ? <DataTable rows={shown} columns={[
          { key: 'name', label: 'Xodim', render: employee => <strong>{employee.name}</strong> },
          { key: 'username', label: 'Login' }, { key: 'role', label: 'Roli', render: employee => roleNames[employee.role] },
          { key: 'baseSalary', label: 'Oylik', render: employee => number(employee.baseSalary) },
          { key: 'active', label: 'Holati', render: employee => <Badge tone={employee.active === false ? 'neutral' : 'success'}>{employee.active === false ? 'Arxivda' : 'Faol'}</Badge> },
          { key: 'actions', label: 'Amallar', align: 'end', render: employee => <div className="employee-actions"><TableAction action="edit" label={`${employee.name}ni tahrirlash`} onClick={() => setEdit(employee)} />
            <Popconfirm title={employee.active === false ? 'Xodimni arxivdan chiqarasizmi?' : 'Xodimni arxivlaysizmi?'} description={employee.active === false ? 'Xodim yana tizimga kira oladi.' : 'Xodim tizimga kira olmaydi. Oylik va amallar tarixi saqlanadi.'} okText={employee.active === false ? 'Chiqarish' : 'Arxivlash'} cancelText="Bekor qilish" onConfirm={() => setArchived(employee, employee.active !== false)}>
              <TableAction action={employee.active === false ? 'restore' : 'archive'} label={employee.active === false ? `${employee.name}ni arxivdan chiqarish` : `${employee.name}ni arxivlash`} disabled={archiveBusy || employee._id === user._id || employee.role === 'admin'} />
            </Popconfirm></div> },
        ]} /> : <Empty title={items.length ? 'Xodim topilmadi' : 'Xodim yo‘q'} />}
      </Pending>
      <div className="employee-footer">{shown.length} ta xodim ko‘rsatilmoqda</div>
    </Panel>
    {edit !== undefined && <EmployeeForm employee={edit} onClose={() => setEdit(undefined)} onSaved={() => { notify.success({ message: edit ? 'Xodim yangilandi.' : 'Xodim qo‘shildi.' }); setEdit(undefined); }} />}
  </div>;
}

export function AttendancePage() {
  const [tab, setTab] = useState('mark');
  const [selectedDay, setSelectedDay] = useState(todayISO);
  const [selectedMonth, setSelectedMonth] = useState(() => todayISO().slice(0, 7));
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [value, setValue] = useState(null);
  const [error, setError] = useState('');
  const query = useAttendanceQuery(tab === 'mark' ? selectedDay.slice(0, 7) : selectedMonth);
  const [save, { isLoading: saving }] = useSetAttendanceMutation();
  const [clear, { isLoading: clearing }] = useClearAttendanceMutation();
  const daysInMonth = dayjs(`${selectedMonth}-01`).daysInMonth();
  const dates = Array.from({ length: daysInMonth }, (_, index) => `${selectedMonth}-${String(index + 1).padStart(2, '0')}`);
  const rows = rankSearchResults((query.data?.employees ?? []).filter(item => item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), search);
  const monthTotal = rows.reduce((sum, item) => sum + item.total, 0);
  async function markDay(item, amount) {
    setError('');
    try { await save({ employee: item.employee, date: selectedDay, value: amount }).unwrap(); }
    catch (failure) { setError(failure?.data?.message || 'Davomatni saqlab bo‘lmadi.'); }
  }
  async function clearDay(item) {
    setError('');
    try { await clear({ employee: item.employee, date: selectedDay }).unwrap(); }
    catch (failure) { setError(failure?.data?.message || 'Davomatni o‘chirib bo‘lmadi.'); }
  }
  function openDay(item, date) {
    if (date > todayISO()) return;
    const record = item.days.find(day => day.date === date);
    setEditing({ employee: item.employee, name: item.name, date, recorded: Boolean(record) });
    setValue(record?.value ?? null);
    setError('');
  }
  async function submit(event) {
    event.preventDefault();
    if (value == null || value < 0 || value > 1) { setError('0 dan 1 gacha qiymat kiriting.'); return; }
    try { await save({ employee: editing.employee, date: editing.date, value }).unwrap(); setEditing(null); }
    catch (failure) { setError(failure?.data?.message || 'Davomatni saqlab bo‘lmadi.'); }
  }
  async function remove() {
    try { await clear({ employee: editing.employee, date: editing.date }).unwrap(); setEditing(null); }
    catch (failure) { setError(failure?.data?.message || 'Davomatni o‘chirib bo‘lmadi.'); }
  }
  return <div className="stack page-stack attendance-page">
    <PageHeader title="Davomat" description="Har kun uchun ishlangan ulushni belgilang va oylik jami ish kunini ko‘ring." />
    <Panel className="attendance-panel">
      <Segmented className="attendance-tabs" size="small" value={tab} onChange={setTab} options={[{ value: 'mark', label: 'Davomat belgilash' }, { value: 'history', label: 'Oylik tarix' }]} />
      <div className="attendance-toolbar">{tab === 'mark' ? <DatePicker size="small" locale={uzDatePickerLocale} format="DD.MM.YYYY" value={dayjs(selectedDay).locale('uz-latn')} allowClear={false} inputReadOnly disabledDate={date => date.isAfter(dayjs(todayISO()), 'day')} onChange={date => date && setSelectedDay(date.format('YYYY-MM-DD'))} aria-label="Davomat kuni" /> : <DatePicker picker="month" size="small" locale={uzDatePickerLocale} format="MMMM YYYY" value={dayjs(`${selectedMonth}-01`).locale('uz-latn')} allowClear={false} inputReadOnly disabledDate={date => date.isAfter(dayjs(todayISO()), 'month')} onChange={date => date && setSelectedMonth(date.format('YYYY-MM'))} aria-label="Davomat oyi" />}<FormInput size="small" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Xodimni qidiring" aria-label="Xodimni qidiring" />{tab === 'history' && <strong>Jami: {number(monthTotal)} kun</strong>}</div>
      {tab === 'history' && <div className="attendance-legend"><span><i className="attendance-key attendance-present" /> Ishlagan</span><span><i className="attendance-key attendance-absent" /> Ishlamagan</span><span><i className="attendance-key attendance-unmarked" /> Belgilanmagan</span></div>}
      {error && <Feedback error={{ message: error }} />}
      <Pending loading={query.isLoading} error={query.error} retry={query.refetch}>
        {rows.length ? tab === 'mark' ? <div className="attendance-mark-wrap"><table className="attendance-mark-table"><thead><tr><th scope="col">Xodim</th><th scope="col">Davomat</th><th scope="col">Belgilash</th></tr></thead><tbody>{rows.map(item => { const record = item.days.find(day => day.date === selectedDay); return <tr key={item.employee}><th scope="row">{item.name}{item.active === false && <small>Arxiv</small>}</th><td><span className={`attendance-current ${record ? record.value > 0 ? 'attendance-present' : 'attendance-absent' : 'attendance-unmarked'}`}>{record ? `${record.value} kun` : 'Belgilanmagan'}</span></td><td><div className="attendance-mark-actions">{[0, 0.25, 0.5, 0.75, 1].map(amount => <button key={amount} type="button" className={`attendance-mark-button${amount === 0.25 ? ' attendance-mark-quarter' : ''}${record?.value === amount ? ' is-selected' : ''}`} aria-pressed={record?.value === amount} disabled={saving || clearing} onClick={() => markDay(item, amount)}>{amount}</button>)}<Button className="btn-sm" variant="secondary" disabled={saving || clearing} onClick={() => openDay(item, selectedDay)}>Boshqa</Button>{record && <Button className="btn-sm attendance-mark-clear" variant="secondary" disabled={saving || clearing} onClick={() => clearDay(item)}>O‘chirish</Button>}</div></td></tr>; })}</tbody></table></div> : <div className="attendance-table-wrap"><table className="attendance-table"><thead><tr><th scope="col">Xodim</th><th scope="col">Jami</th>{dates.map(date => <th key={date} scope="col"><span>{Number(date.slice(-2))}</span><small>{dayjs(date).locale('uz-latn').format('dd')}</small></th>)}</tr></thead><tbody>{rows.map(item => <tr key={item.employee}><th scope="row">{item.name}{item.active === false && <small>Arxiv</small>}</th><td className="attendance-total">{number(item.total)}</td>{dates.map(date => { const record = item.days.find(day => day.date === date); return <td key={date}><button type="button" className={`attendance-day ${record ? record.value > 0 ? 'attendance-present' : 'attendance-absent' : 'attendance-unmarked'}`} disabled={date > todayISO()} onClick={() => openDay(item, date)} aria-label={`${item.name}, ${dayjs(date).locale('uz-latn').format('D MMMM')}: ${record ? record.value ? `${record.value} kun` : 'ishlamagan' : 'belgilanmagan'}`} title={record ? `${record.value} kun` : 'Belgilanmagan'}>{record ? record.value : '·'}</button></td>; })}</tr>)}</tbody></table></div> : <Empty title="Xodim topilmadi" />}
      </Pending>
    </Panel>
    {editing && <Dialog title={`${editing.name} · ${dayjs(editing.date).locale('uz-latn').format('D MMMM YYYY')}`} onClose={() => setEditing(null)} className="attendance-dialog"><form className="stack" onSubmit={submit}><Field label="Ishlangan kun ulushi"><FormattedNumberInput size="small" value={value} onChange={setValue} min={0} max={1} step={0.25} precision={2} placeholder="0–1" autoFocus required /></Field><div className="attendance-presets">{[0, 0.25, 0.5, 0.75, 1].map(amount => <Button key={amount} type="button" variant={value === amount ? 'primary' : 'secondary'} onClick={() => setValue(amount)}>{amount}</Button>)}</div>{error && <Feedback error={{ message: error }} />}<div className="commerce-form-actions">{editing.recorded && <Button type="button" variant="secondary" disabled={saving || clearing} onClick={remove}>Belgini o‘chirish</Button>}<Button type="button" variant="secondary" onClick={() => setEditing(null)}>Bekor qilish</Button><Button type="submit" disabled={saving || clearing || value == null}>Saqlash</Button></div></form></Dialog>}
  </div>;
}

function PayrollAmountInput({ defaultValue = '', max }) {
  const [value, setValue] = useState(() => formatNumberInput(defaultValue));
  const amount = Number(parseNumberInput(value));
  return <FormInput name="amount" inputMode="numeric" value={value} required aria-label="Summa" onChange={event => {
    const next = formatNumberInput(parseNumberInput(event.target.value).replace(/\D/g, ''));
    event.target.setCustomValidity(Number(parseNumberInput(next)) > max ? `Summa ${formatNumberInput(max)} dan oshmasligi kerak.` : Number(parseNumberInput(next)) === 0 && next ? 'Summa 0 dan katta bo‘lsin.' : '');
    setValue(next);
  }} pattern="[0-9 ]+" title="Faqat musbat summa kiriting" aria-invalid={Boolean(value) && (amount < 1 || amount > max)} />;
}

function SalaryPayment({ item, month, onClose }) {
  const [pay, { isLoading, error }] = usePaySalaryMutation();
  const [method, setMethod] = useState('cash');
  const attempt = useRef(null);
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      employee: item.employee,
      month,
      amount: Number(parseNumberInput(form.get('amount'))),
      method,
      note: form.get('note').trim(),
    };
    const signature = JSON.stringify(body);
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: requestKey() };
    try {
      await pay({ ...body, key: attempt.current.key }).unwrap();
      attempt.current = null;
      onClose();
    } catch {
      // Feedback below displays the response.
    }
  }
  return <Dialog title={`${item.name} · oylik to‘lovi`} draftId={`${item.employee}:${month}`} onClose={onClose}>
    <form className="stack" onSubmit={submit}>
      <Field label="To‘lov summasi, so‘m" hint={`Qoldiq ${money(item.remaining)} · ortiqcha summa avans bo‘ladi`}><PayrollAmountInput max={1e12} /></Field>
      <Field label="To‘lov turi"><div className="payroll-method-buttons" role="group" aria-label="To‘lov turi">{['cash', 'card', 'transfer'].map(value => <button key={value} type="button" className="payroll-method-button" aria-pressed={method === value} onClick={() => setMethod(value)}>{paymentNames[value]}</button>)}</div></Field>
      <Field label="Izoh"><FormInput name="note" maxLength={300} /></Field>
      <Feedback error={error} />
      <Button type="submit" disabled={isLoading}>{isLoading ? 'Saqlanmoqda…' : 'To‘lovni yozish'}</Button>
    </form>
  </Dialog>;
}

function PayrollAdjustmentForm({ item, month, type, onClose }) {
  const [add, { isLoading, error }] = useAddPayrollAdjustmentMutation();
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await add({ employee: item.employee, month, type, amount: Number(parseNumberInput(form.get('amount'))), note: form.get('note').trim() }).unwrap();
      onClose();
    } catch { /* Feedback displays the response. */ }
  }
  return <Dialog title={`${item.name} · ${type === 'bonus' ? 'bonus qo‘shish' : 'jarima kiritish'}`} draftId={`${item.employee}:${month}:${type}`} onClose={onClose}>
    <form className="stack" onSubmit={submit}>
      <Field label="Summa (so‘m)"><PayrollAmountInput max={1e12} /></Field>
      <Field label="Sabab"><FormInput name="note" minLength={2} maxLength={250} required /></Field>
      <Feedback error={error} />
      <Button type="submit" disabled={isLoading}>{isLoading ? 'Saqlanmoqda…' : 'Saqlash'}</Button>
    </form>
  </Dialog>;
}

function EditPayrollPayment({ item, payment, onClose }) {
  const [edit, { isLoading, error }] = useEditSalaryPaymentMutation();
  const [method, setMethod] = useState(payment.method);
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await edit({ employee: item.employee, payment: payment._id, amount: Number(parseNumberInput(form.get('amount'))), method, note: form.get('note').trim() }).unwrap();
      onClose();
    } catch { /* Feedback displays the response. */ }
  }
  return <Dialog title="To‘lovni tahrirlash" draftId={payment._id} onClose={onClose}>
    <form className="stack" onSubmit={submit}>
      <Field label="To‘lov summasi (so‘m)"><PayrollAmountInput defaultValue={payment.amount} max={1e12} /></Field>
      <Field label="To‘lov turi"><div className="payroll-method-buttons" role="group" aria-label="To‘lov turi">{['cash', 'card', 'transfer'].map(value => <button key={value} type="button" className="payroll-method-button" aria-pressed={method === value} onClick={() => setMethod(value)}>{paymentNames[value]}</button>)}</div></Field>
      <Field label="Sabab"><FormInput name="note" maxLength={250} defaultValue={payment.note} /></Field>
      <Feedback error={error} />
      <Button type="submit" disabled={isLoading}>{isLoading ? 'Saqlanmoqda…' : 'Saqlash'}</Button>
    </form>
  </Dialog>;
}

function PayrollHistory({ item, onClose }) {
  const history = usePayrollHistoryQuery(item.employee);
  const [editing, setEditing] = useState(null);
  const [remove, { isLoading: deleting, error: deleteError }] = useDeleteSalaryPaymentMutation();
  return <Dialog title={`${item.name} · to‘lovlar tarixi`} onClose={onClose} className="payroll-history-dialog">
    <Feedback error={deleteError} />
    <Pending loading={history.isLoading} error={history.error} retry={history.refetch}>
      {history.data?.length ? <DataTable rows={history.data} columns={[
        { key: 'date', label: 'Sana', render: entry => dateTimeNumeric(entry.date) },
        { key: 'month', label: 'Oylik', render: entry => dayjs(`${entry.month}-01`).locale('uz-latn').format('MMMM YYYY') },
        { key: 'type', label: 'Turi', render: entry => <Badge tone={entry.type === 'bonus' ? 'success' : entry.type === 'penalty' ? 'warning' : 'neutral'}>{entry.type === 'payment' ? 'To‘lov' : entry.type === 'bonus' ? 'Bonus' : 'Jarima'}</Badge> },
        { key: 'method', label: 'To‘lov turi', render: entry => entry.method ? paymentNames[entry.method] : '—' },
        { key: 'amount', label: 'Summa', render: entry => <strong className={entry.type === 'penalty' ? 'payroll-due' : 'payroll-credit'}>{entry.type === 'penalty' ? '−' : entry.type === 'bonus' ? '+' : ''}{money(entry.amount)}</strong> },
        { key: 'note', label: 'Sabab', render: entry => entry.note || '—' },
        { key: 'actions', label: 'Amallar', render: entry => entry.type === 'payment' ? <div className="table-actions"><TableAction action="edit" label="To‘lovni tahrirlash" onClick={() => setEditing(entry)} /><Popconfirm title="To‘lov o‘chirilsinmi?" description="To‘langan summa va qoldiq qayta hisoblanadi." okText="O‘chirish" cancelText="Bekor qilish" onConfirm={() => remove({ employee: item.employee, payment: entry._id })}><TableAction action="delete" label="To‘lovni o‘chirish" disabled={deleting} /></Popconfirm></div> : '—' },
      ]} /> : <Empty title="To‘lov va jarima tarixi yo‘q" />}
    </Pending>
    {editing && <EditPayrollPayment item={item} payment={editing} onClose={() => setEditing(null)} />}
  </Dialog>;
}

function PayrollMonths({ item, month, onClose }) {
  const rows = [...(item.previous || []), { ...item, month }].reverse();
  return <Dialog title={`${item.name} · oyma-oy hisob`} onClose={onClose} className="payroll-months-dialog">
    <DataTable rows={rows} rowKey={row => row.month} columns={[
      { key: 'month', label: 'Oy', render: row => dayjs(`${row.month}-01`).locale('uz-latn').format('MMMM YYYY') },
      { key: 'baseSalary', label: 'Oylik', render: row => money(row.baseSalary) },
      { key: 'kpi', label: 'KPI', render: row => money(row.kpi) },
      { key: 'bonus', label: 'Bonus', render: row => money(row.bonus) },
      { key: 'penalty', label: 'Jarima', render: row => money(row.penalty) },
      { key: 'total', label: 'Hisoblangan', render: row => money(row.total) },
      { key: 'carryIn', label: 'Oldingi avans', render: row => row.carryIn > 0 ? <span className="payroll-credit">{money(row.carryIn)}</span> : '—' },
      { key: 'paid', label: 'To‘langan', render: row => money(row.paid) },
      { key: 'balance', label: 'Qoldiq', render: row => row.remaining > 0 ? <strong className="payroll-due">Haq: {money(row.remaining)}</strong> : row.overpaid > 0 ? <strong className="payroll-credit">Avans: {money(row.overpaid)}</strong> : <span className="payroll-credit">To‘langan</span> },
    ]} />
  </Dialog>;
}

export function PayrollPage() {
  const [tab, setTab] = useState('salary');
  const [month, setMonth] = useState(() => todayISO().slice(0, 7));
  const [paying, setPaying] = useState(null);
  const [adjusting, setAdjusting] = useState(null);
  const [history, setHistory] = useState(null);
  const [months, setMonths] = useState(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const payroll = usePayrollQuery(month, { skip: !month });
  const items = payroll.currentData || [];
  const shown = rankSearchResults(items.filter(item => item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) && (status === 'all' || status === 'due' && (item.remaining > 0 || item.previousDue > 0) || status === 'credit' && (item.overpaid > 0 || item.previousCredit > 0) || status === 'paid' && item.remaining === 0 && item.previousDue === 0)), search);
  const campaignShown = rankSearchResults(items.filter(item => item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) && (item.campaignAreaSold || item.campaignAreaReturned)), search);
  const campaignTotal = campaignShown.reduce((sum, item) => sum + (item.campaignBonusNet || 0), 0);
  const filterControls = () => <>
    <DatePicker picker="month" size="small" locale={{ ...uzDatePickerLocale, lang: { ...uzDatePickerLocale.lang, locale: 'uz-latn' } }} aria-label="Oy" value={month ? dayjs(`${month}-01`).locale('uz-latn') : null} format="MMMM YYYY" disabledDate={date => date.format('YYYY-MM') > todayISO().slice(0, 7)} onChange={date => setMonth(date?.format('YYYY-MM') || '')} allowClear={false} />
    {tab === 'salary' && <Select aria-label="Holat" size="small" value={status} onChange={event => setStatus(event.target.value)}><option value="all">Barchasi</option><option value="due">To‘lanmagan</option><option value="paid">To‘langan</option><option value="credit">Ortiqcha to‘langan</option></Select>}
  </>;
  return <div className="stack page-stack">
    <PageHeader title="Oylik, bonus va jarimalar" description="Asosiy oylik, KPI, bonus, jarima va to‘lovlar." />
    <Panel>
      <Segmented size="small" className="payroll-tabs" value={tab} onChange={setTab} options={[{ label: 'Oylik va bonuslar', value: 'salary' }, { label: 'Aksiya bonusi', value: 'campaign' }]} />
      <div className="payroll-filters"><FormInput aria-label="Xodim" size="small" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Xodimni qidiring" /><div className="payroll-desktop-filters">{filterControls()}</div><Button className="payroll-filter-trigger" variant="secondary" aria-label="Filtrlarni ochish" onClick={() => setFiltersOpen(true)}><ListFilter size={18} /></Button></div>
      <Pending loading={payroll.isLoading || (payroll.isFetching && !payroll.currentData)} error={payroll.error} retry={payroll.refetch}>
        {tab === 'campaign' ? <>
          <p className="muted">Tanlangan oyda sotilgan aksiya mahsulotlari maydoni bo‘yicha hisoblandi. Bu summa oylik jadvalidagi KPI tarkibida ham bor.</p>
          {!campaignShown.length ? <Empty title="Bu oy aksiya bonusi hisoblanmagan" /> : <><DataTable rows={campaignShown} rowKey={item => item.employee} columns={[
            { key: 'name', label: 'Xodim', render: item => <strong>{item.name}</strong> },
            { key: 'sold', label: 'Sotilgan maydon', render: item => `${number(item.campaignAreaSold)} m²` },
            { key: 'returned', label: 'Qaytarilgan maydon', render: item => `${number(item.campaignAreaReturned)} m²` },
            { key: 'netArea', label: 'Sof maydon', render: item => `${number(item.campaignAreaNet)} m²` },
            { key: 'earned', label: 'Hisoblangan', render: item => money(item.campaignBonusEarned) },
            { key: 'reversed', label: 'Qaytarilgan bonus', render: item => money(item.campaignBonusReturned) },
            { key: 'net', label: 'Jami bonus', render: item => <strong>{money(item.campaignBonusNet)}</strong> },
          ]} /><p><strong>Oy bo‘yicha jami: {money(campaignTotal)}</strong></p></>}
        </> : !shown.length ? <Empty title={items.length ? 'Filtrga mos xodim topilmadi' : 'Oylik ma’lumoti yo‘q'} /> : <DataTable rows={shown} rowKey={item => item.employee} columns={[
          { key: 'name', label: 'Xodim', render: item => <strong>{item.name}</strong> },
          { key: 'baseSalary', label: 'Asosiy oylik', render: item => money(item.baseSalary) },
          { key: 'kpi', label: 'KPI', render: item => money(item.kpi) },
          { key: 'bonus', label: 'Bonus', render: item => <span className="payroll-credit">+{money(item.bonus)}</span> },
          { key: 'penalty', label: 'Jarima', render: item => <span className="payroll-due">−{money(item.penalty)}</span> },
          { key: 'total', label: 'Jami', render: item => <strong>{money(item.total)}</strong> },
          { key: 'paid', label: 'To‘langan', render: item => money(item.paid) },
          { key: 'remaining', label: 'Qoldiq', render: item => item.overpaid > 0 ? <span className="payroll-credit">Avans: {money(item.overpaid)}</span> : <span className={item.remaining > 0 ? 'payroll-due' : 'payroll-credit'}>{money(item.remaining)}</span> },
          { key: 'previous', label: 'Oldingi oylar', render: item => <Button variant="secondary" className="payroll-month-button" onClick={() => setMonths(item)} aria-label={`${item.name}: oylar tarixi`}>Oylar tarixi</Button> },
          { key: 'actions', label: 'Amallar', align: 'end', render: item => <div className="table-actions">
            <Button variant="secondary" className="payroll-action-icon payroll-action-bonus" aria-label={`${item.name}: bonus qo‘shish`} title="Bonus qo‘shish" onClick={() => setAdjusting({ item, type: 'bonus' })}><Plus size={17} aria-hidden="true" /></Button>
            <Button variant="secondary" className="payroll-action-icon payroll-action-penalty" aria-label={`${item.name}: jarima kiritish`} title="Jarima kiritish" onClick={() => setAdjusting({ item, type: 'penalty' })}><Minus size={17} aria-hidden="true" /></Button>
            <TableAction action="history" label="To‘lovlar tarixi" onClick={() => setHistory(item)} />
            <TableAction action="payment" label="To‘lov yoki avans" onClick={() => setPaying(item)} />
          </div> },
        ]} />}
      </Pending>
    </Panel>
    {filtersOpen && <Dialog title="Oylik filtrlari" onClose={() => setFiltersOpen(false)} className="payroll-filter-dialog"><div className="payroll-modal-filters">{filterControls()}<Button onClick={() => setFiltersOpen(false)}>Natijalarni ko‘rish</Button></div></Dialog>}
    {paying && <SalaryPayment item={paying} month={month} onClose={() => setPaying(null)} />}
    {adjusting && <PayrollAdjustmentForm item={adjusting.item} type={adjusting.type} month={month} onClose={() => setAdjusting(null)} />}
    {history && <PayrollHistory item={items.find(item => item.employee === history.employee) || history} onClose={() => setHistory(null)} />}
    {months && <PayrollMonths item={items.find(item => item.employee === months.employee) || months} month={month} onClose={() => setMonths(null)} />}
  </div>;
}

const auditActions = {
  'product.create': 'Mahsulot yaratildi', 'product.update': 'Mahsulot tahrirlandi',
  'product.archive': 'Mahsulot arxivlandi', 'product.restore': 'Mahsulot arxivdan chiqarildi',
  'price.create': 'Narx yozuvi yaratildi', 'price.update': 'Narx yozuvi tahrirlandi', 'price.delete': 'Narx yozuvi o‘chirildi',
  'product.clear': 'Mahsulotlar katalogi tozalandi',
  'supplier.create': 'Yetkazib beruvchi yaratildi', 'supplier.update': 'Yetkazib beruvchi tahrirlandi',
  'procurement.post': 'Kirim hujjati tasdiqlandi', 'procurement.cancel': 'Kirim hujjati bekor qilindi',
  'procurement.legacy.import': 'Avvalgi kirim yangi hisobga o‘tkazildi',
  'supplier.payment': 'Yetkazib beruvchiga to‘lov', 'supplier.payment.reverse': 'Yetkazib beruvchi to‘lovi bekor qilindi',
  'money.account.create': 'Pul hisobi ochildi', 'money.account.fund': 'Pul hisobiga mablag‘ kiritildi',
  'stock.receive': 'Mahsulot kirimi', 'stock.count': 'Mahsulot sanog‘i', 'sale.create': 'Sotuv',
  'sale.return': 'Sotuv qaytarildi', 'debt.payment': 'Qarz to‘lovi', 'shift.open': 'Smena ochildi',
  'shift.close': 'Smena yopildi', 'expense.create': 'Xarajat qo‘shildi', 'expense.update': 'Xarajat tahrirlandi', 'expense.delete': 'Xarajat o‘chirildi', 'employee.create': 'Xodim qo‘shildi',
  'employee.update': 'Xodim tahrirlandi', 'employee.archive': 'Xodim arxivlandi', 'employee.restore': 'Xodim arxivdan chiqarildi', 'payroll.pay': 'Oylik to‘lovi', 'settings.update': 'Sozlamalar yangilandi',
  'payroll.adjust': 'Oylikka bonus yoki jarima qo‘shildi', 'payroll.payment.update': 'Oylik to‘lovi tahrirlandi', 'payroll.payment.delete': 'Oylik to‘lovi o‘chirildi',
  'attendance.set': 'Davomat belgilandi', 'attendance.clear': 'Davomat belgisi o‘chirildi',
  'reservation.create': 'Bron yaratildi', 'reservation.update': 'Bron tahrirlandi', 'reservation.cancel': 'Bron bekor qilindi', 'reservation.refund': 'Bron avansi qaytarildi', 'reservation.expire': 'Bron muddati tugadi',
  'campaign.create': 'Aksiya yaratildi', 'campaign.update': 'Aksiya tahrirlandi', 'customer.create': 'Mijoz qo‘shildi', 'customer.update': 'Mijoz tahrirlandi',
  'organization.create': 'Tashkilot qo‘shildi', 'debt.collect': 'Qarz to‘lovi qabul qilindi',
  'stock.count.create': 'Ombor sanog‘i boshlandi', 'stock.count.approve': 'Ombor sanog‘i tasdiqlandi', 'stock.count.cancel': 'Ombor sanog‘i bekor qilindi',
  'supplier.payment.update': 'Yetkazib beruvchi to‘lovi tahrirlandi', 'supplier.payment.delete': 'Yetkazib beruvchi to‘lovi o‘chirildi',
};
const auditActionName = item => item.action === 'payroll.adjust'
  ? item.detail?.type === 'penalty' ? 'Xodimga jarima yozildi' : 'Xodimga bonus qo‘shildi'
  : auditActions[item.action] || 'Boshqa amal';

function AuditSaleDetails({ sale }) {
  if (!sale?.lines?.length) return null;
  return <section className="audit-sale-details">
    <h3>Mahsulotlar</h3>
    {(sale.lines || []).map((line, index) => {
      const area = Number(line.areaQuantity) > 0 ? Number(line.areaQuantity) : line.unit === 'm2' ? Number(line.quantity)
        : Number(line.width) * Number(line.unit === 'metr' ? line.quantity : line.length) * Number(line.unit === 'metr' ? 1 : line.quantity);
      const dimensions = line.unit === 'metr'
        ? `${number(line.width)} × ${number(line.quantity)} m`
        : Number(line.width) > 0 && Number(line.length) > 0 ? `${number(line.width)} × ${number(line.length)} m` : '—';
      return <div className="audit-sale-line" key={index}>
        <strong>{line.name || `Mahsulot ${index + 1}`}</strong>
        <dl>
          <div><dt>O‘lchami</dt><dd>{dimensions}</dd></div>
          <div><dt>Miqdor</dt><dd>{number(line.quantity)} {line.unit === 'metr' ? 'm' : line.unit === 'm2' ? 'm²' : 'dona'}</dd></div>
          <div><dt>Sotilgan maydon</dt><dd>{area > 0 ? `${number(area)} m²` : '—'}</dd></div>
          <div><dt>1 m² narxi</dt><dd>{area > 0 ? money(Math.round(Number(line.subtotal ?? line.total) / area / 10) * 10) : '—'}</dd></div>
          {line.discount > 0 && <div><dt>Chegirma</dt><dd>{money(line.discount)}</dd></div>}
          {line.bonusUsed > 0 && <div><dt>Ishlatilgan bonus</dt><dd>{money(line.bonusUsed)}</dd></div>}
          {line.returnedQuantity > 0 && <div><dt>Qaytgan miqdor</dt><dd>{number(line.returnedQuantity)}</dd></div>}
          <div><dt>Jami</dt><dd>{money(line.total ?? line.subtotal)}</dd></div>
        </dl>
      </div>;
    })}
    {(sale.sellerName || sale.customerPhone || sale.organizationPhone || sale.dueDate) && <dl className="audit-detail-list">
      {sale.sellerName && <div><dt>Sotuvchi</dt><dd>{sale.sellerName}</dd></div>}
      {sale.customerPhone && <div><dt>Mijoz telefoni</dt><dd>{sale.customerPhone}</dd></div>}
      {sale.organizationPhone && <div><dt>Tashkilot telefoni</dt><dd>{sale.organizationPhone}</dd></div>}
      {sale.dueDate && <div><dt>To‘lov muddati</dt><dd>{dateTime(sale.dueDate)}</dd></div>}
    </dl>}
  </section>;
}

export function AuditPage() {
  const { token } = useAuth();
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [action, setAction] = useState('all');
  const [employee, setEmployee] = useState('');
  const [dateRange, setDateRange] = useState(null);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportError, setExportError] = useState('');
  const employees = useEmployeesQuery();
  useEffect(() => {
    const timer = setTimeout(() => setAppliedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const audit = useAuditQuery({ page, search: appliedSearch, action, employee,
    from: dateRange?.[0]?.format('YYYY-MM-DD') || '', to: dateRange?.[1]?.format('YYYY-MM-DD') || '' });
  const listLoading = search.trim() !== appliedSearch || audit.isFetching;
  const items = audit.currentData?.items || [];
  const total = audit.currentData?.total || 0;
  const actions = [...new Set(audit.data?.actions || [])].sort((a, b) => (auditActions[a] || a).localeCompare(auditActions[b] || b));
  const pageCount = Math.max(1, Math.ceil(total / 50));
  const currentPage = Math.min(page, pageCount);
  const exportAudit = () => {
    setExportError('');
    const params = new URLSearchParams({ search: appliedSearch, action: action === 'all' ? '' : action, employee,
      from: dateRange?.[0]?.format('YYYY-MM-DD') || '', to: dateRange?.[1]?.format('YYYY-MM-DD') || '' });
    downloadApi(`audit/export?${params}`, token, 'Gilam-amallar-tarixi.xlsx').catch(error => setExportError(error.message));
  };
  const filterControls = () => <>
    <AntSelect size="small" aria-label="Amal turi" value={action} onChange={value => { setAction(value); setPage(1); }} options={[{ value: 'all', label: 'Barcha amallar' }, ...actions.map(value => ({ value, label: auditActions[value] || 'Boshqa amal' }))]} />
    <AntSelect size="small" aria-label="Xodim filtri" value={employee} onChange={value => { setEmployee(value); setPage(1); }} showSearch optionFilterProp="label" options={[{ value: '', label: 'Barcha xodimlar' }, ...(employees.data || []).map(row => ({ value: row._id, label: row.name }))]} />
    <DatePicker.RangePicker size="small" aria-label="Amallar sanalari oralig‘i" value={dateRange} onChange={value => { setDateRange(value); setPage(1); }} locale={uzDatePickerLocale} format="DD.MM.YYYY" placeholder={['Boshlanish sanasi', 'Tugash sanasi']} inputReadOnly allowClear />
  </>;
  return <div className="stack page-stack">
    <PageHeader title="Amallar tarixi" description="Xodimlar bajargan amallar va ularning tafsilotlari." />
    <Panel>
      <div className="audit-filters"><FormInput size="small" type="search" aria-label="Amallarni qidirish" placeholder="Amal yoki hujjatni qidiring" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /><div className="audit-desktop-filters">{filterControls()}</div><Button className="audit-filter-trigger" variant="secondary" aria-label="Filtrlarni ochish" onClick={() => setFiltersOpen(true)}><ListFilter size={18} /></Button><Button className="audit-export-button" variant="secondary" aria-label="Amallar tarixini Excelga yuklash" onClick={exportAudit} disabled={listLoading || !total}><Download size={16} /><span>Excelga yuklash</span></Button></div>
      {exportError && <Feedback error={exportError} />}
      <Pending loading={listLoading} error={audit.error} retry={audit.refetch}>
        {!items.length ? <Empty title={search || action !== 'all' || employee || dateRange ? 'Mos amal topilmadi' : 'Amallar hali yozilmagan'} /> : <DataTable rows={items} columns={[
          { key: 'createdAt', label: 'Vaqt', render: item => dateTime(item.createdAt) },
          { key: 'actorName', label: 'Xodim', render: item => item.actorName || 'Tizim' },
          { key: 'action', label: 'Amal', render: item => <strong>{auditActionName(item)}</strong> },
          { key: 'detail', label: 'Qisqacha', render: item => <span className="audit-summary">{auditSummary(item)}</span> },
          { key: 'actions', label: 'Tafsilot', align: 'end', render: item => <Button variant="secondary" className="btn-sm" onClick={() => setSelected(item)}>Ko‘rish</Button> },
        ]} />}
      </Pending>
      {!listLoading && total > 50 && <div className="audit-pagination"><span>{total} ta yozuv · {currentPage}/{pageCount} sahifa</span><div><Button variant="secondary" className="btn-sm" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Oldingi</Button><Button variant="secondary" className="btn-sm" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Keyingi</Button></div></div>}
    </Panel>
    {filtersOpen && <Dialog title="Amallar filtrlari" onClose={() => setFiltersOpen(false)} className="audit-filter-dialog"><div className="audit-modal-filters">{filterControls()}<Button onClick={() => setFiltersOpen(false)}>Natijalarni ko‘rish</Button></div></Dialog>}
    {selected && <Dialog title={auditActionName(selected)} onClose={() => setSelected(null)} className="audit-dialog">
      <p className="audit-dialog-meta">{dateTime(selected.createdAt)} · {selected.actorName || 'Tizim'}</p>
      {selected.targetName && <p className="audit-dialog-meta">{selected.targetName}</p>}
      {selected.detail?.fields?.length > 0 && !selected.detail?.before && <p className="audit-dialog-meta">Bu eski yozuvda avvalgi va yangi qiymatlar saqlanmagan; faqat tahrirga yuborilgan maydonlar ma’lum.</p>}
      {selected.action === 'sale.create' && <AuditSaleDetails sale={selected.saleDetails} />}
      {auditChanges(selected.detail).length > 0 && <div className="audit-changes">{auditChanges(selected.detail).map((change, index) => <div className="audit-change" key={`${change.label}-${index}`}><strong>{change.label}</strong><span className="audit-change-old">{change.before}</span><span className="audit-change-arrow" aria-hidden="true">→</span><span className="audit-change-new">{change.after}</span></div>)}</div>}
      {auditOtherRows(selected.detail).length ? <dl className="audit-detail-list">{auditOtherRows(selected.detail).filter(row => selected.action !== 'sale.create' || !selected.saleDetails?.lines?.length || row.label !== 'Mahsulotlar').map((row, index) => <div key={`${row.label}-${index}`}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl> : !auditChanges(selected.detail).length && selected.currentDetails && <><p className="audit-dialog-meta">Bog‘liq yozuvning hozirgi holati:</p><dl className="audit-detail-list">{auditOtherRows(selected.currentDetails).map((row, index) => <div key={`${row.label}-${index}`}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl></>}
      {selected.receiptDimensions?.length > 0 && <dl className="audit-detail-list">{selected.receiptDimensions.flatMap((line, index) => [
        { label: selected.receiptDimensions.length === 1 ? 'Eni' : `${line.name || `Mahsulot ${index + 1}`} — eni`, value: line.width != null ? `${line.width} m` : '—' },
        { label: selected.receiptDimensions.length === 1 ? 'Uzunligi' : `${line.name || `Mahsulot ${index + 1}`} — uzunligi`, value: line.length != null ? `${line.length} m` : '—' },
      ]).map((row, index) => <div key={`${row.label}-${index}`}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>}
      {!auditOtherRows(selected.detail).length && !auditChanges(selected.detail).length && !selected.currentDetails && <p className="audit-dialog-meta">{auditActionName(selected)}{selected.targetName ? ` · ${selected.targetName}` : ''}</p>}
      <div className="audit-dialog-actions"><Button variant="secondary" onClick={() => setSelected(null)}>Yopish</Button></div>
    </Dialog>}
  </div>;
}

function ShopSettings({ data }) {
  const [save, result] = useSaveSettingsMutation();
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await save({
      shopName: form.get('shopName').trim(),
      shopPhone: form.get('shopPhone').trim(),
      shopAddress: form.get('shopAddress').trim(),
      autoPrintReceipt: form.get('autoPrintReceipt') === 'on',
    });
  }
  return <Panel title="Do‘kon ma’lumotlari" description="Do‘kon rekvizitlari va chek chiqarish sozlamalari.">
    <form className="stack" onSubmit={submit}>
      <div className="form-grid shop-settings-form-grid">
        <Field label="Do‘kon nomi"><FormInput name="shopName" defaultValue={data.shopName} required minLength={2} maxLength={100} /></Field>
        <Field label="Do‘kon telefoni"><FormInput name="shopPhone" type="tel" defaultValue={data.shopPhone ?? ''} placeholder="+998 90 123 45 67" maxLength={30} /></Field>
        <Field label="Do‘kon manzili"><FormInput name="shopAddress" defaultValue={data.shopAddress ?? ''} placeholder="Manzilni kiriting" maxLength={240} /></Field>
      </div>
      <label className="checkbox-row"><FormInput type="checkbox" name="autoPrintReceipt" defaultChecked={data.autoPrintReceipt !== false} /> Sotuv saqlanganda chekni avtomatik chiqarish</label>
      <Feedback error={result.error} success={result.isSuccess ? 'Do‘kon ma’lumotlari saqlandi.' : null} />
      <div><Button type="submit" disabled={result.isLoading}>{result.isLoading ? 'Saqlanmoqda…' : 'Saqlash'}</Button></div>
    </form>
  </Panel>;
}

function EmployeeAccessSettings({ data }) {
  const [save, result] = useSaveSettingsMutation();
  function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save({ employeeAccessStart: form.get('employeeAccessStart'), employeeAccessEnd: form.get('employeeAccessEnd') });
  }
  return <Panel title="Xodimlar kirish vaqti" description="Sotuvchi va omborchi faqat belgilangan Toshkent vaqti oralig‘ida tizimdan foydalana oladi. Administratorga cheklov qo‘llanmaydi.">
    <form className="stack" onSubmit={submit}>
      <div className="form-grid shop-settings-form-grid">
        <Field label="Boshlanish vaqti"><FormInput type="time" name="employeeAccessStart" defaultValue={data.employeeAccessStart ?? '07:00'} required /></Field>
        <Field label="Tugash vaqti"><FormInput type="time" name="employeeAccessEnd" defaultValue={data.employeeAccessEnd ?? '17:00'} required /></Field>
      </div>
      <Feedback error={result.error} success={result.isSuccess ? 'Kirish vaqti saqlandi.' : null} />
      <div><Button type="submit" disabled={result.isLoading}>{result.isLoading ? 'Saqlanmoqda…' : 'Saqlash'}</Button></div>
    </form>
  </Panel>;
}

function TelegramSettings({ data }) {
  const [save, result] = useSaveSettingsMutation();
  return <Panel title="Telegram ma’lumotlari" actions={<Switch
    aria-label="Telegram hisobotini yuborish"
    checked={Boolean(data.telegramEnabled && data.telegramConfigured)}
    loading={result.isLoading}
    disabled={!data.telegramConfigured}
    onChange={telegramEnabled => save({ telegramEnabled })}
  />}>
    <div className="stack">
      <Field label="Yuborish soati" hint="Toshkent vaqti">
        <Select aria-label="Telegram hisobotini yuborish soati" value={data.telegramHour ?? 20} disabled={result.isLoading}
          onChange={event => save({ telegramHour: Number(event.target.value) })}>
          {Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>)}
        </Select>
      </Field>
      <Feedback error={result.error} />
    </div>
  </Panel>;
}

function UsdRateSettings({ data }) {
  const [save, result] = useSaveSettingsMutation();
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await save({ usdMarkup: Number(parseNumberInput(form.get('usdMarkup'))) });
  }
  const rate = data.exchangeRate;
  return <Panel title="Dollar kursi" description="Markaziy bank kursiga ustama qo‘shilib, yuqoriga 100 so‘mlikkacha yaxlitlanadi.">
    {rate ? <><strong>1 USD = {number(rate.rate)} so‘m</strong>
      <p>Markaziy bank: {number(rate.official)} so‘m · {rate.date}{rate.stale ? ' · kurs yangilanmadi, oxirgi saqlangan qiymat ishlatilmoqda' : ''}</p></> : <p>Kursni hozir olib bo‘lmadi. Sahifani qayta yuklang.</p>}
    <form className="stack" onSubmit={submit}>
      <Field label="Ustama (so‘m)" hint="Yangi kirim va to‘lovlarga qo‘llanadi. Saqlangan hujjatlar kursi o‘zgarmaydi.">
        <FormattedNumberInput name="usdMarkup" min={0} max={10_000} precision={0} inputMode="numeric" defaultValue={data.usdMarkup ?? 100} required />
      </Field>
      <Feedback error={result.error} success={result.isSuccess ? 'Ustama saqlandi.' : null} />
      <div><Button type="submit" disabled={result.isLoading}>{result.isLoading ? 'Saqlanmoqda…' : 'Saqlash'}</Button></div>
    </form>
  </Panel>;
}

const salePriceModes = [
  { value: 'manual', label: 'Qo‘lda', hint: 'Xodim sotuv summasini o‘zi kiritadi.' },
  { value: 'auto_edit', label: 'Avtomatik + tahrir', hint: 'Summa narxlar katalogi bo‘yicha o‘zi hisoblanadi, xodim o‘zgartira oladi.' },
  { value: 'auto', label: 'Avtomatik', hint: 'Summa faqat narxlar katalogi bo‘yicha hisoblanadi, xodim o‘zgartira olmaydi.' },
];

function SalePriceSettings({ data }) {
  const [save, result] = useSaveSettingsMutation();
  const [notify, notificationHolder] = notification.useNotification();
  const saved = data.salePriceMode ?? 'manual';
  const [mode, setMode] = useState(saved);
  useEffect(() => { setMode(saved); }, [saved]);
  const dirty = mode !== saved;
  return <Panel title="Sotuv summasi" description="Yangi sotuvda gilam summasi qanday aniqlanishini tanlang. Paxta har doim vazn × 1 kg narxi bo‘yicha hisoblanadi.">
    {notificationHolder}
    <form className="stack" onSubmit={async event => { event.preventDefault(); if (!dirty) return; const response = await save({ salePriceMode: mode }); if (!response.error) notify.success({ message: 'Saqlandi.', duration: 2 }); }}>
      <div className="mode-buttons" role="radiogroup" aria-label="Sotuv summasini aniqlash usuli">
        {salePriceModes.map(({ value, label }) => <button key={value} type="button" role="radio" aria-checked={mode === value} className={`mode-button${mode === value ? ' is-active' : ''}`} onClick={() => setMode(value)}>{label}</button>)}
      </div>
      <p className="muted">{salePriceModes.find(item => item.value === mode)?.hint} Avtomatik usullarda narx “Narxlar katalogi”dagi kategoriya narxidan (aksiya chegirmasi bilan) olinadi; narxi kiritilmagan mahsulotni sotib bo‘lmaydi.</p>
      <Feedback error={result.error} />
      <div><Button type="submit" disabled={!dirty || result.isLoading}>{result.isLoading ? 'Saqlanmoqda…' : 'Saqlash'}</Button></div>
    </form>
  </Panel>;
}

function RollSettings({ data }) {
  const [save, result] = useSaveSettingsMutation();
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await save({ rollRemnantMeters: Number(parseNumberInput(form.get('rollRemnantMeters'))) });
  }
  return <Panel title="Rulon qoldig‘i" description="Qoldig‘i shu uzunlikdan oshmaydigan rulon “Kam qoldiq” deb belgilanadi.">
    <form className="stack" onSubmit={submit}>
      <Field label="Kam qoldiq chegarasi (m)" hint="Rulonlar oynasida ajratib ko‘rsatiladi. 0 — belgilanmasin.">
        <FormattedNumberInput name="rollRemnantMeters" min={0} max={100} precision={2} inputMode="decimal" defaultValue={data.rollRemnantMeters ?? 3} required />
      </Field>
      <Feedback error={result.error} success={result.isSuccess ? 'Chegara saqlandi.' : null} />
      <div><Button type="submit" disabled={result.isLoading}>{result.isLoading ? 'Saqlanmoqda…' : 'Saqlash'}</Button></div>
    </form>
  </Panel>;
}

function CampaignBonusSettings({ data }) {
  const [save, result] = useSaveSettingsMutation();
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await save({ campaignBonusPerSquareMeter: Number(parseNumberInput(form.get('campaignBonusPerSquareMeter'))) });
  }
  return <Panel title="Aksiya xodim bonusi">
    <form className="stack" onSubmit={submit}>
      <Field label="1 m² uchun bonus (so‘m)" hint="Yangi aksiya savdolariga qo‘llanadi. Oldingi savdolar bonusi o‘zgarmaydi.">
        <FormattedNumberInput name="campaignBonusPerSquareMeter" min={0} max={1_000_000} precision={0} inputMode="numeric" defaultValue={data.campaignBonusPerSquareMeter ?? 500} required />
      </Field>
      <Feedback error={result.error} success={result.isSuccess ? 'Bonus stavkasi saqlandi.' : null} />
      <div><Button type="submit" disabled={result.isLoading}>{result.isLoading ? 'Saqlanmoqda…' : 'Saqlash'}</Button></div>
    </form>
  </Panel>;
}

export function SettingsPage() {
  const settings = useSettingsQuery();
  const data = settings.data;
  return <div className="stack page-stack">
    <PageHeader title="Sozlamalar" description="Do‘kon va Telegram ma’lumotlarini alohida boshqaring." />
    <Pending loading={settings.isLoading} error={settings.error} retry={settings.refetch}>
      {data && <div className="settings-grid">
        <ShopSettings data={data} />
        <EmployeeAccessSettings data={data} />
        <UsdRateSettings data={data} />
        <SalePriceSettings data={data} />
        <RollSettings data={data} />
        <CampaignBonusSettings data={data} />
        <TelegramSettings data={data} />
      </div>}
    </Pending>
  </div>;
}

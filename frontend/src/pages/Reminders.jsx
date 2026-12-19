import { useMemo, useState } from 'react';
import { Button, DatePicker, Input, Modal, Popconfirm, Select, message } from 'antd';
import dayjs from 'dayjs';
import uzDatePickerLocale from 'antd/es/date-picker/locale/uz_UZ';
import { Check, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAddReminderMutation, useDeleteReminderMutation, useRemindersQuery, useUpdateReminderMutation } from '../api';
import './reminders.css';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const initialForm = { text: '', dueDate: '', priority: 'normal' };

export default function Reminders({ user }) {
  const { data: reminders = [], isLoading, isError, refetch } = useRemindersQuery(undefined, { pollingInterval: 30_000 });
  const [add, adding] = useAddReminderMutation();
  const [update, updating] = useUpdateReminderMutation();
  const [remove] = useDeleteReminderMutation();
  const [form, setForm] = useState(initialForm);
  const [editing, setEditing] = useState(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('active');
  const [expanded, setExpanded] = useState([]);
  const [pendingChecks, setPendingChecks] = useState([]);
  const date = today();
  const counts = { active: reminders.filter(item => !item.done).length, overdue: reminders.filter(item => !item.done && item.dueDate && item.dueDate < date).length, done: reminders.filter(item => item.done).length };
  const visible = useMemo(() => reminders.filter(item => {
    if (filter === 'active' && item.done || filter === 'overdue' && (item.done || !item.dueDate || item.dueDate >= date) || filter === 'done' && !item.done) return false;
    return `${item.text} ${item.owner?.name || ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  }).sort((a, b) => Number(a.done) - Number(b.done) || (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99') || Number(b.priority === 'important') - Number(a.priority === 'important') || new Date(b.createdAt) - new Date(a.createdAt)), [reminders, filter, query, date]);

  function openForm(item) {
    setEditing(item?._id || null);
    setForm(item ? { text: item.text, dueDate: item.dueDate || '', priority: item.priority || 'normal' } : initialForm);
    setOpen(true);
  }
  async function save(event) {
    event.preventDefault();
    if (!form.text.trim()) return;
    try {
      const body = { text: form.text.trim(), dueDate: form.dueDate || null, priority: form.priority };
      if (editing) await update({ id: editing, ...body }).unwrap();
      else await add(body).unwrap();
      setOpen(false);
      setForm(initialForm);
    } catch (error) { message.error(error?.data?.message || 'Eslatmani saqlab bo‘lmadi.'); }
  }
  async function toggle(item) {
    if (pendingChecks.includes(item._id)) return;
    setPendingChecks(current => [...current, item._id]);
    try { await update({ id: item._id, done: !item.done }).unwrap(); }
    catch (error) { message.error(error?.data?.message || 'Eslatmani yangilab bo‘lmadi.'); }
    finally { setPendingChecks(current => current.filter(id => id !== item._id)); }
  }
  async function deleteOne(id) {
    try { await remove(id).unwrap(); }
    catch (error) { message.error(error?.data?.message || 'Eslatmani o‘chirib bo‘lmadi.'); }
  }

  return <section className="reminders-page">
    <div className="reminder-toolbar">
      <div className="reminder-filters" role="group" aria-label="Eslatmalar filtri">
        <button type="button" className={filter === 'active' ? 'selected' : ''} onClick={() => setFilter('active')}>Faol <span>{counts.active}</span></button>
        <button type="button" className={filter === 'overdue' ? 'selected' : ''} onClick={() => setFilter('overdue')}>Muddati o‘tgan <span>{counts.overdue}</span></button>
        <button type="button" className={filter === 'done' ? 'selected' : ''} onClick={() => setFilter('done')}>Bajarilgan <span>{counts.done}</span></button>
        <button type="button" className={filter === 'all' ? 'selected' : ''} onClick={() => setFilter('all')}>Barchasi <span>{reminders.length}</span></button>
      </div>
      <Input size="small" className="reminder-search" prefix={<Search size={16} />} value={query} onChange={event => setQuery(event.target.value)} placeholder="Matn yoki muallif bo‘yicha qidirish" aria-label="Eslatmalarni qidirish" />
      <Button size="small" type="primary" icon={<Plus size={16} />} onClick={() => openForm()}>Yangi eslatma</Button>
    </div>
    {isLoading ? <p>Yuklanmoqda...</p> : isError ? <p>Eslatmalarni yuklab bo‘lmadi. <button type="button" onClick={refetch}>Qayta urinish</button></p> : !visible.length ? <p className="reminders-empty">Bu yerda eslatmalar yo‘q.</p> :
      <div className="reminder-list">{visible.map(item => {
        const mine = item.owner?._id === user._id;
        const long = item.text.length > 180 || item.text.split('\n').length > 3;
        const isExpanded = expanded.includes(item._id);
        const overdue = !item.done && item.dueDate && item.dueDate < date;
        return <article className={`reminder-card${item.done ? ' is-done' : ''}`} key={item._id}>
          <button type="button" className="reminder-check" disabled={!mine || pendingChecks.includes(item._id)} aria-label={item.done ? 'Bajarilmadi deb belgilash' : 'Bajarildi deb belgilash'} onClick={() => toggle(item)}>{item.done && <Check size={15} />}</button>
          <div className="reminder-body">
            <p className={long && !isExpanded ? 'reminder-clamped' : ''}>{item.text}</p>
            {long && <button className="reminder-expand" type="button" onClick={() => setExpanded(current => isExpanded ? current.filter(id => id !== item._id) : [...current, item._id])}>{isExpanded ? 'Yig‘ish' : 'Davomini ko‘rish'}</button>}
            <div className="reminder-meta"><span>{item.owner?.name || 'Noma’lum admin'}</span><span>{new Date(item.createdAt).toLocaleDateString('uz-UZ')}</span>{item.dueDate && <span className={`due-date${overdue ? ' overdue' : ''}`}>Muddat: {item.dueDate}</span>}{item.priority === 'important' && <span className="important">Muhim</span>}</div>
          </div>
          {mine && <div className="reminder-actions"><button className="reminder-edit" type="button" aria-label="Tahrirlash" title="Tahrirlash" onClick={() => openForm(item)}><Pencil size={17} /></button><Popconfirm title="Eslatma o‘chirilsinmi?" okText="O‘chirish" cancelText="Bekor qilish" onConfirm={() => { void deleteOne(item._id); }}><button className="reminder-delete" type="button" aria-label="O‘chirish" title="O‘chirish"><Trash2 size={17} /></button></Popconfirm></div>}
        </article>;
      })}</div>}
    <Modal title={editing ? 'Eslatmani tahrirlash' : 'Yangi eslatma'} open={open} onCancel={() => setOpen(false)} footer={null} destroyOnHidden width={440}>
      <form className="reminder-form" onSubmit={save}>
        <label>Matn<Input.TextArea size="small" value={form.text} onChange={event => setForm(current => ({ ...current, text: event.target.value }))} maxLength={2000} rows={3} autoFocus required placeholder="Nimani eslab qolish kerak?" /></label>
        <div className="reminder-form-row"><label>Muddat<DatePicker size="small" aria-label="Muddat" locale={uzDatePickerLocale} format="DD.MM.YYYY" placeholder="Sanani tanlang" value={form.dueDate ? dayjs(form.dueDate) : null} onChange={value => setForm(current => ({ ...current, dueDate: value?.format('YYYY-MM-DD') || '' }))} /></label><label>Muhimlik<Select size="small" aria-label="Muhimlik" value={form.priority} onChange={value => setForm(current => ({ ...current, priority: value }))} options={[{ value: 'normal', label: 'Odatiy' }, { value: 'important', label: 'Muhim' }]} /></label></div>
        <div className="reminder-form-actions"><Button size="small" onClick={() => setOpen(false)}>Bekor qilish</Button><Button size="small" type="primary" htmlType="submit" disabled={!form.text.trim() || adding.isLoading || updating.isLoading}>Saqlash</Button></div>
      </form>
    </Modal>
  </section>;
}

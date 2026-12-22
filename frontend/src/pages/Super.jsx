import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Input, Modal, Select, Switch, Table } from 'antd';
import { Ban, CalendarPlus, CheckCircle2, Clock, Download, Eraser, LogOut, Pencil, RefreshCw, Search, ShieldCheck, Store, StickyNote, Trash2 } from 'lucide-react';
import { apiBase } from '../api';
import './super.css';

// Platforma egasi paneli. Oddiy ilovadan butunlay alohida: o‘z tokeni (sessionStorage) va o‘z so‘rovlari bor,
// menyuda yoki kirish sahifasida havolasi yo‘q.
const storageKey = 'sag-super-token';
const statusLabels = { trial: 'Sinovda', active: 'Faol', blocked: 'Bloklangan', expired: 'Muddati tugagan' };
const pad = value => String(value).padStart(2, '0');
const formatDate = value => { const d = new Date(value); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; };
const formatDateTime = value => { const d = new Date(value); return `${formatDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function ago(value) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return 'hozirgina';
  if (minutes < 60) return `${minutes} daqiqa oldin`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} soat oldin`;
  return `${Math.round(minutes / 1440)} kun oldin`;
}

async function call(token, path, { method = 'GET', body, blob = false } = {}) {
  const response = await fetch(`${apiBase}/super/${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(data.message || 'Xatolik yuz berdi.');
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return null;
  return blob ? response : response.json();
}

function Login({ onToken }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      const { token } = await call(null, 'login', { method: 'POST', body: { username: values.get('username'), password: values.get('password') } });
      sessionStorage.setItem(storageKey, token);
      onToken(token);
    } catch (reason) { setError(reason.message); } finally { setBusy(false); }
  }
  return <main className="super-login">
    <form onSubmit={submit}>
      <span className="super-login__icon"><ShieldCheck size={26} /></span>
      <h1>Boshqaruv markazi</h1>
      <p>Faqat platforma egasi uchun</p>
      <Input size="small" name="username" placeholder="Login" autoComplete="username" autoCapitalize="none" required />
      <Input.Password size="small" name="password" placeholder="Parol" autoComplete="current-password" required />
      {error && <p className="super-error" role="alert">{error}</p>}
      <Button size="small" type="primary" htmlType="submit" loading={busy} block>Kirish</Button>
    </form>
  </main>;
}

function EditDialog({ shop, onSave, onClose }) {
  const [name, setName] = useState(shop.name);
  const [phone, setPhone] = useState(shop.phone || '');
  const [note, setNote] = useState(shop.note || '');
  const [blocked, setBlocked] = useState(shop.status === 'blocked');
  function save() {
    const body = {};
    if (name.trim() !== shop.name) body.name = name.trim();
    if (phone.trim() !== (shop.phone || '')) body.phone = phone.trim();
    if (note !== (shop.note || '')) body.note = note;
    if (blocked !== (shop.status === 'blocked')) body.status = blocked ? 'blocked' : 'unblocked';
    onSave(body);
  }
  return <Modal open title="Do‘konni tahrirlash" onCancel={onClose} onOk={save} okText="Saqlash" cancelText="Bekor qilish"
    okButtonProps={{ size: 'small', disabled: name.trim().length < 2 }} cancelButtonProps={{ size: 'small' }} destroyOnHidden>
    <div className="super-form">
      <label className="super-field">Do‘kon nomi
        <Input size="small" className="super-input" value={name} onChange={event => setName(event.target.value)} maxLength={80} autoFocus />
      </label>
      <label className="super-field">Telefon
        <Input size="small" className="super-input" value={phone} onChange={event => setPhone(event.target.value)} maxLength={30} placeholder="+998 90 123 45 67" />
      </label>
      <label className="super-field">Izoh
        <Input.TextArea size="small" value={note} onChange={event => setNote(event.target.value)} maxLength={500} rows={3} placeholder="Masalan: ertaga qo‘ng‘iroq qilish" />
      </label>
      {!shop.primary && <div className="super-switch">
        <Switch size="small" checked={blocked} onChange={setBlocked} />
        <div><b>Do‘konni bloklash</b><div className="super-muted">Bloklangan do‘kon xodimlari tizimga kira olmaydi. Blokdan chiqarilganda oldingi holati (sinov yoki faol) tiklanadi.</div></div>
      </div>}
    </div>
  </Modal>;
}

function ConfirmDialog({ shop, kind, onConfirm, onClose }) {
  const [typed, setTyped] = useState('');
  const copy = kind === 'delete'
    ? { title: 'Do‘konni o‘chirish', text: 'Do‘kon va uning BARCHA ma’lumoti butunlay o‘chadi. Avval eksport qilib oling.', action: 'Butunlay o‘chirish' }
    : { title: 'Do‘konni tozalash', text: 'Sotuv, kirim, mahsulot va boshqa ish ma’lumotlari o‘chadi. Xodimlar va sozlamalar qoladi.', action: 'Tozalash' };
  return <Modal open title={copy.title} onCancel={onClose} onOk={() => onConfirm(typed)} okText={copy.action} cancelText="Bekor qilish"
    okButtonProps={{ size: 'small', danger: true, disabled: typed.trim() !== shop.name }} cancelButtonProps={{ size: 'small' }} destroyOnHidden>
    <p className="super-warning">{copy.text} Bu amalni qaytarib bo‘lmaydi.</p>
    <label className="super-field">Tasdiqlash uchun do‘kon nomini yozing: <b>{shop.name}</b>
      <Input size="small" className="super-input" value={typed} onChange={event => setTyped(event.target.value)} autoFocus />
    </label>
  </Modal>;
}

function TrialCell({ shop }) {
  if (shop.status !== 'trial' || !shop.trialEndsAt) return <span className="super-muted">—</span>;
  const days = Math.ceil((new Date(shop.trialEndsAt).getTime() - Date.now()) / 86_400_000);
  return <div><b>{formatDate(shop.trialEndsAt)}</b>
    <div><span className={`super-chip ${shop.expired ? 'is-red' : days <= 3 ? 'is-amber' : 'is-blue'}`}><Clock size={12} />{shop.expired ? 'Tugagan' : `${days} kun qoldi`}</span></div></div>;
}

const stateOf = shop => shop.expired ? 'expired' : shop.status;
const cards = [
  { key: '', label: 'Jami do‘konlar', icon: Store, tone: 'purple' },
  { key: 'active', label: 'Faol', icon: CheckCircle2, tone: 'green' },
  { key: 'trial', label: 'Sinovda', icon: Clock, tone: 'blue' },
  { key: 'expired', label: 'Muddati tugagan', icon: CalendarPlus, tone: 'amber' },
  { key: 'blocked', label: 'Bloklangan', icon: Ban, tone: 'red' },
];

export default function Super() {
  const [token, setToken] = useState(() => sessionStorage.getItem(storageKey));
  const [shops, setShops] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');
  const [dialog, setDialog] = useState(null);

  const signOut = useCallback(() => { sessionStorage.removeItem(storageKey); setToken(null); setShops(null); }, []);
  const load = useCallback(async () => {
    try { setShops(await call(token, 'shops')); setError(''); } catch (reason) {
      if (reason.status === 401) signOut(); else setError(reason.message);
    }
  }, [token, signOut]);
  useEffect(() => { if (token) load(); }, [token, load]);

  const counts = useMemo(() => (shops ?? []).reduce((total, shop) => { const key = stateOf(shop); total[key] = (total[key] || 0) + 1; return total; }, { '': shops?.length ?? 0 }), [shops]);
  const visible = useMemo(() => (shops ?? []).filter(shop =>
    (!filter || stateOf(shop) === filter) && (!query || `${shop.name} ${shop.phone}`.toLowerCase().includes(query.toLowerCase()))), [shops, filter, query]);

  async function act(shop, task) {
    setBusy(shop._id); setError('');
    try { await task(); await load(); } catch (reason) { setError(`${shop.name}: ${reason.message}`); } finally { setBusy(''); setDialog(null); }
  }
  const patch = (shop, body) => act(shop, () => call(token, `shops/${shop._id}`, { method: 'PATCH', body }));
  const download = shop => act(shop, async () => {
    const response = await call(token, `shops/${shop._id}/export`, { blob: true });
    const url = URL.createObjectURL(await response.blob());
    const link = Object.assign(document.createElement('a'), { href: url, download: /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || 'shop.json' });
    link.click();
    URL.revokeObjectURL(url);
  });

  const columns = [
    { title: 'Do‘kon', key: 'shop', width: 240, render: (_, shop) => <div className="super-shop"><span className="super-avatar" style={{ '--hue': [...shop.name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 360 }}>{shop.name.trim()[0]?.toUpperCase()}</span>
      <div><b>{shop.name}</b>{shop.primary && <span className="super-badge">asosiy</span>}
        {shop.phone && <div className="super-muted">{shop.phone}</div>}{shop.note && <div className="super-note"><StickyNote size={12} />{shop.note}</div>}</div></div> },
    { title: 'Holat', key: 'status', width: 150, render: (_, shop) => <span className={`super-status is-${stateOf(shop)}`}>{statusLabels[stateOf(shop)]}</span> },
    { title: 'Sinov muddati', key: 'trial', width: 140, render: (_, shop) => <TrialCell shop={shop} /> },
    { title: 'Xodimlar', dataIndex: 'employees', width: 90 },
    { title: 'Oxirgi faollik', key: 'activity', width: 170, render: (_, shop) => shop.lastActivity
      ? <div><b>{ago(shop.lastActivity)}</b><div className="super-muted">{formatDateTime(shop.lastActivity)}</div></div> : <span className="super-muted">Faollik yo‘q</span> },
    { title: 'Ro‘yxatdan o‘tgan', key: 'created', width: 140, render: (_, shop) => formatDate(shop.createdAt) },
    { title: 'Amallar', key: 'actions', render: (_, shop) => <div className="super-actions">
      {shop.status !== 'active' && <Button size="small" type="primary" className="is-success" icon={<CheckCircle2 size={14} />} onClick={() => patch(shop, { status: 'active' })}>Faollashtirish</Button>}
      {!shop.primary && <><Button size="small" className="tone-blue" icon={<CalendarPlus size={14} />} onClick={() => patch(shop, { extendDays: 7 })}>+7 kun</Button><Button size="small" className="tone-indigo" icon={<CalendarPlus size={14} />} onClick={() => patch(shop, { extendDays: 10 })}>+10 kun</Button></>}
      <Button size="small" className="tone-teal" icon={<Pencil size={14} />} onClick={() => setDialog({ kind: 'edit', shop })}>Tahrirlash</Button>
      <Button size="small" className="tone-purple" icon={<Download size={14} />} onClick={() => download(shop)}>Eksport</Button>
      {!shop.primary && <><Button size="small" className="tone-orange" icon={<Eraser size={14} />} onClick={() => setDialog({ kind: 'clear', shop })}>Tozalash</Button>
        <Button size="small" type="primary" danger icon={<Trash2 size={14} />} onClick={() => setDialog({ kind: 'delete', shop })}>O‘chirish</Button></>}
    </div> },
  ];

  if (!token) return <Login onToken={setToken} />;

  return <div className="super">
    <header className="super-top">
      <div><span className="super-top__logo"><ShieldCheck size={22} /></span>
        <div><h1>Boshqaruv markazi</h1><p>Do‘konlar, sinov muddati va obunalarni boshqarish</p></div></div>
      <Button size="small" ghost className="super-top__out" icon={<LogOut size={14} />} onClick={signOut}>Chiqish</Button>
    </header>

    <main className="super-body">
      <section className="super-cards" aria-label="Umumiy ko‘rsatkichlar">
        {cards.map(({ key, label, icon: Icon, tone }) => <button type="button" key={label} className={`super-card is-${tone}${filter === key ? ' is-selected' : ''}`} onClick={() => setFilter(filter === key ? '' : key)}>
          <span className="super-card__icon"><Icon size={20} /></span>
          <span className="super-card__value">{counts[key] || 0}</span><span className="super-card__label">{label}</span>
        </button>)}
      </section>

      <div className="super-tools">
        <Input size="small" className="super-search" allowClear prefix={<Search size={14} />} value={query} onChange={event => setQuery(event.target.value)} placeholder="Do‘kon nomi yoki telefon bo‘yicha qidirish" />
        <Select size="small" className="super-filter" value={filter} onChange={setFilter} aria-label="Holat bo‘yicha filtr"
          options={[{ value: '', label: 'Barcha holatlar' }, ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))]} />
        <Button size="small" icon={<RefreshCw size={14} />} onClick={load}>Yangilash</Button>
      </div>

      {error && <p className="super-error" role="alert">{error}</p>}
      <Table size="small" className="super-table" rowKey="_id" loading={!shops} dataSource={visible} columns={columns} pagination={visible.length > 20 ? { pageSize: 20, size: 'small', showSizeChanger: false } : false}
        rowClassName={(shop, index) => `${index % 2 ? 'is-striped' : ''}${busy === shop._id ? ' is-busy' : ''}`} scroll={{ x: 1100 }} locale={{ emptyText: 'Do‘kon topilmadi.' }} />
    </main>

    {dialog?.kind === 'edit' && <EditDialog shop={dialog.shop} onClose={() => setDialog(null)} onSave={body => Object.keys(body).length ? patch(dialog.shop, body) : setDialog(null)} />}
    {(dialog?.kind === 'clear' || dialog?.kind === 'delete') && <ConfirmDialog shop={dialog.shop} kind={dialog.kind} onClose={() => setDialog(null)}
      onConfirm={confirmName => act(dialog.shop, () => call(token, `shops/${dialog.shop._id}/${dialog.kind === 'delete' ? 'delete' : 'clear'}`, { method: 'POST', body: { confirmName } }))} />}
  </div>;
}

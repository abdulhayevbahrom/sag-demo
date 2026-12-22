import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiBase } from '../api';
import './super.css';

// Platforma egasi paneli. Oddiy ilovadan butunlay alohida: o‘z tokeni (sessionStorage) va o‘z so‘rovlari bor,
// menyuda yoki kirish sahifasida havolasi yo‘q.
const storageKey = 'sag-super-token';
const statusLabels = { trial: 'Sinov', active: 'Faol', blocked: 'Bloklangan' };
const dateFormat = new Intl.DateTimeFormat('uz-UZ', { dateStyle: 'medium' });
const dateTimeFormat = new Intl.DateTimeFormat('uz-UZ', { dateStyle: 'medium', timeStyle: 'short' });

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
      <h1>Boshqaruv markazi</h1>
      <input name="username" placeholder="Login" autoComplete="username" autoCapitalize="none" required />
      <input name="password" type="password" placeholder="Parol" autoComplete="current-password" required />
      {error && <p className="super-error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Kirilmoqda…' : 'Kirish'}</button>
    </form>
  </main>;
}

function daysLeft(shop) {
  if (shop.status !== 'trial' || !shop.trialEndsAt) return '';
  const days = Math.ceil((new Date(shop.trialEndsAt).getTime() - Date.now()) / 86_400_000);
  return shop.expired ? `${dateFormat.format(new Date(shop.trialEndsAt))} (tugagan)` : `${dateFormat.format(new Date(shop.trialEndsAt))} (${days} kun)`;
}

export default function Super() {
  const [token, setToken] = useState(() => sessionStorage.getItem(storageKey));
  const [shops, setShops] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');

  const signOut = useCallback(() => { sessionStorage.removeItem(storageKey); setToken(null); setShops(null); }, []);
  const load = useCallback(async () => {
    try { setShops(await call(token, 'shops')); setError(''); } catch (reason) {
      if (reason.status === 401) signOut(); else setError(reason.message);
    }
  }, [token, signOut]);
  useEffect(() => { if (token) load(); }, [token, load]);

  const visible = useMemo(() => (shops ?? []).filter(shop => {
    const state = shop.expired ? 'expired' : shop.status;
    return (!filter || state === filter) && (!query || `${shop.name} ${shop.phone}`.toLowerCase().includes(query.toLowerCase()));
  }), [shops, filter, query]);

  async function act(shop, label, task) {
    setBusy(shop._id); setError('');
    try { await task(); await load(); } catch (reason) { setError(`${shop.name}: ${reason.message}`); } finally { setBusy(''); void label; }
  }
  const patch = (shop, body) => act(shop, 'patch', () => call(token, `shops/${shop._id}`, { method: 'PATCH', body }));
  const confirmName = (shop, text) => {
    const typed = window.prompt(`${text}\n\nTasdiqlash uchun do‘kon nomini aynan yozing:\n${shop.name}`);
    return typed === null ? null : typed;
  };
  const clear = shop => { const typed = confirmName(shop, `"${shop.name}" do‘konining sotuv, kirim, mahsulot va boshqa ish ma’lumotlari o‘chadi (xodimlar va sozlamalar qoladi). Qaytarib bo‘lmaydi.`); if (typed !== null) act(shop, 'clear', () => call(token, `shops/${shop._id}/clear`, { method: 'POST', body: { confirmName: typed } })); };
  const remove = shop => { const typed = confirmName(shop, `"${shop.name}" do‘koni va uning BARCHA ma’lumoti butunlay o‘chadi. Qaytarib bo‘lmaydi. Avval eksport qilib oling.`); if (typed !== null) act(shop, 'delete', () => call(token, `shops/${shop._id}/delete`, { method: 'POST', body: { confirmName: typed } })); };
  const note = shop => { const text = window.prompt('Izoh:', shop.note || ''); if (text !== null) patch(shop, { note: text }); };
  const download = shop => act(shop, 'export', async () => {
    const response = await call(token, `shops/${shop._id}/export`, { blob: true });
    const url = URL.createObjectURL(await response.blob());
    const link = Object.assign(document.createElement('a'), { href: url, download: /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || 'shop.json' });
    link.click();
    URL.revokeObjectURL(url);
  });

  if (!token) return <Login onToken={setToken} />;
  const stats = (shops ?? []).reduce((total, shop) => { total[shop.expired ? 'expired' : shop.status] = (total[shop.expired ? 'expired' : shop.status] || 0) + 1; return total; }, {});

  return <main className="super">
    <header>
      <h1>Boshqaruv markazi</h1>
      <div className="super-summary">
        <span>Jami: <b>{shops?.length ?? 0}</b></span><span>Faol: <b>{stats.active || 0}</b></span>
        <span>Sinovda: <b>{stats.trial || 0}</b></span><span>Muddati tugagan: <b>{stats.expired || 0}</b></span><span>Bloklangan: <b>{stats.blocked || 0}</b></span>
      </div>
      <button type="button" className="super-link" onClick={signOut}>Chiqish</button>
    </header>
    <div className="super-tools">
      <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Nom yoki telefon bo‘yicha qidirish" />
      <select value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="">Barcha holatlar</option><option value="trial">Sinovda</option><option value="expired">Muddati tugagan</option>
        <option value="active">Faol</option><option value="blocked">Bloklangan</option>
      </select>
      <button type="button" onClick={load}>Yangilash</button>
    </div>
    {error && <p className="super-error" role="alert">{error}</p>}
    {!shops ? <p>Yuklanmoqda…</p> : <div className="super-table-wrap"><table>
      <thead><tr><th>Do‘kon</th><th>Holat</th><th>Sinov tugashi</th><th>Xodim</th><th>Oxirgi faollik</th><th>Ro‘yxatdan o‘tgan</th><th>Amallar</th></tr></thead>
      <tbody>{visible.map(shop => <tr key={shop._id} className={busy === shop._id ? 'is-busy' : ''}>
        <td><b>{shop.name}</b>{shop.primary && <small className="super-badge">asosiy</small>}<div className="super-muted">{shop.phone}</div>{shop.note && <div className="super-note">{shop.note}</div>}</td>
        <td><span className={`super-status is-${shop.expired ? 'expired' : shop.status}`}>{shop.expired ? 'Muddati tugagan' : statusLabels[shop.status]}</span></td>
        <td>{daysLeft(shop) || '—'}</td>
        <td>{shop.employees}</td>
        <td>{shop.lastActivity ? dateTimeFormat.format(new Date(shop.lastActivity)) : '—'}</td>
        <td>{dateFormat.format(new Date(shop.createdAt))}</td>
        <td className="super-actions">
          {shop.status !== 'active' && <button type="button" onClick={() => patch(shop, { status: 'active' })}>Faollashtirish</button>}
          {!shop.primary && <><button type="button" onClick={() => patch(shop, { extendDays: 7 })}>+7 kun</button><button type="button" onClick={() => patch(shop, { extendDays: 10 })}>+10 kun</button></>}
          {!shop.primary && shop.status !== 'blocked' && <button type="button" onClick={() => patch(shop, { status: 'blocked' })}>Bloklash</button>}
          <button type="button" onClick={() => note(shop)}>Izoh</button>
          <button type="button" onClick={() => download(shop)}>Eksport</button>
          {!shop.primary && <><button type="button" className="is-danger" onClick={() => clear(shop)}>Tozalash</button><button type="button" className="is-danger" onClick={() => remove(shop)}>O‘chirish</button></>}
        </td>
      </tr>)}
      {!visible.length && <tr><td colSpan="7" className="super-muted">Do‘kon topilmadi.</td></tr>}</tbody>
    </table></div>}
  </main>;
}

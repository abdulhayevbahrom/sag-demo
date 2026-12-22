import tizimplusLogo from './assets/tizimplus-light.svg';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  BadgePercent, Banknote, BookOpenCheck, CalendarCheck2, Calculator, ChartNoAxesCombined,
  CircleDollarSign, HandCoins, Images, LayoutDashboard, LogOut, Menu, Package, Plus, Tags,
  Download, Monitor, NotebookPen, ReceiptText, Settings, ShoppingBag, Smartphone, Users, X,
} from 'lucide-react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { io } from 'socket.io-client';
import { Modal, Popconfirm } from 'antd';
import { api, tagTypes, useMeQuery } from './api';
import { clearSession, setSession, useAuth } from './auth';
import { Button, Pending } from './ui';
import Login from './Login';
import Register from './Register';

const adminPage = name => lazy(() => import('./pages/Admin').then(module => ({ default: module[name] })));
const commercePage = name => lazy(() => import('./pages/Commerce').then(module => ({ default: module[name] })));
const SupplierDetailsPage = commercePage('SupplierDetailsPage');

const everyone = ['admin', 'seller', 'warehouse'];
const sellers = ['admin', 'seller'];
const admin = ['admin'];

const navGroups = [
  { items: [
    { path: '/', label: 'Boshqaruv paneli', icon: LayoutDashboard, roles: everyone, page: lazy(() => import('./pages/Dashboard')) },
    { path: '/eslatmalar', label: 'Eslatmalar', icon: NotebookPen, roles: admin, page: lazy(() => import('./pages/Reminders')) },
  ] },
  { label: 'Savdo', items: [
    { path: '/sotuv/yangi', label: 'Yangi sotuv', icon: ShoppingBag, roles: sellers, page: commercePage('PosPage') },
    { path: '/sotuv', label: 'Savdo tarixi', icon: ReceiptText, roles: sellers, page: commercePage('SalesPage') },
    { path: '/mijozlar', label: 'Mijozlar', icon: Users, roles: sellers, page: commercePage('ClientsPage') },
    { path: '/qarzdorlar', label: 'Qarzdorlar', icon: HandCoins, roles: sellers, page: commercePage('DebtsPage') },
    { path: '/bron', label: 'Bronlar', icon: CalendarCheck2, roles: sellers, page: commercePage('ReservationsPage') },
  ] },
  { label: 'Mahsulotlar va aksiyalar', items: [
    { path: '/mahsulotlar', label: 'Mahsulotlar', icon: Package, roles: everyone, page: commercePage('ProductsPage') },
    { path: '/kirimlar', label: 'Kirimlar', icon: ReceiptText, roles: admin, page: commercePage('ReceiptsPage') },
    { path: '/yetkazib-beruvchilar', label: 'Yetkazib beruvchilar', icon: Users, roles: admin, page: commercePage('SuppliersPage') },
    { path: '/aksiyalar', label: 'Aksiyalar', icon: BadgePercent, roles: everyone, page: commercePage('CampaignsPage') },
    { path: '/katalog', label: 'Katalog', icon: Images, roles: everyone, page: commercePage('CatalogPage') },
  ] },
  { label: 'Narxlar katalogi', items: [
    { path: '/narxlar', label: 'Narxlar', icon: Tags, roles: sellers, page: commercePage('PricesPage') },
    { path: '/narx-kalkulyatori', label: 'Narx kalkulyatori', icon: Calculator, roles: sellers, page: commercePage('PriceCalculatorPage') },
  ] },
  { label: 'Moliya', items: [
    { path: '/ta-minot-tolovlari', label: 'To‘lovlar', icon: HandCoins, roles: admin, page: commercePage('SupplierPaymentsPage') },
    { path: '/xarajatlar', label: 'Xarajatlar', icon: Banknote, roles: sellers, page: commercePage('ExpensesPage') },
    { path: '/hisobotlar', label: 'Hisobotlar', icon: ChartNoAxesCombined, roles: sellers, page: lazy(() => import('./pages/Reports')) },
    { path: '/oylik', label: 'Oylik va bonuslar', icon: CircleDollarSign, roles: admin, page: adminPage('PayrollPage') },
  ] },
  { label: 'Boshqaruv', items: [
    { path: '/xodimlar', label: 'Xodimlar', icon: Users, roles: admin, page: adminPage('EmployeesPage') },
    { path: '/davomat', label: 'Davomat', icon: CalendarCheck2, roles: everyone, page: adminPage('AttendancePage') },
    { path: '/amallar', label: 'Amallar tarixi', icon: BookOpenCheck, roles: admin, page: adminPage('AuditPage') },
    { path: '/sozlamalar', label: 'Sozlamalar', icon: Settings, roles: admin, page: adminPage('SettingsPage') },
  ] },
];

const allPages = navGroups.flatMap(group => group.items);
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  window.dispatchEvent(new Event('sag-install-ready'));
});

function Logo() {
  return <div className="brand"><img src={tizimplusLogo} width="420" height="126" alt="TizimPlus" /></div>;
}

function InstallButtons() {
  const [installPrompt, setInstallPrompt] = useState(deferredInstallPrompt);
  const [installOpen, setInstallOpen] = useState(false);
  const [instructions, setInstructions] = useState(null);
  const [installError, setInstallError] = useState('');
  const [installed, setInstalled] = useState(() => window.matchMedia('(display-mode: standalone)').matches);

  useEffect(() => {
    const onPrompt = () => setInstallPrompt(deferredInstallPrompt);
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setInstructions(null);
      setInstallOpen(false);
    };
    window.addEventListener('sag-install-ready', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('sag-install-ready', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  function install(platform) {
    setInstallError('');
    setInstructions(platform);
  }

  async function downloadAndroidApp() {
    if (!/Android/i.test(navigator.userAgent) || !installPrompt) {
      setInstallError('Android Chrome orqali ochib, menyudan “Ilovani o‘rnatish”ni tanlang.');
      return;
    }
    await installPrompt.prompt();
    await installPrompt.userChoice;
    deferredInstallPrompt = null;
    setInstallPrompt(null);
    setInstructions(null);
    setInstallOpen(false);
  }

  function downloadWindowsShortcut() {
    const content = `[InternetShortcut]\r\nURL=${window.location.origin}/\r\n`;
    const url = URL.createObjectURL(new Blob([content], { type: 'application/internet-shortcut' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'SAG gilamlari.url';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setInstallOpen(false);
  }

  if (installed) return null;
  return <>
    <div className="sidebar-install" aria-label="Ilovani o‘rnatish">
      <button type="button" onClick={() => { setInstructions(null); setInstallError(''); setInstallOpen(true); }}><Download size={17} aria-hidden /> Ilovani yuklab olish</button>
    </div>
    <Modal title={instructions ? `${instructions === 'android' ? 'Android' : instructions === 'ios' ? 'iPhone' : 'Windows'} uchun o‘rnatish` : 'Ilovani yuklab olish'} open={installOpen} onCancel={() => { setInstallOpen(false); setInstructions(null); }} footer={null}>
      {!instructions ? <div className="install-platforms">
        <button type="button" onClick={() => install('android')}><Smartphone size={20} aria-hidden /> Android</button>
        <button type="button" onClick={() => install('ios')}><Smartphone size={20} aria-hidden /> iPhone (iOS)</button>
        <button type="button" onClick={() => install('windows')}><Monitor size={20} aria-hidden /> Windows</button>
      </div> : <div className="install-platform-detail"><Button variant="secondary" onClick={() => { setInstructions(null); setInstallError(''); }}>Orqaga</Button>{instructions === 'android'
        ? <><Button onClick={downloadAndroidApp}><Download size={17} aria-hidden /> Yuklab olish</Button>{installError && <p role="alert">{installError}</p>}</>
        : instructions === 'ios'
          ? <p>Saytni iPhone’da Safari orqali oching. Ulashish tugmasini bosing, “Bosh ekranga qo‘shish” (Add to Home Screen) bandini tanlang, “Ilova sifatida ochish” (Open as Web App) yoqilganini tekshiring va “Qo‘shish”ni bosing.</p>
        : <Button onClick={downloadWindowsShortcut}><Download size={17} aria-hidden /> Yuklab olish</Button>}</div>}
    </Modal>
  </>;
}

function useLiveConnection(token) {
  const dispatch = useDispatch();
  useEffect(() => {
    if (!token) return;
    const socket = io(import.meta.env.VITE_SOCKET_URL || undefined, { auth: { token } });
    let connectedOnce = false;
    socket.on('connect', () => {
      if (connectedOnce) dispatch(api.util.invalidateTags(tagTypes));
      connectedOnce = true;
    });
    socket.on('data:changed', tags => {
      if (!Array.isArray(tags)) return;
      dispatch(api.util.invalidateTags(tags.filter(tag => tagTypes.includes(tag))));
    });
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [dispatch, token]);
}

function NavItem({ item, onNavigate }) {
  const Icon = item.icon;
  return <NavLink to={item.path} end={item.path !== '/yetkazib-beruvchilar'} className="nav-item" onClick={onNavigate}>
    <Icon size={18} aria-hidden /><span>{item.label}</span>
  </NavLink>;
}

function PersistentPages({ items, location, user }) {
  const visited = useRef(new Map());
  const current = items.find(item => item.path === location.pathname);
  if (current) visited.current.set(current.path, location);
  return <>
    {items.filter(item => visited.current.has(item.path)).map(({ path, page: Page }) =>
      <div key={path} style={{ display: path === location.pathname ? undefined : 'none' }}>
        <Suspense fallback={<Pending loading />}>
          <Routes location={visited.current.get(path)}>
            <Route path={path} element={<Page user={user} role={user.role} />} />
          </Routes>
        </Suspense>
      </div>)}
    {!current && <Suspense fallback={<Pending loading />}><Routes location={location}>
      {items.some(item => item.path === '/yetkazib-beruvchilar') && <Route path="/yetkazib-beruvchilar/:id" element={<SupplierDetailsPage />} />}
      <Route path="/ombor" element={<Navigate to={items[0]?.path || '/'} replace />} />
      <Route path="*" element={items.length ? <Navigate to={items[0].path} replace /> : <div>Bu hisobga bo‘lim ajratilmagan.</div>} />
    </Routes></Suspense>}
  </>;
}

function TrialBanner({ trial }) {
  if (!trial) return null;
  const days = Math.max(0, Math.ceil((new Date(trial.endsAt).getTime() - Date.now()) / 86_400_000));
  const expired = trial.expired || new Date(trial.endsAt).getTime() <= Date.now();
  return <div className={`trial-banner${expired ? ' is-expired' : ''}`} role="status">
    {expired
      ? 'Sinov muddati tugadi. Ma’lumotlaringiz saqlangan, ularni faqat ko‘rish mumkin. Davom etish uchun biz bilan bog‘laning.'
      : `Sinov muddati: ${days} kun qoldi. Tizimning barcha imkoniyatlari ochiq.`}
  </div>;
}

function AppShell() {
  const { user, token } = useAuth();
  const dispatch = useDispatch();
  const location = useLocation();
  const me = useMeQuery(undefined, { pollingInterval: 30_000 });
  useLiveConnection(token);
  const [drawer, setDrawer] = useState(false);
  const [posSidebarOpen, setPosSidebarOpen] = useState(false);
  const activePage = allPages.find(item => item.path === location.pathname) || (location.pathname.startsWith('/yetkazib-beruvchilar/') ? { label: 'Yetkazib beruvchilar' } : null);
  const canOpen = item => item.path === '/katalog' ? item.roles.includes(user.role) : Array.isArray(user.sections) ? user.sections.includes(item.path) : item.roles.includes(user.role);
  const itemsForRole = allPages.filter(canOpen);
  const quickPaths = (user.role === 'warehouse' ? ['/', '/mahsulotlar', '/aksiyalar'] : ['/', '/sotuv/yangi', '/bron', '/mahsulotlar']).filter(path => itemsForRole.some(item => item.path === path));

  useEffect(() => {
    if (me.data && (me.data.name !== user.name || me.data.role !== user.role || me.data.username !== user.username || JSON.stringify(me.data.sections) !== JSON.stringify(user.sections))) {
      dispatch(setSession({ token, user: me.data }));
    }
  }, [dispatch, me.data, token, user.name, user.role, user.username, user.sections]);

  useEffect(() => {
    window.scrollTo(0, 0);
    setPosSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawer) return;
    function closeOnEscape(event) {
      if (event.key === 'Escape') {
        setDrawer(false);
      }
    }
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [drawer]);

  async function signOut() {
    // Tokenni serverda ham bekor qilamiz; tarmoq xatosi chiqishni to‘xtatmaydi.
    try { await dispatch(api.endpoints.logout.initiate()).unwrap(); } catch { /* baribir chiqamiz */ }
    dispatch(clearSession());
    dispatch(api.util.resetApiState());
  }

  const isPos = location.pathname === '/sotuv/yangi';
  return <div className={`app-shell${isPos ? ` app-shell--pos${posSidebarOpen ? ' app-shell--pos-sidebar-open' : ''}` : ''}`}>
    {drawer && <button className="drawer-scrim" aria-label="Menyuni yopish" onClick={() => setDrawer(false)} />}
    <aside className={`sidebar${drawer ? ' sidebar-open' : ''}`} id="main-navigation">
      <div className="sidebar-top">
        <Link to="/" onClick={() => setDrawer(false)}><Logo /></Link>
        <Button variant="icon" className="drawer-close" onClick={() => setDrawer(false)} aria-label="Menyuni yopish"><X size={22} /></Button>
      </div>
      <nav className="sidebar-nav" aria-label="Asosiy menyu">
        {navGroups.map(group => {
          const items = group.items.filter(canOpen);
          if (!items.length) return null;
          return <div className="nav-group" key={group.label || 'main'}>
            {group.label && <p className="nav-label">{group.label}</p>}
            {items.map(item => <NavItem key={item.path} item={item} onNavigate={() => setDrawer(false)} />)}
          </div>;
        })}
      </nav>
      <InstallButtons />
      <div className="sidebar-footer">Powered by TizimPlus</div>
    </aside>
    <div className="app-workspace">
      <TrialBanner trial={me.data?.trial ?? user.trial} />
      <header className="topbar">
        <div className="topbar-start">
          <Button variant="icon" className="mobile-menu" onClick={() => window.matchMedia('(max-width: 760px)').matches ? setDrawer(value => !value) : setPosSidebarOpen(value => !value)} aria-label="Menyu" aria-controls="main-navigation" aria-expanded={drawer || isPos && posSidebarOpen}><Menu size={22} /></Button>
          <h1 className="topbar-current">{activePage?.label || 'Boshqaruv paneli'}</h1>
        </div>
        <div className="topbar-end">
          <div className="account-summary">
            <span className="account-name">{user.name}</span>
            <Popconfirm title="Tizimdan chiqasizmi?" okText="Chiqish" cancelText="Bekor qilish" onConfirm={signOut}>
              <Button variant="icon" className="signout-button" aria-label="Chiqish" title="Chiqish"><LogOut size={19} /></Button>
            </Popconfirm>
          </div>
        </div>
      </header>
      <main className="main-content">
        <PersistentPages items={itemsForRole} location={location} user={user} />
      </main>
    </div>
    <nav className="mobile-nav" aria-label="Tezkor menyu" style={{ gridTemplateColumns: `repeat(${Math.max(quickPaths.length, 1)}, minmax(0, 1fr))` }}>
      {quickPaths.map(path => {
        const item = itemsForRole.find(candidate => candidate.path === path);
        if (!item) return null;
        return <NavItem key={path} item={{ ...item, label: { '/': 'Bosh sahifa', '/sotuv/yangi': 'Sotuv', '/mahsulotlar': 'Mahsulot', '/aksiyalar': 'Aksiya' }[path] || item.label }} />;
      })}
    </nav>
  </div>;
}

const SuperPanel = lazy(() => import('./pages/Super'));

export default function App() {
  const { token, user } = useAuth();
  const [registering, setRegistering] = useState(false);
  const { pathname } = useLocation();
  // Platforma egasi paneli: havola yo‘q, faqat manzilni bilgan va super-login bilan kirgan ochadi.
  if (pathname === '/tizim-egasi') return <Suspense fallback={null}><SuperPanel /></Suspense>;
  if (token && user) return <AppShell />;
  return registering ? <Register onLogin={() => setRegistering(false)} /> : <Login onRegister={() => setRegistering(true)} />;
}

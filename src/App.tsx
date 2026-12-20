import { createContext, useContext, type ReactNode } from 'react';
import { HashRouter, Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import { Icon, Loading, Logo } from './components/ui';
import { MotionRoot, Screen, m } from './components/motion';
import { useI18n } from './lib/i18n';
import { store, useQuery } from './lib/store';
import type { Profile, Role } from './lib/types';
import Landing from './pages/Landing';
import SignIn from './pages/SignIn';
import Garage from './pages/customer/Garage';
import Centers from './pages/customer/Centers';
import CenterPage from './pages/customer/CenterPage';
import Book from './pages/customer/Book';
import Bookings from './pages/customer/Bookings';
import BookingPage from './pages/customer/BookingPage';
import History from './pages/customer/History';
import CenterLayout from './pages/center/CenterLayout';
import Today from './pages/center/Today';
import Schedule from './pages/center/Schedule';
import Prices from './pages/center/Prices';
import CapacityPage from './pages/center/Capacity';
import Customers from './pages/center/Customers';
import Insights from './pages/center/Insights';
import Plan from './pages/center/Plan';
import CenterProfile from './pages/center/CenterProfile';
import CenterBooking from './pages/center/CenterBooking';
import Admin from './pages/admin/Admin';

interface AuthCtx { user: Profile | null; loading: boolean }
const Auth = createContext<AuthCtx>({ user: null, loading: true });
export const useAuth = () => useContext(Auth);

export function homeFor(role: Role | undefined) {
  return role === 'center' ? '/center' : role === 'admin' ? '/admin' : '/app';
}

function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="page"><Loading /></div>;
  if (!user) return <Navigate to="/signin" replace />;
  if (user.role !== role && user.role !== 'admin') return <Navigate to={homeFor(user.role)} replace />;
  return <>{children}</>;
}

export function DemoBar() {
  const { t } = useI18n();
  if (store.mode !== 'demo') return null;
  return (
    <div className="demo-bar">
      <div className="demo-bar-in">
        <span>{t('demo.banner')}</span>
        <button onClick={() => { void store.resetDemo(); }}>{t('demo.reset')}</button>
      </div>
    </div>
  );
}

export function LangToggle({ light }: { light?: boolean }) {
  const { lang, setLang, t } = useI18n();
  return (
    <button className="btn btn-quiet btn-sm" style={light ? { color: '#fff' } : undefined} onClick={() => setLang(lang === 'en' ? 'ar' : 'en')} lang={lang === 'en' ? 'ar' : 'en'}>
      <Icon name="globe" size={18} /> {t('lang.switch')}
    </button>
  );
}

/** A NavLink whose active background glides between items. */
export function PillLink({ to, end, group, children }: { to: string; end?: boolean; group: string; children: ReactNode }) {
  return (
    <NavLink to={to} end={end}>
      {({ isActive }) => (
        <>
          {isActive && <m.span layoutId={`pill-${group}`} className="nav-pill" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
          {children}
        </>
      )}
    </NavLink>
  );
}

function CustomerLayout() {
  const { t } = useI18n();
  const nav = useNavigate();
  const items = [
    { to: '/app', end: true, icon: 'car' as const, label: t('nav.garage') },
    { to: '/app/centers', icon: 'search' as const, label: t('nav.centers') },
    { to: '/app/bookings', icon: 'calendar' as const, label: t('nav.bookings') },
    { to: '/app/history', icon: 'book' as const, label: t('nav.history') },
  ];
  return (
    <>
      <DemoBar />
      <header className="topbar">
        <div className="topbar-in">
          <NavLink to="/" style={{ textDecoration: 'none' }}><Logo light /></NavLink>
          <nav className="topnav" aria-label="Main">
            {items.map((i) => <PillLink key={i.to} to={i.to} end={i.end} group="top">{i.label}</PillLink>)}
          </nav>
          <span className="grow" />
          <LangToggle light />
          <button className="btn btn-quiet btn-icon" onClick={async () => { await store.signOut(); nav('/'); }} aria-label={t('signout')}>
            <Icon name="out" size={20} />
          </button>
        </div>
      </header>
      <main><Screen><Outlet /></Screen></main>
      <nav className="bottomnav" aria-label="Main">
        {items.map((i) => (
          <PillLink key={i.to} to={i.to} end={i.end} group="bottom"><Icon name={i.icon} size={22} />{i.label}</PillLink>
        ))}
      </nav>
    </>
  );
}

export default function App() {
  const { data, loading } = useQuery(() => store.currentUser(), []);
  return (
    <Auth.Provider value={{ user: data ?? null, loading }}>
      <MotionRoot>
      <HashRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/app" element={<RequireRole role="customer"><CustomerLayout /></RequireRole>}>
            <Route index element={<Garage />} />
            <Route path="centers" element={<Centers />} />
            <Route path="centers/:id" element={<CenterPage />} />
            <Route path="book/:centerId/:packageId" element={<Book />} />
            <Route path="bookings" element={<Bookings />} />
            <Route path="bookings/:id" element={<BookingPage />} />
            <Route path="history" element={<History />} />
          </Route>
          <Route path="/center" element={<RequireRole role="center"><CenterLayout /></RequireRole>}>
            <Route index element={<Today />} />
            <Route path="schedule" element={<Schedule />} />
            <Route path="prices" element={<Prices />} />
            <Route path="capacity" element={<CapacityPage />} />
            <Route path="customers" element={<Customers />} />
            <Route path="insights" element={<Insights />} />
            <Route path="plan" element={<Plan />} />
            <Route path="profile" element={<CenterProfile />} />
            <Route path="bookings/:id" element={<CenterBooking />} />
          </Route>
          <Route path="/admin" element={<RequireRole role="admin"><Admin /></RequireRole>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HashRouter>
      </MotionRoot>
    </Auth.Provider>
  );
}

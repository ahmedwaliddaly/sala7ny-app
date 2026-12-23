import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { HashRouter, NavLink, useLocation } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { appUrl, websiteUrl } from '../lib/product';
import { store, useQuery } from '../lib/store';
import type { Profile } from '../lib/types';
import { MotionRoot, m } from './motion';
import { Icon, Logo } from './ui';

interface AuthCtx { user: Profile | null; loading: boolean }
const Auth = createContext<AuthCtx>({ user: null, loading: true });
export const useAuth = () => useContext(Auth);

/** Sign-in state, motion and router: the frame both products share. */
export function Shell({ children }: { children: ReactNode }) {
  const { data, loading } = useQuery(() => store.currentUser(), []);
  return (
    <Auth.Provider value={{ user: data ?? null, loading }}>
      <MotionRoot><HashRouter>{children}</HashRouter></MotionRoot>
    </Auth.Provider>
  );
}

/** Sends a link that belongs to the other product there, keeping its path and query. */
export function ToOtherProduct({ url }: { url: (path: string) => string }) {
  const { pathname, search } = useLocation();
  useEffect(() => { window.location.replace(url(pathname + search)); }, [url, pathname, search]);
  return null;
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

/** Signed in with an account that belongs to the other product: say so, link there, or sign out. Never redirects. */
export function WrongAccount({ user }: { user: Profile }) {
  const { t } = useI18n();
  const owner = user.role === 'customer';
  return (
    <>
      <DemoBar />
      <header className="topbar"><div className="topbar-in"><Logo light /><span className="grow" /><LangToggle light /></div></header>
      <main className="page" style={{ maxWidth: 560 }}>
        <section className="panel panel-pad stack">
          <h1>{t('wrong.title')}</h1>
          <p>{t(owner ? 'wrong.owner' : user.role === 'center' ? 'wrong.center' : 'wrong.admin', { email: user.email ?? user.full_name })}</p>
          <div className="row">
            <a className="btn btn-primary" href={owner ? appUrl() : websiteUrl(`/${user.role}`)}>{t(owner ? 'wrong.toApp' : 'wrong.toSite')}</a>
            <button className="btn btn-line" onClick={() => { void store.signOut(); }}>{t('signout')}</button>
          </div>
        </section>
      </main>
    </>
  );
}

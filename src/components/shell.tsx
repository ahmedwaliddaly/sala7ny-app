import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { HashRouter, Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { appUrl, areaNow, product, sharedDemo, websiteUrl } from '../lib/product';
import { store, useQuery } from '../lib/store';
import type { Profile } from '../lib/types';
import { MotionRoot, m } from './motion';
import { SharedDemoBar } from './SharedDemoBar';
import { Icon, Logo, Modal } from './ui';

/** elsewhere: who is signed in on the website's other side (center or admin) while nobody is on this one. */
interface AuthCtx { user: Profile | null; elsewhere?: Profile | null; loading: boolean; error?: string | null; retry?(): void; signOut(): Promise<void> }
const Auth = createContext<AuthCtx>({ user: null, loading: true, signOut: async () => {} });
export const useAuth = () => useContext(Auth);

let somebodyWasHere = false;
/** For somebody who opens a page from an email and has to sign in first: afterwards they get that page. Not after a sign-out, because the next person may be somebody else. */
export function useSignInState() { const { pathname, search } = useLocation(); return somebodyWasHere ? undefined : { next: pathname + search }; }
/** The page to open after signing in. It comes from our own router, never from the address. */
export function useNext(home: string) { const next = (useLocation().state as { next?: string } | null)?.next; return next?.startsWith(home) ? next : home; }

/** Sign-in state, motion and router: the frame both products share. */
export function Shell({ children }: { children: ReactNode }) {
  // Pages change at once, as before version 7 of the router. As a transition, "sign out, then go home" and "account deleted" would lose to the page that asks for a sign-in.
  return <MotionRoot><HashRouter useTransitions={false}><AuthProvider>{children}</AuthProvider></HashRouter></MotionRoot>;
}

function AuthProvider({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  const area = areaNow(product, `#${pathname}${search}`);
  const { data, loading, error, retry } = useQuery(async () => {
    const [user, elsewhere] = await Promise.all([store.currentUser(), store.signedInElsewhere?.()]);
    return { area, user, elsewhere };
  }, [area]);
  const { t, lang } = useI18n();
  // Our emails use the language of the app. When it can't be saved nobody has to know: it is tried again on the next visit.
  const told = useRef('');
  const me = data?.area === area ? data.user : null;
  useEffect(() => {
    if (!me) return;
    somebodyWasHere = true;
    const now = `${me.id} ${lang}`;
    if (!store.saveLanguage || told.current === now || (!told.current.startsWith(me.id) && me.lang === lang)) return;
    told.current = now;
    store.saveLanguage(lang).catch(() => { told.current = ''; });
  }, [me, lang]);
  // The device is signed out at once. Whether the server could be told is known a moment later, on any page.
  const [untold, setUntold] = useState(false);
  const signOut = useCallback(async () => {
    const left = await store.signOut();
    void left?.told.then((ok) => { if (!ok) setUntold(true); });
  }, []);
  // Moving between center and admin pages changes the sign-in. Until it's loaded, the other side's user must not count.
  const now = data?.area === area ? data : undefined;
  return (
    <Auth.Provider value={{ user: now?.user ?? null, elsewhere: now?.elsewhere, loading: loading || (!!data && !now && !error), error, retry, signOut }}>
      {children}
      <Modal open={untold} title={t('out.title')} onClose={() => setUntold(false)}
        footer={<button className="btn btn-ink" onClick={() => setUntold(false)}>{t('close')}</button>}>
        <p>{t('out.d')}</p>
      </Modal>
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
  if (sharedDemo) return <SharedDemoBar />;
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

/** A NavLink whose active background glides between items. `also` keeps it lit on a page under another address. */
export function PillLink({ to, end, also = false, group, children }: { to: string; end?: boolean; also?: boolean; group: string; children: ReactNode }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => (isActive || also ? 'active' : undefined)}>
      {({ isActive }) => (
        <>
          {(isActive || also) && <m.span layoutId={`pill-${group}`} className="nav-pill" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
          {children}
        </>
      )}
    </NavLink>
  );
}

/** A center or admin page opened with another kind of account: say whose page it is and who is signed in. Never redirects. */
export function WrongPage({ page, user }: { page: 'center' | 'admin'; user: Profile }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const { user: here, signOut } = useAuth();
  const switchAccount = async () => {
    // The other dashboard has its own sign-in, which stays open. Only one that is on this side has to end.
    if (here) await signOut();
    nav(page === 'admin' ? '/signin?for=admin' : '/signin');
  };
  return (
    <>
      <DemoBar />
      <header className="topbar"><div className="topbar-in"><Logo light /><span className="grow" /><LangToggle light /></div></header>
      <main className="page" style={{ maxWidth: 560 }}>
        <section className="panel panel-pad stack">
          <h1>{t(page === 'admin' ? 'wrong.forAdmin' : 'wrong.forCenter')}</h1>
          <p>{t('wrong.as', { name: user.full_name })}</p>
          <div className="row">
            {user.role === 'customer'
              ? <a className="btn btn-primary" href={appUrl()}>{t('wrong.toApp')}</a>
              : <Link className="btn btn-primary" to={`/${user.role}`}>{t('wrong.mine')}</Link>}
            <button className="btn btn-line" onClick={() => { void switchAccount(); }}>{t('wrong.switch')}</button>
          </div>
        </section>
      </main>
    </>
  );
}

/** Signed in with an account that belongs to the other product: say so, link there, or sign out. Never redirects. */
export function WrongAccount({ user }: { user: Profile }) {
  const { t } = useI18n();
  const { signOut } = useAuth();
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
            <button className="btn btn-line" onClick={() => { void signOut(); }}>{t('signout')}</button>
          </div>
        </section>
      </main>
    </>
  );
}

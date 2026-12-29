import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { Outlet, useLocation, useNavigationType, useNavigate, useOutletContext } from 'react-router-dom';
import { ContactUs } from '../../components/ContactUs';
import { setWaiting } from '../../components/PageHeading';
import { DemoBar, LangToggle, PillLink, useAuth } from '../../components/shell';
import { Screen, m } from '../../components/motion';
import { Icon, LoadError, Loading, Logo, Modal, Mono, Stale } from '../../components/ui';
import { areaName, useI18n } from '../../lib/i18n';
import { centerName, needsCenterReply, num } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import { addNew } from '../../lib/store/refresh';
import type { BookingFull, Center } from '../../lib/types';
import { usePriceDrafts } from './priceDrafts';
import CenterProfile from './CenterProfile';

const Ctx = createContext<Center>(null as unknown as Center);
export const useCenter = () => useContext(Ctx);
type CenterData = { bookings: ReturnType<typeof useQuery<BookingFull[]>>; prices: ReturnType<typeof usePriceDrafts> };
export const useCenterBookings = () => useOutletContext<CenterData>().bookings;
export const useDrafts = () => useOutletContext<CenterData>().prices;

export default function CenterLayout() {
  const { t } = useI18n();
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  const center = useQuery(() => store.myCenter(), [user?.id], { refresh: true });
  const leave = async () => { await signOut(); nav('/'); };

  if (center.loading) return <div className="page"><Loading /></div>;
  // A failed load is not a new center: don't offer the setup form.
  if (center.data === undefined) return <><DemoBar /><div className="page"><LoadError msg={center.error ?? t('err.unknown')} retry={center.retry} /></div></>;
  if (!center.data) {
    return (
      <>
        <DemoBar />
        <header className="topbar"><div className="topbar-in site-header"><Logo light /><span className="grow" /><LangToggle light />
          <button className="btn btn-quiet btn-sm" onClick={leave}>{t('signout')}</button></div></header>
        <CenterProfile setup />
      </>
    );
  }

  return <CenterShell key={center.data.id} c={center.data} />;
}

function CenterShell({ c }: { c: Center }) {
  const { t, lang } = useI18n();
  const nav = useNavigate();
  // Only what is open, whatever its day. Shared by the badge and Today, so long workshop stays are visible too.
  const bookings = useQuery(() => store.centerOpenBookings(c.id), [c.id], { refresh: true, whileBusy: addNew });
  const requests = bookings.data?.filter(needsCenterReply).length;
  useEffect(() => { setWaiting(requests ?? 0); return () => setWaiting(0); }, [requests]);
  const prices = usePriceDrafts(c.id);
  const { signOut } = useAuth();
  const leave = async () => {
    if (await prices.hasDrafts() && !window.confirm(t('c.draftExit'))) return;
    await signOut();
    prices.clearTabs();
    nav('/');
  };
  const { pathname } = useLocation();
  const navType = useNavigationType();
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    setMore(false);
    if (navType !== 'POP') window.scrollTo(0, 0);
  }, [pathname, navType]);
  useEffect(() => {
    const desktop = matchMedia('(min-width: 901px)');
    const close = () => { if (desktop.matches) setMore(false); };
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, []);

  const items = [
    { to: '/center', end: true, icon: 'home' as const, label: t('nav.today'), count: requests },
    { to: '/center/schedule', icon: 'calendar' as const, label: t('nav.schedule') },
    { to: '/center/prices', icon: 'tag' as const, label: t('nav.prices') },
    { to: '/center/capacity', secondary: true, icon: 'gauge' as const, label: t('nav.capacity') },
    { to: '/center/customers', icon: 'users' as const, label: t('nav.customers') },
    { to: '/center/insights', secondary: true, icon: 'chart' as const, label: t('nav.insights') },
    { to: '/center/plan', secondary: true, icon: 'card' as const, label: t('nav.plan') },
    { to: '/center/profile', secondary: true, icon: 'shop' as const, label: t('nav.profile') },
  ];

  const secondary = items.filter((i) => i.secondary);
  const moreActive = secondary.some((i) => i.to === pathname);
  const links = (mobile: boolean) => items.filter((i) => !mobile || !i.secondary).map((i) => (
    <PillLink key={i.to} to={i.to} end={i.end} group={mobile ? 'center-tabs' : 'center'}>
      <Icon name={i.icon} size={mobile ? 22 : 19} />
      {mobile && i.icon === 'tag' ? t('c.tabPrices') : i.label}
      {i.icon === 'tag' && prices.dirty && <span className="draft-dot"><span className="sr-only">{t('c.priceDraft')}</span></span>}
      {!!i.count && <m.span className="count" key={i.count} initial={{ scale: 0.4 }} animate={{ scale: 1 }}>
        <span aria-hidden="true">{mobile && i.count > 99 ? '99+' : num(i.count, lang)}</span>
        <span className="sr-only">{t('c.requestCount', { n: num(i.count, lang) })}</span>
      </m.span>}
    </PillLink>
  ));

  return (
    <Ctx.Provider value={c}>
      <div className="center-demo">
        <DemoBar />
      </div>
      <div className="cshell">
        <header className="center-head">
          <Logo light />
          <span className="small strong">{centerName(c, lang)}</span>
        </header>
        <aside className="cside">
          <div className="stack" style={{ '--gap': '18px' } as React.CSSProperties}>
            <Logo light />
            <div className="side-center">
              <Mono name={c.name} className="avatar" />
              <div style={{ minWidth: 0 }}>
                <div className="strong" style={{ color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{centerName(c, lang)}</div>
                <div className="tiny" style={{ color: '#B9B7D9' }}>{areaName(c.area, t)}</div>
              </div>
            </div>
          </div>
          <nav aria-label={t('c.nav')}>{links(false)}</nav>
          <div className="cside-foot stack" style={{ marginTop: 'auto', '--gap': '4px' } as React.CSSProperties}>
            <LangToggle light />
            <button className="btn btn-quiet btn-sm" style={{ color: '#C9C7E3', justifyContent: 'flex-start' }} onClick={leave}>
              <Icon name="out" size={18} className="flip" />{t('signout')}
            </button>
          </div>
        </aside>
        <main className="cmain">
          <Stale />
          {c.status !== 'approved' && <div className="page" style={{ paddingBottom: 0 }}><p className="notice row" style={{ '--gap': '10px', flexWrap: 'nowrap' } as React.CSSProperties}><Icon name="clock" style={{ flex: '0 0 auto' }} /><span>{t(c.status === 'pending' ? 'c.pending' : c.status === 'rejected' ? 'c.rejected' : 'c.suspended')}{c.status_reason && <span style={{ display: 'block', marginTop: 6 }}><b>{t('c.reason')}</b> <bdi>{c.status_reason}</bdi></span>}{c.status !== 'pending' && <span style={{ display: 'block', marginTop: 10 }}><ContactUs /></span>}</span></p></div>}
          {prices.storageFailed && <p className="notice" role="alert">{t('c.storageFailed')}</p>}
          <Screen><Outlet context={{ bookings, prices } satisfies CenterData} /></Screen>
        </main>
        <nav className="center-tabs" aria-label={t('c.nav')}>
          {links(true)}
          <button className={moreActive || more ? 'active' : ''} aria-haspopup="dialog" aria-expanded={more} onClick={() => setMore(true)}>
            <Icon name="more" size={22} />
            {t('c.more')}
          </button>
        </nav>
        <Modal open={more} title={t('c.more')} onClose={() => setMore(false)}>
          <div className="center-more">
            <div className="small"><strong>{centerName(c, lang)}</strong> · {areaName(c.area, t)}</div>
            {secondary.map((i) => (
              <button key={i.to} aria-current={i.to === pathname ? 'page' : undefined}
                onClick={() => { setMore(false); nav(i.to); }}><Icon name={i.icon} />{i.label}</button>
            ))}
            <LangToggle />
            <button className="center-signout" onClick={leave}><Icon name="out" className="flip" />{t('signout')}</button>
          </div>
        </Modal>
      </div>
    </Ctx.Provider>
  );
}

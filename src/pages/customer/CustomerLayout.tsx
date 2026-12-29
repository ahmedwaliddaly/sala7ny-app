import { useLayoutEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { m } from '../../components/motion';
import { DemoBar, PillLink, useAuth } from '../../components/shell';
import { Icon, Logo, Stale } from '../../components/ui';
import { useI18n } from '../../lib/i18n';

export default function CustomerLayout() {
  const { t } = useI18n();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navType = useNavigationType();
  // A new page starts at the top. Going back is left to the browser.
  useLayoutEffect(() => { if (navType !== 'POP') window.scrollTo(0, 0); }, [pathname, navType]);

  const items = [
    { to: '/app', end: true, icon: 'car' as const, label: t('nav.garage') },
    { to: '/app/centers', also: pathname.startsWith('/app/book/'), icon: 'search' as const, label: t('nav.centers') },
    { to: '/app/bookings', icon: 'calendar' as const, label: t('nav.bookings') },
    { to: '/app/history', icon: 'book' as const, label: t('nav.history') },
  ];
  return (
    <>
      <DemoBar />
      <header className="topbar">
        <div className="topbar-in">
          <NavLink to="/app" end className="home-link"><Logo light /></NavLink>
          <span className="grow" />
          <NavLink to="/app/account" className="account-link" aria-label={t('nav.account')}>
            <span aria-hidden="true">{[...(user?.full_name.trim() ?? '')][0]?.toUpperCase()}</span>
          </NavLink>
        </div>
      </header>
      <main><Stale /><m.div key={pathname} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.15 }}><Outlet /></m.div></main>
      <nav className="bottomnav" aria-label={t('nav.main')}>
        {items.map((i) => (
          <PillLink key={i.to} to={i.to} end={i.end} also={i.also} group="bottom"><Icon name={i.icon} size={22} />{i.label}</PillLink>
        ))}
      </nav>
    </>
  );
}

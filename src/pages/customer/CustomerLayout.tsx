import { NavLink, Outlet } from 'react-router-dom';
import { Screen } from '../../components/motion';
import { DemoBar, LangToggle, PillLink } from '../../components/shell';
import { Icon, Logo } from '../../components/ui';
import { useI18n } from '../../lib/i18n';
import { store } from '../../lib/store';

export default function CustomerLayout() {
  const { t } = useI18n();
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
          <NavLink to="/app" end style={{ textDecoration: 'none' }}><Logo light /></NavLink>
          <nav className="topnav" aria-label="Main">
            {items.map((i) => <PillLink key={i.to} to={i.to} end={i.end} group="top">{i.label}</PillLink>)}
          </nav>
          <span className="grow" />
          <LangToggle light />
          <button className="btn btn-quiet btn-icon" onClick={() => { void store.signOut(); }} aria-label={t('signout')}>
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

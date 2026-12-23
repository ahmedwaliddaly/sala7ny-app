import { createContext, useContext } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { DemoBar, LangToggle, PillLink, useAuth } from '../../components/shell';
import { Screen, m } from '../../components/motion';
import { Icon, Loading, Logo, Mono } from '../../components/ui';
import { areaName, useI18n } from '../../lib/i18n';
import { centerName, needsCenterReply } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import type { Center } from '../../lib/types';
import CenterProfile from './CenterProfile';

const Ctx = createContext<Center>(null as unknown as Center);
export const useCenter = () => useContext(Ctx);

export default function CenterLayout() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const nav = useNavigate();
  const center = useQuery(() => store.myCenter(), [user?.id]);
  const requests = useQuery(async () => {
    if (!center.data) return 0;
    const bs = await store.centerBookings(center.data.id);
    return bs.filter(needsCenterReply).length;
  }, [center.data?.id]);

  if (center.loading) return <div className="page"><Loading /></div>;
  if (!center.data) {
    return (
      <>
        <DemoBar />
        <header className="topbar"><div className="topbar-in"><Logo light /><span className="grow" /><LangToggle light />
          <button className="btn btn-quiet btn-sm" onClick={async () => { await store.signOut(); nav('/'); }}>{t('signout')}</button></div></header>
        <CenterProfile setup />
      </>
    );
  }

  const c = center.data;
  const items = [
    { to: '/center', end: true, icon: 'home' as const, label: t('nav.today'), count: requests.data },
    { to: '/center/schedule', icon: 'calendar' as const, label: t('nav.schedule') },
    { to: '/center/prices', icon: 'tag' as const, label: t('nav.prices') },
    { to: '/center/capacity', icon: 'gauge' as const, label: t('nav.capacity') },
    { to: '/center/customers', icon: 'users' as const, label: t('nav.customers') },
    { to: '/center/insights', icon: 'chart' as const, label: t('nav.insights') },
    { to: '/center/plan', icon: 'card' as const, label: t('nav.plan') },
    { to: '/center/profile', icon: 'shop' as const, label: t('nav.profile') },
  ];

  return (
    <Ctx.Provider value={c}>
      <DemoBar />
      <div className="cshell">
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
          <nav aria-label="Center">
            {items.map((i) => (
              <PillLink key={i.to} to={i.to} end={i.end} group="center">
                <Icon name={i.icon} size={19} />{i.label}
                {!!i.count && <m.span className="count" aria-label={`${i.count} waiting`} key={i.count} initial={{ scale: 0.4 }} animate={{ scale: 1 }}>{i.count}</m.span>}
              </PillLink>
            ))}
          </nav>
          <div className="cside-foot stack" style={{ marginTop: 'auto', '--gap': '4px' } as React.CSSProperties}>
            <LangToggle light />
            <button className="btn btn-quiet btn-sm" style={{ color: '#C9C7E3', justifyContent: 'flex-start' }} onClick={async () => { await store.signOut(); nav('/'); }}>
              <Icon name="out" size={18} />{t('signout')}
            </button>
          </div>
        </aside>
        <main className="cmain">
          {c.status !== 'approved' && <div className="page" style={{ paddingBottom: 0 }}><p className="notice row" style={{ '--gap': '10px', flexWrap: 'nowrap' } as React.CSSProperties}><Icon name="clock" style={{ flex: '0 0 auto' }} />{t(c.status === 'pending' ? 'c.pending' : c.status === 'rejected' ? 'c.rejected' : 'c.suspended')}</p></div>}
          <Screen><Outlet /></Screen>
        </main>
      </div>
    </Ctx.Provider>
  );
}

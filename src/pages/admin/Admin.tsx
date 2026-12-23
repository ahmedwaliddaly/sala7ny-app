import { useNavigate } from 'react-router-dom';
import { CountUp, Rise, Stagger } from '../../components/motion';
import { DemoBar, LangToggle } from '../../components/shell';
import { Loading, Logo } from '../../components/ui';
import { areaName, fmtDay, useI18n } from '../../lib/i18n';
import { brandById, centerName } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';

export default function Admin() {
  const { t, lang } = useI18n();
  const nav = useNavigate();
  const centers = useQuery(() => store.allCenters(), []);
  const stats = useQuery(() => store.platformStats(), []);
  const { error, run } = useAction();
  const pending = (centers.data ?? []).filter((c) => c.status === 'pending');
  return (
    <>
      <DemoBar />
      <header className="topbar"><div className="topbar-in"><Logo light /><span className="status" style={{ background: 'rgba(255,255,255,.12)', color: '#fff' }}>{t('nav.admin')}</span><span className="grow" /><LangToggle light />
        <button className="btn btn-quiet btn-sm" onClick={async () => { await store.signOut(); nav('/'); }}>{t('signout')}</button></div></header>
      <div className="band"><div className="band-in stack" style={{ '--gap': '18px' } as React.CSSProperties}>
        <h1>{t('a.title')}</h1>
        {stats.data && (
          <Stagger className="figures figures-dark">
            <Rise><b><CountUp value={stats.data.centers} /></b><span className="small">{lang === 'ar' ? 'مراكز شغالة' : 'Live centers'}</span></Rise>
            <Rise><b><CountUp value={stats.data.customers} /></b><span className="small">{lang === 'ar' ? 'أصحاب عربيات' : 'Car owners'}</span></Rise>
            <Rise><b><CountUp value={stats.data.bookings} /></b><span className="small">{lang === 'ar' ? 'حجوزات' : 'Bookings'}</span></Rise>
            <Rise><b><CountUp value={stats.data.completed} /></b><span className="small">{t('st.completed')}</span></Rise>
            <Rise><b><CountUp value={stats.data.noShows} /></b><span className="small">{t('st.no_show')}</span></Rise>
          </Stagger>
        )}
      </div></div>
      <main className="page stack" style={{ '--gap': '28px', marginTop: 0, paddingTop: 32 } as React.CSSProperties}>
        <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
          <h2>{t('a.centers')}{pending.length > 0 && <span className="due-soon"> — {t('a.pending')} ({pending.length})</span>}</h2>
          {centers.loading && <Loading />}
          {error && <p className="error">{error}</p>}
          <div className="table-wrap">
            <table>
              <thead><tr><th>{t('c.f.name')}</th><th>{t('c.f.area')}</th><th>{t('c.f.brands')}</th><th>{t('a.contact')}</th><th>{t('nav.plan')}</th><th>{t('a.status')}</th><th /></tr></thead>
              <tbody>
                {(centers.data ?? []).map((c) => (
                  <tr key={c.id}>
                    <td><span className="strong">{centerName(c, lang)}</span><br /><span className="tiny muted">{c.address}</span></td>
                    <td>{areaName(c.area, t)}</td>
                    <td className="small">{c.brand_ids.map((b) => brandById(b)?.name).join(', ')}</td>
                    <td className="small num"><a href={`tel:${c.phone}`}>{c.phone}</a>{c.whatsapp && c.whatsapp !== c.phone && <><br />WA {c.whatsapp}</>}</td>
                    <td className="small" style={{ whiteSpace: 'nowrap' }}>{c.plan}{c.plan === 'trial' && <> — {fmtDay(c.trial_ends_at, lang, { day: 'numeric', month: 'short' })}</>}</td>
                    <td><span className={`small strong ${c.status === 'approved' ? 'due-ok' : c.status === 'pending' ? 'due-soon' : 'due-overdue'}`}>{t(`a.st.${c.status}` as 'a.st.pending')}</span></td>
                    <td><div className="stack" style={{ '--gap': '6px', minWidth: 96 } as React.CSSProperties}>
                      {c.status !== 'approved' && <button className="btn btn-ink btn-sm" onClick={() => run(() => store.setCenterStatus(c.id, 'approved'))}>{t('a.approve')}</button>}
                      {c.status === 'pending' && <button className="btn btn-line btn-sm" onClick={() => run(() => store.setCenterStatus(c.id, 'rejected'))}>{t('a.reject')}</button>}
                      {c.status === 'approved' && <button className="btn btn-quiet btn-sm" onClick={() => run(() => store.setCenterStatus(c.id, 'suspended'))}>{t('a.suspend')}</button>}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </>
  );
}

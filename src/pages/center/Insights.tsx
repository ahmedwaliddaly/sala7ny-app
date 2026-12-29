import { LoadError, Loading } from '../../components/ui';
import { Figure, Rise, Stagger } from '../../components/motion';
import { useI18n } from '../../lib/i18n';
import { egp } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import { useCenter } from './CenterLayout';

/** Counted by the store, so a center with thousands of visits gets the right numbers too. */
export const useCenterNumbers = (centerId: string) => useQuery(() => store.centerNumbers(centerId), [centerId]);
const share = (part: number, all: number) => (all ? (part / all) * 100 : 0);

export default function Insights() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const q = useCenterNumbers(c.id);
  if (!q.data) return <div className="page">{q.error ? <LoadError msg={q.error} retry={q.retry} /> : <Loading />}</div>;
  const d = q.data;
  return (
    <div className="page stack" style={{ '--gap': '28px', maxWidth: 900 } as React.CSSProperties}>
      <h1>{t('c.insights.title')}</h1>
      <Stagger className="figures results">
        <Rise className="figure-wide" style={{ background: 'var(--night)', color: '#fff' }}><b style={{ color: 'var(--orange-hot)' }}><Figure value={d.work} format={(n) => egp(Math.round(n), lang)} /></b><span className="small" style={{ color: '#C9C7E8' }}>{t('c.insights.work')} — {t('c.insights.month', { n: d.booked })}</span></Rise>
        <Rise><b><Figure value={d.completed} /></b><span className="small muted">{t('c.insights.completed')} — {egp(d.revenue, lang)}</span></Rise>
        <Rise><b><Figure value={share(d.repeat_customers, d.customers)} format={(n) => `${Math.round(n)}%`} /></b><span className="small muted">{t('c.insights.repeat')} — {t('c.insights.repeat.n', { n: d.repeat_customers, total: d.customers })}</span></Rise>
        <Rise><b><Figure value={share(d.no_shows, d.completed + d.no_shows)} format={(n) => `${Math.round(n)}%`} /></b><span className="small muted">{t('c.insights.noshow')} — {t('c.insights.noshow.n', { n: d.no_shows })}</span></Rise>
        <Rise><b><span className="num">{c.rating_count ? c.rating_avg.toFixed(1) : '—'}</span></b><span className="small muted">{t('c.insights.rating')} — {t('centers.reviews', { n: c.rating_count })}</span></Rise>
      </Stagger>
      <section className="panel panel-pad stack" style={{ '--gap': '8px' } as React.CSSProperties}>
        <h2>{lang === 'ar' ? 'إزاي تقرا الأرقام دي' : 'How to read these numbers'}</h2>
        <ul className="muted" style={{ margin: 0, paddingInlineStart: 20 }}>
          <li><b>{t('c.insights.repeat')}:</b> {t('c.insights.repeat.d')}</li>
          <li><b>{t('c.insights.noshow')}:</b> {t('c.insights.noshow.d')}</li>
          <li>{lang === 'ar' ? `شغل زيادة وافق عليه العملاء من التطبيق: ${egp(d.extras, lang)}.` : `Extra work customers approved in the app: ${egp(d.extras, lang)}.`}</li>
        </ul>
      </section>
    </div>
  );
}

import { Loading } from '../../components/ui';
import { CountUp, Rise, Stagger } from '../../components/motion';
import { useI18n } from '../../lib/i18n';
import { egp, today } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import { useCenter } from './CenterLayout';

export function useCenterNumbers(centerId: string) {
  return useQuery(async () => {
    const bs = await store.centerBookings(centerId);
    const month = today().slice(0, 7);
    const booked = bs.filter((b) => today(new Date(b.created_at)).slice(0, 7) === month && !['cancelled', 'rejected', 'expired'].includes(b.status));
    const work = booked.reduce((s, b) => s + (b.final_price_egp ?? b.quoted_price_egp), 0);
    const completed = bs.filter((b) => b.status === 'completed');
    const noShows = bs.filter((b) => b.status === 'no_show').length;
    const byCustomer = new Map<string, number>();
    bs.filter((b) => !['cancelled', 'rejected', 'expired'].includes(b.status)).forEach((b) => byCustomer.set(b.customer_id, (byCustomer.get(b.customer_id) ?? 0) + 1));
    const customers = byCustomer.size;
    const repeat = [...byCustomer.values()].filter((n) => n >= 2).length;
    const extrasApproved = bs.flatMap((b) => b.extras).filter((x) => x.status === 'approved').reduce((s, x) => s + x.price_egp, 0);
    return {
      work, bookedCount: booked.length, completed: completed.length, revenueAll: completed.reduce((s, b) => s + (b.final_price_egp ?? 0), 0),
      repeatRate: customers ? repeat / customers : 0, repeat, customers,
      noShowRate: completed.length + noShows ? noShows / (completed.length + noShows) : 0, noShows, extrasApproved,
    };
  }, [centerId]);
}

export default function Insights() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const q = useCenterNumbers(c.id);
  if (q.loading || !q.data) return <div className="page"><Loading /></div>;
  const d = q.data;
  return (
    <div className="page stack" style={{ '--gap': '28px', maxWidth: 900 } as React.CSSProperties}>
      <h1>{t('c.insights.title')}</h1>
      <Stagger className="figures">
        <Rise style={{ background: 'var(--night)', color: '#fff' }}><b className="num" style={{ color: 'var(--orange-hot)' }}><CountUp value={d.work} format={(n) => egp(Math.round(n), lang)} /></b><span className="small" style={{ color: '#C9C7E8' }}>{t('c.insights.work')} — {lang === 'ar' ? `${d.bookedCount} حجز الشهر ده` : `${d.bookedCount} bookings this month`}</span></Rise>
        <Rise><b><CountUp value={d.completed} /></b><span className="small muted">{t('c.insights.completed')} — {egp(d.revenueAll, lang)}</span></Rise>
        <Rise><b><CountUp value={d.repeatRate * 100} format={(n) => `${Math.round(n)}%`} /></b><span className="small muted">{t('c.insights.repeat')} — {d.repeat}/{d.customers}</span></Rise>
        <Rise><b><CountUp value={d.noShowRate * 100} format={(n) => `${Math.round(n)}%`} /></b><span className="small muted">{t('c.insights.noshow')} — {d.noShows}</span></Rise>
        <Rise><b className="num">{c.rating_count ? c.rating_avg.toFixed(1) : '—'}</b><span className="small muted">{t('c.insights.rating')} — {t('centers.reviews', { n: c.rating_count })}</span></Rise>
      </Stagger>
      <section className="panel panel-pad stack" style={{ '--gap': '8px' } as React.CSSProperties}>
        <h2>{lang === 'ar' ? 'إزاي تقرا الأرقام دي' : 'How to read these numbers'}</h2>
        <ul className="muted" style={{ margin: 0, paddingInlineStart: 20 }}>
          <li>{lang === 'ar' ? '"رجعوا عن طريق التطبيق" هو أهم رقم: عملاء حجزوا مرتين أو أكتر من صلّحني بدل ما يكلموك مباشرة.' : '"Came back through the app" is the number to watch: customers who booked you twice or more here.'}</li>
          <li>{lang === 'ar' ? 'نسبة الغياب بتقل لما العملاء يأكدوا من رسالة التذكير.' : 'The no-show rate drops when customers confirm from the reminder.'}</li>
          <li>{lang === 'ar' ? `شغل زيادة وافق عليه العملاء من التطبيق: ${egp(d.extrasApproved, lang)}.` : `Extra work customers approved in the app: ${egp(d.extrasApproved, lang)}.`}</li>
        </ul>
      </section>
    </div>
  );
}

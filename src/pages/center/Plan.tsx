import { Loading } from '../../components/ui';
import { fmtDay, useI18n } from '../../lib/i18n';
import { daysBetween, egp, today } from '../../lib/logic';
import { useCenter } from './CenterLayout';
import { useCenterNumbers } from './Insights';

export default function Plan() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const n = useCenterNumbers(c.id);
  if (n.loading || !n.data) return <div className="page"><Loading /></div>;
  const left = daysBetween(today(), c.trial_ends_at);
  const fee = egp(c.monthly_fee_egp, lang);
  return (
    <div className="page stack" style={{ '--gap': '24px', maxWidth: 760 } as React.CSSProperties}>
      <h1>{t('c.plan.title')}</h1>
      <section className="panel panel-pad stack" style={{ '--gap': '10px' } as React.CSSProperties}>
        {c.plan === 'trial' ? (
          <>
            <h2>{t('c.plan.trial', { date: fmtDay(c.trial_ends_at, lang, { day: 'numeric', month: 'long', year: 'numeric' }) })}</h2>
            <p className={left <= 14 ? 'due-soon strong' : 'muted'}>{lang === 'ar' ? `فاضل ${Math.max(left, 0)} يوم` : `${Math.max(left, 0)} days left`}</p>
            <p>{t('c.plan.then', { fee })}</p>
          </>
        ) : <h2>{t('c.plan.pro', { fee })}</h2>}
      </section>
      <section className="okay stack" style={{ '--gap': '6px' } as React.CSSProperties}>
        <p className="strong">{t('c.plan.value', { work: egp(n.data.work, lang), fee })}</p>
        <p className="small">{lang === 'ar' ? `ومنهم ${n.data.repeat} عميل رجعلك أكتر من مرة عن طريق التذكيرات.` : `${n.data.repeat} customers came back more than once through reminders.`}</p>
      </section>
      <section className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
        <h2>{lang === 'ar' ? 'الاشتراك بيشمل' : 'What the plan includes'}</h2>
        <ul style={{ margin: 0, paddingInlineStart: 20 }}>
          <li>{lang === 'ar' ? 'طلبات حجز من عملاء ماركاتك في منطقتك' : 'Booking requests from owners of the brands you service'}</li>
          <li>{lang === 'ar' ? 'تذكير تلقائي لعملائك لما ميعاد الصيانة يقرب' : 'Automatic reminders that send your customers back to you'}</li>
          <li>{lang === 'ar' ? 'جدول، طاقة استيعابية، وحجز للعملاء اللي بيكلموك بالتليفون' : 'Schedule, capacity, and blocking for phone and walk-in customers'}</li>
          <li>{lang === 'ar' ? 'سجل صيانة موثّق لكل عربية بتصينها' : 'A verified service record for every car you service'}</li>
        </ul>
        <p className="small muted">{lang === 'ar' ? 'مفيش عمولة على الحجوزات. سعر ثابت كل شهر.' : 'No commission on bookings. One flat monthly price.'}</p>
      </section>
    </div>
  );
}

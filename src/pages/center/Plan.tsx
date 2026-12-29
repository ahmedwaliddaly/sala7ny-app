import { ContactUs } from '../../components/ContactUs';
import { LoadError, Loading } from '../../components/ui';
import { fmtDay, useI18n } from '../../lib/i18n';
import { billing, daysBetween, egp, num, today } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import { useCenter } from './CenterLayout';
import { useCenterNumbers } from './Insights';
import { PaymentList } from './PaymentList';

export default function Plan() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const n = useCenterNumbers(c.id), payments = useQuery(() => store.payments(c.id), [c.id]);
  if (!n.data) return <div className="page">{n.error ? <LoadError msg={n.error} retry={n.retry} /> : <Loading />}</div>;
  const { state, until, paid } = billing(c);
  const fee = egp(c.plan === 'free' ? 0 : c.monthly_fee_egp, lang);
  const date = until ? fmtDay(until, lang, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  return (
    <div className="page stack" style={{ '--gap': '24px', maxWidth: 760 } as React.CSSProperties}>
      <h1>{t('c.plan.title')}</h1>
      <section className="panel panel-pad stack" style={{ '--gap': '10px' } as React.CSSProperties}>
        {state === 'free' ? <h2>{t('plan.free')}</h2>
          : state === 'new' ? <><h2>{t('c.plan.new')}</h2><p>{t('c.plan.new.d', { fee })}</p></>
          : <>
            <h2>{state === 'overdue' ? t('c.plan.overdue', { date }) : t(paid ? 'c.plan.paid' : 'c.plan.trial', { date })}</h2>
            {state !== 'overdue' && <p className={state === 'due_soon' ? 'due-soon strong' : 'muted'}>{t('c.plan.left', { n: daysBetween(today(), until!) })}</p>}
            <p>{t(state === 'trial' || (state === 'due_soon' && !paid) ? 'c.plan.then' : 'c.plan.fee', { fee })}</p>
          </>}
      </section>
      <section className="okay stack" style={{ '--gap': '6px' } as React.CSSProperties}>
        <p className="strong">{t('c.plan.value', { work: egp(n.data.work, lang), fee })}</p>
        <p className="small">{n.data.repeat_customers ? t('c.plan.repeat', { n: num(n.data.repeat_customers, lang) }) : t('c.plan.repeat.none')}</p>
      </section>
      <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
        <h2>{t('pay.title')}</h2>
        {!payments.data ? (payments.error ? <LoadError msg={payments.error} retry={payments.retry} /> : <Loading rows={1} />)
          : payments.data.length ? <div className="panel"><PaymentList payments={payments.data} /></div> : <PaymentList payments={[]} />}
        <p className="small muted">{t('c.plan.how')}</p>
        <ContactUs />
      </section>
      <section className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
        <h2>{lang === 'ar' ? 'الاشتراك بيشمل' : 'What the plan includes'}</h2>
        <ul style={{ margin: 0, paddingInlineStart: 20 }}>
          <li>{lang === 'ar' ? 'طلبات حجز من عملاء ماركاتك في منطقتك' : 'Booking requests from owners of the brands you service'}</li>
          <li>{t('c.plan.models')}</li>
          <li>{lang === 'ar' ? 'جدول، طاقة استيعابية، وحجز للعملاء اللي بيكلموك بالتليفون' : 'Schedule, capacity, and blocking for phone and walk-in customers'}</li>
          <li>{lang === 'ar' ? 'سجل صيانة موثّق لكل عربية بتصينها' : 'A verified service record for every car you service'}</li>
        </ul>
        <p className="small muted">{lang === 'ar' ? 'مفيش عمولة على الحجوزات. سعر ثابت كل شهر.' : 'No commission on bookings. One flat monthly price.'}</p>
      </section>
    </div>
  );
}

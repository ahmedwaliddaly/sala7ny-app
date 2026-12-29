import { Link } from 'react-router-dom';
import { Empty, LoadError, Loading } from '../../components/ui';
import { fmtDay, useI18n, winKey } from '../../lib/i18n';
import { carLabel, centerName, egp, isActive, serviceName } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import { addNew } from '../../lib/store/refresh';
import type { BookingFull } from '../../lib/types';
import { CustomerStatus } from './visit';

function Row({ b }: { b: BookingFull }) {
  const { t, lang } = useI18n();
  const flag = b.extras.some((x) => x.status === 'pending') || (b.status === 'requested' && b.proposed_day);
  return (
    <Link to={`/app/bookings/${b.id}`} className="item item-link booking-row">
      <span className="date-tile" style={flag ? { background: 'var(--orange-soft)' } : undefined}>
        <span>{fmtDay(b.day, lang, { weekday: 'short' })}</span>
        <b className="num">{fmtDay(b.day, 'en', { day: 'numeric' })}</b>
        <span>{fmtDay(b.day, lang, { month: 'short' })}</span>
      </span>
      <span className="grow stack" style={{ '--gap': '2px' } as React.CSSProperties}>
        <span className="strong">{serviceName(b, lang)}</span>
        <span className="small muted">{centerName(b.center, lang)} — {carLabel(b.car, lang)} — {t(winKey(b.win))}</span>
        {flag && <span className="small strong" style={{ color: 'var(--orange-ink)' }}>{b.proposed_day ? t('b.newTimeRow', { day: fmtDay(b.proposed_day, lang), win: t(winKey(b.proposed_win!)) }) : t('b.extra')}</span>}
      </span>
      <span className="booking-end">
        <CustomerStatus b={b} />
        <span className="small strong">{egp(b.final_price_egp ?? b.quoted_price_egp, lang)}</span>
      </span>
    </Link>
  );
}

export default function Bookings() {
  const { t } = useI18n();
  const q = useQuery(() => store.myBookings(), [], { refresh: true, whileBusy: addNew });
  if (q.loading) return <div className="page"><Loading /></div>;
  if (!q.data) return <div className="page"><LoadError msg={q.error ?? t('err.unknown')} retry={q.retry} /></div>;
  const all = q.data;
  const open = all.filter((b) => isActive(b.status)).sort((a, b) => a.day.localeCompare(b.day));
  const past = all.filter((b) => !isActive(b.status));
  return (
    <>
    <div className="band"><div className="band-in"><h1>{t('bookings.title')}</h1>
      {open.length > 0 && <p className="muted" style={{ marginTop: 6 }}>{t('bookings.open', { n: open.length })}</p>}</div></div>
    <div className="page stack" style={{ '--gap': '28px', ...(open.length === 0 && all.length > 0 ? { marginTop: 0, paddingTop: 28 } : {}) } as React.CSSProperties}>
      {all.length === 0 && <div className="panel"><Empty icon="calendar" text={t('bookings.empty')} action={<Link className="btn btn-primary" to="/app/centers">{t('nav.centers')}</Link>} /></div>}
      {open.length > 0 && <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}><h2 className="sr-only">{t('bookings.upcoming')}</h2><div className="list">{open.map((b) => <Row key={b.id} b={b} />)}</div></section>}
      {past.length > 0 && <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}><h2>{t('bookings.past')}</h2><div className="list">{past.map((b) => <Row key={b.id} b={b} />)}</div></section>}
    </div>
    </>
  );
}

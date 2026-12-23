import { Link } from 'react-router-dom';
import { Empty, Loading, Status } from '../../components/ui';
import { Rise, Stagger } from '../../components/motion';
import { fmtDay, useI18n, winKey } from '../../lib/i18n';
import { carLabel, centerName, egp, isActive } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import type { BookingFull } from '../../lib/types';

function Row({ b }: { b: BookingFull }) {
  const { t, lang } = useI18n();
  const flag = b.extras.some((x) => x.status === 'pending') || (b.status === 'requested' && b.proposed_day);
  return (
    <Link to={`/app/bookings/${b.id}`} className="item item-link">
      <span className="date-tile" style={flag ? { background: 'var(--orange-soft)' } : undefined}>
        <span>{fmtDay(b.day, lang, { weekday: 'short' })}</span>
        <b className="num">{fmtDay(b.day, 'en', { day: 'numeric' })}</b>
        <span>{fmtDay(b.day, lang, { month: 'short' })}</span>
      </span>
      <span className="grow stack" style={{ '--gap': '2px' } as React.CSSProperties}>
        <span className="strong">{lang === 'ar' && b.pkg?.name_ar ? b.pkg.name_ar : b.pkg?.name}</span>
        <span className="small muted">{centerName(b.center, lang)} — {carLabel(b.car, lang)} — {t(winKey(b.win))}</span>
        {flag && <span className="small strong" style={{ color: 'var(--orange-ink)' }}>{b.proposed_day ? t('b.newTime', { center: '', day: fmtDay(b.proposed_day, lang), win: t(winKey(b.proposed_win!)) }).trim() : t('b.extra')}</span>}
      </span>
      <span className="stack" style={{ '--gap': '6px', alignItems: 'flex-end' } as React.CSSProperties}>
        <Status s={b.status} />
        <span className="small num strong">{egp(b.final_price_egp ?? b.quoted_price_egp, lang)}</span>
      </span>
    </Link>
  );
}

export default function Bookings() {
  const { t } = useI18n();
  const q = useQuery(() => store.myBookings(), []);
  if (q.loading) return <div className="page"><Loading /></div>;
  const all = q.data ?? [];
  const open = all.filter((b) => isActive(b.status)).sort((a, b) => a.day.localeCompare(b.day));
  const past = all.filter((b) => !isActive(b.status));
  return (
    <>
    <div className="band"><div className="band-in"><h1>{t('bookings.title')}</h1>
      <p className="muted" style={{ marginTop: 6 }}>{open.length} {t('bookings.upcoming').toLowerCase()}</p></div></div>
    <div className="page stack" style={{ '--gap': '28px', ...(open.length === 0 && all.length > 0 ? { marginTop: 0, paddingTop: 28 } : {}) } as React.CSSProperties}>
      {all.length === 0 && <div className="panel"><Empty icon="calendar" text={t('bookings.empty')} action={<Link className="btn btn-primary" to="/app/centers">{t('nav.centers')}</Link>} /></div>}
      {open.length > 0 && <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}><h2 className="sr-only">{t('bookings.upcoming')}</h2><Stagger className="list">{open.map((b) => <Rise key={b.id}><Row b={b} /></Rise>)}</Stagger></section>}
      {past.length > 0 && <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}><h2>{t('bookings.past')}</h2><div className="list">{past.map((b) => <Row key={b.id} b={b} />)}</div></section>}
    </div>
    </>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import CarForm from '../../components/CarForm';
import { Empty, Err, Icon, Loading, Plate, Ring, Status, ConfirmButton } from '../../components/ui';
import { Rise, Stagger } from '../../components/motion';
import { fmtDay, useI18n, winKey } from '../../lib/i18n';
import { carLabel, centerName, daysBetween, km, nextDue, today } from '../../lib/logic';
import { useDueText } from '../../components/Due';
import { store, useAction, useQuery } from '../../lib/store';
import type { Car, ServiceRecord } from '../../lib/types';
import { useAuth } from '../../components/shell';

function usedShare(car: Car, d: ReturnType<typeof nextDue>) {
  const r = d.record; if (!r) return null;
  const parts: number[] = [];
  if (r.next_service_date) {
    const span = daysBetween(r.service_date, r.next_service_date);
    if (span > 0) parts.push(daysBetween(r.service_date, today()) / span);
  }
  if (r.next_service_km && r.mileage != null && car.current_mileage > 0) {
    const span = r.next_service_km - r.mileage;
    if (span > 0) parts.push((car.current_mileage - r.mileage) / span);
  }
  return parts.length ? Math.max(...parts) : null;
}

function CarRing({ car, records }: { car: Car; records: ServiceRecord[] }) {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const d = nextDue(car, records);
  if (d.state === 'unknown') return <Ring used={null} state="unknown" big="—" sub={ar ? 'مفيش سجل' : 'no record'} />;
  if (d.state === 'overdue') return <Ring used={1} state="overdue" big="!" sub={ar ? 'متأخرة' : 'overdue'} />;
  const big = d.daysLeft != null ? String(d.daysLeft) : d.kmLeft != null ? `${Math.round(d.kmLeft / 100) / 10}k` : '—';
  const sub = d.daysLeft != null ? (ar ? 'يوم فاضل' : 'days left') : (ar ? 'كم فاضل' : 'km left');
  return <Ring used={usedShare(car, d)} state={d.state} big={big} sub={sub} />;
}

function DueLine({ car, records }: { car: Car; records: ServiceRecord[] }) {
  const { t } = useI18n();
  const text = useDueText();
  const d = nextDue(car, records);
  const icon = d.state === 'overdue' || d.state === 'soon' ? 'bell' : d.state === 'ok' ? 'check' : 'clock';
  const color = d.state === 'overdue' ? 'var(--danger)' : d.state === 'soon' ? 'var(--orange-ink)' : d.state === 'ok' ? 'var(--stamp)' : 'var(--muted)';
  return (
    <div className={`car-due ${d.state}`}>
      <Icon name={icon} size={20} style={{ color, flex: '0 0 auto' }} />
      {d.state === 'unknown'
        ? <span><span className="strong">{t('due.unknown')}.</span> <span className="muted">{t('due.unknown.d')}</span></span>
        : <span><span className="strong" style={{ color }}>{d.state === 'overdue' ? t('due.overdue') : d.state === 'soon' ? t('due.soon') : t('due.ok')}</span><span className="muted"> — {text(d)}</span></span>}
    </div>
  );
}

function MileageEdit({ car }: { car: Car }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(String(car.current_mileage));
  const { busy, error, run } = useAction();
  if (!open) return <button className="btn btn-quiet btn-sm" style={{ minHeight: 32, padding: '0 8px', color: 'var(--orange-ink)' }} onClick={() => setOpen(true)}>{t('car.mileage.update')}</button>;
  return (
    <form className="row" style={{ '--gap': '8px' } as React.CSSProperties} onSubmit={(e) => { e.preventDefault(); void run(async () => { await store.saveCar({ ...car, current_mileage: Number(v) || 0 }); setOpen(false); }); }}>
      <input className="input num" style={{ width: 130, minHeight: 40 }} inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d]/g, ''))} aria-label={t('car.mileage')} autoFocus />
      <button className="btn btn-ink btn-sm" disabled={busy}>{t('save')}</button>
      <Err msg={error} />
    </form>
  );
}

export default function Garage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Car | null>(null);
  const cars = useQuery(() => store.myCars(), [user?.id]);
  const records = useQuery(() => store.carRecords((cars.data ?? []).map((c) => c.id)), [cars.data]);
  const bookings = useQuery(() => store.myBookings(), [user?.id]);
  const { error, run } = useAction();

  const open = (bookings.data ?? []).filter((b) => ['requested', 'confirmed', 'arrived', 'in_progress'].includes(b.status))
    .sort((a, b) => a.day.localeCompare(b.day));
  const needsAttention = open.filter((b) => b.extras.some((x) => x.status === 'pending')
    || (b.status === 'requested' && b.proposed_day)
    || (b.status === 'confirmed' && !b.customer_confirmed && daysBetween(today(), b.day) <= 1));

  const first = user?.full_name.split(' ')[0];
  return (
    <>
    <div className="band">
      <div className="band-in">
        <div className="spread">
          <div className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
            <span className="muted">{first ? (lang === 'ar' ? `أهلًا ${first}` : `Hi ${first}`) : ''}</span>
            <h1>{t('garage.title')}</h1>
          </div>
          <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={18} />{t('garage.add')}</button>
        </div>
      </div>
    </div>
    <div className="page stack" style={{ '--gap': '26px' } as React.CSSProperties}>
      {needsAttention.length > 0 && (
        <Stagger className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
          {needsAttention.map((b) => (
            <Rise key={b.id}>
              <Link to={`/app/bookings/${b.id}`} className="alert-card">
                <span className="ico"><Icon name="bell" /></span>
                <span className="grow small">
                  <span className="strong" style={{ display: 'block' }}>{carLabel(b.car, lang)}</span>
                  {b.extras.some((x) => x.status === 'pending') ? t('b.extra')
                    : b.proposed_day ? t('b.newTime', { center: centerName(b.center, lang), day: fmtDay(b.proposed_day, lang), win: t(winKey(b.proposed_win!)) })
                    : t('b.reminder', { when: b.day === today() ? t('b.today') : t('b.tomorrow') })}
                </span>
                <Icon name="chev" size={18} className="muted" style={{ transform: lang === 'ar' ? 'scaleX(-1)' : undefined }} />
              </Link>
            </Rise>
          ))}
        </Stagger>
      )}

      <section aria-labelledby="cars-h">
        <h2 id="cars-h" className="sr-only">{t('garage.title')}</h2>
        {cars.loading && <Loading rows={1} />}
        {cars.data?.length === 0 && (
          <div className="panel"><Empty text={t('garage.empty')} action={<button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={18} />{t('garage.add')}</button>} /></div>
        )}
        <Stagger className="stack" style={{ '--gap': '18px' } as React.CSSProperties}>
          {cars.data?.map((car) => (
            <Rise key={car.id}>
              <article className="car-card">
                <div className="car-top">
                  <div className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
                    <div className="stack" style={{ '--gap': '0px' } as React.CSSProperties}>
                      <h3 className="car-name">{carLabel(car, lang)}</h3>
                      {car.nickname && <span className="muted small">{car.nickname}</span>}
                    </div>
                    <div className="car-meta">
                      <Plate text={car.plate} />
                      <span className="pill num">{km(car.current_mileage, lang)}</span>
                      <MileageEdit car={car} />
                    </div>
                  </div>
                  <CarRing car={car} records={records.data ?? []} />
                </div>
                <DueLine car={car} records={records.data ?? []} />
                <div className="car-actions">
                  <Link className="btn btn-primary btn-sm" to={`/app/centers?car=${car.id}`}><Icon name="wrench" size={17} />{t('garage.book')}</Link>
                  <Link className="btn btn-line btn-sm" to={`/app/history?car=${car.id}`}><Icon name="book" size={17} />{t('garage.history')}</Link>
                  <span className="grow" />
                  <button className="btn btn-quiet btn-sm" onClick={() => setEditing(car)}>{t('edit')}</button>
                  <ConfirmButton className="btn btn-quiet btn-sm" label={t('car.delete')} question={lang === 'ar' ? 'تحذف العربية دي؟' : 'Remove this car?'} confirmLabel={t('car.delete')} onConfirm={() => void run(() => store.deleteCar(car.id))} />
                </div>
              </article>
            </Rise>
          ))}
        </Stagger>
        <Err msg={error} />
      </section>

      {open.length > 0 && (
        <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
          <div className="section-head"><h2>{t('bookings.upcoming')}</h2><Link to="/app/bookings" className="small">{t('nav.bookings')}</Link></div>
          <div className="list">
            {open.slice(0, 3).map((b) => (
              <Link key={b.id} to={`/app/bookings/${b.id}`} className="item item-link">
                <span className="date-tile"><span>{fmtDay(b.day, lang, { weekday: 'short' })}</span><b className="num">{fmtDay(b.day, 'en', { day: 'numeric' })}</b><span>{fmtDay(b.day, lang, { month: 'short' })}</span></span>
                <span className="grow stack" style={{ '--gap': '2px' } as React.CSSProperties}>
                  <span className="strong">{lang === 'ar' && b.pkg?.name_ar ? b.pkg.name_ar : b.pkg?.name}</span>
                  <span className="small muted">{centerName(b.center, lang)} — {t(winKey(b.win))}</span>
                </span>
                <Status s={b.status} />
              </Link>
            ))}
          </div>
        </section>
      )}

      <CarForm key={adding ? 'add-open' : 'add'} open={adding} onClose={() => setAdding(false)} />
      <CarForm key={editing?.id ?? 'edit'} open={!!editing} car={editing} onClose={() => setEditing(null)} />
    </div>
    </>
  );
}


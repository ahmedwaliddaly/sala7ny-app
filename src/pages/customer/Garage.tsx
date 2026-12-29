import { useEffect, useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CarForm from '../../components/CarForm';
import { Empty, Err, Icon, LoadError, Loading, Modal, Plate, Ring } from '../../components/ui';
import { fmtDay, useI18n, winKey } from '../../lib/i18n';
import { attention, carLabel, centerName, cleanNumber, daysBetween, isActive, km, nextDue, num, numberToSave, serviceName, today } from '../../lib/logic';
import { useDueText } from '../../components/Due';
import { store, useAction, useQuery } from '../../lib/store';
import type { BookingFull, Car, ServiceRecord } from '../../lib/types';
import { useAuth } from '../../components/shell';
import { CustomerStatus } from './visit';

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
  const { t, lang } = useI18n();
  const ar = lang === 'ar';
  const d = nextDue(car, records);
  if (d.state === 'unknown') return <Ring still used={null} state="unknown" big="—" sub={ar ? 'مفيش سجل' : 'no record'} />;
  if (d.state === 'overdue') return <Ring still used={1} state="overdue" big="!" sub={ar ? 'متأخرة' : 'overdue'} />;
  if (d.daysLeft === 0) return <Ring still used={usedShare(car, d)} state={d.state} big={t('ring.today')} sub="" />;
  const big = d.daysLeft != null ? t('ring.days', { n: d.daysLeft }) : d.kmLeft != null ? num(d.kmLeft, lang) : '—';
  const sub = d.daysLeft != null ? t('ring.daysLeft', { n: d.daysLeft }) : (ar ? 'كم فاضل' : 'km left');
  return <Ring still used={usedShare(car, d)} state={d.state} big={big} sub={sub} />;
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
  const [v, setV] = useState('');
  const { busy, error, run, setError } = useAction();
  const errId = useId();
  // Filled when it opens, so it never shows a reading from before the last visit.
  if (!open) return <button className="btn btn-quiet btn-sm" style={{ padding: '0 8px', color: 'var(--orange-ink)' }} onClick={() => { setV(String(car.current_mileage)); setError(null); setOpen(true); }}>{t('car.mileage.update')}</button>;
  return (
    <form className="row" style={{ '--gap': '8px' } as React.CSSProperties} onSubmit={(e) => { e.preventDefault(); void run(async () => {
      const mileage = numberToSave(v);
      if (!mileage) throw new Error('Enter the mileage'); // 0 would hide that the car is due
      await store.saveCar({ ...car, current_mileage: mileage }); setOpen(false);
    }); }}>
      <input className="input num" style={{ width: 130, minHeight: 44 }} inputMode="numeric" value={v} onChange={(e) => { setV(cleanNumber(e.target.value)); setError(null); }} aria-label={t('car.mileage')}
        aria-invalid={!!error} aria-describedby={error ? errId : undefined} autoFocus />
      <button className="btn btn-primary btn-sm" disabled={busy || !v}>{t('save')}</button>
      <button type="button" className="btn btn-quiet btn-sm" onClick={() => setOpen(false)}>{t('cancel')}</button>
      <Err id={errId} msg={error} />
    </form>
  );
}

/** Edit and Remove, behind the "..." button. The question and any error stay in the same sheet. */
function CarMenu({ car, onEdit }: { car: Car; onEdit(): void }) {
  const { t, lang } = useI18n();
  const [step, setStep] = useState<'menu' | 'remove' | null>(null);
  const { busy, error, run, setError } = useAction();
  const name = carLabel(car, lang);
  const close = () => { setStep(null); setError(null); };
  return (
    <>
      <button className="btn btn-quiet btn-icon" aria-haspopup="dialog" aria-label={t('car.more', { car: name })} onClick={() => setStep('menu')}><Icon name="more" size={22} /></button>
      <Modal open={!!step} title={step === 'remove' ? t('car.remove.q', { car: name }) : name} onClose={close}
        footer={step === 'remove' ? <><button className="btn btn-line" autoFocus onClick={close}>{t('cancel')}</button>
          <button className="btn btn-danger" disabled={busy} onClick={() => run(async () => { await store.deleteCar(car.id); close(); })}>{t('car.delete')}</button></> : undefined}>
        {step === 'remove'
          ? <div className="stack"><p>{t('car.remove.d')}</p><Err msg={error} /></div>
          : <div className="sheet-menu">
            <button className="btn btn-quiet btn-block" onClick={() => { close(); onEdit(); }}>{t('edit')}</button>
            <button className="btn btn-quiet btn-block danger" onClick={() => setStep('remove')}>{t('car.delete')}</button>
          </div>}
      </Modal>
    </>
  );
}

const URGENT_FIRST = ['extra', 'newTime', 'blocked', 'confirm', 'declined', 'closed', 'noReply', 'rate'] as const;

/** Why a booking needs the customer, and what to do next. */
function useAlertText() {
  const { t, lang } = useI18n();
  return (b: BookingFull, kind: (typeof URGENT_FIRST)[number]) => {
    const center = centerName(b.center, lang);
    if (kind === 'newTime') return t('alert.newTime', { day: fmtDay(b.proposed_day!, lang), win: t(winKey(b.proposed_win!)) });
    if (kind === 'confirm') return t('b.reminder', { when: t(b.day === today() ? 'b.today' : 'b.tomorrow') });
    if (kind === 'noReply' && b.proposed_day) return t('alert.noAnswer');
    if (kind === 'declined' || kind === 'noReply') return t(`alert.${kind}`, { center });
    return t(`alert.${kind}`);
  };
}

export default function Garage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const alertText = useAlertText();
  // "Add a car" on other pages leads here with ?add=1, which opens the form once.
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(params.has('add'));
  useEffect(() => { if (params.has('add')) setParams({}, { replace: true }); }, [params, setParams]);
  const [editing, setEditing] = useState<Car | null>(null);
  // One query, so a car never shows "no service on record" while its records load.
  const garage = useQuery(async () => {
    const cars = await store.myCars();
    return { cars, records: await store.carRecords(cars.map((c) => c.id)) };
  }, [user?.id], { refresh: true });
  const bookings = useQuery(() => store.myBookings(), [user?.id], { refresh: true });

  const open = (bookings.data ?? []).filter((b) => isActive(b.status))
    .sort((a, b) => a.day.localeCompare(b.day));
  const alerts = (bookings.data ?? []).flatMap((b) => { const kind = attention(b, bookings.data!); return kind ? [{ b, kind }] : []; })
    .sort((x, y) => URGENT_FIRST.indexOf(x.kind) - URGENT_FIRST.indexOf(y.kind) || x.b.day.localeCompare(y.b.day));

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
          {!!garage.data?.cars.length && <button className="btn btn-glass" onClick={() => setAdding(true)}><Icon name="plus" size={18} />{t('garage.add')}</button>}
        </div>
      </div>
    </div>
    <div className="page stack" style={{ '--gap': '26px' } as React.CSSProperties}>
      {alerts.length > 0 && (
        <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
          {alerts.map(({ b, kind }) => (
              <Link key={b.id} to={`/app/bookings/${b.id}`} className="alert-card">
                <span className="ico"><Icon name="bell" /></span>
                <span className="grow small">
                  <span className="strong" style={{ display: 'block' }}>{carLabel(b.car, lang)}</span>
                  {alertText(b, kind)}
                </span>
                <Icon name="chev" size={18} className="muted" style={{ transform: lang === 'ar' ? 'scaleX(-1)' : undefined }} />
              </Link>
          ))}
        </div>
      )}

      <section aria-labelledby="cars-h">
        <h2 id="cars-h" className="sr-only">{t('garage.title')}</h2>
        {garage.loading && <Loading rows={1} />}
        {!garage.loading && garage.error && !garage.data && <LoadError msg={garage.error} retry={garage.retry} />}
        {garage.data?.cars.length === 0 && (
          <div className="panel"><Empty text={t('garage.empty')} action={<button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={18} />{t('garage.add')}</button>} /></div>
        )}
        <div className="stack" style={{ '--gap': '18px' } as React.CSSProperties}>
          {garage.data?.cars.map((car) => (
              <article key={car.id} className="car-card">
                <div className="car-top">
                  <div className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
                    <div className="stack" style={{ '--gap': '0px' } as React.CSSProperties}>
                      <h3 className="car-name">{carLabel(car, lang)}</h3>
                      {car.nickname && <span className="muted small">{car.nickname}</span>}
                    </div>
                    <div className="car-meta">
                      <Plate text={car.plate} />
                      <span className="pill">{km(car.current_mileage, lang)}</span>
                      <MileageEdit car={car} />
                    </div>
                  </div>
                  <CarRing car={car} records={garage.data!.records} />
                </div>
                <DueLine car={car} records={garage.data!.records} />
                <div className="car-actions">
                  <Link className="btn btn-primary btn-sm" to={`/app/centers?car=${car.id}`}><Icon name="wrench" size={17} />{t('garage.book')}</Link>
                  <Link className="btn btn-line btn-sm" to={`/app/history?car=${car.id}`}><Icon name="book" size={17} />{t('garage.history')}</Link>
                  <CarMenu car={car} onEdit={() => setEditing(car)} />
                </div>
              </article>
          ))}
        </div>
      </section>

      {!bookings.loading && bookings.error && !bookings.data && <LoadError msg={bookings.error} retry={bookings.retry} />}

      {open.length > 0 && (
        <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
          <div className="section-head"><h2>{t('garage.bookings')}</h2><Link to="/app/bookings" className="small">{t('nav.bookings')}</Link></div>
          <div className="list">
            {open.slice(0, 3).map((b) => (
              <Link key={b.id} to={`/app/bookings/${b.id}`} className="item item-link booking-row">
                <span className="date-tile"><span>{fmtDay(b.day, lang, { weekday: 'short' })}</span><b className="num">{fmtDay(b.day, 'en', { day: 'numeric' })}</b><span>{fmtDay(b.day, lang, { month: 'short' })}</span></span>
                <span className="grow stack" style={{ '--gap': '2px' } as React.CSSProperties}>
                  <span className="strong">{serviceName(b, lang)}</span>
                  <span className="small muted">{centerName(b.center, lang)} — {t(winKey(b.win))}</span>
                </span>
                <span className="booking-end"><CustomerStatus b={b} /></span>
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


import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { Err, Field, Icon, Loading } from '../../components/ui';
import { SuccessCheck, m, spring } from '../../components/motion';
import { fmtDay, useI18n, winDescKey, winKey } from '../../lib/i18n';
import { WINDOWS, addDays, carLabel, egp, hasOpenBooking, isClosed, priceFor, today, windowStillOpen } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import type { Win } from '../../lib/types';

export default function Book() {
  const { centerId = '', packageId = '' } = useParams();
  const [params] = useSearchParams();
  const { t, lang } = useI18n();
  const center = useQuery(() => store.getCenter(centerId), [centerId]);
  const pkgs = useQuery(() => store.listPackages(centerId), [centerId]);
  const cars = useQuery(() => store.myCars(), []);
  const mine = useQuery(() => store.myBookings(), []);
  const [day, setDay] = useState<string>('');
  const [win, setWin] = useState<Win | ''>('');
  const [notes, setNotes] = useState('');
  const [doneId, setDoneId] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  const days = Array.from({ length: 14 }, (_, i) => addDays(today(), i));
  const cap = useQuery(async () => {
    if (!day) return null;
    const entries = await Promise.all(WINDOWS.map(async (w) => [w, await store.capacity(centerId, day, w)] as const));
    return Object.fromEntries(entries) as unknown as Record<Win, { free: number; total: number }>;
  }, [centerId, day]);

  if (center.loading || pkgs.loading || cars.loading) return <div className="page"><Loading /></div>;
  const c = center.data;
  const pkg = pkgs.data?.find((p) => p.id === packageId);
  const car = cars.data?.find((x) => x.id === params.get('car'));
  if (!c || !pkg || !car) return <div className="page"><p className="error">Booking details are missing. Start again from the center page.</p></div>;
  const price = priceFor(pkg.prices, car.car_model_id);

  const ar = lang === 'ar';
  if (doneId) {
    return (
      <div className="page" style={{ maxWidth: 560 }}>
        <div className="panel success">
          <SuccessCheck />
          <m.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.25 }}>{t('book.sent')}</m.h1>
          <m.p className="muted" style={{ maxWidth: '42ch' }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.35 }}>{t('book.reply', { center: c.name, h: c.response_hours })}</m.p>
          <m.div className="row" style={{ justifyContent: 'center', marginTop: 8 }} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.45 }}>
            <Link className="btn btn-primary btn-ink" to={`/app/bookings/${doneId}`}>{t('nav.bookings')}</Link>
            <Link className="btn btn-line" to="/app">{t('nav.garage')}</Link>
          </m.div>
        </div>
      </div>
    );
  }

  const send = () => run(async () => {
    if (!day || !win) throw new Error(ar ? 'اختار اليوم والوقت' : 'Pick a day and a time');
    const id = await store.createBooking({ car_id: car.id, center_id: c.id, package_id: pkg.id, day, win, notes });
    setDoneId(id);
  });

  return (
    <>
    <div className="band">
      <div className="band-in stack" style={{ '--gap': '10px', maxWidth: 820 } as React.CSSProperties}>
        <Link to={`/app/centers/${c.id}?car=${car.id}`} className="back" style={{ color: '#C9C7E8' }}><Icon name="back" size={18} />{t('back')}</Link>
        <h1>{t('book.title', { pkg: ar && pkg.name_ar ? pkg.name_ar : pkg.name })}</h1>
        <p className="muted">{c.name} — {carLabel(car, lang)}</p>
      </div>
    </div>
    <div className="page" style={{ maxWidth: 820 }}>
      <div className="stack" style={{ '--gap': '18px' } as React.CSSProperties}>
        <section className="panel panel-pad stack" style={{ '--gap': '12px' } as React.CSSProperties}>
          <h2 className="row" style={{ '--gap': '10px' } as React.CSSProperties}><Step n={1} done={!!day} />{t('book.day')}</h2>
          <div className="days" role="group" aria-label={t('book.day')}>
            {days.map((d) => {
              const closed = isClosed(c, d);
              const over = !WINDOWS.some((w) => windowStillOpen({ day: d, win: w }, c));
              const on = day === d;
              return (
                <button key={d} className="day" aria-pressed={on} disabled={closed || over} onClick={() => { setDay(d); setWin(''); }}>
                  {on && <m.span layoutId="day-bg" className="day-bg" transition={spring} />}
                  <span className="tiny">{fmtDay(d, lang, { weekday: 'short' })}</span>
                  <b className="num">{fmtDay(d, 'en', { day: 'numeric' })}</b>
                  <span className="tiny">{closed ? t('book.closed') : fmtDay(d, lang, { month: 'short' })}</span>
                </button>
              );
            })}
          </div>
        </section>

        <AnimatePresence initial={false}>
          {day && (
            <m.section key="win" className="panel panel-pad stack" style={{ '--gap': '12px' } as React.CSSProperties}
              initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}>
              <h2 className="row" style={{ '--gap': '10px' } as React.CSSProperties}><Step n={2} done={!!win} />{t('book.window')}</h2>
              <div className="choices" role="group" aria-label={t('book.window')}>
                {WINDOWS.map((w) => {
                  const k = cap.data?.[w];
                  const over = !windowStillOpen({ day, win: w }, c);
                  const booked = hasOpenBooking(mine.data ?? [], car.id, { day, win: w });
                  const full = over || booked || !k || k.free <= 0;
                  return (
                    <button key={w} className="choice" aria-pressed={win === w} disabled={full} onClick={() => setWin(w)}>
                      <Icon name={w === 'dropoff' ? 'car' : 'clock'} size={22} style={{ color: win === w ? 'var(--orange)' : 'var(--muted)', marginBottom: 6 }} />
                      <span className="strong">{t(winKey(w))}</span>
                      <span className="choice-meta">{t(winDescKey(w))}</span>
                      <span className="choice-meta" style={{ color: full ? 'var(--danger)' : k && k.free <= 1 ? 'var(--orange-ink)' : undefined, fontWeight: 600 }}>{cap.loading ? '…' : over ? t('book.over') : booked ? t('book.booked') : full ? t('book.full') : t('book.left', { n: k!.free })}</span>
                      {win === w && <m.span className="tick" layoutId="win-tick" transition={spring}><Icon name="check" size={14} strokeWidth={3} /></m.span>}
                    </button>
                  );
                })}
              </div>
            </m.section>
          )}
        </AnimatePresence>

        <section className="panel panel-pad">
          <Field label={t('book.notes')}>
            <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('book.notes.ph')} maxLength={500} />
          </Field>
        </section>
        <Err msg={error} />

        <div className="checkout">
          <div className="stack" style={{ '--gap': '0px' } as React.CSSProperties}>
            <span className="tiny muted">{t('book.price')}</span>
            <span className="price price-big">{egp(price?.price_egp, lang)}</span>
            <span className="tiny muted">{t('book.priceNote', { car: carLabel(car, lang) })}</span>
          </div>
          <button className="btn btn-primary" onClick={send} disabled={busy || !day || !win}>{t('book.send')}</button>
        </div>
      </div>
    </div>
    </>
  );
}

function Step({ n, done }: { n: number; done: boolean }) {
  return (
    <span style={{ width: 30, height: 30, borderRadius: 10, display: 'grid', placeItems: 'center', fontSize: '.9rem', fontWeight: 700, background: done ? 'var(--stamp)' : 'var(--ink-soft)', color: done ? '#fff' : 'var(--night-3)', transition: 'background-color .25s' }}>
      {done ? <Icon name="check" size={16} strokeWidth={3} /> : n}
    </span>
  );
}

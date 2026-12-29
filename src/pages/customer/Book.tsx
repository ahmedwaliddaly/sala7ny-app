import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { ContactUs } from '../../components/ContactUs';
import { Empty, Err, Field, Icon, LoadError, Loading, Modal } from '../../components/ui';
import { SuccessCheck, m, spring } from '../../components/motion';
import { useAuth } from '../../components/shell';
import { fmtBy, fmtDay, useI18n, winDescKey, winKey } from '../../lib/i18n';
import { WINDOWS, addDays, answerBy, carLabel, centerName, dayBlocked, egp, hasOpenBooking, needsMobile, pkgName as pkgLabel, priceFor, today, windowStillOpen } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import type { Win } from '../../lib/types';
import { MobileForm } from './Mobile';
import { useArrival } from './visit';

/** The picked time can't be booked any more: show the times again. */
const TIME_GONE = ['That window is full. Pick another time', 'That time has already started. Pick another time', 'This car already has an open booking at that time', 'Pick today or a later day',
  'Pick a day within the next 30 days', 'The center is closed until then, so it cannot answer in time. Pick a later time'];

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
  /** The request that was sent, and until when the center can answer it. */
  const [done, setDone] = useState<{ id: string; until: string | null } | null>(null);
  const { busy, error, code, run, setError } = useAction();
  const arrival = useArrival();
  const [reviewing, setReviewing] = useState(false);
  /** Nobody books without a mobile number. */
  const [asking, setAsking] = useState(false);
  const { user } = useAuth();
  const [timesKey, setTimesKey] = useState(0);
  const timesRef = useRef<HTMLElement>(null);
  /** The price on screen. It moves only when Send finds a new one, so the customer always sees the change. */
  const [agreed, setAgreed] = useState<number | null>(null);
  const [oldPrice, setOldPrice] = useState<number | null>(null);
  const sending = useRef(false);
  const holdUntil = useRef(0);

  const days = Array.from({ length: 14 }, (_, i) => addDays(today(), i));
  const free = useQuery(() => store.freeSpots(centerId, days[0], days[13]), [centerId, days[0], timesKey]);

  const car = cars.data?.find((x) => x.id === params.get('car'));
  const pkg = pkgs.data?.find((p) => p.id === packageId);
  const livePrice = car && pkg ? priceFor(pkg.prices, car.car_model_id)?.price_egp ?? null : null;
  useEffect(() => { if (livePrice != null) setAgreed((seen) => seen ?? livePrice); }, [livePrice]);

  if (center.loading || pkgs.loading || cars.loading) return <div className="page"><Loading /></div>;
  const needed = [center, pkgs, cars, mine];
  const failed = needed.find((q) => q.error && q.data === undefined);
  if (failed) return <div className="page"><LoadError msg={failed.error!} retry={() => needed.forEach((q) => q.error && q.retry())} /></div>;
  const c = center.data;
  if (!c || !pkg || !car) return <div className="page"><div className="panel"><Empty text={t('err.bookDetails')} action={<Link className="btn btn-primary" to="/app/centers">{t('nav.centers')}</Link>} /></div></div>;

  if (done) {
    return (
      <div className="page" style={{ maxWidth: 560 }}>
        <div className="panel success">
          <SuccessCheck />
          <m.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.25 }}>{t('book.sent')}</m.h1>
          <m.p className="muted" style={{ maxWidth: '42ch' }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.35 }}>{done.until ? t('book.reply', { center: centerName(c, lang), time: fmtBy(done.until, lang, t) }) : t('b.waiting')}</m.p>
          <m.div className="row" style={{ justifyContent: 'center', marginTop: 8 }} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.45 }}>
            <Link className="btn btn-primary" to={`/app/bookings/${done.id}`}>{t('book.view')}</Link>
            <Link className="btn btn-line" to="/app">{t('nav.garage')}</Link>
          </m.div>
        </div>
      </div>
    );
  }

  const pkgName = pkgLabel(pkg, lang);
  /** Why a day can't be picked. A day this car is already booked on stays open: the times explain it. */
  const dayReason = (d: string) => {
    const why = dayBlocked(c, d, free.data?.[d]);
    if (why === 'full' && WINDOWS.some((w) => hasOpenBooking(mine.data ?? [], car.id, { day: d, win: w }))) return null;
    return why && t(`book.${why}`);
  };
  // Old spots stay in free.data while new ones load, or when that fails.
  const spots = !free.loading && !free.error ? free.data?.[day] : null;
  const timesFailed = !free.loading && free.error;
  /** Why a time can't be picked, or null when it can. */
  const blocked = (w: Win) => (!windowStillOpen({ day, win: w }, c) ? t('book.over')
    : hasOpenBooking(mine.data ?? [], car.id, { day, win: w }) ? t('book.booked')
    : (spots?.[w].free ?? 0) <= 0 ? t('book.full')
    : !answerBy({ day, win: w }, c, []) ? t('book.noAnswer') : null); // days closed as an exception: createBooking checks them
  const timesReady = !!spots;
  const picked = win && timesReady && !blocked(win) ? win : '';
  const range = (w: Win) => { const { from, to } = arrival(w, c); return `${from} – ${to}`; };

  const send = async () => {
    // A ref, not state: the second tap of a double tap comes before the next render.
    if (sending.current || Date.now() < holdUntil.current || !picked) return;
    sending.current = true;
    const sent = await run(async () => {
      const fresh = (await store.listPackages(c.id)).find((p) => p.id === pkg.id && p.active);
      const now = fresh && priceFor(fresh.prices, car.car_model_id)?.price_egp;
      if (now == null) throw new Error('No price for this service on your car model yet');
      if (now !== agreed) {
        setOldPrice(agreed); setAgreed(now);
        holdUntil.current = Date.now() + 1000; // a double tap must not accept a price nobody has read
        return null;
      }
      try {
        const id = await store.createBooking({ car_id: car.id, center_id: c.id, package_id: pkg.id, day, win: picked, notes, expected_price_egp: now });
        return { id, until: (await store.getBooking(id).catch(() => null))?.expires_at ?? null }; // it is sent, also when this fails
      } catch (e) {
        if (TIME_GONE.includes((e as Error).message)) {
          setReviewing(false); setWin(''); setTimesKey((k) => k + 1);
          timesRef.current?.scrollIntoView({ block: 'center' });
        }
        if ((e as Error).message === 'Add your mobile number before you book') { setReviewing(false); setAsking(true); }
        throw e;
      }
    });
    if (sent) { setReviewing(false); setDone(sent); } else sending.current = false;
  };

  return (
    <>
    <div className="band band-compact">
      <div className="band-in stack" style={{ '--gap': '6px', maxWidth: 820 } as React.CSSProperties}>
        <Link to={`/app/centers/${c.id}?car=${car.id}`} className="back" style={{ color: '#C9C7E8' }}><Icon name="back" size={18} />{t('back')}</Link>
        <h1>{t('book.title', { pkg: pkgName })}</h1>
        <p className="muted">{centerName(c, lang)} — {carLabel(car, lang)}</p>
      </div>
    </div>
    <div className="page" style={{ maxWidth: 820 }}>
      <div className="stack" style={{ '--gap': '18px' } as React.CSSProperties}>
        <section className="panel panel-pad stack" style={{ '--gap': '12px' } as React.CSSProperties}>
          <h2 className="row" style={{ '--gap': '10px' } as React.CSSProperties}><Step n={1} done={!!day} />{t('book.day')}</h2>
          <div className="days" role="group" aria-label={t('book.day')}>
            {days.map((d) => {
              const why = dayReason(d);
              const on = day === d;
              return (
                <button key={d} className="day" aria-pressed={on} disabled={!!why && !on} onClick={() => { setDay(d); setWin(''); setError(null); }}>
                  {on && <m.span layoutId="day-bg" className="day-bg" transition={spring} />}
                  <span className="tiny">{fmtDay(d, lang, { weekday: 'short' })}</span>
                  <b className="num">{fmtDay(d, 'en', { day: 'numeric' })}</b>
                  <span className="tiny">{why ?? fmtDay(d, lang, { month: 'short' })}</span>
                </button>
              );
            })}
          </div>
        </section>

        <AnimatePresence initial={false}>
          {day && (
            <m.section key="win" ref={timesRef} className="panel panel-pad stack" style={{ '--gap': '12px' } as React.CSSProperties}
              initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}>
              <h2 className="row" style={{ '--gap': '10px' } as React.CSSProperties}><Step n={2} done={!!win} />{t('book.window')}</h2>
              {timesFailed ? <div className="times-failed" role="alert"><p>{timesFailed}</p><button className="btn btn-line" onClick={free.retry}>{t('retry')}</button></div> : <div className="times" role="group" aria-label={t('book.window')}>
                {WINDOWS.map((w) => {
                  const why = timesReady ? blocked(w) : null;
                  const on = picked === w;
                  return (
                    <button key={w} className="choice time" aria-pressed={on} disabled={!timesReady || !!why} onClick={() => { setWin(w); setError(null); }}>
                      <span className="grow">
                        <span className="strong">{t(winKey(w))}</span>
                        <span className="choice-meta">{w === 'dropoff' ? `${range(w)}. ${t(winDescKey(w))}` : range(w)}</span>
                      </span>
                      <span className="time-state">{!timesReady ? '…' : why ?? t('book.left', { n: spots![w].free })}</span>
                      {on && <m.span className="time-tick" layoutId="win-tick" transition={spring}><Icon name="check" size={14} strokeWidth={3} /></m.span>}
                    </button>
                  );
                })}
              </div>}
              {timesReady && WINDOWS.every(blocked) && <p className="notice" role="status">{t('book.noneLeft')}</p>}
              <Err msg={reviewing ? null : error} />
            </m.section>
          )}
        </AnimatePresence>

        <section className="panel panel-pad">
          <Field label={t('book.notes')}>
            <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('book.notes.ph')} maxLength={500} />
          </Field>
        </section>

        <div className="checkout">
          <div className="stack" style={{ '--gap': '0px' } as React.CSSProperties}>
            <span className="tiny muted">{t('b.price')}</span>
            <span className="price price-big">{egp(agreed, lang)}</span>
            {!picked && <span className="tiny strong" id="book-need">{t(day ? 'book.needTime' : 'book.needDay')}</span>}
          </div>
          <button className="btn btn-primary" onClick={() => { setError(null); setOldPrice(null); if (user && needsMobile(user)) setAsking(true); else setReviewing(true); }} disabled={!picked || agreed == null} aria-describedby={picked ? undefined : 'book-need'}>{t('book.review')}</button>
        </div>
      </div>
    </div>

    <Modal open={asking} title={t('mobile.title')} onClose={() => setAsking(false)}
      footer={<><button type="button" className="btn btn-line" onClick={() => setAsking(false)}>{t('cancel')}</button>
        <button className="btn btn-primary" form="book-mobile">{t('mobile.next')}</button></>}>
      <MobileForm id="book-mobile" onSaved={() => { setAsking(false); setError(null); setReviewing(true); }} />
    </Modal>
    <Modal open={reviewing} title={t('book.check')} onClose={() => { if (!busy) setReviewing(false); }}
      footer={<><button className="btn btn-line" disabled={busy} onClick={() => setReviewing(false)}>{t('book.change')}</button>
        <button className="btn btn-primary" disabled={busy || !picked} onClick={() => { void send(); }}>{oldPrice == null ? t('book.send') : t('book.sendAt', { price: egp(agreed, lang) })}</button></>}>
      <div className="stack">
        {oldPrice != null && <p className="notice" role="alert">{t('book.priceChanged', { old: egp(oldPrice, lang), now: egp(agreed, lang) })}</p>}
        <dl className="summary">
          <div><dt>{t('book.car')}</dt><dd>{carLabel(car, lang)}</dd></div>
          <div><dt>{t('book.center')}</dt><dd>{centerName(c, lang)}</dd></div>
          <div><dt>{t('book.service')}</dt><dd>{pkgName}</dd></div>
          <div><dt>{t('book.day')}</dt><dd>{day && fmtDay(day, lang, { weekday: 'long', day: 'numeric', month: 'long' })}</dd></div>
          <div><dt>{t('book.window')}</dt><dd>{win && <>{t(winKey(win))}<br /><span className="small muted">{range(win)}</span></>}</dd></div>
          <div><dt>{t('b.price')}</dt><dd>{oldPrice != null && <><s className="small muted">{egp(oldPrice, lang)}</s> </>}<span className="price">{egp(agreed, lang)}</span></dd></div>
          {notes.trim() && <div><dt>{t('book.note')}</dt><dd dir="auto"><LongNote text={notes.trim()} /></dd></div>}
        </dl>
        <p className="small muted">{t('book.extraNote')}</p>
        <Err msg={error} />
        {code === 'err.paused' && <ContactUs />}
      </div>
    </Modal>
    </>
  );
}

/** Three lines, then "Show all". */
function LongNote({ text }: { text: string }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  const [all, setAll] = useState(false);
  useLayoutEffect(() => { const el = ref.current!; if (!all) setCut(el.scrollHeight > el.clientHeight + 1); }, [text, all]);
  return (
    <>
      <div ref={ref} className={all ? undefined : 'clamp-3'}>{text}</div>
      {cut && <button type="button" className="link-btn" aria-expanded={all} onClick={() => setAll(!all)}>{t(all ? 'note.less' : 'note.all')}</button>}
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

import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ConfirmButton, Empty, Err, Icon, LoadError, Loading, Stars } from '../../components/ui';
import { m, spring } from '../../components/motion';
import type { BookingFull, BookingStatus, ExtraWork } from '../../lib/types';
import { fmtBy, fmtDay, fmtTime, useI18n, winKey, type I18nKey } from '../../lib/i18n';
import { CENTER_CLOSED, addDays, cancelError, carLabel, centerName, closedByUs, daysBetween, egp, endedByClosing, hasOpenBooking, isBlocked, minutesLeft, neverMarked, serviceName, today, visitEnded } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import { ContactRow, CustomerStatus, bookingStatusKey, customerStatusKey, useBookedArrival } from './visit';

/** Notes the system writes, stored in English. Anything else in the timeline was typed by a person and stays as it is. */
const SYSTEM_NOTES: Record<string, I18nKey> = {
  'Center did not respond in time': 'log.noAnswer', 'Customer accepted the new time': 'log.accepted',
  'Center suggested another time': 'log.suggested', 'New time did not work': 'log.cancelled',
  'The center closed for good': 'log.centerClosed', 'Closed: the center was not available': 'log.autoClosed', 'Customer did not answer in time': 'log.youLate', 'Closed: the center did not mark this visit': 'log.closed',
};
const LONG_DAY = { weekday: 'long', day: 'numeric', month: 'long' } as const;

export default function BookingPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const q = useQuery(() => store.getBooking(id), [id], { refresh: true });
  const { busy, error, run } = useAction();
  const b = q.data;
  // Can the suggested time still be accepted? The suggestion holds its spot, so only another booking of the same car can be in the way. The one being moved doesn't count itself.
  const slot = b?.status === 'requested' && b.proposed_day ? { day: b.proposed_day, win: b.proposed_win! } : null;
  const check = useQuery(async () => {
    if (!b || !slot) return null;
    if (!b.center) return false;
    return !hasOpenBooking(await store.myBookings(), b.car_id, slot, b.id);
  }, [b?.id, slot?.day, slot?.win], { refresh: true });
  if (q.loading) return <div className="page"><Loading /></div>;
  if (q.error && !b) return <div className="page"><LoadError msg={q.error} retry={q.retry} /></div>;
  if (!b) return <div className="page"><div className="panel"><Empty icon="calendar" text={t('err.notFound')} action={<Link className="btn btn-primary" to="/app/bookings">{t('nav.bookings')}</Link>} /></div></div>;

  const agreed = b.quoted_price_egp + b.extras.filter((x) => x.status === 'approved').reduce((sum, x) => sum + x.price_egp, 0);
  const pending = b.extras.filter((x) => x.status === 'pending');
  const answered = b.extras.filter((x) => x.status !== 'pending');
  const flow: BookingStatus[] = ['requested', 'confirmed', 'arrived', 'in_progress', 'completed'];
  const stepAt = flow.indexOf(b.status);
  const gone = !!slot && check.data === false;
  const contact = b.center && <ContactRow center={b.center} className="btn-line" message={lang === 'ar' ? `بخصوص حجزي ${b.id} على صلّحني` : `About my Sala7ny booking ${b.id}`} />;
  return (
    <>
    <div className="band band-compact">
      <div className="band-in stack" style={{ '--gap': '6px', maxWidth: 860 } as React.CSSProperties}>
        <Link to="/app/bookings" className="back" style={{ color: '#C9C7E8' }}><Icon name="back" size={18} />{t('back')}</Link>
        <div className="spread" style={{ alignItems: 'flex-start' }}>
          <div className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
            <h1>{serviceName(b, lang)}</h1>
            <p className="muted">{centerName(b.center, lang)} — {carLabel(b.car, lang)}</p>
          </div>
          <CustomerStatus b={b} />
        </div>
      </div>
    </div>
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="stack" style={{ '--gap': '18px' } as React.CSSProperties}>
        {/* What happens now, and what the customer must do, always comes first */}
        {pending.length > 0
          ? pending.map((x) => <ExtraCard key={x.id} b={b} x={x} agreed={agreed} busy={busy} decide={(ok) => void run(() => store.decideExtra(x.id, ok))} />)
          : slot ? <NewTimeCard b={b} busy={busy} run={run} check={check} contact={contact} /> : <NowCard b={b} busy={busy} run={run} />}
        <Err msg={error} />

        {stepAt >= 0 && !(b.center && isBlocked(b, b.center)) && (
          <section className="panel panel-pad" aria-label={t('b.timeline')}>
            <div className="progress">
              {flow.map((st, i) => (
                <span key={st} className="seg">
                  <m.i initial={false} animate={{ scaleX: i <= stepAt ? 1 : 0 }} transition={spring}
                    style={i === stepAt && b.status !== 'completed' ? { background: 'var(--orange-hot)' } : b.status === 'completed' ? { background: 'var(--stamp)' } : undefined} />
                </span>
              ))}
            </div>
            <div className="progress-labels">
              {flow.map((st, i) => <span key={st} className={i <= stepAt ? 'on' : ''}>{t(st === b.status ? bookingStatusKey(b) : customerStatusKey(st))}</span>)}
            </div>
          </section>
        )}

        {answered.length > 0 && (
          <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
            <h2>{t('b.answered')}</h2>
            <div className="list">
              {answered.map((x) => (
                <div key={x.id} className="item" style={{ alignItems: 'flex-start' }}>
                  <div className="grow stack" style={{ '--gap': '4px' } as React.CSSProperties}>
                    <p className="extra-text" dir="auto">{x.description}</p>
                    <span className="price">{egp(x.price_egp, lang)}</span>
                  </div>
                  <span className={`small strong extra-answer ${x.status === 'approved' ? 'due-ok' : 'muted'}`}>{x.status === 'approved' ? t('b.extra.approved') : t('b.extra.declined')}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="panel ruled">
          <div className="spread"><span className="muted">{t('b.price')}</span><span className="price">{egp(b.quoted_price_egp, lang)}</span></div>
          {agreed > b.quoted_price_egp && <div className="spread"><span className="muted">{t('b.answered')}</span><span className="price">+ {egp(agreed - b.quoted_price_egp, lang)}</span></div>}
          {b.final_price_egp != null
            ? <div className="spread"><span className="strong">{t('b.final')}</span><span className="price price-big">{egp(b.final_price_egp, lang)}</span></div>
            /* The card above shows the total while it asks about more work */
            : !pending.length && agreed > b.quoted_price_egp && <div className="spread"><span className="strong">{t('b.newTotal')}</span><span className="price price-big">{egp(agreed, lang)}</span></div>}
        </section>

        {!gone && contact}

        {(b.customer_notes || (b.center_note && !noteInCard(b))) && (
          <section className="panel ruled">
            {b.customer_notes && <div><span className="small muted">{t('b.yourNote')}</span><p className="extra-text" dir="auto">{b.customer_notes}</p></div>}
            {b.center_note && !noteInCard(b) && <div><span className="small muted">{t('b.centerNote')}</span><p className="extra-text" dir="auto">{b.center_note}</p></div>}
          </section>
        )}

        <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
          <h2>{t('b.timeline')}</h2>
          <ol className="timeline">
            {b.events.map((e) => {
              // The center's suggestion is stored as "requested" too.
              const suggested = e.status === 'requested' && e.actor === 'center';
              const closed = e.actor === 'admin' && e.note === CENTER_CLOSED, byUs = closed || (e.status === 'rejected' && e.actor === 'admin');
              const note = (byUs && !closed) || (suggested && e.note === 'Center suggested another time') ? null : e.note;
              return <li key={e.id}>
                <span className="strong">{t(byUs ? 'st.unavailable' : suggested ? 'log.suggested' : e.status === 'requested' ? 'book.sent' : customerStatusKey(e.status))}</span>
                <span className="small muted"> — {fmtTime(e.created_at, lang)}</span>
                {note && <p className="small muted" dir="auto">{SYSTEM_NOTES[note] ? t(SYSTEM_NOTES[note]) : note}</p>}
              </li>;
            })}
          </ol>
        </section>
      </div>
    </div>
    </>
  );
}

const noteInCard = (b: BookingFull) => (b.status === 'requested' && !!b.proposed_day) || (b.status === 'rejected' && !closedByUs(b));

type Run = ReturnType<typeof useAction>['run'];

function CancelButton({ b, busy, run, reason }: { b: BookingFull; busy: boolean; run: Run; reason?: string }) {
  const { t, lang } = useI18n();
  if (b.center && cancelError(b, b.center)) return null;
  const blocked = !!b.center && isBlocked(b, b.center), closing = neverMarked(b) && !blocked, action = t(closing ? 'b.close' : 'b.cancel');
  return (
    <ConfirmButton className="btn btn-line btn-block" disabled={busy} label={action} confirmLabel={action} cancelLabel={t('b.keep')}
      question={t(closing ? 'b.close.q' : 'b.cancel.q', { center: centerName(b.center, lang), day: fmtDay(b.day, lang, LONG_DAY), win: t(winKey(b.win)) })}
      detail={t(b.status === 'confirmed' && !closing && !blocked ? 'b.cancel.confirmed' : 'b.cancel.request')}
      onConfirm={() => void run(() => store.cancelBooking(b.id, reason))} />
  );
}

/** "Thursday 24 December, Morning". Shown once on the page, in the card on top. */
function useVisitTime() {
  const { t, lang } = useI18n();
  return (b: BookingFull) => `${fmtDay(b.day, lang, LONG_DAY)}${lang === 'ar' ? '،' : ','} ${t(winKey(b.win))}`;
}
function VisitTime({ b }: { b: BookingFull }) {
  return <p className="now-when"><Icon name="calendar" size={18} />{useVisitTime()(b)}</p>;
}

/** One card for every status: what is happening, then what to press. */
function NowCard({ b, busy, run }: { b: BookingFull; busy: boolean; run: Run }) {
  const { t, lang } = useI18n();
  const arrival = useBookedArrival();
  const visitTime = useVisitTime();
  const center = centerName(b.center, lang);

  if (b.status === 'requested') {
    const mins = minutesLeft(b.expires_at);
    return (
      <section className="panel panel-pad now">
        <h2>{t('b.waiting')}</h2>
        <VisitTime b={b} />
        {mins != null && mins > 0 && <p>{t('b.until', { time: fmtBy(b.expires_at!, lang, t) })}</p>}
        <CancelButton b={b} busy={busy} run={run} />
      </section>
    );
  }
  if (b.center && isBlocked(b, b.center)) {
    return (
      <section className="panel panel-pad now now-act">
        <h2>{t('st.unavailable')}</h2>
        <VisitTime b={b} />
        <p>{t('b.blocked.d')}</p>
        <CancelButton b={b} busy={busy} run={run} />
      </section>
    );
  }
  if (b.status === 'confirmed') {
    const daysTo = daysBetween(today(), b.day);
    const ended = visitEnded(b);
    const ask = !b.customer_confirmed && daysTo <= 1 && !ended;
    return (
      <section className={`panel panel-pad now ${ask ? 'now-act' : ''}`}>
        {ended ? <><VisitTime b={b} /><p>{neverMarked(b) ? t('b.unmarked') : t('b.ended', { day: fmtDay(addDays(b.day, 4), lang, LONG_DAY) })}</p></> : <>
          <h2>{visitTime(b)}</h2>
          {b.center && <p>{arrival(b.win, b.center, b.ends_at)}</p>}
          {b.customer_confirmed && <p className="now-done"><Icon name="check" size={20} />{t('b.confirmed')}</p>}
          {ask && <p className="small">{t('b.reminder', { when: t(daysTo <= 0 ? 'b.today' : 'b.tomorrow') })}</p>}
          {!b.customer_confirmed && <button className="btn btn-primary btn-block" disabled={busy} onClick={() => run(() => store.confirmAttendance(b.id))}>{t('b.confirm')}</button>}
        </>}
        <CancelButton b={b} busy={busy} run={run} />
      </section>
    );
  }
  if (b.status === 'arrived' || b.status === 'in_progress') {
    return <section className="panel panel-pad now"><h2>{t(customerStatusKey(b.status))}</h2><VisitTime b={b} /><p>{t(b.status === 'arrived' ? 'b.arrived.d' : 'b.working.d')}</p></section>;
  }
  if (b.status === 'completed') return <DoneCard b={b} busy={busy} run={run} />;
  const autoClosed = b.status === 'cancelled' && b.events.some((e) => e.status === 'cancelled' && e.actor === 'admin');
  return (
    <section className="panel panel-pad now">
      <h2>{t(bookingStatusKey(b))}</h2>
      <VisitTime b={b} />
      <p>{endedByClosing(b) ? t('b.centerClosed.d') : closedByUs(b) ? t('b.closed.d') : autoClosed ? t('b.autoClosed.d') : b.status === 'rejected' ? t('b.rejected.d', { center }) : b.status === 'expired' ? (b.proposed_day ? t('b.expired.you') : t('b.expired.d', { center })) : t(b.status === 'no_show' ? 'b.missed.d' : 'b.cancelled.d')}</p>
      {b.status === 'rejected' && !closedByUs(b) && b.center_note && <p className="small extra-text" dir="auto">“{b.center_note}”</p>}
      <Link className="btn btn-primary btn-block" to={`/app/centers?car=${b.car_id}`}>{t('nav.centers')}</Link>
    </section>
  );
}

/** When the time is no longer free, contacting the center is the next step, so the buttons for it are in the card. */
function NewTimeCard({ b, busy, run, check, contact }: { b: BookingFull; busy: boolean; run: Run; check: { data?: boolean | null; error: string | null; retry(): void }; contact: ReactNode }) {
  const { t, lang } = useI18n();
  const arrival = useBookedArrival();
  const slot = { day: b.proposed_day!, win: b.proposed_win! };
  return (
    <section className="panel panel-pad now now-act">
      <h2>{t('b.new.title', { center: centerName(b.center, lang) })}</h2>
      <div>
        <p className="strong">{fmtDay(slot.day, lang, LONG_DAY)}{lang === 'ar' ? '،' : ','} {t(winKey(slot.win))}</p>
        {b.center && <p className="small">{arrival(slot.win, b.center, b.proposed_ends_at!)}</p>}
        <p className="small muted">{t('b.instead', { day: fmtDay(b.day, lang, LONG_DAY), win: t(winKey(b.win)) })}</p>
      </div>
      {b.center_note && <p className="small extra-text" dir="auto">“{b.center_note}”</p>}
      {b.expires_at && check.data !== false && <p className="small strong">{t('b.answerBy', { time: fmtBy(b.expires_at, lang, t) })}</p>}
      {check.data === false && <><p className="notice" role="status">{t('b.new.gone')}</p>{contact}</>}
      <Err msg={check.error} />
      {check.error && <button className="btn btn-line btn-block" onClick={check.retry}>{t('retry')}</button>}
      {check.data !== false && <button className="btn btn-primary btn-block" disabled={busy || !check.data} onClick={() => run(() => store.acceptProposal(b.id))}>{t('b.accept')}</button>}
      <CancelButton b={b} busy={busy} run={run} reason="New time did not work" />
    </section>
  );
}

function ExtraCard({ b, x, agreed, busy, decide }: { b: BookingFull; x: ExtraWork; agreed: number; busy: boolean; decide(ok: boolean): void }) {
  const { t, lang } = useI18n();
  const earlier = agreed - b.quoted_price_egp;
  return (
    <section className="panel panel-pad now now-act">
      <h2>{t('b.extra')}</h2>
      <VisitTime b={b} />
      <p className="extra-text" dir="auto">{x.description}</p>
      <dl className="sum">
        <div><dt>{t('b.price')}</dt><dd>{egp(b.quoted_price_egp, lang)}</dd></div>
        {earlier > 0 && <div><dt>{t('b.answered')}</dt><dd>+ {egp(earlier, lang)}</dd></div>}
        <div><dt>{t('b.thisWork')}</dt><dd>+ {egp(x.price_egp, lang)}</dd></div>
        <div className="sum-total"><dt>{t('b.newTotal')}</dt><dd className="price price-big">{egp(agreed + x.price_egp, lang)}</dd></div>
      </dl>
      <button className="btn btn-primary btn-block" disabled={busy} onClick={() => decide(true)}>{t('b.approve', { price: egp(x.price_egp, lang) })}</button>
      <button className="btn btn-line btn-block" disabled={busy} onClick={() => decide(false)}>{t('b.decline')}</button>
      <p className="small muted">{t('b.decline.d')}</p>
    </section>
  );
}

function DoneCard({ b, busy, run }: { b: BookingFull; busy: boolean; run: Run }) {
  const { t, lang } = useI18n();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  return (
    <section className="panel panel-pad now">
      <h2>{t('b.done')}</h2>
      <VisitTime b={b} />
      <p>{t('b.final')}: <span className="price">{egp(b.final_price_egp, lang)}</span></p>
      {b.reviewed ? <p className="okay">{t(b.review_hidden ? 'b.review.hidden' : 'b.review.thanks')}</p> : <>
        <h3>{t('b.review')}</h3>
        <Stars value={rating} onChange={setRating} />
        <textarea className="textarea" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={600} aria-label={t('b.review')} />
        <button className="btn btn-primary btn-block" disabled={busy || !rating} onClick={() => run(() => store.addReview(b.id, rating, comment))}>{t('b.review.send')}</button>
      </>}
      {b.car && <Link className="btn btn-line btn-block" to={`/app/history?car=${b.car_id}`}><Icon name="book" size={18} />{t('garage.history')}</Link>}
    </section>
  );
}

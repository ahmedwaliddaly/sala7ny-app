import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Err, Field, Icon, Modal, Status } from '../../components/ui';
import { m, spring } from '../../components/motion';
import { comma, fmtBy, fmtDay, statusKey, useI18n, winKey } from '../../lib/i18n';
import { WINDOWS, acceptedLate, addDays, bookingCar, bookingCustomer, cleanNumber, egp, isBlocked, isClosed, minutesLeft, neverMarked, num, numberToSave, serviceName, today, tooCloseToEnd, visitEnded, windowStillOpen } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import type { BookingFull, Center, Win } from '../../lib/types';

/** One booking line in the centre views. */
export function BookingLine({ b, showDay, daysInShop = 0 }: { b: BookingFull; showDay?: boolean; daysInShop?: number }) {
  const { t, lang } = useI18n();
  const noShows = b.customer?.no_show_count ?? 0;
  return (
    <Link to={`/center/bookings/${b.id}`} className="item item-link" style={{ alignItems: 'flex-start' }}>
      <span className="grow stack" style={{ '--gap': '2px' } as React.CSSProperties}>
        <span className="strong">{bookingCar(b, lang)}</span>
        <span className="small"><bdi>{bookingCustomer(b, lang)}</bdi></span>
        <span className="small muted">{serviceName(b, lang)}</span>
        {showDay && <span className="small muted">{fmtDay(b.day, lang)}{comma(lang)}{t(winKey(b.win))}</span>}
        <span className="row small" style={{ '--gap': '10px' } as React.CSSProperties}>
          {daysInShop > 0 && <span className="strong due-soon">
            {daysInShop === 1 ? t('c.sinceYesterday') : daysInShop === 2 ? t('c.twoDays')
              : t(daysInShop <= 10 ? 'c.fewDays' : 'c.manyDays', { n: num(daysInShop, lang) })}
          </span>}
          {b.status === 'confirmed' && (b.customer_confirmed
            ? <span className="due-ok strong">{t('c.confirmedByCustomer')}</span>
            : <span className="due-soon">{t('c.notConfirmed')}</span>)}
          {b.extras.some((x) => x.status === 'pending') && <span className="due-soon">{t('c.extra.pending', { price: egp(b.extras.filter((x) => x.status === 'pending').reduce((s, x) => s + x.price_egp, 0), lang) })}</span>}
          {noShows > 0 && <span className="due-overdue">{t('c.noshows', { n: noShows })}</span>}
        </span>
      </span>
      <span className="stack" style={{ '--gap': '6px', alignItems: 'flex-end' } as React.CSSProperties}>
        <Status s={b.status} />
        <span className="small">{egp(b.final_price_egp ?? b.quoted_price_egp, lang)}</span>
      </span>
    </Link>
  );
}

export function VisitActions({ b, center }: { b: BookingFull; center: Center }) {
  const { t, lang } = useI18n();
  const { busy, error, run, setError } = useAction();
  const [confirm, setConfirm] = useState(false);
  const late = neverMarked(b); // now only the customer can close it
  const wait = acceptedLate(b) ? 'c.noshow.tooClose' : !visitEnded(b) ? 'c.noshow.wait' : late ? 'c.noshow.late' : null;
  const close = () => { setConfirm(false); setError(null); };
  if (isBlocked(b, center)) return <p className="small muted">{t('c.visit.blocked')}</p>;
  return (
    <>
      <button className="btn btn-ink" disabled={busy} onClick={() => run(() => store.advanceBooking(b.id, 'arrived'))}>{t('c.arrived')}</button>
      <button className="btn btn-danger" disabled={busy || !!wait} aria-describedby={wait ? `wait-${b.id}` : undefined}
        onClick={() => { setError(null); setConfirm(true); }}>{t('c.noshow')}</button>
      {wait && <span id={`wait-${b.id}`} className="small muted">{t(wait, { time: fmtBy(b.ends_at, lang, t) })}</span>}
      {!confirm && <Err msg={error} />}
      <Modal open={confirm} onClose={close} title={t('c.noShowConfirm')}
        footer={<><button className="btn btn-line" onClick={close}>{t('cancel')}</button>
          <button className="btn btn-danger" disabled={busy || !!wait} onClick={() => run(async () => {
            await store.advanceBooking(b.id, 'no_show');
            close();
          })}>{t('c.noshow')}</button></>}>
        <p>{bookingCustomer(b, lang)} — {bookingCar(b, lang)}</p>
        <Err msg={error} />
      </Modal>
    </>
  );
}

/** A request card with accept / propose / decline. On the booking's own page it is `short`: the details are already there. */
export function RequestItem({ b, short, onPropose }: { b: BookingFull; short?: boolean; onPropose(): void }) {
  const { t, lang } = useI18n();
  const { busy, error, run, setError } = useAction();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const mins = minutesLeft(b.expires_at);

  return (
    <div className="panel request-card">
      {(!short || mins != null) && <div className="spread">
        {mins != null && <span className={`small strong request-time ${mins < 30 ? 'due-overdue' : 'due-soon'}`}>
          <Icon name="clock" size={16} />{t('c.answerBy', { time: fmtBy(b.expires_at!, lang, t) })}
        </span>}
        {!short && <span className="price">{egp(b.quoted_price_egp, lang)}</span>}
      </div>}
      {!short && <div>
        <Link to={`/center/bookings/${b.id}`} className="strong">{bookingCar(b, lang)}</Link>
        <div className="small"><bdi>{bookingCustomer(b, lang)}</bdi></div>
        <div className="small muted">{serviceName(b, lang)}</div>
        <div className="small muted">{fmtDay(b.day, lang)}{comma(lang)}{t(winKey(b.win))}</div>
        {(b.customer?.no_show_count ?? 0) > 0 && <div className="small due-overdue">{t('c.noshows', { n: b.customer!.no_show_count })}</div>}
      </div>}
      {!short && b.customer_notes && <p className="small" dir="auto">“{b.customer_notes}”</p>}
      {tooCloseToEnd(b) && !visitEnded(b) && <p className="small notice">{t('c.accept.tooClose', { time: fmtBy(b.ends_at, lang, t) })}</p>}
      <div className="row request-actions">
        <button className="btn btn-ink btn-sm" disabled={busy} onClick={() => run(() => store.centerRespond(b.id, 'accept'))}><Icon name="check" size={16} />{t('c.accept')}</button>
        <button className="btn btn-line btn-sm" disabled={busy} onClick={() => { setError(null); onPropose(); }}>{t('c.propose')}</button>
        <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => { setError(null); setRejecting(true); }}>{t('c.reject')}</button>
      </div>
      {!rejecting && <Err msg={error} />}
      <Modal open={rejecting} onClose={() => setRejecting(false)} title={t('c.reject')}
        footer={<><button className="btn btn-line" onClick={() => setRejecting(false)}>{t('cancel')}</button>
          <button className="btn btn-danger" disabled={busy} onClick={() => run(async () => { await store.centerRespond(b.id, 'reject', undefined, undefined, note || undefined); setRejecting(false); })}>{t('c.reject')}</button></>}>
        <div className="stack">
          <div>
            <p className="strong">{bookingCar(b, lang)}</p>
            <p className="small"><bdi>{bookingCustomer(b, lang)}</bdi></p>
            <p className="small muted">{fmtDay(b.day, lang)}{comma(lang)}{t(winKey(b.win))}</p>
          </div>
          <p>{t('c.reject.d')}</p>
          <Field label={t('c.reject.reason')}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={lang === 'ar' ? 'مثلًا: القطعة مش متوفرة الأسبوع ده' : 'e.g. part not available this week'} /></Field>
          <Err msg={error} />
        </div>
      </Modal>
    </div>
  );
}

export function PendingProposal({ b, showCar, onPropose }: { b: BookingFull; showCar?: boolean; onPropose(): void }) {
  const { t, lang } = useI18n();
  if (!b.proposed_day || !b.proposed_win) return null;
  return (
    <div className="notice spread">
      <div>
        {showCar && <>
          <Link className="strong" to={`/center/bookings/${b.id}`}>{bookingCar(b, lang)}</Link>
          <p className="small"><bdi>{bookingCustomer(b, lang)}</bdi></p>
        </>}
        <p>{t('c.suggested', { date: fmtDay(b.proposed_day, lang), window: t(winKey(b.proposed_win)) })}</p>
        {b.expires_at && <p className="small">{t('c.customerUntil', { time: fmtBy(b.expires_at, lang, t) })}</p>}
      </div>
      <button className="btn btn-line btn-sm" onClick={onPropose}>{t('c.proposeAgain')}</button>
    </div>
  );
}

/** Keep the dialog outside the request list. A customer reply can remove the row mid-edit. */
export function ProposalDialog({ b, center, onClose }: { b: BookingFull; center: Center; onClose(): void }) {
  const { t, lang } = useI18n();
  const { busy, error, run, setError } = useAction();
  const start = today();
  const days = Array.from({ length: 10 }, (_, i) => addDays(start, i))
    .filter((d) => !isClosed(center, d) && WINDOWS.some((w) => windowStillOpen({ day: d, win: w }, center)));
  const [day, setDay] = useState(days.find((d) => d > (b.proposed_day ?? b.day)) ?? days[0]);
  const [win, setWin] = useState<Win>(b.proposed_win ?? b.win);
  const [note, setNote] = useState(b.center_note ?? '');
  const caps = useQuery(async () => {
    if (b.status !== 'requested') return null;
    return store.freeSpots(center.id, start, addDays(start, 9), b.id);
  }, [start, center.id, b.id, b.status]);

  if (b.status !== 'requested') {
    return (
      <Modal open title={t(statusKey(b.status))} onClose={onClose}
        footer={<button key="dismiss" autoFocus className="btn btn-ink" onClick={onClose}>{t('close')}</button>}>
        <p role="alert">{b.status === 'confirmed'
          ? t('c.acceptedTime', { date: fmtDay(b.day, lang), window: t(winKey(b.win)) })
          : t('err.answeredExpired')}</p>
      </Modal>
    );
  }

  const reason = (w: Win) => {
    if (!day) return t('c.noTimes');
    if (!windowStillOpen({ day, win: w }, center)) return t('book.over');
    if (day === b.proposed_day && w === b.proposed_win) return t('c.sameTime');
    if (caps.error) return caps.error;
    if (caps.loading || !caps.data?.[day]) return t('loading');
    return caps.data[day][w].free > 0 ? null : t('book.full');
  };
  const submit = () => run(async () => {
    await store.centerRespond(b.id, 'propose', day, win, note || undefined);
    onClose();
  });
  return (
    <Modal open onClose={onClose} title={t(b.proposed_day ? 'c.proposeAgain' : 'c.propose')}
      footer={<><button className="btn btn-line" onClick={onClose}>{t('cancel')}</button>
        <button className="btn btn-primary" disabled={busy || !!reason(win)} onClick={submit}>{t('c.propose')}</button></>}>
      <div className="stack">
        <div className="days">{days.map((d) => (
          <button key={d} className="day" aria-label={fmtDay(d, lang)} aria-pressed={day === d} onClick={() => { setDay(d); setError(null); }}>
            {day === d && <m.span layoutId={`pday-${b.id}`} className="day-bg" transition={spring} />}
            <span className="tiny">{fmtDay(d, lang, { weekday: 'short' })}</span><b className="num">{fmtDay(d, 'en', { day: 'numeric' })}</b>
          </button>))}</div>
        {!days.length ? <p className="notice">{t('c.noTimes')}</p> : caps.error ? <Err msg={caps.error} /> : (
          <div className="choices">{WINDOWS.map((w) => {
            const why = reason(w);
            return (
              <button key={w} className="choice" aria-pressed={win === w} disabled={!!why} onClick={() => { setWin(w); setError(null); }}>
                <span className="strong">{t(winKey(w))}</span>
                {why && <span className="choice-meta">{why}</span>}
              </button>
            );
          })}</div>
        )}
        {!!day && !reason(win) && (
          <p className="small strong" role="status">{fmtDay(day, lang, { weekday: 'long', day: 'numeric', month: 'long' })} · {t(winKey(win))}</p>
        )}
        <Field label={t('b.centerNote')}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Err msg={error} />
      </div>
    </Modal>
  );
}

/** Block capacity for phone / walk-in bookings or close a day. */
export function BlockSpot({ centerId, defaultDay }: { centerId: string; defaultDay?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(defaultDay ?? today());
  const [win, setWin] = useState<Win | 'all'>('morning');
  const [slots, setSlots] = useState('1');
  const [reason, setReason] = useState('');
  const { busy, error, run, setError } = useAction();
  return (
    <>
      <button className="btn btn-line btn-sm" onClick={() => setOpen(true)}><Icon name="plus" size={16} />{t('c.walkin')}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('c.walkin')}
        footer={<><button className="btn btn-line" onClick={() => setOpen(false)}>{t('cancel')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => {
            const spots = win === 'all' ? 0 : numberToSave(slots);
            if (win !== 'all' && !spots) throw new Error('Enter how many spots, 1 or more');
            await store.addBlock({ center_id: centerId, day, win: win === 'all' ? null : win, slots: spots ?? 0, reason: reason || null });
            setOpen(false); setReason('');
          })}>{t('save')}</button></>}>
        <div className="stack" onChange={() => setError(null)}>
          <p className="small muted">{t('c.walkin.d')}</p>
          <div className="grid-2">
            <Field label={t('book.day')}><input className="input" type="date" value={day} min={today()} onChange={(e) => setDay(e.target.value)} /></Field>
            <Field label={t('book.window')}>
              <select className="select" value={win} onChange={(e) => setWin(e.target.value as Win | 'all')}>
                {WINDOWS.map((w) => <option key={w} value={w}>{t(winKey(w))}</option>)}
                <option value="all">{t('c.closeDay')}</option>
              </select>
            </Field>
          </div>
          {win !== 'all' && <Field label={t('c.spots')}><input className="input num" inputMode="numeric" value={slots} onChange={(e) => setSlots(cleanNumber(e.target.value))} /></Field>}
          <Field label={t('c.walkin.reason')}><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Err msg={error} />
        </div>
      </Modal>
    </>
  );
}

export function Meter({ used, total, blocked = 0 }: { used: number; total: number; blocked?: number }) {
  const { t } = useI18n();
  const cells = Array.from({ length: Math.max(total, used) }, (_, i) => i < used - blocked ? 'on' : i < used ? 'blk' : '');
  return (
    <span className="meter" role="img" aria-label={t('c.used', { used, total })}>
      {cells.map((c, i) => <m.i key={i} className={c} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 30, delay: 0.1 + i * 0.04 }} />)}
    </span>
  );
}

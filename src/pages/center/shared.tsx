import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Err, Field, Icon, Modal, Status } from '../../components/ui';
import { m, spring } from '../../components/motion';
import { fmtDay, useI18n, winKey } from '../../lib/i18n';
import { WINDOWS, addDays, carLabel, egp, isClosed, minutesLeft, today, windowStillOpen } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import type { BookingFull, Center, Win } from '../../lib/types';

/** One booking line in the centre views. */
export function BookingLine({ b, showDay }: { b: BookingFull; showDay?: boolean }) {
  const { t, lang } = useI18n();
  const noShows = b.customer?.no_show_count ?? 0;
  return (
    <Link to={`/center/bookings/${b.id}`} className="item item-link" style={{ alignItems: 'flex-start' }}>
      <span className="grow stack" style={{ '--gap': '2px' } as React.CSSProperties}>
        <span className="strong">{carLabel(b.car, lang)} <span className="muted" style={{ fontWeight: 400 }}>— {b.customer?.full_name}</span></span>
        <span className="small muted">
          {lang === 'ar' && b.pkg?.name_ar ? b.pkg.name_ar : b.pkg?.name}
          {showDay && ` — ${fmtDay(b.day, lang)}, ${t(winKey(b.win))}`}
        </span>
        <span className="row small" style={{ '--gap': '10px' } as React.CSSProperties}>
          {b.status === 'confirmed' && (b.customer_confirmed
            ? <span className="due-ok strong">{t('c.confirmedByCustomer')}</span>
            : <span className="due-soon">{t('c.notConfirmed')}</span>)}
          {b.extras.some((x) => x.status === 'pending') && <span className="due-soon">{t('c.extra.pending', { price: egp(b.extras.filter((x) => x.status === 'pending').reduce((s, x) => s + x.price_egp, 0), lang) })}</span>}
          {noShows > 0 && <span className="due-overdue">{t('c.noshows', { n: noShows })}</span>}
        </span>
      </span>
      <span className="stack" style={{ '--gap': '6px', alignItems: 'flex-end' } as React.CSSProperties}>
        <Status s={b.status} />
        <span className="small num">{egp(b.final_price_egp ?? b.quoted_price_egp, lang)}</span>
      </span>
    </Link>
  );
}

/** A request card with accept / propose / decline. */
export function RequestItem({ b, center }: { b: BookingFull; center: Center }) {
  const { t, lang } = useI18n();
  const { busy, error, run, setError } = useAction();
  const [proposing, setProposing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const days = Array.from({ length: 10 }, (_, i) => addDays(today(), i)).filter((d) => !isClosed(center, d) && WINDOWS.some((w) => windowStillOpen({ day: d, win: w }, center)));
  const [day, setDay] = useState(days.find((d) => d > b.day) ?? days[0]);
  const [win, setWin] = useState<Win>(b.win);
  const [note, setNote] = useState('');
  const caps = useQuery(async () => (proposing && day
    ? Object.fromEntries(await Promise.all(WINDOWS.map(async (w) => [w, (await store.capacity(center.id, day, w)).free] as const))) : {}) as Partial<Record<Win, number>>, [proposing, day, center.id]);
  const over = (w: Win) => !day || !windowStillOpen({ day, win: w }, center);
  const blocked = (w: Win) => over(w) || !((caps.data?.[w] ?? 0) > 0);
  const mins = minutesLeft(b.expires_at);

  return (
    <div className="panel" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 14, padding: 20, borderInlineStart: '4px solid var(--orange)' }}>
      <div className="spread" style={{ alignItems: 'flex-start' }}>
        <div className="stack" style={{ '--gap': '2px' } as React.CSSProperties}>
          <Link to={`/center/bookings/${b.id}`} className="strong" style={{ fontSize: '1.05rem' }}>{carLabel(b.car, lang)} — {lang === 'ar' && b.pkg?.name_ar ? b.pkg.name_ar : b.pkg?.name}</Link>
          <span className="small muted">{b.customer?.full_name} — {fmtDay(b.day, lang, { weekday: 'long', day: 'numeric', month: 'short' })}, {t(winKey(b.win))}</span>
          {b.customer_notes && <span className="small">“{b.customer_notes}”</span>}
          {(b.customer?.no_show_count ?? 0) > 0 && <span className="small due-overdue">{t('c.noshows', { n: b.customer!.no_show_count })}</span>}
        </div>
        <div className="stack" style={{ '--gap': '4px', alignItems: 'flex-end' } as React.CSSProperties}>
          <span className="price">{egp(b.quoted_price_egp, lang)}</span>
          {mins != null && <span className={`tiny strong ${mins < 30 ? 'due-overdue' : 'due-soon'}`}><Icon name="clock" size={14} style={{ display: 'inline', verticalAlign: '-2px' }} /> {t('c.respondIn', { m: Math.max(mins, 0) })}</span>}
        </div>
      </div>
      <div className="row">
        <button className="btn btn-ink btn-sm" disabled={busy} onClick={() => run(() => store.centerRespond(b.id, 'accept'))}><Icon name="check" size={16} />{t('c.accept')}</button>
        <button className="btn btn-line btn-sm" disabled={busy} onClick={() => { setError(null); setProposing(true); }}>{t('c.propose')}</button>
        <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => { setError(null); setRejecting(true); }}>{t('c.reject')}</button>
      </div>
      {!proposing && !rejecting && <Err msg={error} />}

      <Modal open={proposing} onClose={() => setProposing(false)} title={t('c.propose')}
        footer={<><button className="btn btn-line" onClick={() => setProposing(false)}>{t('cancel')}</button>
          <button className="btn btn-primary" disabled={busy || blocked(win)} onClick={() => run(async () => { await store.centerRespond(b.id, 'propose', day, win, note || undefined); setProposing(false); })}>{t('c.propose')}</button></>}>
        <div className="stack">
          <div className="days">{days.map((d) => (
            <button key={d} className="day" aria-pressed={day === d} onClick={() => setDay(d)}>
              {day === d && <m.span layoutId={`pday-${b.id}`} className="day-bg" transition={spring} />}
              <span className="tiny">{fmtDay(d, lang, { weekday: 'short' })}</span><b className="num">{fmtDay(d, 'en', { day: 'numeric' })}</b>
            </button>))}</div>
          <div className="choices">{WINDOWS.map((w) => (
            <button key={w} className="choice" aria-pressed={win === w} disabled={blocked(w)} onClick={() => setWin(w)}><span className="strong">{t(winKey(w))}</span>
              {!caps.loading && blocked(w) && <span className="choice-meta">{t(over(w) ? 'book.over' : 'book.full')}</span>}</button>))}</div>
          <Field label={t('b.centerNote')}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <Err msg={error} />
        </div>
      </Modal>
      <Modal open={rejecting} onClose={() => setRejecting(false)} title={t('c.reject')}
        footer={<><button className="btn btn-line" onClick={() => setRejecting(false)}>{t('cancel')}</button>
          <button className="btn btn-danger" disabled={busy} onClick={() => run(async () => { await store.centerRespond(b.id, 'reject', undefined, undefined, note || undefined); setRejecting(false); })}>{t('c.reject')}</button></>}>
        <div className="stack">
          <Field label={t('b.centerNote')}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={lang === 'ar' ? 'مثلًا: القطعة مش متوفرة الأسبوع ده' : 'e.g. part not available this week'} /></Field>
          <Err msg={error} />
        </div>
      </Modal>
    </div>
  );
}

/** Block capacity for phone / walk-in bookings or close a day. */
export function BlockSpot({ centerId, defaultDay }: { centerId: string; defaultDay?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(defaultDay ?? today());
  const [win, setWin] = useState<Win | 'all'>('morning');
  const [slots, setSlots] = useState(1);
  const [reason, setReason] = useState('');
  const { busy, error, run } = useAction();
  return (
    <>
      <button className="btn btn-line btn-sm" onClick={() => setOpen(true)}><Icon name="plus" size={16} />{t('c.walkin')}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('c.walkin')}
        footer={<><button className="btn btn-line" onClick={() => setOpen(false)}>{t('cancel')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => {
            await store.addBlock({ center_id: centerId, day, win: win === 'all' ? null : win, slots: win === 'all' ? 0 : slots, reason: reason || null });
            setOpen(false); setReason('');
          })}>{t('save')}</button></>}>
        <div className="stack">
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
          {win !== 'all' && <Field label="Spots"><input className="input num" type="number" min={1} max={10} value={slots} onChange={(e) => setSlots(Math.max(1, Number(e.target.value)))} /></Field>}
          <Field label={t('c.walkin.reason')}><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Err msg={error} />
        </div>
      </Modal>
    </>
  );
}

export function Meter({ used, total, blocked = 0 }: { used: number; total: number; blocked?: number }) {
  const cells = Array.from({ length: Math.max(total, used) }, (_, i) => i < used - blocked ? 'on' : i < used ? 'blk' : '');
  return (
    <span className="meter" aria-label={`${used} of ${total}`}>
      {cells.map((c, i) => <m.i key={i} className={c} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 30, delay: 0.1 + i * 0.04 }} />)}
    </span>
  );
}

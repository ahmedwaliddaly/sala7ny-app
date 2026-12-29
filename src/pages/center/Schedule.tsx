import { useState } from 'react';
import { Err, Icon, LoadError, Loading, Modal } from '../../components/ui';
import { comma, fmtDay, useI18n, winKey } from '../../lib/i18n';
import { WINDOWS, addDays, isClosed, today } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import { addNew } from '../../lib/store/refresh';
import type { CapacityBlock } from '../../lib/types';
import { useCenter } from './CenterLayout';
import { BlockSpot, BookingLine, Meter } from './shared';

function ReopenDay({ ids, date }: { ids: string[]; date: string }) {
  const { t } = useI18n();
  const { busy, error, run } = useAction();
  return (
    <div className="row">
      <span className="muted">{t('book.closed')}</span>
      <button className="btn btn-line btn-sm" disabled={busy} aria-label={`${t('c.reopen')} ${date}`}
        onClick={() => run(async () => {
          for (const id of ids) await store.removeBlock(id);
        })}>{t('c.reopen')}</button>
      <Err msg={error} />
    </div>
  );
}

/** A blocked spot. Opening it asks first: a wrong tap would let the app book a spot that is taken. */
function BlockedSpot({ b, when }: { b: CapacityBlock; when: string }) {
  const { t } = useI18n();
  const { busy, error, run, setError } = useAction();
  const [asking, setAsking] = useState(false);
  const n = { n: b.slots };
  const label = b.reason ? `${b.reason} (${b.slots})` : t('c.blocked', n);
  const close = () => { setAsking(false); setError(null); };
  return (
    <div className="item small">
      <span className="grow muted" dir="auto">{label}</span>
      <button className="btn btn-quiet btn-sm" aria-label={`${t('c.openSpot', n)} ${when}`} onClick={() => setAsking(true)}>{t('c.openSpot', n)}</button>
      <Modal open={asking} onClose={close} title={t('c.openSpot.q', n)}
        footer={<><button className="btn btn-line" onClick={close}>{t('cancel')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => { await store.removeBlock(b.id); close(); })}>{t('c.openSpot', n)}</button></>}>
        <div className="stack">
          <p>{t('c.openSpot.d', n)}</p>
          <div className="small muted"><p>{when}</p><p dir="auto">{label}</p></div>
          <Err msg={error} />
        </div>
      </Modal>
    </div>
  );
}

export default function Schedule() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const T = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(T, i));
  const [picked, setPicked] = useState(T);
  const selected = days.includes(picked) ? picked : T;
  const dateLabel = (d: string) => fmtDay(d, lang, { weekday: 'long', day: 'numeric', month: 'short' });
  const data = useQuery(async () => {
    const [bookings, blocks, caps] = await Promise.all([store.centerBookings(c.id, T, addDays(T, 6)), store.listBlocks(c.id, T, addDays(T, 6)), store.freeSpots(c.id, T, addDays(T, 6))]);
    return { bookings, blocks, caps };
  }, [c.id, T], { refresh: true, whileBusy: (old, next) => ({ ...old, bookings: addNew(old.bookings, next.bookings) }) });

  if (!data.data) return <div className="page">{data.error ? <LoadError msg={data.error} retry={data.retry} /> : <Loading />}</div>;
  const { bookings, blocks, caps } = data.data;

  return (
    <div className="page stack schedule">
      <div className="spread"><h1>{t('c.schedule.title')}</h1><BlockSpot key={selected} centerId={c.id} defaultDay={selected} /></div>
      <p className="muted">{t('c.week')}</p>
      <div role="group" aria-label={t('c.week')} className="day-picker">
        {days.map((d) => (
          <button key={d} aria-label={dateLabel(d)} aria-pressed={selected === d} onClick={() => setPicked(d)}>
            <span>{fmtDay(d, lang, { weekday: 'short' })}</span>
            <strong>{fmtDay(d, lang, { day: 'numeric' })}</strong>
          </button>
        ))}
      </div>
      <Err msg={data.error} />
      {days.map((d) => {
        const date = dateLabel(d);
        const closures = blocks.filter((b) => b.day === d && b.win === null);
        const weeklyClosure = isClosed(c, d);
        const dayBookings = bookings.filter((b) => b.day === d && !['cancelled', 'rejected', 'expired'].includes(b.status));
        return (
          <section key={d} className="stack schedule-day" data-selected={d === selected}>
            <div className="section-head">
              <h2>{date}</h2>
              {weeklyClosure ? <span className="muted">{t('book.closed')}</span>
                : closures.length > 0 && <ReopenDay ids={closures.map((b) => b.id)} date={date} />}
            </div>
            {!weeklyClosure && !closures.length && (
              <div className="grid-3">
                {WINDOWS.map((w) => {
                  const k = caps[d][w];
                  const wb = dayBookings.filter((b) => b.win === w);
                  const blk = blocks.filter((b) => b.day === d && b.win === w);
                  const title = <>
                    <span className="strong">{t(winKey(w))}</span>
                    <span className="row small muted">
                      <Meter used={k.used} total={k.total} blocked={blk.reduce((s, b) => s + b.slots, 0)} />
                      <span dir="ltr">{k.used}/{k.total}</span>
                    </span>
                  </>;
                  if (!wb.length && !blk.length) return (
                    <details key={w} className="panel empty-window">
                      <summary className="window-title">{title}<Icon name="chev" size={16} /></summary>
                      <p className="small muted">{t('c.emptyWindow')}</p>
                    </details>
                  );
                  return (
                    <div key={w} className="panel">
                      <div className="window-title">{title}</div>
                      <div className="list">
                        {wb.map((b) => <BookingLine key={b.id} b={b} />)}
                        {blk.map((b) => <BlockedSpot key={b.id} b={b} when={`${date}${comma(lang)}${t(winKey(w))}`} />)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

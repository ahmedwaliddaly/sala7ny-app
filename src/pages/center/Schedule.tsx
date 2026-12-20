import { Loading } from '../../components/ui';
import { fmtDay, useI18n, winKey } from '../../lib/i18n';
import { WINDOWS, addDays, isClosed, today } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import { useCenter } from './CenterLayout';
import { BlockSpot, BookingLine, Meter } from './shared';

export default function Schedule() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const T = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(T, i));
  const { run } = useAction();
  const data = useQuery(async () => {
    const [bookings, blocks] = await Promise.all([store.centerBookings(c.id, T, addDays(T, 6)), store.listBlocks(c.id, T, addDays(T, 6))]);
    const caps: Record<string, { used: number; total: number }> = {};
    await Promise.all(days.flatMap((d) => WINDOWS.map(async (w) => { caps[`${d}|${w}`] = await store.capacity(c.id, d, w); })));
    return { bookings, blocks, caps };
  }, [c.id]);

  if (data.loading || !data.data) return <div className="page"><Loading /></div>;
  const { bookings, blocks, caps } = data.data;

  return (
    <div className="page stack" style={{ '--gap': '24px' } as React.CSSProperties}>
      <div className="spread"><h1>{t('c.schedule.title')}</h1><BlockSpot centerId={c.id} /></div>
      <p className="muted">{t('c.week')}</p>
      {days.map((d) => {
        const closed = isClosed(c, d) || blocks.some((b) => b.day === d && b.win === null);
        const dayBookings = bookings.filter((b) => b.day === d && !['cancelled', 'rejected', 'expired'].includes(b.status));
        return (
          <section key={d} className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
            <div className="section-head" style={{ marginBottom: 0, borderTop: '2px solid var(--ink)', paddingTop: 10 }}>
              <h2 style={{ fontSize: '1.1rem' }}>{fmtDay(d, lang, { weekday: 'long', day: 'numeric', month: 'short' })}</h2>
              {closed && <span className="muted">{t('book.closed')}</span>}
            </div>
            {!closed && (
              <div className="grid-3">
                {WINDOWS.map((w) => {
                  const k = caps[`${d}|${w}`];
                  const wb = dayBookings.filter((b) => b.win === w);
                  const blk = blocks.filter((b) => b.day === d && b.win === w);
                  return (
                    <div key={w} className="panel" style={{ display: 'flex', flexDirection: 'column' }}>
                      <div className="spread" style={{ padding: '12px 14px', borderBottom: '1px solid var(--line)' }}>
                        <span className="strong">{t(winKey(w))}</span>
                        <span className="row small muted" style={{ '--gap': '8px' } as React.CSSProperties}><Meter used={k.used} total={k.total} blocked={blk.reduce((s, b) => s + b.slots, 0)} />{k.used}/{k.total}</span>
                      </div>
                      <div className="list" style={{ border: 0, borderRadius: 0 }}>
                        {wb.map((b) => <BookingLine key={b.id} b={b} />)}
                        {blk.map((b) => (
                          <div key={b.id} className="item small">
                            <span className="grow muted">{b.reason ?? t('c.walkin')} ({b.slots})</span>
                            <button className="btn btn-quiet btn-sm" onClick={() => run(() => store.removeBlock(b.id))}>{t('delete')}</button>
                          </div>
                        ))}
                        {wb.length === 0 && blk.length === 0 && <div className="item small muted">—</div>}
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

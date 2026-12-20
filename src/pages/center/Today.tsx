import { fmtDay, useI18n, winKey } from '../../lib/i18n';
import { WINDOWS, addDays, needsCenterReply, today } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import { AnimatePresence } from 'motion/react';
import { Empty, Icon, Loading } from '../../components/ui';
import { CountUp, Rise, Stagger, m } from '../../components/motion';
import { useCenter } from './CenterLayout';
import { BlockSpot, BookingLine, Meter, RequestItem } from './shared';

export default function Today() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const T = today();
  const all = useQuery(() => store.centerBookings(c.id, T, addDays(T, 30)), [c.id]);
  const caps = useQuery(async () => {
    const r = await Promise.all(WINDOWS.map(async (w) => [w, await store.capacity(c.id, T, w)] as const));
    const blocks = await store.listBlocks(c.id, T, T);
    return { caps: Object.fromEntries(r), blocks };
  }, [c.id]);

  if (all.loading) return <div className="page"><Loading /></div>;
  const bs = all.data ?? [];
  const requests = bs.filter(needsCenterReply).sort((a, b) => (a.expires_at ?? '').localeCompare(b.expires_at ?? ''));
  const waitingCustomer = bs.filter((b) => b.status === 'requested' && b.proposed_day);
  const inShop = bs.filter((b) => b.status === 'arrived' || b.status === 'in_progress');
  const todays = bs.filter((b) => b.day === T && b.status === 'confirmed');
  const tomorrow = bs.filter((b) => b.day === addDays(T, 1) && b.status === 'confirmed');
  const freeToday = WINDOWS.reduce((n, w) => n + Math.max(0, (caps.data?.caps[w]?.total ?? 0) - (caps.data?.caps[w]?.used ?? 0)), 0);

  return (
    <div className="page stack" style={{ '--gap': '32px' } as React.CSSProperties}>
      <div className="spread">
        <div className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
          <span className="muted">{lang === 'ar' ? 'لوحة المركز' : 'Center dashboard'}</span>
          <h1>{t('c.today', { date: fmtDay(T, lang, { weekday: 'long', day: 'numeric', month: 'long' }) })}</h1>
        </div>
        <BlockSpot centerId={c.id} />
      </div>

      <Stagger className="figures">
        {[
          { n: requests.length, l: t('c.requests'), icon: 'bell' as const, hot: requests.length > 0 },
          { n: todays.length, l: lang === 'ar' ? 'حجوزات النهارده' : 'Booked today', icon: 'calendar' as const },
          { n: inShop.length, l: t('c.inService'), icon: 'wrench' as const },
          { n: freeToday, l: lang === 'ar' ? 'أماكن فاضية النهارده' : 'Free spots today', icon: 'gauge' as const },
        ].map((k) => (
          <Rise key={k.l} style={k.hot ? { background: 'var(--night)', color: '#fff' } : undefined}>
            <div className="spread" style={{ alignItems: 'flex-start' }}>
              <b style={k.hot ? { color: 'var(--orange-hot)' } : undefined}><CountUp value={k.n} /></b>
              <span style={{ width: 38, height: 38, borderRadius: 12, display: 'grid', placeItems: 'center', background: k.hot ? 'rgba(255,255,255,.1)' : 'var(--ink-soft)', color: k.hot ? 'var(--orange-hot)' : 'var(--night-3)' }}><Icon name={k.icon} size={19} /></span>
            </div>
            <span className="small" style={{ color: k.hot ? '#C9C7E8' : 'var(--muted)' }}>{k.l}</span>
          </Rise>
        ))}
      </Stagger>

      <section aria-labelledby="req-h" className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
        <h2 id="req-h">{t('c.requests')}</h2>
        {requests.length === 0 ? <div className="panel"><Empty icon="check" text={t('c.requests.none')} /></div> : (
          <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
            <AnimatePresence initial={false}>
              {requests.map((b) => (
                <m.div key={b.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40, transition: { duration: 0.2 } }}>
                  <RequestItem b={b} center={c} />
                </m.div>
              ))}
            </AnimatePresence>
          </div>
        )}
        {waitingCustomer.length > 0 && (
          <p className="small muted">{lang === 'ar' ? `${waitingCustomer.length} مستنيين رد العميل على ميعاد اقترحته` : `${waitingCustomer.length} waiting for the customer to accept a time you suggested`}</p>
        )}
      </section>

      <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
        <h2>{t('c.capacityToday')}</h2>
        <div className="figures">
          {WINDOWS.map((w) => {
            const k = caps.data?.caps[w];
            const blocked = (caps.data?.blocks ?? []).filter((b) => b.win === w).reduce((s, b) => s + b.slots, 0);
            return (
              <div key={w} className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
                <span className="strong">{t(winKey(w))}</span>
                {k ? <><Meter used={k.used} total={k.total} blocked={blocked} /><span className="small muted">{t('c.used', { used: k.used, total: k.total })}</span></> : <span className="muted">…</span>}
              </div>
            );
          })}
        </div>
      </section>

      {inShop.length > 0 && (
        <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
          <h2>{t('c.inService')}</h2>
          <div className="list">{inShop.map((b) => <BookingLine key={b.id} b={b} />)}</div>
        </section>
      )}

      <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
        <h2>{t('c.upcoming')}</h2>
        {todays.length + tomorrow.length === 0 && <p className="muted">—</p>}
        {todays.length > 0 && <div className="list">{todays.map((b) => <BookingLine key={b.id} b={b} showDay />)}</div>}
        {tomorrow.length > 0 && <div className="list">{tomorrow.map((b) => <BookingLine key={b.id} b={b} showDay />)}</div>}
      </section>
    </div>
  );
}

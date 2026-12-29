import { useState } from 'react';
import { fmtDay, useI18n, winKey } from '../../lib/i18n';
import { WINDOWS, addDays, daysBetween, needsCenterReply, num, today } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import { AnimatePresence } from 'motion/react';
import { Err, Icon, LoadError, Loading } from '../../components/ui';
import { Figure, Rise, Stagger, m } from '../../components/motion';
import { useCenter, useCenterBookings } from './CenterLayout';
import { BlockSpot, BookingLine, Meter, PendingProposal, ProposalDialog, RequestItem, VisitActions } from './shared';

export default function Today() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const T = today();
  const all = useCenterBookings();
  const [proposalId, setProposalId] = useState<string | null>(null);
  const caps = useQuery(async () => {
    const [spots, blocks] = await Promise.all([store.freeSpots(c.id, T, T), store.listBlocks(c.id, T, T)]);
    return { caps: spots[T], blocks };
  }, [c.id, T], { refresh: true });

  if (all.loading) return <div className="page"><Loading /></div>;
  if (all.error && !all.data) return <div className="page"><LoadError msg={all.error} retry={all.retry} /></div>;
  const bs = all.data ?? [];
  const proposal = bs.find((b) => b.id === proposalId);
  const requests = bs.filter(needsCenterReply).sort((a, b) => (a.expires_at ?? 'z').localeCompare(b.expires_at ?? 'z'));
  const pastVisits = bs.filter((b) => b.status === 'confirmed' && b.day < T).sort((a, b) => a.day.localeCompare(b.day));
  const waitingCustomer = bs.filter((b) => b.status === 'requested' && b.proposed_day);
  const inShop = bs.filter((b) => b.status === 'arrived' || b.status === 'in_progress').map((b) => {
    const arrival = b.events.find((e) => e.status === 'arrived');
    const since = arrival ? today(new Date(arrival.created_at)) : b.day;
    return { b, days: daysBetween(since, T) };
  }).sort((a, b) => b.days - a.days);
  const todays = bs.filter((b) => b.day === T && b.status === 'confirmed');
  const tomorrow = bs.filter((b) => b.day === addDays(T, 1) && b.status === 'confirmed');
  const free = caps.data?.caps;
  const freeToday = free && WINDOWS.reduce((n, w) => n + free[w].free, 0); // unknown until it loads, never 0

  return (
    <div className="page stack today">
      <header className="spread">
        <div>
          <h1>{t('nav.today')}</h1>
          <p className="muted small">{fmtDay(T, lang, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <BlockSpot centerId={c.id} />
      </header>
      <Err msg={all.error} />

      <div className={`today-work ${!requests.length && !pastVisits.length ? 'caught-up' : ''}`}>
        <div className="today-column">
          <section aria-labelledby="req-h" className="stack">
            <h2 id="req-h">{t('c.requests')} <span className="small muted">({num(requests.length, lang)})</span></h2>
            {!requests.length && <p className="small due-ok request-time"><Icon name="check" size={17} />{t('c.requests.none')}</p>}
            <AnimatePresence initial={false}>
              {requests.map((b) => (
                <m.div key={b.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <RequestItem b={b} onPropose={() => setProposalId(b.id)} />
                </m.div>
              ))}
            </AnimatePresence>
          </section>

          {pastVisits.length > 0 && (
            <section className="stack past-visits">
              <h2>{t('c.toClose')} <span className="small muted">({num(pastVisits.length, lang)})</span></h2>
              <div className="list ruled">
                {pastVisits.map((b) => (
                  <div key={b.id}>
                    <BookingLine b={b} showDay />
                    <div className="row"><VisitActions b={b} center={c} /></div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {waitingCustomer.length > 0 && (
            <section className="stack waiting-requests">
              <h2>{t('c.waiting')}</h2>
              {waitingCustomer.map((b) => <PendingProposal key={b.id} b={b} showCar onPropose={() => setProposalId(b.id)} />)}
            </section>
          )}
        </div>
        <div className="today-column">
          {inShop.length > 0 && (
            <section className="stack">
              <h2>{t('c.inService')}</h2>
              <div className="list">{inShop.map(({ b, days }) => <BookingLine key={b.id} b={b} daysInShop={days} />)}</div>
            </section>
          )}
          <section className="stack">
            <h2>{t('c.todayConfirmed')}</h2>
            {todays.length > 0
              ? <div className="list">{todays.map((b) => <BookingLine key={b.id} b={b} showDay />)}</div>
              : <p className="muted">{t('c.noToday')}</p>}
          </section>
        </div>
      </div>
      {proposal && <ProposalDialog b={proposal} center={c} onClose={() => setProposalId(null)} />}
      {tomorrow.length > 0 && (
        <section className="stack">
          <h2>{t('c.tomorrow')}</h2>
          <div className="list">{tomorrow.map((b) => <BookingLine key={b.id} b={b} showDay />)}</div>
        </section>
      )}

      <Stagger className="figures today-stats">
        {[
          { n: requests.length, l: t('c.requests'), icon: 'bell' as const },
          { n: todays.length, l: t('c.todayConfirmed'), icon: 'calendar' as const },
          { n: inShop.length, l: t('c.inService'), icon: 'wrench' as const },
          { n: freeToday, l: t('c.freeToday'), icon: 'gauge' as const },
        ].map((k) => (
          <Rise key={k.icon}>
            <div className="spread"><b>{k.n === undefined ? '—' : <Figure value={k.n} />}</b><Icon name={k.icon} size={19} /></div>
            <span className="small muted">{k.l}</span>
          </Rise>
        ))}
      </Stagger>
      <section className="stack">
        <h2>{t('c.capacityToday')}</h2>
        {caps.error && (caps.data ? <Err msg={caps.error} /> : <LoadError msg={caps.error} retry={caps.retry} />)}
        {(caps.data || !caps.error) && <div className="figures">
          {WINDOWS.map((w) => {
            const k = caps.data?.caps[w];
            const blocked = (caps.data?.blocks ?? []).filter((b) => b.win === w).reduce((s, b) => s + b.slots, 0);
            return (
              <div key={w} className="stack">
                <span className="strong">{t(winKey(w))}</span>
                {k ? <><Meter used={k.used} total={k.total} blocked={blocked} /><span className="small muted">{t('c.used', { used: k.used, total: k.total })}</span></> : <span className="muted">…</span>}
              </div>
            );
          })}
        </div>}
      </section>
    </div>
  );
}

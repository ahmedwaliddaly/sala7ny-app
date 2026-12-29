import { useRef, useState, type ReactNode } from 'react';
import { Figure, Rise, Stagger } from '../../components/motion';
import { Security } from '../../components/Password';
import { DemoBar, useAuth } from '../../components/shell';
import { Empty, Err, Icon, LoadError, Loading, Stars } from '../../components/ui';
import { areaName, comma, fmtDay, fmtTime, useI18n, winKey } from '../../lib/i18n';
import { MODELS, brandById, centerName, egp, num, pkgName, placeLine, personName, daysBetween, telLink, today } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import type { AdminReview, Center, CenterStatus, FoundCustomer } from '../../lib/types';
import { BillingState } from '../center/PaymentList';
import { AdminBar } from './AdminBar';
import { Billing, SupportNumbers } from './Billing';
import { CloseCenter } from './CloseCenter';
import { ReasonModal } from './ReasonModal';

type State = CenterStatus | 'closed';
const STATUSES: State[] = ['pending', 'approved', 'suspended', 'rejected', 'closed'];

/** Searches both languages, whichever one the page is in. Spaces in phone numbers don't matter. */
function matches(c: Center, query: string, areaText: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const brands = c.brand_ids.map(brandById).flatMap((b) => [b?.name, b?.name_ar]);
  const text = [c.name, c.name_ar, c.area, areaText, c.address, c.address_ar, ...brands].filter(Boolean).join(' ').toLowerCase();
  const phones = [c.phone, c.whatsapp].map((p) => (p ?? '').replace(/\s/g, ''));
  return text.includes(q) || (/\d/.test(q) && phones.some((p) => p.includes(q.replace(/\s/g, ''))));
}

function useBrands(c: Center) {
  const { lang } = useI18n();
  return c.brand_ids.map(brandById).map((b) => (lang === 'ar' ? b?.name_ar : b?.name)).filter(Boolean).join(comma(lang));
}

/** A number that nobody can call is only text. */
const Phone = ({ value }: { value: string }) => { const call = telLink(value); return call ? <a href={call} dir="ltr">{value}</a> : <bdi>{value || '—'}</bdi>; };

/** Closed is not a status in the database, so no center can come back from it. */
const stateOf = (c: Center) => (c.closed_at ? 'closed' as const : c.status);

/** Approve happens at once. Reject and suspend ask first, and a failure stays in the question. */
function CenterActions({ c }: { c: Center }) {
  const { t, lang } = useI18n();
  const { busy, error, run } = useAction();
  const [asking, setAsking] = useState(false);
  const pending = c.status === 'pending';
  const kind = pending ? 'reject' : 'suspend';
  if (c.closed_at) return null;
  return (
    <>
      <div className="admin-actions">
        {c.status !== 'approved' && <button className="btn btn-ink btn-sm" disabled={busy} onClick={() => run(() => store.setCenterStatus(c.id, 'approved'))}>{t('a.approve')}</button>}
        {(pending || c.status === 'approved') && <button className="btn btn-line btn-sm" disabled={busy} onClick={() => setAsking(true)}>{t(`a.${kind}`)}</button>}
      </div>
      {!asking && <Err msg={error} />}
      {asking && <ReasonModal title={t(`a.${kind}.q`, { center: centerName(c, lang) })} text={t(`a.${kind}.d`)} hint={t('a.reason.owner')} action={t(`a.${kind}`)}
        onClose={() => setAsking(false)} onSave={(reason) => store.setCenterStatus(c.id, pending ? 'rejected' : 'suspended', reason)} />}
    </>
  );
}

/** What the center offers and charges. Loads only when shown. */
function CenterOffer({ c }: { c: Center }) {
  const { t, lang } = useI18n();
  const q = useQuery(() => store.listPackages(c.id), [c.id]);
  if (!q.data) return q.error ? <LoadError msg={q.error} retry={q.retry} /> : <Loading rows={1} />;
  const models = MODELS.filter((m) => c.brand_ids.includes(m.brand));
  const services = q.data.map((p) => ({
    p, rows: models.flatMap((m) => { const price = p.prices.find((x) => x.car_model_id === m.id); return price ? [{ m, price: price.price_egp }] : []; }),
  }));
  const prices = services.flatMap((s) => s.rows.map((r) => r.price));
  const priced = new Set(services.flatMap((s) => s.rows.map((r) => r.m.id))).size;
  const low = Math.min(...prices), high = Math.max(...prices);
  return (
    <div>
      <dl className="facts">
        <div className="facts-wide"><dt>{t('a.services')}</dt><dd>{services.length ? services.map((s) => pkgName(s.p, lang)).join(comma(lang)) : t('a.noServices')}</dd></div>
        <div><dt>{t('a.models')}</dt><dd>{t('a.modelsOf', { n: num(priced, lang), total: num(models.length, lang) })}</dd></div>
        <div><dt>{t('a.range')}</dt><dd>{!prices.length ? t('a.noPrices') : low === high ? egp(low, lang) : `${egp(low, lang)} – ${egp(high, lang)}`}</dd></div>
      </dl>
      {prices.length > 0 && (
        <details className="model-prices">
          <summary>{t('a.seePrices')}<Icon name="chev" size={16} /></summary>
          {services.filter((s) => s.rows.length > 0).map(({ p, rows }) => (
            <section key={p.id}>
              <h4>{pkgName(p, lang)}</h4>
              <ul>{rows.map(({ m, price }) => {
                const brand = brandById(m.brand);
                return <li key={m.id}><span>{lang === 'ar' ? brand?.name_ar : brand?.name} <bdi>{m.name} {m.engine}</bdi></span><span>{egp(price, lang)}</span></li>;
              })}</ul>
            </section>
          ))}
        </details>
      )}
    </div>
  );
}

/** The customers to call when a center is suspended or closed. */
function BlockedVisits({ c }: { c: Center }) {
  const { t, lang } = useI18n();
  const q = useQuery(() => store.blockedVisits(c.id), [c.id]);
  const [title, text, none] = c.closed_at ? ['a.closed.calls', 'a.closed.calls.d', 'a.closed.calls.none'] as const : ['a.blocked', 'a.blocked.d', 'a.blocked.none'] as const;
  return (
    <section className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
      <h4>{t(title)}</h4>
      {!q.data ? (q.error ? <LoadError msg={q.error} retry={q.retry} /> : <Loading rows={1} />) : !q.data.length ? <p className="small muted">{t(none)}</p> : <>
        <p className="small">{t(text)}</p>
        <dl className="facts">{q.data.map((b) => (
          <div key={b.id}>
            <dt>{fmtDay(b.day, lang)}{comma(lang)}{t(winKey(b.win))}</dt>
            <dd><bdi>{personName(b.customer?.full_name, lang)}</bdi>{b.customer?.phone && <div><Phone value={b.customer.phone} /></div>}</dd>
          </div>
        ))}</dl>
      </>}
    </section>
  );
}

function ReviewLine({ r }: { r: AdminReview }) {
  const { t, lang } = useI18n();
  const { busy, error, run } = useAction();
  const [asking, setAsking] = useState(false);
  return (
    <li className="item" style={{ alignItems: 'flex-start' }}>
      <div className="grow">
        <div className="row small" style={{ '--gap': '8px' } as React.CSSProperties}><Stars value={r.rating} size={15} /><bdi>{r.reviewer_name}</bdi><span className="muted">{fmtDay(r.created_at.slice(0, 10), lang, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
          {r.hidden_at && <span className="strong due-overdue">{t('a.hidden')}</span>}</div>
        {r.comment && <p className="small" dir="auto">{r.comment}</p>}
        <Err msg={error} />
      </div>
      <button className="btn btn-line btn-sm" disabled={busy} onClick={() => (r.hidden_at ? run(() => store.hideReview(r.id, false)) : setAsking(true))}>{t(r.hidden_at ? 'a.show' : 'a.hide')}</button>
      {asking && <ReasonModal title={t('a.hide.q')} text={t('a.hide.d')} hint={t('a.reason.team')} action={t('a.hide')} onClose={() => setAsking(false)} onSave={(reason) => store.hideReview(r.id, true, reason)} />}
    </li>
  );
}
function CenterReviews({ c }: { c: Center }) {
  const { t } = useI18n();
  const q = useQuery(() => store.allReviews(c.id), [c.id]);
  return (
    <section className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
      <h4>{t('a.reviews')}</h4>
      {!q.data ? (q.error ? <LoadError msg={q.error} retry={q.retry} /> : <Loading rows={1} />)
        : q.data.length ? <ul className="list" style={{ margin: 0, padding: 0, listStyle: 'none' }}>{q.data.map((r) => <ReviewLine key={r.id} r={r} />)}</ul> : <p className="small muted">{t('a.noReviews')}</p>}
    </section>
  );
}

function CustomerFound({ p, children }: { p: FoundCustomer; children: ReactNode }) {
  const { t, lang } = useI18n();
  return (
    <div className="item">
      <div className="grow">
        <span className="strong"><bdi>{personName(p.full_name, lang)}</bdi></span>
        <div className="small">{p.phone && <Phone value={p.phone} />}</div>
        <div className={`small ${p.no_show_count ? 'due-overdue strong' : 'muted'}`}>{p.no_show_count ? t('c.noshows', { n: p.no_show_count }) : t('a.missed.zero')}</div>
      </div>
      {children}
    </div>
  );
}
/** For support. Only by the whole number, so nobody can look through the customers. */
function MissedVisits() {
  const { t, lang } = useI18n();
  const { busy, error, run, setError } = useAction();
  const [mobile, setMobile] = useState('');
  const [found, setFound] = useState<FoundCustomer[] | null>(null);
  const [asking, setAsking] = useState<FoundCustomer | null>(null);
  const find = async () => setFound(await store.findCustomer(mobile));
  return (
    <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
      <h2>{t('a.missed')}</h2>
      <p className="muted">{t('a.missed.d')}</p>
      <form className="row" onChange={() => setError(null)} onSubmit={(e) => { e.preventDefault(); setFound(null); void run(find); }}>
        <input className="input num" style={{ maxWidth: 260 }} type="tel" dir="ltr" aria-label={t('a.missed.mobile')} placeholder={t('a.missed.mobile')} value={mobile} onChange={(e) => { setMobile(e.target.value); setFound(null); }} />
        <button className="btn btn-ink" disabled={busy || !mobile.trim()}>{t('a.missed.find')}</button>
      </form>
      <Err msg={error} />
      {found && (found.length
        ? <div className="panel list">{found.map((p) => <CustomerFound key={p.id} p={p}>{p.no_show_count > 0 && <button className="btn btn-line btn-sm" onClick={() => setAsking(p)}>{t('a.missed.clear')}</button>}</CustomerFound>)}</div>
        : <p className="muted" role="status">{t('a.missed.nobody')}</p>)}
      {asking && <ReasonModal title={t('a.missed.q', { name: personName(asking.full_name, lang) })} text={t('a.missed.q.d')} hint={t('a.reason.team')} action={t('a.missed.clear')}
        onClose={() => setAsking(null)} onSave={async (reason) => { await store.clearNoShows(asking.id, reason); await find(); }} />}
    </section>
  );
}

function WaitingCenter({ c }: { c: Center }) {
  const { t, lang } = useI18n();
  const brands = useBrands(c);
  return (
    <article className="panel waiting-center" data-center={c.id}>
      <h3>{centerName(c, lang)}</h3>
      <dl className="facts">
        <div><dt>{t('c.f.area')}</dt><dd>{areaName(c.area, t)}</dd></div>
        <div><dt>{t('a.brands')}</dt><dd>{brands || t('a.missing')}</dd></div>
        <div><dt>{t('c.f.phone')}</dt><dd><Phone value={c.phone} /></dd></div>
        <div><dt>{t('c.f.whatsapp')}</dt><dd>{c.whatsapp ? <Phone value={c.whatsapp} /> : t('a.missing')}</dd></div>
        <div className="facts-wide"><dt>{t('c.f.address')}</dt><dd>{placeLine(c, areaName(c.area, t), lang).address}</dd></div>
      </dl>
      <CenterOffer c={c} />
      <p className="small muted">{t('a.pay.pending')}</p>
      <CenterActions c={c} />
      <CloseCenter c={c} />
    </article>
  );
}

function CenterRow({ c }: { c: Center }) {
  const { t, lang } = useI18n();
  const brands = useBrands(c);
  // Open by itself while there may be customers to call.
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? (c.closed_at ? daysBetween(today(new Date(c.closed_at)), today()) < 7 : c.status === 'suspended');
  const place = placeLine(c, areaName(c.area, t), lang);
  const tone = stateOf(c) === 'approved' ? 'due-ok' : 'due-overdue';
  return (
    <>
      <tr className={open ? 'open-row' : undefined} data-center={c.id}>
        <th scope="row">
          {centerName(c, lang)}
          <div className="tiny muted" style={{ fontWeight: 400 }}>{[place.area, place.address].filter(Boolean).join(comma(lang))}</div>
        </th>
        <td className="small wide"><span className="cell-label">{t('a.brands')}</span>{brands}</td>
        <td className="small"><span className="cell-label">{t('c.f.phone')}</span><Phone value={c.phone} />
          {c.whatsapp && c.whatsapp !== c.phone && <div><span className="muted">{t('c.f.whatsapp')}</span> <Phone value={c.whatsapp} /></div>}</td>
        <td className="small"><span className="cell-label">{t('nav.plan')}</span><BillingState c={c} /></td>
        <td className="small"><span className="cell-label">{t('a.status')}</span><span className={`strong ${tone}`}>{t(`a.st.${stateOf(c)}`)}</span></td>
        <td className="wide">
          <div className="admin-actions">
            <CenterActions c={c} />
            <button className="btn btn-quiet btn-sm" aria-expanded={open} aria-label={`${t('a.details')} ${centerName(c, lang)}`} onClick={() => setPicked(!open)}>{t('a.details')}</button>
          </div>
        </td>
      </tr>
      {open && <tr className="detail-row"><td colSpan={6} className="wide"><div className="stack">
        {c.status_reason && <p><b>{t('a.reason')}:</b> <bdi>{c.status_reason}</bdi></p>}
        {(c.closed_at || c.status === 'suspended') && <BlockedVisits c={c} />}
        <Billing c={c} />
        <CenterOffer c={c} />
        <CenterReviews c={c} />
        <CloseCenter c={c} />
      </div></td></tr>}
    </>
  );
}

function Statistics() {
  const { t } = useI18n();
  const stats = useQuery(() => store.platformStats(), []);
  const s = stats.data;
  return (
    <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
      <h2>{t('a.stats')}</h2>
      {!s ? (stats.error ? <LoadError msg={stats.error} retry={stats.retry} /> : <Loading rows={1} />) : (
        <Stagger className="figures">
          {([['a.live', s.centers], ['a.owners', s.customers], ['a.bookings', s.bookings], ['st.completed', s.completed], ['st.no_show', s.noShows]] as const).map(([k, n]) => (
            <Rise key={k}><b><Figure value={n} /></b><span className="small muted">{t(k)}</span></Rise>
          ))}
        </Stagger>
      )}
    </section>
  );
}

/** Live only. Numbers, never what an email says or who gets it. */
function Emails() {
  const { t, lang } = useI18n();
  const q = useQuery(() => store.messages!(), []), n = q.data;
  return (
    <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
      <h2>{t('a.mail')}</h2>
      {!n ? (q.error ? <LoadError msg={q.error} retry={q.retry} /> : <Loading rows={1} />) : <>
        <Stagger className="figures">
          {([['a.mail.waiting', n.waiting], ['a.mail.failed', n.not_sent]] as const).map(([k, v]) => <Rise key={k}><b><Figure value={v} /></b><span className="small muted">{t(k)}</span></Rise>)}
        </Stagger>
        <p className="small muted">{n.last_sent ? t('a.mail.last', { time: fmtTime(n.last_sent, lang) }) : t('a.mail.none')}{n.oldest && ` ${t('a.mail.oldest', { time: fmtTime(n.oldest, lang) })}`}</p>
      </>}
    </section>
  );
}

export default function Admin() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const centers = useQuery(() => store.allCenters(), []);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<State | 'all'>('all');
  const input = useRef<HTMLInputElement>(null);
  const filtering = !!search.trim() || status !== 'all';
  const found = (centers.data ?? []).filter((c) => (status === 'all' || stateOf(c) === status) && matches(c, search, areaName(c.area, t)));
  const waiting = found.filter((c) => stateOf(c) === 'pending');
  const others = found.filter((c) => stateOf(c) !== 'pending');
  const clear = () => { setSearch(''); setStatus('all'); input.current?.focus(); };
  return (
    <>
      <DemoBar />
      <AdminBar />
      <main className="page stack admin">
        <h1>{t('a.title')}</h1>
        {centers.data ? (
          <>
            <div className="admin-tools" role="search">
              <input ref={input} className="input" type="search" aria-label={t('a.search')} placeholder={t('a.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
              <select className="select" aria-label={t('a.filter')} value={status} onChange={(e) => setStatus(e.target.value as State | 'all')}>
                <option value="all">{t('a.all')}</option>
                {STATUSES.map((s) => <option key={s} value={s}>{t(`a.st.${s}`)}</option>)}
              </select>
            </div>
            <Err msg={centers.error} />
            {filtering && !found.length && (
              <div className="panel" role="status"><Empty icon="search" text={t('a.none')} action={<button className="btn btn-line" onClick={clear}>{t('a.clear')}</button>} /></div>
            )}
            {(waiting.length > 0 || !filtering) && (
              <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
                <h2>{t('a.waiting')} <span className="small muted">({num(waiting.length, lang)})</span></h2>
                {waiting.length > 0
                  ? <div className="waiting-list">{waiting.map((c) => <WaitingCenter key={c.id} c={c} />)}</div>
                  : <p className="muted">{t('a.waiting.none')}</p>}
              </section>
            )}
            {others.length > 0 && (
              <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
                <h2>{t('a.others')} <span className="small muted">({num(others.length, lang)})</span></h2>
                <table className="center-table">
                  <thead><tr><th>{t('a.center')}</th><th>{t('a.brands')}</th><th>{t('a.contact')}</th><th>{t('nav.plan')}</th><th>{t('a.status')}</th><th><span className="sr-only">{t('a.details')}</span></th></tr></thead>
                  <tbody>{others.map((c) => <CenterRow key={c.id} c={c} />)}</tbody>
                </table>
              </section>
            )}
          </>
        ) : centers.error ? <LoadError msg={centers.error} retry={centers.retry} /> : <Loading />}
        <MissedVisits />
        <SupportNumbers />
        {store.messages && <Emails />}
        <Statistics />
        <Security email={user?.email}><p className="small muted">{t('a.noDelete')}</p></Security>
      </main>
    </>
  );
}

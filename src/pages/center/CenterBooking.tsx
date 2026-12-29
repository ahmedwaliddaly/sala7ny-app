import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Err, Field, Icon, LoadError, Loading, Modal, Plate, Status } from '../../components/ui';
import { comma, fmtBy, fmtDay, fmtTime, statusKey, useI18n, winKey, type I18nKey } from '../../lib/i18n';
import { addDays, bookingCar, bookingCustomer, carLabel, centerName, cleanNumber, closedByUs, completionError, egp, km, nextServiceKm, numberToSave, readNumber, serviceName, telLink, today, waLink } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import { useCenter } from './CenterLayout';
import { PendingProposal, ProposalDialog, RequestItem, VisitActions } from './shared';

/** Notes the app writes itself. Everything else in the timeline is what a person typed. */
const SYSTEM_NOTES: Record<string, I18nKey> = {
  'Center did not respond in time': 'c.log.noAnswer', 'Customer accepted the new time': 'c.log.accepted',
  'Center suggested another time': 'c.log.suggested', 'New time did not work': 'c.log.cancelled',
  'The center is no longer available': 'c.log.unavailable', 'Closed: the center was not available': 'c.log.autoClosed', 'Customer did not answer in time': 'c.log.customerLate', 'Closed: the center did not mark this visit': 'c.log.closed',
};

export default function CenterBooking() {
  const { id = '' } = useParams();
  const c = useCenter();
  const { t, lang } = useI18n();
  const q = useQuery(() => store.getBooking(id), [id], { refresh: true });
  const pkgs = useQuery(() => store.listPackages(c.id, true), [c.id]); // a deleted service still suggests the next visit
  const { busy, error, run, setError } = useAction();
  const [proposing, setProposing] = useState(false);
  const [dialog, setDialog] = useState<'extra' | 'complete' | null>(null);
  const [extra, setExtra] = useState({ desc: '', price: '' });
  const [fin, setFin] = useState<{ price: string; mileage: string; nextDate: string; nextKm: string; note: string; confirmed: boolean } | null>(null);

  if (q.loading || pkgs.loading) return <div className="page"><Loading /></div>;
  const b = q.data;
  const failed = !b && q.error ? q : !pkgs.data && pkgs.error ? pkgs : null;
  if (failed) return <div className="page"><LoadError msg={failed.error!} retry={failed.retry} /></div>;
  if (!b || b.center_id !== c.id) return <div className="page"><p className="error">{t('err.notFound')}</p></div>;

  const approved = b.extras.filter((x) => x.status === 'approved').reduce((s, x) => s + x.price_egp, 0);
  const price = pkgs.data?.find((p) => p.id === b.package_id)?.prices.find((p) => p.car_model_id === b.car?.car_model_id);
  const agreed = b.quoted_price_egp + approved;
  const lastKm = b.car?.current_mileage ?? 0;
  const pending = b.extras.some((x) => x.status === 'pending');
  const closeDialog = () => { setDialog(null); setError(null); };

  const openComplete = () => {
    setFin({
      price: String(agreed), mileage: '',
      nextDate: price?.interval_days ? addDays(today(), price.interval_days) : '',
      nextKm: '', note: '', confirmed: false,
    });
    setError(null);
    setDialog('complete');
  };
  // A removed car has no name to mention, so the message names the service.
  const about = b.car ? carLabel(b.car, lang) : serviceName(b, lang);
  const call = telLink(b.customer?.phone);
  const wa = waLink(b.customer?.phone, lang === 'ar'
    ? `أهلًا ${b.customer?.full_name.split(' ')[0]}، معاك ${centerName(c, 'ar')} بخصوص حجز ${about}`
    : `Hi ${b.customer?.full_name.split(' ')[0]}, this is ${c.name} about your ${about} booking`);

  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="stack" style={{ '--gap': '22px' } as React.CSSProperties}>
        <Link to="/center" className="back"><Icon name="back" size={18} />{t('back')}</Link>
        <header className="spread" style={{ alignItems: 'flex-start' }}>
          <div className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
            <h1>{bookingCar(b, lang)}</h1>
            {b.car && <div className="row small"><Plate text={b.car.plate} /><span className="muted">{km(b.car.current_mileage, lang)}</span></div>}
            <p>{serviceName(b, lang)}</p>
            <p className="strong">{fmtDay(b.day, lang, { weekday: 'long', day: 'numeric', month: 'short' })}{comma(lang)}{t(winKey(b.win))}</p>
            {['requested', 'confirmed'].includes(b.status) && <p className="small muted">{t('c.visitEnds', { time: fmtBy(b.ends_at, lang, t) })}</p>}
          </div>
          <Status s={b.status} label={closedByUs(b) ? t('st.unavailable') : undefined} />
        </header>

        {b.status === 'requested' && (b.proposed_day
          ? <PendingProposal b={b} onPropose={() => setProposing(true)} />
          : <RequestItem b={b} short onPropose={() => setProposing(true)} />)}

        <section className="panel ruled">
          <div className="spread">
            <div className="stack" style={{ '--gap': '2px' } as React.CSSProperties}>
              <span className="strong">{bookingCustomer(b, lang)}</span>
              {b.hidden ? <span className="small muted">{t('c.hidden')}</span> : <span className="small muted"><span className="num">{b.customer?.phone}</span></span>}
              {(b.customer?.no_show_count ?? 0) > 0 && <span className="small due-overdue">{t('c.noshows', { n: b.customer!.no_show_count })}</span>}
            </div>
            <div className="row">
              {call && <a className="btn btn-line btn-sm" href={call}><Icon name="phone" size={16} />{t('centers.call')}</a>}
              {wa && <a className="btn btn-line btn-sm" href={wa} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />{t('c.f.whatsapp')}</a>}
            </div>
          </div>
          {b.customer_notes && <div><span className="small muted">{t('c.customerNote')}</span><p dir="auto">“{b.customer_notes}”</p></div>}
          <div className="spread"><span className="muted">{t('b.quoted')}</span><span className="price">{egp(b.quoted_price_egp, lang)}</span></div>
          {approved > 0 && <div className="spread"><span className="muted">{t('b.extra.approved')}</span><span className="price">+ {egp(approved, lang)}</span></div>}
          {b.final_price_egp != null && <div className="spread"><span className="strong">{t('b.final')}</span><span className="price price-big">{egp(b.final_price_egp, lang)}</span></div>}
        </section>

        {proposing && <ProposalDialog b={b} center={c} onClose={() => setProposing(false)} />}

        <section className="row">
          {b.status === 'confirmed' && <VisitActions b={b} center={c} />}
          {b.status === 'arrived' && <button className="btn btn-ink" disabled={busy} onClick={() => run(() => store.advanceBooking(b.id, 'in_progress'))}>{t('c.start')}</button>}
          {(b.status === 'arrived' || b.status === 'in_progress') && <>
            <button className="btn btn-line" disabled={busy} onClick={() => { setError(null); setDialog('extra'); }}>{t('c.extra')}</button>
            <button className="btn btn-primary" disabled={busy || pending} aria-describedby={pending ? 'extra-wait' : undefined} onClick={openComplete}>{t('c.complete')}</button>
          </>}
        </section>
        {pending && <p id="extra-wait" className="notice">{t('c.complete.wait', { price: egp(b.extras.filter((x) => x.status === 'pending').reduce((s, x) => s + x.price_egp, 0), lang) })}</p>}
        {!dialog && <Err msg={error} />}

        {b.extras.length > 0 && (
          <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
            <h2>{t('c.extraWork')}</h2>
            <div className="list">{b.extras.map((x) => (
              <div key={x.id} className="item extra-item"><span className="grow" dir="auto">{x.description}</span><span className="price">{egp(x.price_egp, lang)}</span>
                <span className={`small strong ${x.status === 'approved' ? 'due-ok' : x.status === 'pending' ? 'due-soon' : 'muted'}`}>{x.status === 'pending' ? <span className="status st-requested">{lang === 'ar' ? 'مستني العميل' : 'Waiting for customer'}</span> : x.status === 'approved' ? t('b.extra.approved') : t('b.extra.declined')}</span></div>
            ))}</div>
          </section>
        )}

        <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
          <h2>{t('b.timeline')}</h2>
          <ol className="timeline">{b.events.map((e) => {
            // The center's suggestion is stored as "requested" too.
            const suggested = e.status === 'requested' && e.actor === 'center';
            const note = suggested && e.note === 'Center suggested another time' ? null : e.note;
            return (
              <li key={e.id}><span className="strong">{t(e.status === 'rejected' && e.actor === 'admin' ? 'st.unavailable' : suggested ? 'c.log.suggested' : statusKey(e.status))}</span>
                <span className="small muted"> — {fmtTime(e.created_at, lang)}</span>
                {note && <p className="small muted" dir="auto">{SYSTEM_NOTES[note] ? t(SYSTEM_NOTES[note]) : note}</p>}</li>
            );
          })}</ol>
        </section>
      </div>

      <Modal open={dialog === 'extra'} onClose={closeDialog} title={t('c.extra')}
        footer={<><button className="btn btn-line" onClick={closeDialog}>{t('cancel')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => { await store.requestExtra(b.id, extra.desc, numberToSave(extra.price) ?? 0); closeDialog(); setExtra({ desc: '', price: '' }); })}>{t('c.extra.send')}</button></>}>
        <div className="stack" onChange={() => setError(null)}>
          <Field label={t('c.extra.desc')}><textarea className="textarea" value={extra.desc} onChange={(e) => setExtra({ ...extra, desc: e.target.value })} placeholder={lang === 'ar' ? 'مثلًا: الطنابير الخلفي تحت الحد الأدنى (19.2 مم، الحد 20 مم)' : 'e.g. Rear discs below minimum (19.2 mm, minimum 20 mm)'} /></Field>
          <Field label={t('c.extra.price')}><input className="input num" inputMode="numeric" value={extra.price} onChange={(e) => setExtra({ ...extra, price: cleanNumber(e.target.value) })} /></Field>
          <Err msg={error} />
        </div>
      </Modal>

      <Modal open={dialog === 'complete'} onClose={closeDialog} title={t('c.complete')}
        footer={fin && <><button className="btn btn-line" onClick={closeDialog}>{t('cancel')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => {
            const input = { final_price: numberToSave(fin.price) ?? 0, mileage: numberToSave(fin.mileage) ?? 0, mileage_confirmed: fin.confirmed, next_date: fin.nextDate || null, next_km: numberToSave(fin.nextKm) || null, note: fin.note || undefined };
            const problem = completionError(input, agreed, lastKm); // before asking the store: the answer comes at once
            if (problem) throw new Error(problem);
            await store.completeBooking(b.id, input);
            closeDialog();
          })}>{t('c.completeSave')}</button></>}>
        {fin && (
          <div className="stack" onChange={() => setError(null)}>
            <div className="grid-2">
              <Field label={t('c.final')} hint={t('c.final.limit', { price: egp(agreed, lang) })}><input className="input num" inputMode="numeric" value={fin.price} onChange={(e) => setFin({ ...fin, price: cleanNumber(e.target.value) })} /></Field>
              <Field label={t('c.mileage')} hint={lastKm > 0 ? t('c.mileage.last', { km: km(lastKm, lang) }) : undefined}><input className="input num" inputMode="numeric" value={fin.mileage} onChange={(e) => {
                const v = cleanNumber(e.target.value);
                setFin({ ...fin, mileage: v, confirmed: false, nextKm: price?.interval_km ? String(nextServiceKm(readNumber(v) ?? 0, price.interval_km) ?? '') : fin.nextKm });
              }} /></Field>
            </div>
            <div className="grid-2">
              <Field label={t('c.nextDate')}><input className="input" type="date" value={fin.nextDate} onChange={(e) => setFin({ ...fin, nextDate: e.target.value })} /></Field>
              <Field label={t('c.nextKm')}><input className="input num" inputMode="numeric" value={fin.nextKm} onChange={(e) => setFin({ ...fin, nextKm: cleanNumber(e.target.value) })} /></Field>
            </div>
            <p className="small muted">{t('c.prefill')}</p>
            <Field label={t('b.centerNote')}><input className="input" value={fin.note} onChange={(e) => setFin({ ...fin, note: e.target.value })} /></Field>
            {(readNumber(fin.mileage) ?? 0) > 0 && readNumber(fin.mileage)! < lastKm && (
              <label className="notice small row" style={{ '--gap': '10px', flexWrap: 'nowrap' } as React.CSSProperties}>
                <input type="checkbox" checked={fin.confirmed} onChange={(e) => setFin({ ...fin, confirmed: e.target.checked })} />
                <span>{t('c.mileage.confirm', { km: km(lastKm, lang) })}</span>
              </label>
            )}
            {(readNumber(fin.price) ?? 0) > agreed && <p className="notice small">{t('c.final.max', { price: egp(agreed, lang) })}</p>}
            <Err msg={error} />
          </div>
        )}
      </Modal>
    </div>
  );
}

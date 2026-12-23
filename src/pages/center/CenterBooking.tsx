import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Err, Field, Icon, Loading, Modal, Plate, Status, ConfirmButton } from '../../components/ui';
import { fmtDay, statusKey, useI18n, winKey } from '../../lib/i18n';
import { addDays, carLabel, completionError, egp, km, nextServiceKm, today, waLink, windowEnded } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import { useCenter } from './CenterLayout';
import { RequestItem } from './shared';

export default function CenterBooking() {
  const { id = '' } = useParams();
  const c = useCenter();
  const { t, lang } = useI18n();
  const q = useQuery(() => store.getBooking(id), [id]);
  const pkgs = useQuery(() => store.listPackages(c.id), [c.id]);
  const { busy, error, run, setError } = useAction();
  const [extraOpen, setExtraOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [extra, setExtra] = useState({ desc: '', price: '' });
  const [fin, setFin] = useState<{ price: string; mileage: string; nextDate: string; nextKm: string; note: string; confirmed: boolean } | null>(null);

  if (q.loading || pkgs.loading) return <div className="page"><Loading /></div>;
  const b = q.data;
  if (!b || b.center_id !== c.id) return <div className="page"><p className="error">Booking not found.</p></div>;

  const approved = b.extras.filter((x) => x.status === 'approved').reduce((s, x) => s + x.price_egp, 0);
  const price = pkgs.data?.find((p) => p.id === b.package_id)?.prices.find((p) => p.car_model_id === b.car?.car_model_id);
  const agreed = b.quoted_price_egp + approved;
  const lastKm = b.car?.current_mileage ?? 0;
  const ended = windowEnded(b, c);
  const pending = b.extras.some((x) => x.status === 'pending');

  const openComplete = () => {
    setFin({
      price: String(b.quoted_price_egp + approved), mileage: '',
      nextDate: price?.interval_days ? addDays(today(), price.interval_days) : '',
      nextKm: '', note: '', confirmed: false,
    });
    setError(null);
    setDoneOpen(true);
  };
  const wa = waLink(b.customer?.phone, lang === 'ar'
    ? `أهلًا ${b.customer?.full_name.split(' ')[0]}، معاك ${c.name} بخصوص حجز ${carLabel(b.car, 'ar')}`
    : `Hi ${b.customer?.full_name.split(' ')[0]}, this is ${c.name} about your ${carLabel(b.car)} booking`);

  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="stack" style={{ '--gap': '22px' } as React.CSSProperties}>
        <Link to="/center" className="back"><Icon name="back" size={18} />{t('back')}</Link>
        <header className="spread" style={{ alignItems: 'flex-start' }}>
          <div className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
            <h1>{carLabel(b.car, lang)}</h1>
            <div className="row small"><Plate text={b.car?.plate ?? null} /><span className="muted num">{km(b.car?.current_mileage, lang)}</span></div>
            <p>{lang === 'ar' && b.pkg?.name_ar ? b.pkg.name_ar : b.pkg?.name} — <span className="strong">{fmtDay(b.day, lang, { weekday: 'long', day: 'numeric', month: 'short' })}, {t(winKey(b.win))}</span></p>
          </div>
          <Status s={b.status} />
        </header>

        <section className="panel ruled">
          <div className="spread">
            <div className="stack" style={{ '--gap': '2px' } as React.CSSProperties}>
              <span className="strong">{b.customer?.full_name}</span>
              <span className="small muted num">{b.customer?.phone}</span>
              {(b.customer?.no_show_count ?? 0) > 0 && <span className="small due-overdue">{t('c.noshows', { n: b.customer!.no_show_count })}</span>}
            </div>
            <div className="row">
              {b.customer?.phone && <a className="btn btn-line btn-sm" href={`tel:${b.customer.phone.replace(/\s/g, '')}`}><Icon name="phone" size={16} />{t('centers.call')}</a>}
              {wa && <a className="btn btn-line btn-sm" href={wa} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />WhatsApp</a>}
            </div>
          </div>
          {b.customer_notes && <div><span className="small muted">{t('b.yourNote')}</span><p>“{b.customer_notes}”</p></div>}
          <div className="spread"><span className="muted">{t('b.quoted')}</span><span className="price">{egp(b.quoted_price_egp, lang)}</span></div>
          {approved > 0 && <div className="spread"><span className="muted">{t('b.extra.approved')}</span><span className="price">+ {egp(approved, lang)}</span></div>}
          {b.final_price_egp != null && <div className="spread"><span className="strong">{t('b.final')}</span><span className="price price-big">{egp(b.final_price_egp, lang)}</span></div>}
        </section>

        {b.status === 'requested' && !b.proposed_day && <div className="list"><RequestItem b={b} center={c} /></div>}
        {b.status === 'requested' && b.proposed_day && (
          <p className="notice">{lang === 'ar' ? `اقترحت ${fmtDay(b.proposed_day, lang)}، ${t(winKey(b.proposed_win!))}. مستنيين رد العميل.` : `You suggested ${fmtDay(b.proposed_day, lang)}, ${t(winKey(b.proposed_win!))}. Waiting for the customer.`}</p>
        )}

        <section className="row">
          {b.status === 'confirmed' && <>
            <button className="btn btn-ink" disabled={busy} onClick={() => run(() => store.advanceBooking(b.id, 'arrived'))}>{t('c.arrived')}</button>
            <ConfirmButton className="btn btn-danger" disabled={busy || !ended} label={t('c.noshow')} question={lang === 'ar' ? 'تسجّل إن العميل محضرش؟' : 'Mark this customer as a no-show?'} confirmLabel={t('c.noshow')} onConfirm={() => void run(() => store.advanceBooking(b.id, 'no_show'))} />
            {!ended && <span className="small muted">{t('c.noshow.wait')}</span>}
          </>}
          {b.status === 'arrived' && <button className="btn btn-ink" disabled={busy} onClick={() => run(() => store.advanceBooking(b.id, 'in_progress'))}>{t('c.start')}</button>}
          {(b.status === 'arrived' || b.status === 'in_progress') && <>
            <button className="btn btn-line" disabled={busy} onClick={() => { setError(null); setExtraOpen(true); }}>{t('c.extra')}</button>
            <button className="btn btn-primary" disabled={busy || pending} onClick={openComplete}>{t('c.complete')}</button>
          </>}
        </section>
        {pending && <p className="notice">{t('c.extra.pending', { price: egp(b.extras.filter((x) => x.status === 'pending').reduce((s, x) => s + x.price_egp, 0), lang) })}</p>}
        {!extraOpen && !doneOpen && <Err msg={error} />}

        {b.extras.length > 0 && (
          <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
            <h2>{t('b.extra')}</h2>
            <div className="list">{b.extras.map((x) => (
              <div key={x.id} className="item"><span className="grow">{x.description}</span><span className="price">{egp(x.price_egp, lang)}</span>
                <span className={`small strong ${x.status === 'approved' ? 'due-ok' : x.status === 'pending' ? 'due-soon' : 'muted'}`}>{x.status === 'pending' ? <span className="status st-requested">{lang === 'ar' ? 'مستني العميل' : 'Waiting for customer'}</span> : x.status === 'approved' ? t('b.extra.approved') : t('b.extra.declined')}</span></div>
            ))}</div>
          </section>
        )}

        <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
          <h2>{t('b.timeline')}</h2>
          <ol className="timeline">{b.events.map((e) => (
            <li key={e.id}><span className="strong">{t(statusKey(e.status))}</span>
              <span className="small muted"> — {new Date(e.created_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
              {e.note && <p className="small muted">{e.note}</p>}</li>
          ))}</ol>
        </section>
      </div>

      <Modal open={extraOpen} onClose={() => setExtraOpen(false)} title={t('c.extra')}
        footer={<><button className="btn btn-line" onClick={() => setExtraOpen(false)}>{t('cancel')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => { await store.requestExtra(b.id, extra.desc, Number(extra.price)); setExtraOpen(false); setExtra({ desc: '', price: '' }); })}>{t('c.extra.send')}</button></>}>
        <div className="stack">
          <Field label={t('c.extra.desc')}><textarea className="textarea" value={extra.desc} onChange={(e) => setExtra({ ...extra, desc: e.target.value })} placeholder={lang === 'ar' ? 'مثلًا: الطنابير الخلفي تحت الحد الأدنى (19.2 مم، الحد 20 مم)' : 'e.g. Rear discs below minimum (19.2 mm, minimum 20 mm)'} /></Field>
          <Field label={t('c.extra.price')}><input className="input num" inputMode="numeric" value={extra.price} onChange={(e) => setExtra({ ...extra, price: e.target.value.replace(/[^\d]/g, '') })} /></Field>
          <Err msg={error} />
        </div>
      </Modal>

      <Modal open={doneOpen} onClose={() => setDoneOpen(false)} title={t('c.complete')}
        footer={fin && <><button className="btn btn-line" onClick={() => setDoneOpen(false)}>{t('cancel')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => {
            const input = { final_price: Number(fin.price), mileage: Number(fin.mileage), mileage_confirmed: fin.confirmed, next_date: fin.nextDate || null, next_km: Number(fin.nextKm) || null, note: fin.note || undefined };
            const problem = completionError(input, agreed, lastKm); // checked here too, because live mode doesn't yet
            if (problem) throw new Error(problem);
            await store.completeBooking(b.id, input);
            setDoneOpen(false);
          })}>{t('c.completeSave')}</button></>}>
        {fin && (
          <div className="stack">
            <div className="grid-2">
              <Field label={t('c.final')}><input className="input num" inputMode="numeric" value={fin.price} onChange={(e) => setFin({ ...fin, price: e.target.value.replace(/[^\d]/g, '') })} /></Field>
              <Field label={t('c.mileage')} hint={lastKm > 0 ? t('c.mileage.last', { km: km(lastKm, lang) }) : undefined}><input className="input num" inputMode="numeric" value={fin.mileage} onChange={(e) => {
                const v = e.target.value.replace(/[^\d]/g, '');
                setFin({ ...fin, mileage: v, confirmed: false, nextKm: price?.interval_km ? String(nextServiceKm(Number(v), price.interval_km) ?? '') : fin.nextKm });
              }} /></Field>
            </div>
            <div className="grid-2">
              <Field label={t('c.nextDate')}><input className="input" type="date" value={fin.nextDate} onChange={(e) => setFin({ ...fin, nextDate: e.target.value })} /></Field>
              <Field label={t('c.nextKm')}><input className="input num" inputMode="numeric" value={fin.nextKm} onChange={(e) => setFin({ ...fin, nextKm: e.target.value.replace(/[^\d]/g, '') })} /></Field>
            </div>
            <p className="small muted">{t('c.prefill')}</p>
            <Field label={t('b.centerNote')}><input className="input" value={fin.note} onChange={(e) => setFin({ ...fin, note: e.target.value })} /></Field>
            {Number(fin.mileage) > 0 && Number(fin.mileage) < lastKm && (
              <label className="notice small row" style={{ '--gap': '10px', flexWrap: 'nowrap' } as React.CSSProperties}>
                <input type="checkbox" checked={fin.confirmed} onChange={(e) => setFin({ ...fin, confirmed: e.target.checked })} />
                <span>{t('c.mileage.confirm', { km: km(lastKm, lang) })}</span>
              </label>
            )}
            {Number(fin.price) > agreed && <p className="notice small">{t('c.final.max', { price: egp(agreed, lang) })}</p>}
            <Err msg={error} />
          </div>
        )}
      </Modal>
    </div>
  );
}

import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Err, Icon, Loading, Stars, Status } from '../../components/ui';
import { m, spring } from '../../components/motion';
import type { BookingStatus } from '../../lib/types';
import { fmtDay, statusKey, useI18n, winKey } from '../../lib/i18n';
import { carLabel, daysBetween, egp, mapsLink, minutesLeft, today, waLink } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';

export default function BookingPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const q = useQuery(() => store.getBooking(id), [id]);
  const { busy, error, run } = useAction();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');

  if (q.loading) return <div className="page"><Loading /></div>;
  const b = q.data;
  if (!b) return <div className="page"><p className="error">Booking not found.</p></div>;

  const daysTo = daysBetween(today(), b.day);
  const approvedExtras = b.extras.filter((x) => x.status === 'approved').reduce((s, x) => s + x.price_egp, 0);
  const pendingExtras = b.extras.filter((x) => x.status === 'pending');
  const mins = minutesLeft(b.expires_at);
  const wa = waLink(b.center?.whatsapp, lang === 'ar' ? `بخصوص حجزي ${b.id} على صلّحني` : `About my Sala7ny booking ${b.id}`);

  const flow: BookingStatus[] = ['requested', 'confirmed', 'arrived', 'in_progress', 'completed'];
  const stepAt = flow.indexOf(b.status);
  return (
    <>
    <div className="band">
      <div className="band-in stack" style={{ '--gap': '12px', maxWidth: 860 } as React.CSSProperties}>
        <Link to="/app/bookings" className="back" style={{ color: '#C9C7E8' }}><Icon name="back" size={18} />{t('back')}</Link>
        <div className="spread" style={{ alignItems: 'flex-start' }}>
          <div className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
            <h1>{lang === 'ar' && b.pkg?.name_ar ? b.pkg.name_ar : b.pkg?.name}</h1>
            <p className="muted">{b.center?.name} — {carLabel(b.car, lang)}</p>
          </div>
          <Status s={b.status} />
        </div>
        <div className="info-chips"><span><Icon name="calendar" size={16} />{fmtDay(b.day, lang, { weekday: 'long', day: 'numeric', month: 'long' })}, {t(winKey(b.win))}</span></div>
      </div>
    </div>
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="stack" style={{ '--gap': '18px' } as React.CSSProperties}>
        {stepAt >= 0 && (
          <section className="panel panel-pad" aria-label={t('b.timeline')}>
            <div className="progress">
              {flow.map((st, i) => (
                <span key={st} className="seg">
                  <m.i initial={{ scaleX: 0 }} animate={{ scaleX: i <= stepAt ? 1 : 0 }} transition={{ ...spring, delay: 0.1 + i * 0.08 }}
                    style={i === stepAt && b.status !== 'completed' ? { background: 'var(--orange-hot)' } : b.status === 'completed' ? { background: 'var(--stamp)' } : undefined} />
                </span>
              ))}
            </div>
            <div className="progress-labels">
              {flow.map((st, i) => <span key={st} className={i <= stepAt ? 'on' : ''}>{t(statusKey(st))}</span>)}
            </div>
          </section>
        )}

        {/* What the customer needs to do now */}
        {b.status === 'requested' && b.proposed_day && (
          <section className="panel panel-pad stack" style={{ '--gap': '12px', borderInlineStart: '4px solid var(--orange)' } as React.CSSProperties}>
            <p>{t('b.newTime', { center: b.center?.name ?? '', day: fmtDay(b.proposed_day, lang, { weekday: 'long', day: 'numeric', month: 'long' }), win: t(winKey(b.proposed_win!)) })}</p>
            {b.center_note && <p className="small">“{b.center_note}”</p>}
            <div className="row">
              <button className="btn btn-ink" disabled={busy} onClick={() => run(() => store.acceptProposal(b.id))}>{t('b.accept')}</button>
              <button className="btn btn-line" disabled={busy} onClick={() => run(() => store.cancelBooking(b.id, 'New time did not work'))}>{t('b.cancel')}</button>
            </div>
          </section>
        )}
        {b.status === 'requested' && !b.proposed_day && (
          <section className="panel panel-pad row">
            <Icon name="clock" />
            <span className="grow">{t('b.waiting')}{mins != null && mins > 0 ? ` — ${t('b.expiresIn', { m: mins })}` : ''}</span>
            <button className="btn btn-line btn-sm" disabled={busy} onClick={() => run(() => store.cancelBooking(b.id))}>{t('b.cancel')}</button>
          </section>
        )}
        {b.status === 'confirmed' && (
          <section className={`${!b.customer_confirmed && daysTo <= 1 ? 'notice' : 'panel panel-pad'} stack`} style={{ '--gap': '10px' } as React.CSSProperties}>
            {b.customer_confirmed
              ? <p className="row"><Icon name="check" style={{ color: 'var(--stamp)' }} />{t('b.confirmed')}</p>
              : daysTo <= 1 && <p>{t('b.reminder', { when: daysTo <= 0 ? t('b.today') : t('b.tomorrow') })}</p>}
            <div className="row">
              {!b.customer_confirmed && <button className="btn btn-ink" disabled={busy} onClick={() => run(() => store.confirmAttendance(b.id))}>{t('b.confirm')}</button>}
              <button className="btn btn-line" disabled={busy} onClick={() => run(() => store.cancelBooking(b.id))}>{t('b.cancel')}</button>
            </div>
          </section>
        )}
        {b.extras.length > 0 && (
          <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
            <h2>{t('b.extra')}</h2>
            <div className="list">
              {b.extras.map((x) => (
                <div key={x.id} className="item" style={{ alignItems: 'flex-start' }}>
                  <div className="grow stack" style={{ '--gap': '4px' } as React.CSSProperties}>
                    <p>{x.description}</p>
                    <span className="price">{egp(x.price_egp, lang)}</span>
                  </div>
                  {x.status === 'pending' ? (
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn btn-ink btn-sm" disabled={busy} onClick={() => run(() => store.decideExtra(x.id, true))}>{t('b.approve', { price: egp(x.price_egp, lang) })}</button>
                      <button className="btn btn-line btn-sm" disabled={busy} onClick={() => run(() => store.decideExtra(x.id, false))}>{t('b.decline')}</button>
                    </div>
                  ) : <span className={`small strong ${x.status === 'approved' ? 'due-ok' : 'muted'}`}>{x.status === 'approved' ? t('b.extra.approved') : t('b.extra.declined')}</span>}
                </div>
              ))}
            </div>
          </section>
        )}
        {b.status === 'completed' && !b.reviewed && (
          <section className="panel panel-pad stack" style={{ '--gap': '12px' } as React.CSSProperties}>
            <h2>{t('b.review')}</h2>
            <Stars value={rating} onChange={setRating} />
            <textarea className="textarea" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={600} aria-label={t('b.review')} />
            <div><button className="btn btn-primary" disabled={busy || !rating} onClick={() => run(() => store.addReview(b.id, rating, comment))}>{t('b.review.send')}</button></div>
          </section>
        )}
        {b.status === 'completed' && b.reviewed && <p className="okay">{t('b.review.thanks')}</p>}
        <Err msg={error} />

        <section className="panel ruled">
          <div className="spread"><span className="muted">{t('b.quoted')}</span><span className="price">{egp(b.quoted_price_egp, lang)}</span></div>
          {approvedExtras > 0 && <div className="spread"><span className="muted">{t('b.extra.approved')}</span><span className="price">+ {egp(approvedExtras, lang)}</span></div>}
          {pendingExtras.length > 0 && <div className="spread"><span className="muted">{t('b.extra.waiting')}</span><span className="price muted">{egp(pendingExtras.reduce((s, x) => s + x.price_egp, 0), lang)}</span></div>}
          {b.final_price_egp != null && <div className="spread"><span className="strong">{t('b.final')}</span><span className="price price-big">{egp(b.final_price_egp, lang)}</span></div>}
          {b.customer_notes && <div><span className="small muted">{t('b.yourNote')}</span><p>{b.customer_notes}</p></div>}
          {b.center_note && !b.proposed_day && <div><span className="small muted">{t('b.centerNote')}</span><p>{b.center_note}</p></div>}
        </section>

        <section className="row">
          {b.center && <a className="btn btn-line btn-sm" href={mapsLink(b.center)} target="_blank" rel="noreferrer"><Icon name="pin" size={18} />{t('centers.maps')}</a>}
          {b.center && <a className="btn btn-line btn-sm" href={`tel:${b.center.phone.replace(/\s/g, '')}`}><Icon name="phone" size={18} />{t('centers.call')}</a>}
          {wa && <a className="btn btn-line btn-sm" href={wa} target="_blank" rel="noreferrer"><Icon name="chat" size={18} />{t('b.whatsapp')}</a>}
        </section>

        <section className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
          <h2>{t('b.timeline')}</h2>
          <ol className="timeline">
            {b.events.map((e) => (
              <li key={e.id}>
                <span className="strong">{t(statusKey(e.status))}</span>
                <span className="small muted"> — {new Date(e.created_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                {e.note && <p className="small muted">{e.note}</p>}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
    </>
  );
}

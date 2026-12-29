import { useId, useState } from 'react';
import { Err, Field, LoadError, Loading, Modal } from '../../components/ui';
import { fmtDay, useI18n } from '../../lib/i18n';
import { PAYMENT_METHODS, addDays, billing, centerName, cleanNumber, egp, monthFrom, numberToSave, today, uid, westernDigits } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import type { Center, CenterPlan, Payment, PaymentMethod } from '../../lib/types';
import { PaymentList } from '../center/PaymentList';
import { ReasonModal } from './ReasonModal';

const DATE = { day: 'numeric', month: 'short', year: 'numeric' } as const;
const gap = (px: number) => ({ '--gap': `${px}px` }) as React.CSSProperties;

function PaymentForm({ c, onClose }: { c: Center; onClose(): void }) {
  const { t, lang } = useI18n();
  const { busy, error, run, setError } = useAction();
  const [f, setF] = useState(() => {
    const T = today(), { until } = billing({ ...c, plan: 'pro' });
    // The next month that is not paid for. The id stays the same until the form closes, so a second click is the same payment.
    const from = until && until >= T ? addDays(until, 1) : T;
    return { id: uid(), amount: String(c.monthly_fee_egp || ''), paid_on: T, covers_from: from, covers_to: monthFrom(from), method: 'instapay' as PaymentMethod, reference: '', note: '' };
  });
  const set = (k: keyof typeof f, clean = (v: string) => v) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: clean(e.target.value) }) });
  const save = () => run(async () => {
    const { amount, ...rest } = f;
    await store.recordPayment({ ...rest, center_id: c.id, amount_egp: numberToSave(amount) ?? 0, reference: f.reference.trim() || null, note: f.note.trim() || null });
    onClose();
  });
  return (
    <Modal open onClose={onClose} title={t('a.pay.add')}
      footer={<><button className="btn btn-line" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" disabled={busy} onClick={save}>{t('a.pay.save')}</button></>}>
      <div className="stack" onChange={() => setError(null)}>
        <p className="strong">{centerName(c, lang)}</p>
        <div className="grid-2">
          <Field label={t('a.pay.amount')}><input className="input num" inputMode="numeric" {...set('amount', cleanNumber)} /></Field>
          <Field label={t('a.pay.on')}><input className="input" type="date" max={today()} {...set('paid_on')} /></Field>
          <Field label={t('a.pay.from')}><input className="input" type="date" {...set('covers_from')} /></Field>
          <Field label={t('a.pay.to')}><input className="input" type="date" min={f.covers_from} {...set('covers_to')} /></Field>
        </div>
        <Field label={t('a.pay.method')}><select className="select" {...set('method')}>{PAYMENT_METHODS.map((m) => <option key={m} value={m}>{t(`pay.${m}`)}</option>)}</select></Field>
        <Field label={t('a.pay.ref')} hint={t('a.pay.ref.d')}><input className="input" dir="auto" maxLength={100} {...set('reference')} /></Field>
        <Field label={t('a.pay.note')} hint={t('a.reason.team')}><textarea className="textarea" dir="auto" maxLength={1000} {...set('note')} /></Field>
        <Err msg={error} />
      </div>
    </Modal>
  );
}

function PlanForm({ c, onClose }: { c: Center; onClose(): void }) {
  const { t, lang } = useI18n();
  const [plan, setPlan] = useState<CenterPlan>(c.plan);
  const [fee, setFee] = useState(String(c.monthly_fee_egp));
  return (
    <ReasonModal safe title={t('a.plan.q', { center: centerName(c, lang) })} text={t('a.plan.d')} hint={t('a.reason.team')} action={t('a.plan.save')} onClose={onClose}
      onSave={(reason) => store.setPlan(c.id, plan, numberToSave(fee) ?? -1, reason)}>
      <div className="grid-2">
        <Field label={t('nav.plan')}><select className="select" value={plan} onChange={(e) => setPlan(e.target.value as CenterPlan)}>{(['trial', 'pro', 'free'] as const).map((p) => <option key={p} value={p}>{t(`plan.${p}`)}</option>)}</select></Field>
        <Field label={t('a.plan.fee')}><input className="input num" inputMode="numeric" value={fee} onChange={(e) => setFee(cleanNumber(e.target.value))} /></Field>
      </div>
    </ReasonModal>
  );
}

/** What a center pays us. Nothing here happens by itself: an overdue center stays open until somebody suspends it. */
export function Billing({ c }: { c: Center }) {
  const { t, lang } = useI18n();
  const q = useQuery(() => store.payments(c.id), [c.id]);
  const [form, setForm] = useState<'pay' | 'plan' | null>(null);
  const [voiding, setVoiding] = useState<Payment | null>(null);
  const day = (d: string) => fmtDay(d, lang, DATE);
  const close = () => { setForm(null); setVoiding(null); };
  return (
    <section className="stack" style={gap(8)} data-billing={c.id}>
      <h4>{t('a.pay')}</h4>
      <dl className="facts">
        <div><dt>{t('nav.plan')}</dt><dd>{t(`plan.${c.plan}`)}</dd></div>
        <div><dt>{t('pay.fee')}</dt><dd>{egp(c.plan === 'free' ? 0 : c.monthly_fee_egp, lang)}</dd></div>
        <div><dt>{t('pay.trialEnds')}</dt><dd>{c.trial_ends_on ? day(c.trial_ends_on) : t('pay.notYet')}</dd></div>
        <div><dt>{t('pay.until')}</dt><dd>{c.paid_until ? day(c.paid_until) : t('pay.nothing')}</dd></div>
      </dl>
      {!q.data ? (q.error ? <LoadError msg={q.error} retry={q.retry} /> : <Loading rows={1} />)
        : <PaymentList payments={q.data} action={(p) => <button className="btn btn-line btn-sm" onClick={() => setVoiding(p)}>{t('a.pay.void')}</button>} />}
      <div className="admin-actions">
        {c.trial_ends_on && !c.closed_at && <button className="btn btn-ink btn-sm" onClick={() => setForm('pay')}>{t('a.pay.add')}</button>}
        {!c.closed_at && <button className="btn btn-line btn-sm" onClick={() => setForm('plan')}>{t('a.plan.change')}</button>}
      </div>
      {form === 'pay' && <PaymentForm c={c} onClose={close} />}
      {form === 'plan' && <PlanForm c={c} onClose={close} />}
      {voiding && <ReasonModal title={t('a.pay.void.q')} text={t('a.pay.void.d', { amount: egp(voiding.amount_egp, lang), from: day(voiding.covers_from), to: day(voiding.covers_to) })}
        hint={t('a.reason.team')} action={t('a.pay.void')} onClose={close} onSave={(reason) => store.voidPayment(voiding.id, reason)} />}
    </section>
  );
}

/** The numbers behind every "Contact us". */
export function SupportNumbers() {
  const { t } = useI18n();
  const q = useQuery(() => store.support(), []);
  const { busy, error, code, run, setError } = useAction();
  const [typed, setTyped] = useState<Partial<Record<'whatsapp' | 'phone', string>>>({});
  const [saved, setSaved] = useState(false);
  const errId = useId();
  const now = { whatsapp: typed.whatsapp ?? q.data?.whatsapp ?? '', phone: typed.phone ?? q.data?.phone ?? '' };
  const field = (k: 'whatsapp' | 'phone', bad: string) => (
    <Field label={t(`a.support.${k}`)} hint={t(`a.support.${k}.d`)} errorId={code === bad && errId}>
      <input className="input num" type="tel" dir="ltr" value={now[k]} onChange={(e) => { setSaved(false); setTyped({ ...typed, [k]: westernDigits(e.target.value) }); }} />
    </Field>
  );
  return (
    <section className="stack" style={gap(12)}>
      <h2>{t('a.support')}</h2>
      <p className="muted">{t('a.support.d')}</p>
      {q.data === undefined ? (q.error ? <LoadError msg={q.error} retry={q.retry} /> : <Loading rows={1} />) : (
        <form className="stack" style={{ maxWidth: 560 }} noValidate onChange={() => setError(null)} onSubmit={(e) => { e.preventDefault(); setSaved(false); void run(async () => { await store.setSupport(now); setTyped({}); setSaved(true); }); }}>
          <div className="grid-2">{field('whatsapp', 'err.phone')}{field('phone', 'err.call')}</div>
          <Err id={errId} msg={error} />
          <button className="btn btn-ink" style={{ alignSelf: 'flex-start' }} disabled={busy}>{t('a.support.save')}</button>
        </form>
      )}
      {saved && <p className="okay" role="status">{t('a.support.saved')}</p>}
    </section>
  );
}

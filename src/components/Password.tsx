import { useEffect, useId, useState, type ReactNode } from 'react';
import { useI18n } from '../lib/i18n';
import { store, useAction } from '../lib/store';
import { Check } from './Check';
import { ConfirmButton, Err, Icon, Modal } from './ui';

/** A password with a button that shows it, so a new one is typed only once. The button is outside the label: pressing the label must not press it. */
export function PasswordField({ label, value, onChange, fresh = false, hint, errorId }: { label: string; value: string; onChange(v: string): void; fresh?: boolean; hint?: string; errorId?: string | false }) {
  const { t } = useI18n();
  const id = useId(), [shown, setShown] = useState(false);
  return (
    <div className="field">
      <span className="spread" style={{ flexWrap: 'nowrap' }}>
        <label htmlFor={id}>{label}</label>
        <button type="button" className="btn btn-quiet btn-sm" aria-controls={id} onClick={() => setShown(!shown)}>{t(shown ? 'pw.hide' : 'pw.show')}</button>
      </span>
      <input id={id} className="input" dir="ltr" type={shown ? 'text' : 'password'} required minLength={fresh ? 8 : 1} maxLength={fresh ? 72 : undefined} value={value} onChange={(e) => onChange(e.target.value)}
        autoComplete={fresh ? 'new-password' : 'current-password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={errorId ? true : undefined} aria-describedby={errorId || undefined} />
      {(hint || fresh) && <small>{hint ?? t('pw.hint')}</small>}
    </div>
  );
}
/** Tells a password manager whose password this is. */
export const ForAccount = ({ email }: { email: string }) => <input type="email" autoComplete="username" value={email} readOnly hidden />;

/** The sign-in service sends one email a minute to an address. Kept here, so closing the page doesn't start again at 0. */
const next = new Map<string, number>();
const WAIT = 60_000;
export const justSent = (email: string) => { next.set(email.trim().toLowerCase(), Date.now() + WAIT); };
/** Sends an email again, with a wait between tries. check: not inside a form that has the security check already. */
export function SendAgain({ email, send, check }: { email: string; send(email: string): Promise<void>; check?: boolean }) {
  const { t } = useI18n();
  const { busy, error, run } = useAction();
  const [sent, setSent] = useState(false);
  const [, tick] = useState(0);
  const left = Math.ceil(((next.get(email.trim().toLowerCase()) ?? 0) - Date.now()) / 1000);
  const waiting = left > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(timer);
  }, [waiting]);
  return (
    <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
      <div role="status">{sent && <p className="okay">{t('auth.again.sent')}</p>}</div>
      {check && <Check />}
      <Err msg={error} />
      <button type="button" className="btn btn-line btn-block" disabled={busy || waiting} onClick={() => { setSent(false); void run(async () => { await send(email); justSent(email); setSent(true); }); }}>
        {waiting ? t('auth.again.wait', { s: left }) : t('auth.again')}
      </button>
    </div>
  );
}

/** On all account pages: a new password, and signing out everywhere. The demo has neither, and says so. */
export function Security({ email, byProvider, children }: { email?: string; /** Signs in with Google, so there may be no password to type. */ byProvider?: boolean; children?: ReactNode }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ current: '', next: '' });
  const [done, setDone] = useState<{ others: boolean } | null>(null);
  const change = useAction(), all = useAction();
  const errId = useId(), formId = useId();
  const edit = (k: keyof typeof form) => (v: string) => { setForm({ ...form, [k]: v }); change.setError(null); };
  const close = () => { setOpen(false); setForm({ current: '', next: '' }); change.setError(null); };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void change.run(async () => { setDone(await store.changePassword!(form.current, form.next)); setOpen(false); setForm({ current: '', next: '' }); });
  };
  return (
    <section className="panel panel-pad stack" style={{ '--gap': '14px' } as React.CSSProperties}>
      <h2>{t('pw.title')}</h2>
      {!store.changePassword ? <p className="muted">{t('pw.demo')}</p> : <>
        <div role="status">{done && <p className="okay">{t('pw.changed')} {t(done.others ? 'pw.others' : 'pw.othersFailed')}</p>}</div>
        {byProvider && <p>{t('pw.google')}</p>}
        <Err msg={all.error} />
        <div className="row">
          {!byProvider && <button type="button" className="btn btn-line" onClick={() => { setDone(null); setOpen(true); }}>{t('pw.change')}</button>}
          <ConfirmButton className="btn btn-line" disabled={all.busy} question={t('all.title')} detail={t('all.d')} confirmLabel={t('signout')} onConfirm={() => { void all.run(() => store.signOutEverywhere!()); }}
            label={<><Icon name="out" size={18} style={{ transform: lang === 'ar' ? 'scaleX(-1)' : undefined }} />{t('all.button')}</>} />
        </div>
      </>}
      {children}
      <Modal open={open} title={t('pw.change')} onClose={close}
        footer={<><button type="button" className="btn btn-line" onClick={close}>{t('cancel')}</button>
          <button className="btn btn-primary" form={formId} disabled={change.busy}>{t('pw.save')}</button></>}>
        <form id={formId} className="stack" onSubmit={save}>
          <ForAccount email={email ?? ''} />
          <PasswordField label={t('pw.current')} value={form.current} onChange={edit('current')} errorId={change.code === 'err.passwordWrong' && errId} />
          <PasswordField label={t('pw.new')} value={form.next} onChange={edit('next')} fresh errorId={(change.code === 'err.password' || change.code === 'err.passwordSame') && errId} />
          <Check />
          <Err id={errId} msg={change.error} />
        </form>
      </Modal>
    </section>
  );
}

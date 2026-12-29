import { useEffect, useId, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { DemoBar, LangToggle, useAuth } from '../../components/shell';
import { Err, Field, Loading, Logo } from '../../components/ui';
import { useI18n } from '../../lib/i18n';
import { mobileToSave, needsMobile, westernDigits } from '../../lib/logic';
import { store, useAction } from '../../lib/store';

/** Google gives no number. The button is outside when the form is in a dialog, so it has a name. */
export function MobileForm({ id, children, onSaved }: { id?: string; children?(busy: boolean): React.ReactNode; onSaved(): void }) {
  const { t } = useI18n();
  const [phone, setPhone] = useState('');
  const { busy, error, run, setError } = useAction();
  const errId = useId();
  return (
    <form id={id} className="stack" noValidate onSubmit={(e) => { e.preventDefault(); void run(async () => { await store.updateProfile({ phone: mobileToSave(phone) }); onSaved(); }); }}>
      <p>{t('mobile.d')}</p>
      <Field label={t('auth.phone')} errorId={!!error && errId}><input className="input ltr" dir="ltr" type="tel" value={phone} onChange={(e) => { setPhone(westernDigits(e.target.value)); setError(null); }} autoComplete="tel" placeholder="01xxxxxxxxx" enterKeyHint="done" /></Field>
      <Err id={errId} msg={error} />
      {children?.(busy)}
    </form>
  );
}

/** Once, after the first time with Google. */
export default function Mobile() {
  const { t } = useI18n();
  const nav = useNavigate();
  const user = useAuth().user!;
  if (!needsMobile(user)) return <Navigate to="/app" replace />;
  return (
    <>
      <DemoBar />
      <header className="topbar"><div className="topbar-in"><Logo light /><span className="grow" /><LangToggle light /></div></header>
      <main className="page" style={{ maxWidth: 560 }}><section className="panel panel-pad stack">
        <h1>{t('mobile.title')}</h1>
        <MobileForm onSaved={() => nav('/app', { replace: true })}>{(busy) => <>
          <button className="btn btn-primary btn-block" disabled={busy}>{t('mobile.save')}</button>
          <Link className="btn btn-quiet btn-block" to="/app" replace>{t('mobile.later')}</Link>
        </>}</MobileForm>
      </section></main>
    </>
  );
}

/** Where Google sends people back to. It finishes by itself, because this browser asked for it (see link.ts). */
export function Back() {
  const nav = useNavigate();
  const began = useRef(false);
  useEffect(() => {
    if (began.current) return;
    began.current = true;
    void (store.finishWith?.() ?? Promise.resolve(null)).then((r) => {
      const state = r?.problem && { problem: r.problem.message };
      nav(r?.why === 'delete' ? '/app/account/delete' : !r || r.problem ? '/signin' : r.first ? '/mobile' : '/app', { replace: true, state });
    });
  }, [nav]);
  return <div className="page"><Loading /></div>;
}

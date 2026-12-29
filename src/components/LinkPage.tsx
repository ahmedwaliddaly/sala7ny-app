import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { forgetLink, openedLink } from '../lib/link';
import { product } from '../lib/product';
import { store, useAction } from '../lib/store';
import type { SignedIn } from '../lib/store/types';
import { CodeField } from './CodeField';
import { ForAccount, PasswordField } from './Password';
import { DemoBar, LangToggle, useAuth } from './shell';
import { Err, Logo } from './ui';

/** Where a link from one of our emails arrives. Nothing happens before a button is pressed, because anybody can send a link. */
export default function LinkPage() {
  const { t } = useI18n();
  const nav = useNavigate();
  const { user, signOut } = useAuth();
  const [link] = useState(openedLink);
  const [here] = useState(() => store.signedInHere?.() ?? []);
  const [step, setStep] = useState<{ at: 'start' } | { at: 'broken' } | { at: 'password'; email: string; needsCode?: boolean } | { at: 'done'; who: SignedIn; others?: boolean }>({ at: link === 'broken' ? 'broken' : 'start' });
  const [password, setPassword] = useState(''), [digits, setDigits] = useState('');
  const { busy, error, code, run, setError } = useAction();
  const errId = useId();
  useEffect(() => () => store.closeReset?.(), []);
  useEffect(() => { if (code === 'err.codeNeeded') setStep((s) => (s.at === 'password' ? { ...s, needsCode: true } : s)); }, [code]);
  // The service said that this link is over. Trying again can't help.
  useEffect(() => { if (code === 'err.link') { forgetLink(); setStep({ at: 'broken' }); } }, [code]);

  const kind = link && link !== 'broken' ? link.kind : null;
  const signIn = '/signin';
  const home = (who?: SignedIn) => (product === 'customer' ? '/app' : who?.role === 'admin' ? '/admin' : '/center');
  const arrived = (who: SignedIn, others?: boolean) => {
    forgetLink();
    if (product === 'website' && who.role === 'admin') nav('/link?for=admin', { replace: true }); // the page now belongs to that sign-in
    setStep({ at: 'done', who, others });
  };
  const open = () => run(async () => {
    if (!link || link === 'broken') return;
    const who = await store.openLink!(link);
    if (who.role) arrived({ email: who.email, role: who.role }); else { forgetLink(); setStep({ at: 'password', email: who.email, needsCode: who.needsCode }); }
  });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => { const { others, ...who } = await store.setNewPassword!(password, digits || undefined); arrived(who, others); });
  };

  const page = (title: string, body: ReactNode) => (
    <>
      <DemoBar />
      <header className="topbar"><div className="topbar-in"><Logo light /><span className="grow" /><LangToggle light /></div></header>
      <main className="page" style={{ maxWidth: 560 }}><section className="panel panel-pad stack"><h1 style={{ overflowWrap: 'anywhere' }}>{title}</h1>{body}</section></main>
    </>
  );

  if (!store.openLink) return page(t('link.broken'), <><p>{t('link.demo')}</p><Link className="btn btn-primary" to={user ? home() : signIn}>{t(user ? 'link.go' : 'auth.check.back')}</Link></>);
  if (step.at === 'done') {
    return page(t('link.done'), <>
      <p role="status" style={{ overflowWrap: 'anywhere' }}>{t(kind === 'reset' ? 'link.done.reset' : 'link.done.confirm', { email: step.who.email })}</p>
      {step.others !== undefined && <p className="small">{t(step.others ? 'pw.others' : 'pw.othersFailed')}</p>}
      <Link className="btn btn-primary" to={home(step.who)}>{t('link.go')}</Link>
      <button type="button" className="btn btn-quiet" onClick={async () => { await signOut(); nav(signIn); }}>{t('link.notMe')}</button>
    </>);
  }
  if (step.at === 'password') {
    return page(t('link.reset'), <form className="stack" onSubmit={save}>
      <p style={{ overflowWrap: 'anywhere' }}>{t('link.for', { email: step.email })}</p>
      <ForAccount email={step.email} />
      <PasswordField label={t('pw.new')} value={password} onChange={(v) => { setPassword(v); setError(null); }} fresh errorId={(code === 'err.password' || code === 'err.passwordSame') && errId} />
      {step.needsCode && <CodeField value={digits} onChange={(v) => { setDigits(v); setError(null); }} errorId={(code === 'err.code' || code === 'err.codeNeeded') && errId} />}
      <Err id={errId} msg={error} />
      {code === 'err.savedSignIn'
        ? <Link className="btn btn-primary btn-block" to={signIn}>{t('auth.check.back')}</Link>
        : <button className="btn btn-primary btn-block" disabled={busy}>{t('pw.save')}</button>}
    </form>);
  }
  if (step.at === 'broken') {
    return page(t('link.broken'), <>
      <p>{t('link.broken.d')}</p>
      {kind !== 'reset' && <p>{t('link.broken.confirm')}</p>}
      {kind !== 'confirm' && <p>{t('link.broken.reset')}</p>}
      <div className="row">
        {kind !== 'reset' && <Link className="btn btn-primary" to={user ? home() : signIn}>{t(user ? 'link.go' : 'signin')}</Link>}
        {kind !== 'confirm' && !user && <Link className={`btn ${kind ? 'btn-primary' : 'btn-line'}`} to={`${signIn}?forgot=1`}>{t('link.broken.new')}</Link>}
        {kind === 'reset' && user && <Link className="btn btn-primary" to={home()}>{t('link.go')}</Link>}
      </div>
    </>);
  }
  if (!kind) return <Navigate to={user ? home() : signIn} replace />; // reloaded, or opened by hand
  return page(t(`link.${kind}`), <>
    <p>{t(`link.${kind}.d`)}</p>
    {here.length > 0 && <p className="notice" style={{ overflowWrap: 'anywhere' }}>{t('link.here', { email: here.join(' / ') })}</p>}
    <Err msg={error} />
    <button className="btn btn-primary btn-block" disabled={busy} onClick={() => { void open(); }}>{t(`link.${kind}.go`)}</button>
  </>);
}

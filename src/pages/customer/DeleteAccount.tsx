import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Check } from '../../components/Check';
import { ContactUs } from '../../components/ContactUs';
import { ForAccount, PasswordField } from '../../components/Password';
import { ProviderButton } from '../../components/ProviderButton';
import { DemoBar, LangToggle, useAuth } from '../../components/shell';
import { Err, Icon, LoadError, Loading, Logo } from '../../components/ui';
import { errorKey } from '../../lib/errors';
import { fmtDay, useI18n } from '../../lib/i18n';
import { centerName, isOpen, serviceName } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';

export default function DeleteAccount() {
  const { t, lang } = useI18n();
  const nav = useNavigate();
  const user = useAuth().user!;
  const q = useQuery(() => store.myBookings(), []);
  const [password, setPassword] = useState('');
  const { busy, error, code, run, setError } = useAction();
  const errId = useId();
  // Without a password: this person continues with Google again, which comes back to this page.
  const google = user.no_password && store.providers?.includes('google');
  const [shown, setShown] = useState(() => !!google && !!store.shownAgain?.());
  const problem = (useLocation().state as { problem?: string } | null)?.problem;
  useEffect(() => { if (problem) setError(errorKey(problem)); }, [problem, setError]);
  const closing = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => { clearTimeout(closing.current); return () => { closing.current = setTimeout(() => store.closeShown?.(), 0); }; }, []); // later, because React's development mode leaves and comes back at once
  if (q.loading) return <div className="page"><Loading /></div>;
  if (!q.data) return <div className="page"><LoadError msg={q.error ?? t('err.unknown')} retry={q.retry} /></div>;
  const open = q.data.filter((b) => isOpen(b)).sort((a, b) => a.day.localeCompare(b.day));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      try { await store.deleteAccount(google ? null : password); } catch (problem) { setShown(!!store.shownAgain?.()); q.retry(); throw problem; } // a booking may have changed: show the newest
      nav('/deleted', { replace: true });
    });
  };
  return (
    <>
    <div className="band band-compact"><div className="band-in">
      <Link to="/app/account" className="back" style={{ color: '#C9C7E8' }}><Icon name="back" size={18} />{t('back')}</Link>
      <h1>{t('del.title')}</h1>
    </div></div>
    <div className="page stack">
      {open.length > 0 && (
        <section className="stack" role="status" style={{ '--gap': '12px' } as React.CSSProperties}>
          <p className="error">{t('err.openBooking')}</p>
          <div className="list">{open.map((b) => (
            <Link key={b.id} to={`/app/bookings/${b.id}`} className="item item-link">
              <span className="stack" style={{ '--gap': '2px' } as React.CSSProperties}>
                <span className="strong">{serviceName(b, lang)}</span>
                <span className="small muted">{centerName(b.center, lang)} — {fmtDay(b.day, lang)}</span>
              </span>
            </Link>
          ))}</div>
        </section>
      )}
      <section className="panel panel-pad stack">
        <h2>{t('del.gone')}</h2>
        <ul className="stack" style={{ '--gap': '8px', margin: 0, paddingInlineStart: 20 } as React.CSSProperties}><li>{t('del.gone.1')}</li><li>{t('del.gone.2')}</li><li>{t('del.gone.3')}</li></ul>
        <h2>{t('del.stays')}</h2>
        <ul className="stack" style={{ '--gap': '8px', margin: 0, paddingInlineStart: 20 } as React.CSSProperties}><li>{t('del.stays.1')}</li><li>{t('del.stays.2')}</li><li>{t('del.stays.3')}</li></ul>
        <ContactUs />
      </section>
      {open.length === 0 && (
        <form className="panel panel-pad stack" onSubmit={submit}>
          <p className="strong">{t('del.final')}</p>
          {google ? <p>{t(shown ? 'del.google.shown' : 'del.google')}</p> : <><ForAccount email={user.email ?? ''} />
          {user.no_password && <p>{t('pw.google')}</p>}
          <PasswordField label={t('auth.password')} value={password} onChange={(v) => { setPassword(v); setError(null); }} hint={t(store.mode === 'demo' ? 'del.demo' : 'del.password')} errorId={code === 'err.passwordWrong' && errId} />
          <Check /></>}
          <Err id={errId} msg={error} />
          {google && !shown ? <ProviderButton provider="google" disabled={busy} onClick={() => { void run(() => store.startWith!('google', 'delete')); }} />
            : <button className="btn btn-danger btn-block" disabled={busy}>{t('del.go')}</button>}
        </form>
      )}
    </div>
    </>
  );
}

/** Outside the app's own pages: nobody is signed in any more. */
export function Deleted() {
  const { t } = useI18n();
  return (
    <>
      <DemoBar />
      <header className="topbar"><div className="topbar-in"><Logo light /><span className="grow" /><LangToggle light /></div></header>
      <main className="page" style={{ maxWidth: 560 }}>
        <section className="panel panel-pad stack"><h1>{t('del.done')}</h1><p>{t('del.done.d')}</p><Link className="btn btn-line" to="/signin">{t('del.done.go')}</Link></section>
      </main>
    </>
  );
}

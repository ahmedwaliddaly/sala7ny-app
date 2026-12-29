import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Err, Field, Icon, Modal } from '../../components/ui';
import { Security } from '../../components/Password';
import { m, spring } from '../../components/motion';
import { useAuth } from '../../components/shell';
import { useI18n } from '../../lib/i18n';
import { NUMBER_NEEDED, isOpen, profileChanges, westernDigits } from '../../lib/logic';
import { store, useAction } from '../../lib/store';

// Listeners on window run in the order they were added. This one is added on import, so it runs before the router's.
let onBack: ((e: PopStateEvent) => void) | null = null;
window.addEventListener('popstate', (e) => onBack?.(e), true);

/** While `dirty`, holds back links, the back button and closing the tab. `ask` gets the way to carry on. */
function useLeaveGuard(dirty: boolean, ask: (go: () => void) => void) {
  const navigate = useNavigate();
  const askRef = useRef(ask); askRef.current = ask;
  useEffect(() => {
    if (!dirty) return;
    let off = false;
    let restoring = false;
    const here = window.history.state?.idx as number | undefined;

    const onClick = (e: MouseEvent) => {
      if (off || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const href = (e.target as Element).closest?.('a')?.getAttribute('href');
      if (!href?.startsWith('#/')) return;
      e.preventDefault(); e.stopPropagation();
      askRef.current(() => { off = true; navigate(href.slice(1)); });
    };
    // The address has already changed when this fires: put it back before the router notices, then ask.
    onBack = (e) => {
      if (off) return;
      if (restoring) { restoring = false; e.stopImmediatePropagation(); return; }
      const delta = (e.state?.idx ?? NaN) - (here ?? NaN);
      if (!delta) return; // not one of the app's own pages
      e.stopImmediatePropagation();
      restoring = true;
      window.history.go(-delta);
      askRef.current(() => { off = true; window.history.go(delta); });
    };
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('click', onClick, true);
      onBack = null;
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty, navigate]);
}

export default function Account() {
  const { t, lang, setLang } = useI18n();
  const auth = useAuth(), user = auth.user!;
  const [name, setName] = useState(user.full_name);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [saved, setSaved] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const go = useRef<() => void>(() => {});
  const { busy, error, code, run, setError } = useAction();
  const errId = useId();

  const dirty = name.trim() !== user.full_name || phone.trim() !== (user.phone ?? '');
  useLeaveGuard(dirty, (next) => { go.current = next; setLeaving(true); });

  const edit = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { set(e.target.value); setSaved(false); setError(null); };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (user.phone && !phone.trim() && (await store.myBookings()).some((b) => isOpen(b))) throw new Error(NUMBER_NEEDED);
      const patch = profileChanges(user, name, phone);
      await store.updateProfile(patch);
      if (patch.full_name) setName(patch.full_name);
      if (patch.phone) setPhone(patch.phone);
      setSaved(true);
    });
  };

  return (
    <>
    <div className="band band-compact"><div className="band-in"><h1>{t('acct.title')}</h1></div></div>
    <div className="page stack">
      <form className="panel panel-pad stack" onSubmit={save} noValidate>
        <Field label={t('auth.name')} errorId={code === 'err.name' && errId}><input className="input" value={name} onChange={edit(setName)} autoComplete="name" enterKeyHint="done" /></Field>
        <Field label={t('auth.phone')} errorId={(code === 'err.phone' || code === 'err.keepMobile') && errId}><input className="input ltr" dir="ltr" type="tel" value={phone} onChange={edit((v) => setPhone(westernDigits(v)))} autoComplete="tel" enterKeyHint="done" /></Field>
        {user.email && (
          <div className="field">
            <span>{t('auth.email')}</span>
            <div className="account-email"><bdi dir="ltr">{user.email}</bdi></div>
            <small>{t('acct.emailNote')}</small>
          </div>
        )}
        <Err id={errId} msg={error} />
        <div role="status">{saved && !dirty && <p className="okay">{t('acct.saved')}</p>}</div>
        <button className="btn btn-primary btn-block" disabled={busy || !dirty}>{t('acct.save')}</button>
      </form>

      <section className="panel panel-pad stack" style={{ '--gap': '12px' } as React.CSSProperties}>
        <h2 id="acct-lang">{t('acct.language')}</h2>
        <div className="segmented" role="group" aria-labelledby="acct-lang">
          {([['ar', 'العربية'], ['en', 'English']] as const).map(([l, label]) => (
            <button key={l} type="button" className="chip" lang={l} aria-pressed={lang === l} onClick={() => setLang(l)}>
              {lang === l && <m.span layoutId="acct-lang" className="chip-bg" transition={spring} />}
              {label}
            </button>
          ))}
        </div>
      </section>

      <Security email={user.email} byProvider={user.no_password} />

      <button type="button" className="btn btn-danger btn-block" onClick={() => setSigningOut(true)}><Icon name="out" size={20} style={{ transform: lang === 'ar' ? 'scaleX(-1)' : undefined }} />{t('signout')}</button>
      <Link className="btn btn-quiet btn-block" to="/app/account/delete">{t('acct.delete')}</Link>

      <Modal open={leaving} title={t('acct.leave')} onClose={() => setLeaving(false)}
        footer={<><button className="btn btn-line" onClick={() => setLeaving(false)}>{t('acct.keep')}</button>
          <button className="btn btn-danger" onClick={() => { setLeaving(false); go.current(); }}>{t('acct.discard')}</button></>}>
        <p>{t('acct.unsaved')}</p>
      </Modal>
      <Modal open={signingOut} title={t('acct.signout')} onClose={() => setSigningOut(false)}
        footer={<><button className="btn btn-line" onClick={() => setSigningOut(false)}>{t('cancel')}</button>
          <button className="btn btn-danger" disabled={busy} onClick={() => { setSigningOut(false); void run(auth.signOut); }}>{t('signout')}</button></>}>
        <p>{t(dirty ? 'acct.unsaved' : 'acct.signout.d')}</p>
      </Modal>
    </div>
    </>
  );
}

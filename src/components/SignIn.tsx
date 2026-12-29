import { useEffect, useId, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { m, spring } from './motion';
import { Check } from './Check';
import { SendAgain, justSent } from './Password';
import { ProviderButton } from './ProviderButton';
import { DemoBar, LangToggle } from './shell';
import { Err, Field, Icon, Logo } from './ui';
import { errorKey } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { mobileToSave, nameToSave, westernDigits } from '../lib/logic';
import { appUrl, sharedDemo } from '../lib/product';
import { store, useAction } from '../lib/store';
import type { Role } from '../lib/types';

/** One form for both products. The product decides the role, so nobody picks one. Admins can only sign in. */
export default function SignIn({ role, onSignedIn }: { role: Role; onSignedIn?(): void }) {
  const { t, lang } = useI18n();
  const ar = lang === 'ar';
  const [params] = useSearchParams();
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>(params.get('forgot') ? 'forgot' : params.get('as') === 'center' ? 'up' : 'in');
  const [form, setForm] = useState({ email: '', password: '', full_name: '', phone: '' });
  const [sentTo, setSentTo] = useState('');
  const forgot = mode === 'forgot';
  const { busy, error, code, run, setError } = useAction();
  /** Coming back from Google without a sign-in lands here again, with the reason. */
  const away = useAction(), { setError: setAway } = away, problem = (useLocation().state as { problem?: string } | null)?.problem;
  useEffect(() => { if (problem) setAway(errorKey(problem)); }, [problem, setAway]);
  const errId = useId();
  const wrong = (...codes: (typeof code)[]) => !!code && codes.includes(code) && errId;
  const turn = (to: typeof mode) => { setMode(to); setError(null); setAway(null); };
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: k === 'phone' ? westernDigits(e.target.value) : e.target.value });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      // The same answer whether the email has an account or not.
      if (forgot) { await store.sendReset!(form.email); justSent(form.email); setSentTo(form.email.trim()); }
      else if (mode === 'in') { await store.signIn(form.email, form.password); onSignedIn?.(); }
      else if (role !== 'admin') {
        await store.signUp({ ...form, full_name: nameToSave(form.full_name), phone: mobileToSave(form.phone), role });
        // No session after sign-up means the email has to be confirmed first.
        if (!(await store.currentUser())) { justSent(form.email); setSentTo(form.email.trim()); }
      }
    });
  };
  const personas = store.personas().filter((p) => p.role === role);
  const icon = (r: string) => (r === 'center' ? 'wrench' : r === 'admin' ? 'shield' : 'car') as 'wrench' | 'shield' | 'car';

  return (
    <>
      <DemoBar />
      <div className="band">
        <header className="topbar" style={{ background: 'transparent', backdropFilter: 'none', position: 'relative' }}>
          <div className="topbar-in"><Link to="/" style={{ textDecoration: 'none' }}><Logo light /></Link><span className="grow" /><LangToggle light /></div>
        </header>
        <div className="band-in" style={{ paddingTop: 8, paddingBottom: 96 }}>
          <h1 style={{ fontSize: 'clamp(1.8rem, 1.3rem + 2vw, 2.6rem)' }}>{forgot ? t('auth.forgot.title') : mode === 'in' ? (ar ? 'أهلًا بيك تاني' : 'Welcome back') : t('auth.create')}</h1>
          <p className="lede" style={{ marginTop: 8 }}>{role === 'customer' ? t('auth.sub.customer') : role === 'center' ? t('auth.sub.center') : t('auth.sub.admin')}</p>
        </div>
      </div>

      <main className="page" style={{ marginTop: -72, position: 'relative', zIndex: 2, paddingTop: 0, display: 'grid', gridTemplateColumns: personas.length ? 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))' : 'minmax(0, 480px)', gap: 24, alignItems: 'start' }}>
        {sentTo ? (
          <section className="panel panel-pad stack" role="status" style={{ padding: 26 }}>
            <h2>{t('auth.check')}</h2>
            <p style={{ overflowWrap: 'anywhere' }}>{t(forgot ? 'auth.forgot.sent' : 'auth.check.d', { email: sentTo })}</p>
            <SendAgain check email={sentTo} send={(email) => (forgot ? store.sendReset! : store.resendConfirm!)(email)} />
            <button className="btn btn-line" onClick={() => { setSentTo(''); setMode('in'); setForm({ ...form, password: '' }); }}>{t('auth.check.back')}</button>
          </section>
        ) : forgot ? (
          <form className="panel panel-pad stack" onSubmit={submit} style={{ '--gap': '16px', padding: 26 } as React.CSSProperties}>
            {store.sendReset ? <>
              <p>{t('auth.forgot.d')}</p>
              <Field label={t('auth.email')} errorId={wrong('err.email')}><input className="input ltr" dir="ltr" type="email" required value={form.email} onChange={(e) => { set('email')(e); setError(null); }} autoComplete="username" /></Field>
              <Check />
              <Err id={errId} msg={error} />
              <button className="btn btn-primary btn-block" disabled={busy}>{t('auth.forgot.send')}</button>
            </> : <p>{t('auth.forgot.demo')}</p>}
            <button type="button" className="btn btn-line btn-block" onClick={() => turn('in')}>{t('auth.check.back')}</button>
          </form>
        ) : <m.form className="panel panel-pad stack" onSubmit={submit} onChange={() => { setError(null); setAway(null); }} style={{ '--gap': '16px', padding: 26 } as React.CSSProperties}
          initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
          {role !== 'admin' && <div className="chips" role="tablist" style={{ background: 'var(--paper)', padding: 4, borderRadius: 999, gap: 0 }}>
            {(['in', 'up'] as const).map((md) => (
              <button key={md} type="button" role="tab" aria-selected={mode === md} className="chip" aria-pressed={mode === md}
                style={{ flex: 1, justifyContent: 'center', border: 0, background: 'transparent' }} onClick={() => turn(md)}>
                {mode === md && <m.span layoutId="auth-tab" className="chip-bg" transition={spring} />}
                {md === 'in' ? t('signin') : t('auth.create')}
              </button>
            ))}
          </div>}
          {role === 'customer' && store.providers && <>
            {store.providers.map((p) => <ProviderButton key={p} provider={p} disabled={away.busy || busy} onClick={() => { setError(null); void away.run(() => store.startWith!(p, 'in')); }} />)}
            <Err msg={away.error} />
            <p className="small muted" style={{ textAlign: 'center' }}>{t('google.or')}</p>
          </>}

          <AnimatePresence initial={false}>
            {mode === 'up' && (
              <m.div key="up" className="stack" style={{ '--gap': '16px', overflow: 'hidden' } as React.CSSProperties}
                initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={spring}>
                <div className="grid-2">
                  <Field label={t('auth.name')} errorId={wrong('err.name')}><input className="input" required value={form.full_name} onChange={set('full_name')} autoComplete="name" /></Field>
                  <Field label={t('auth.phone')} errorId={wrong('err.phone')}><input className="input ltr" dir="ltr" required value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" placeholder="01xxxxxxxxx" /></Field>
                </div>
              </m.div>
            )}
          </AnimatePresence>
          <Field label={t('auth.email')} errorId={wrong('err.email', 'err.emailUsed', 'err.emailConfirm', 'err.login')}><input className="input ltr" dir="ltr" type="email" required value={form.email} onChange={set('email')} autoComplete="email" /></Field>
          <Field label={t('auth.password')} errorId={wrong('err.password', 'err.login')} hint={mode === 'up' ? (ar ? '8 حروف على الأقل' : 'At least 8 characters') : undefined}>
            <input className="input" type="password" required minLength={mode === 'up' ? 8 : 1} value={form.password} onChange={set('password')} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} />
          </Field>
          <Check />
          <Err id={errId} msg={error} />
          {code === 'err.emailConfirm' && store.resendConfirm && <SendAgain email={form.email} send={store.resendConfirm} />}
          <button className="btn btn-primary btn-block" disabled={busy}>{mode === 'in' ? t('signin') : t('auth.create')}</button>
          {mode === 'in' && <button type="button" className="btn btn-quiet btn-block" onClick={() => turn('forgot')}>{t('auth.forgot')}</button>}
          {role !== 'admin' && <button type="button" className="btn btn-quiet btn-block" onClick={() => turn(mode === 'in' ? 'up' : 'in')}>
            {mode === 'in' ? t('auth.new') : t('auth.have')}
          </button>}
          {role === 'center' && <a className="small muted" style={{ textAlign: 'center' }} href={appUrl()}>{t('auth.toApp')}</a>}
        </m.form>}

        {personas.length > 0 && (
          <m.section className="panel panel-pad stack" style={{ '--gap': '14px', padding: 26 } as React.CSSProperties}
            initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.08 }}>
            <div className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
              <h2>{t('auth.demo')}</h2>
              <p className="muted small">{t(sharedDemo ? 'shared.signin' : 'auth.demo.d')}</p>
            </div>
            <div className="list" style={{ boxShadow: 'none', border: '1.5px solid var(--line)' }}>
              {personas.map((p) => (
                <button key={p.id} className="item item-link" style={{ width: '100%', border: 0, background: 'none', cursor: 'pointer', textAlign: 'start' }}
                  onClick={() => run(() => store.signInAs(p.id))}>
                  <span style={{ width: 42, height: 42, borderRadius: 14, background: p.role === 'center' ? 'var(--orange-soft)' : p.role === 'admin' ? 'var(--stamp-soft)' : 'var(--ink-soft)', color: p.role === 'center' ? 'var(--orange-ink)' : p.role === 'admin' ? 'var(--stamp)' : 'var(--night-3)', display: 'grid', placeItems: 'center', flex: '0 0 auto' }}>
                    <Icon name={icon(p.role)} size={20} />
                  </span>
                  <span className="grow stack" style={{ '--gap': '0px' } as React.CSSProperties}>
                    <span className="strong">{ar ? p.label_ar : p.label}</span>
                    <span className="small muted">{ar ? p.detail_ar : p.detail}</span>
                  </span>
                  <Icon name="chev" size={18} className="muted" style={{ transform: ar ? 'scaleX(-1)' : undefined }} />
                </button>
              ))}
            </div>
          </m.section>
        )}
      </main>
    </>
  );
}

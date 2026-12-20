import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { DemoBar, LangToggle, homeFor } from '../App';
import { Err, Field, Icon, Logo } from '../components/ui';
import { m, spring } from '../components/motion';
import { useI18n } from '../lib/i18n';
import { store, useAction } from '../lib/store';

export default function SignIn() {
  const { t, lang } = useI18n();
  const ar = lang === 'ar';
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [mode, setMode] = useState<'in' | 'up'>(params.get('as') === 'center' ? 'up' : 'in');
  const [role, setRole] = useState<'customer' | 'center'>(params.get('as') === 'center' ? 'center' : 'customer');
  const [form, setForm] = useState({ email: '', password: '', full_name: '', phone: '' });
  const { busy, error, run } = useAction();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const go = async () => {
    const u = await store.currentUser();
    nav(homeFor(u?.role), { replace: true });
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (mode === 'in') await store.signIn(form.email, form.password);
      else await store.signUp({ ...form, role });
      await go();
    });
  };
  const personas = store.personas();
  const icon = (r: string) => (r === 'center' ? 'wrench' : r === 'admin' ? 'shield' : 'car') as 'wrench' | 'shield' | 'car';

  return (
    <>
      <DemoBar />
      <div className="band">
        <header className="topbar" style={{ background: 'transparent', backdropFilter: 'none', position: 'relative' }}>
          <div className="topbar-in"><Link to="/" style={{ textDecoration: 'none' }}><Logo light /></Link><span className="grow" /><LangToggle light /></div>
        </header>
        <div className="band-in" style={{ paddingTop: 8, paddingBottom: 96 }}>
          <h1 style={{ fontSize: 'clamp(1.8rem, 1.3rem + 2vw, 2.6rem)' }}>{mode === 'in' ? (ar ? 'أهلًا بيك تاني' : 'Welcome back') : t('auth.create')}</h1>
          <p className="lede" style={{ marginTop: 8 }}>{ar ? 'عربيتك، أسعارها، ودفتر صيانتها في مكان واحد.' : 'Your car, its prices and its service book in one place.'}</p>
        </div>
      </div>

      <main className="page" style={{ marginTop: -72, position: 'relative', zIndex: 2, paddingTop: 0, display: 'grid', gridTemplateColumns: personas.length ? 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))' : 'minmax(0, 480px)', gap: 24, alignItems: 'start' }}>
        <m.form className="panel panel-pad stack" onSubmit={submit} style={{ '--gap': '16px', padding: 26 } as React.CSSProperties}
          initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
          <div className="chips" role="tablist" style={{ background: 'var(--paper)', padding: 4, borderRadius: 999, gap: 0 }}>
            {(['in', 'up'] as const).map((md) => (
              <button key={md} type="button" role="tab" aria-selected={mode === md} className="chip" aria-pressed={mode === md}
                style={{ flex: 1, justifyContent: 'center', border: 0, background: 'transparent' }} onClick={() => setMode(md)}>
                {mode === md && <m.span layoutId="auth-tab" className="chip-bg" transition={spring} />}
                {md === 'in' ? t('signin') : t('auth.create')}
              </button>
            ))}
          </div>

          <AnimatePresence initial={false}>
            {mode === 'up' && (
              <m.div key="up" className="stack" style={{ '--gap': '16px', overflow: 'hidden' } as React.CSSProperties}
                initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={spring}>
                <div className="choices" role="group" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  {(['customer', 'center'] as const).map((r) => (
                    <button type="button" key={r} className="choice" aria-pressed={role === r} onClick={() => setRole(r)} style={{ alignItems: 'flex-start', gap: 8 }}>
                      <Icon name={r === 'customer' ? 'car' : 'wrench'} size={24} style={{ color: role === r ? 'var(--orange)' : 'var(--muted)' }} />
                      <span className="strong">{t(r === 'customer' ? 'auth.as.customer' : 'auth.as.center')}</span>
                      {role === r && <m.span className="tick" layoutId="role-tick" transition={spring}><Icon name="check" size={14} strokeWidth={3} /></m.span>}
                    </button>
                  ))}
                </div>
                <div className="grid-2">
                  <Field label={t('auth.name')}><input className="input" required value={form.full_name} onChange={set('full_name')} autoComplete="name" /></Field>
                  <Field label={t('auth.phone')}><input className="input" required value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" placeholder="01xxxxxxxxx" /></Field>
                </div>
              </m.div>
            )}
          </AnimatePresence>
          <Field label={t('auth.email')}><input className="input" type="email" required value={form.email} onChange={set('email')} autoComplete="email" /></Field>
          <Field label={t('auth.password')} hint={mode === 'up' ? (ar ? '8 حروف على الأقل' : 'At least 8 characters') : undefined}>
            <input className="input" type="password" required minLength={mode === 'up' ? 8 : 1} value={form.password} onChange={set('password')} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} />
          </Field>
          <Err msg={error} />
          <button className="btn btn-primary btn-block" disabled={busy}>{mode === 'in' ? t('signin') : t('auth.create')}</button>
          <button type="button" className="btn btn-quiet btn-block" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
            {mode === 'in' ? t('auth.new') : t('auth.have')}
          </button>
        </m.form>

        {personas.length > 0 && (
          <m.section className="panel panel-pad stack" style={{ '--gap': '14px', padding: 26 } as React.CSSProperties}
            initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.08 }}>
            <div className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
              <h2>{t('auth.demo')}</h2>
              <p className="muted small">{t('auth.demo.d')}</p>
            </div>
            <div className="list" style={{ boxShadow: 'none', border: '1.5px solid var(--line)' }}>
              {personas.map((p) => (
                <button key={p.id} className="item item-link" style={{ width: '100%', border: 0, background: 'none', cursor: 'pointer', textAlign: 'start' }}
                  onClick={() => run(async () => { await store.signInAs(p.id); await go(); })}>
                  <span style={{ width: 42, height: 42, borderRadius: 14, background: p.role === 'center' ? 'var(--orange-soft)' : p.role === 'admin' ? 'var(--stamp-soft)' : 'var(--ink-soft)', color: p.role === 'center' ? 'var(--orange-ink)' : p.role === 'admin' ? 'var(--stamp)' : 'var(--night-3)', display: 'grid', placeItems: 'center', flex: '0 0 auto' }}>
                    <Icon name={icon(p.role)} size={20} />
                  </span>
                  <span className="grow stack" style={{ '--gap': '0px' } as React.CSSProperties}>
                    <span className="strong">{p.label}</span>
                    <span className="small muted">{p.detail}</span>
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

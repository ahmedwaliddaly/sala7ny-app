import { useId, useState, type ReactNode } from 'react';
import { CodeField } from '../../components/CodeField';
import { useAuth } from '../../components/shell';
import { Err, LoadError, Loading } from '../../components/ui';
import { useI18n } from '../../lib/i18n';
import { store, useAction, useQuery } from '../../lib/store';
import { AdminBar } from './AdminBar';

/** Nothing of the admin page is loaded before the 6 digits are typed. The database refuses it too: this only shows what to do. The demo has no second step. */
export default function TwoStep({ children }: { children: ReactNode }) {
  return store.secondStep ? <Gate>{children}</Gate> : <>{children}</>;
}

function Gate({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const step = useQuery(() => store.secondStep!(), []);
  if (step.data === 'done') return <>{children}</>;
  return (
    <>
      <AdminBar />
      <main className="page" style={{ maxWidth: 560 }}>
        {!step.data ? (step.error ? <LoadError msg={step.error} retry={step.retry} /> : <Loading rows={2} />) : (
          <section className="panel panel-pad stack">
            {step.data === 'code' ? <Code /> : <SetUp />}
            <p className="small muted" style={{ overflowWrap: 'anywhere' }}>{t('a.two.as', { email: user?.email ?? '' })}</p>
          </section>
        )}
      </main>
    </>
  );
}

/** At each new sign-in. */
function Code() {
  const { t } = useI18n();
  return (
    <>
      <h1>{t('a.two.code')}</h1>
      <p>{t('a.two.code.d')}</p>
      <Digits />
      <p className="small muted">{t('a.two.clock')}</p>
      <p className="small muted">{t('a.two.lost')}</p>
    </>
  );
}

function Digits({ setup, onGone }: { setup?: string; onGone?(): void }) {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const { busy, error, code: why, run, setError } = useAction();
  const errId = useId();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      try { await store.finishSecondStep!(code, setup); } catch (problem) { if ((problem as Error).message === 'This QR code does not work any more') onGone?.(); throw problem; }
    });
  };
  return (
    <form className="stack" onSubmit={submit}>
      <CodeField value={code} onChange={(v) => { setCode(v); setError(null); }} errorId={why === 'err.code' && errId} />
      <Err id={errId} msg={error} />
      <button className="btn btn-primary btn-block" disabled={busy}>{t('a.two.go')}</button>
    </form>
  );
}

/** The first time. A button starts it, so opening this page again and again makes nothing in the sign-in service. */
function SetUp() {
  const { t } = useI18n();
  const [made, setMade] = useState<{ id: string; picture: string; secret: string } | null>(null);
  const [gone, setGone] = useState(false);
  const { busy, error, run } = useAction();
  const start = () => { setGone(false); void run(async () => { setMade(null); setMade(await store.startSecondStep!()); }); };
  return (
    <>
      <h1>{t('a.two.set')}</h1>
      <p>{t('a.two.set.d')}</p>
      {!made || gone ? <>
        <p>{t('a.two.set.app')}</p>
        <Err msg={error ?? (gone ? t('err.codeGone') : null)} />
        <button className="btn btn-primary btn-block" disabled={busy} onClick={start}>{t('a.two.set.show')}</button>
      </> : <>
        <p className="strong">{t('a.two.scan')}</p>
        <img src={made.picture} alt={t('a.two.qr')} width={200} height={200} style={{ background: '#fff', border: '1.5px solid var(--line)', borderRadius: 14, padding: 10, alignSelf: 'center' }} />
        <p>{t('a.two.secret')} <code dir="ltr" style={{ display: 'block', marginTop: 6, fontWeight: 600, overflowWrap: 'anywhere', userSelect: 'all' }}>{made.secret.replace(/(.{4})(?=.)/g, '$1 ')}</code></p>
        <p className="small muted">{t('a.two.old')}</p>
        <Digits key={made.id} setup={made.id} onGone={() => setGone(true)} />
        <p className="small muted">{t('a.two.clock')}</p>
        <button className="btn btn-quiet btn-block" disabled={busy} onClick={start}>{t('a.two.again')}</button>
      </>}
    </>
  );
}

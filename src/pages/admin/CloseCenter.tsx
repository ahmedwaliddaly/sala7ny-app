import { useId, useState } from 'react';
import { Check } from '../../components/Check';
import { CodeField } from '../../components/CodeField';
import { ForAccount, PasswordField } from '../../components/Password';
import { useAuth } from '../../components/shell';
import { Err, Field, Modal } from '../../components/ui';
import { useI18n } from '../../lib/i18n';
import { centerName } from '../../lib/logic';
import { store, useAction } from '../../lib/store';
import type { Center } from '../../lib/types';

/** For good. Only for a center that takes no bookings now. */
export function CloseCenter({ c }: { c: Center }) {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(''), [password, setPassword] = useState(''), [digits, setDigits] = useState('');
  const { busy, error, code, run, setError } = useAction();
  const formId = useId(), errId = useId();
  if (c.closed_at || c.status === 'approved') return null;
  const close = () => { setOpen(false); setName(''); setPassword(''); setDigits(''); setError(null); };
  return (
    <>
      <div className="admin-actions"><button className="btn btn-danger btn-sm" onClick={() => setOpen(true)}>{t('a.close')}</button></div>
      <Modal open={open} title={t('a.close.q', { center: centerName(c, lang) })} onClose={() => { if (!busy) close(); }}
        footer={<><button type="button" className="btn btn-line" disabled={busy} onClick={close}>{t('cancel')}</button>
          <button className="btn btn-danger" form={formId} disabled={busy}>{t('a.close')}</button></>}>
        <form id={formId} className="stack" onSubmit={(e) => { e.preventDefault(); void run(() => store.closeCenter(c.id, name, password, digits)); }}>
          <ul className="stack" style={{ '--gap': '8px', margin: 0, paddingInlineStart: 20 } as React.CSSProperties}>
            <li>{t('a.close.1')}</li><li>{t('a.close.2')}</li><li>{t('a.close.3')}</li><li>{t('a.close.4')}</li>
          </ul>
          <p className="strong">{t('a.close.final')}</p>
          <Field label={t('a.close.name', { name: centerName(c, lang) })} errorId={code === 'err.closeName' && errId}><input className="input" dir="auto" required autoComplete="off" value={name} onChange={(e) => { setName(e.target.value); setError(null); }} /></Field>
          <ForAccount email={user?.email ?? ''} />
          <PasswordField label={t('a.close.password')} value={password} onChange={(v) => { setPassword(v); setError(null); }} errorId={code === 'err.passwordWrong' && errId} />
          {store.secondStep && <CodeField value={digits} onChange={(v) => { setDigits(v); setError(null); }} errorId={code === 'err.code' && errId} />}
          <Check />
          <Err id={errId} msg={error} />
        </form>
      </Modal>
    </>
  );
}

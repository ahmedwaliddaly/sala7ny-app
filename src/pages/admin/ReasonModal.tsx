import { useState, type ReactNode } from 'react';
import { Err, Field, Modal } from '../../components/ui';
import { useI18n } from '../../lib/i18n';
import { useAction } from '../../lib/store';

/** A question that needs a reason. A failure stays in the question. children: other fields, above the reason. */
export function ReasonModal({ title, text, hint, action, safe, children, onClose, onSave }: {
  title: string; text: string; hint: string; action: string; /** Nothing is taken away, so the button is not red. */ safe?: boolean; children?: ReactNode; onClose(): void; onSave(reason: string): Promise<void>;
}) {
  const { t } = useI18n();
  const { busy, error, run, setError } = useAction();
  const [reason, setReason] = useState('');
  return (
    <Modal open onClose={onClose} title={title}
      footer={<><button className="btn btn-line" onClick={onClose}>{t('cancel')}</button>
        <button className={`btn ${safe ? 'btn-primary' : 'btn-danger'}`} disabled={busy} onClick={() => run(async () => { await onSave(reason); onClose(); })}>{action}</button></>}>
      <div className="stack" onChange={() => setError(null)}>
        <p>{text}</p>
        {children}
        <Field label={t('a.reason')} hint={hint}><textarea className="textarea" dir="auto" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Err msg={error} />
      </div>
    </Modal>
  );
}

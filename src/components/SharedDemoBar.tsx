// Development only (npm run dev:shared).
import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { store, useAction } from '../lib/store';
import { Err, Modal } from './ui';

/** The demo bar when several devices share the data: a reset asks first, and a lost connection is always in view. */
export function SharedDemoBar() {
  const { t } = useI18n();
  const { busy, error, run, setError } = useAction();
  const [asking, setAsking] = useState(false);
  const isOffline = () => !!(store as { offline?: boolean }).offline;
  const [offline, setOffline] = useState(isOffline);
  useEffect(() => { setOffline(isOffline()); return store.subscribe(() => setOffline(isOffline())); }, []);
  const close = () => { setAsking(false); setError(null); };
  return (
    <div className="demo-bar">
      <div className="demo-bar-in">
        <span>{t('shared.banner')}</span>
        <button onClick={() => setAsking(true)}>{t('demo.reset')}</button>
      </div>
      {offline && <p className="error" role="alert" style={{ position: 'fixed', insetInline: 12, top: 'calc(12px + env(safe-area-inset-top))', zIndex: 200, boxShadow: 'var(--shadow-2, 0 10px 30px rgba(23, 20, 63, .3))' }}>{t('shared.offline')}</p>}
      <Modal open={asking} onClose={close} title={t('shared.reset.q')}
        footer={<><button className="btn btn-line" onClick={close}>{t('cancel')}</button>
          <button className="btn btn-danger" disabled={busy} onClick={() => run(async () => { await store.resetDemo(); close(); })}>{t('shared.reset.yes')}</button></>}>
        <div className="stack"><p>{t('shared.reset.d')}</p><Err msg={error} /></div>
      </Modal>
    </div>
  );
}

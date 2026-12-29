import { useEffect, useId, useRef, useState } from 'react';
import { HumanCheck, siteKey, type CheckState } from '../lib/captcha';
import { useI18n } from '../lib/i18n';
import { store } from '../lib/store';
import { Err } from './ui';

/** Stands in every form that signs in, signs up, asks for an email or asks for the password again. Shows nothing when the check is off. */
export function Check() { return siteKey && store.mode !== 'demo' ? <Shown /> : null; }

function Shown() {
  const { t, lang } = useI18n();
  const box = useRef<HTMLDivElement>(null), check = useRef<HumanCheck>();
  const [now, setNow] = useState<{ state: CheckState; code?: string }>({ state: 'working' });
  const label = useId();
  // Another language needs a new one. What was typed is in the form, so it stays.
  useEffect(() => { const c = check.current = new HumanCheck(box.current!, lang, (state, code) => setNow({ state, code })); return () => c.close(); }, [lang]);
  const failed = now.state === 'failed';
  return (
    <div className="stack" role="group" aria-labelledby={label} style={{ '--gap': '8px' } as React.CSSProperties}>
      <span id={label} className="sr-only">{t('check.label')}</span>
      <div ref={box} style={{ minHeight: failed ? 0 : 65 }} />
      <p className="small muted" role="status">{failed ? '' : t(`check.${now.state as 'working' | 'ask' | 'ready'}`)}</p>
      <Err msg={failed ? t('check.failed') + (now.code ? ` (${now.code})` : '') : null} />
      {failed && <button type="button" className="btn btn-line" onClick={() => check.current?.start()}>{t('check.again')}</button>}
    </div>
  );
}

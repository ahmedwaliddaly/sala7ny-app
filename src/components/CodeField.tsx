import { useI18n } from '../lib/i18n';
import { westernDigits } from '../lib/logic';
import { Field } from './ui';

/** The 6 digits from the app on an admin's phone. */
export function CodeField({ value, onChange, errorId }: { value: string; onChange(v: string): void; errorId?: string | false }) {
  const { t } = useI18n();
  return (
    <Field label={t('code.label')} hint={t('code.hint')} errorId={errorId}>
      <input className="input ltr" dir="ltr" required pattern="[0-9]{6}" title={t('code.label')} inputMode="numeric" autoComplete="one-time-code" value={value} onChange={(e) => onChange(westernDigits(e.target.value).replace(/\D/g, '').slice(0, 6))} />
    </Field>
  );
}

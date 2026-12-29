import type { ReactNode } from 'react';
import { fmtDay, useI18n } from '../../lib/i18n';
import { billing, egp } from '../../lib/logic';
import type { CenterBilling, Payment } from '../../lib/types';

const DATE = { day: 'numeric', month: 'short', year: 'numeric' } as const;

/** Trial, paid, due soon or overdue, with the day it is about. Used by the admin too. */
export function BillingState({ c }: { c: CenterBilling }) {
  const { t, lang } = useI18n();
  const { state, until } = billing(c);
  return (
    <>
      <span className={state === 'overdue' ? 'strong due-overdue' : state === 'due_soon' ? 'strong due-soon' : undefined}>{t(`bill.${state}`)}</span>
      {until && <div className="muted">{t('bill.until', { date: fmtDay(until, lang, DATE) })}</div>}
    </>
  );
}

/** What was paid outside the app. A voided payment stays in the list. The note and the reason arrive only for our team. */
export function PaymentList({ payments, action }: { payments: Payment[]; action?(p: Payment): ReactNode }) {
  const { t, lang } = useI18n();
  if (!payments.length) return <p className="small muted">{t('pay.none')}</p>;
  const day = (d: string) => fmtDay(d, lang, DATE);
  return (
    <ul className="list" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
      {payments.map((p) => (
        <li key={p.id} className="item" style={{ alignItems: 'flex-start' }} data-payment={p.id}>
          <div className="grow small">
            <div className="row" style={{ '--gap': '8px' } as React.CSSProperties}>
              <span className="strong" style={p.voided_at ? { textDecoration: 'line-through' } : undefined}>{egp(p.amount_egp, lang)}</span>
              {p.voided_at && <span className="strong due-overdue">{t('pay.voided')}</span>}
            </div>
            <div>{t('pay.covers', { from: day(p.covers_from), to: day(p.covers_to) })}</div>
            <div className="muted">{t('pay.on', { date: day(p.paid_on), method: t(`pay.${p.method}`) })}</div>
            {p.reference && <div className="muted">{t('pay.ref')}: <bdi>{p.reference}</bdi></div>}
            {p.note && <div dir="auto">{p.note}</div>}
            {p.void_reason && <div className="muted">{t('a.reason')}: <bdi>{p.void_reason}</bdi></div>}
          </div>
          {!p.voided_at && action?.(p)}
        </li>
      ))}
    </ul>
  );
}

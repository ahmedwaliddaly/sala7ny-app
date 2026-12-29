import { fmtDay, useI18n } from '../lib/i18n';
import { num, type Due } from '../lib/logic';

/** "200 km over (due at 68,200 km)" when overdue: only what is late. Otherwise "by 12 Jan 2027 (20 days) or 900 km left (due at 32,100 km)", the deciding reason first. */
export function useDueText() {
  const { t, lang } = useI18n();
  return (d: Due) => {
    if (!d.record) return '';
    const at = num(d.record.next_service_km ?? 0, lang);
    if (d.state === 'overdue') {
      const late = [
        d.kmLeft != null && d.kmLeft < 0 && t('due.kmOver', { n: num(-d.kmLeft, lang), km: at }),
        d.daysLeft != null && d.daysLeft < 0 && t('due.daysLate', { n: num(-d.daysLeft, lang) }),
      ].filter(Boolean);
      return late.join(lang === 'ar' ? ' و' : ' and ');
    }
    const datePart = d.record.next_service_date
      ? `${t('due.by', { date: fmtDay(d.record.next_service_date, lang, { day: 'numeric', month: 'short', year: 'numeric' }) })}${d.daysLeft! <= 60 ? ` (${d.daysLeft === 0 ? t('b.today') : t('due.days', { n: d.daysLeft! })})` : ''}`
      : null;
    const kmPart = d.kmLeft != null ? `${t('due.kmLeft', { n: num(d.kmLeft, lang) })} (${t('due.at', { n: at })})`
      : d.record.next_service_km ? t('due.at', { n: at }) : null;
    const kmDecides = d.kmLeft != null && d.state === 'soon' && d.kmLeft <= 1000 && (d.daysLeft == null || d.daysLeft > 30);
    const parts = (kmDecides ? [kmPart, datePart] : [datePart, kmPart]).filter(Boolean);
    return parts.join(` ${t('due.or')} `);
  };
}

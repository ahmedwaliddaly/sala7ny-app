import { fmtDay, useI18n } from '../lib/i18n';
import { km, type Due } from '../lib/logic';

/** "200 km over (due at 68,200 km) or by 22 Aug 2027" – the deciding reason first. */
export function useDueText() {
  const { t, lang } = useI18n();
  return (d: Due) => {
    if (!d.record) return '';
    const datePart = d.record.next_service_date
      ? (d.daysLeft! < 0 ? t('due.daysAgo', { n: -d.daysLeft! })
        : `${t('due.by', { date: fmtDay(d.record.next_service_date, lang, { day: 'numeric', month: 'short', year: 'numeric' }) })}${d.daysLeft! <= 60 ? ` (${t('due.days', { n: d.daysLeft! })})` : ''}`)
      : null;
    const kmPart = d.kmLeft != null
      ? `${d.kmLeft < 0 ? t('due.kmOver', { n: (-d.kmLeft).toLocaleString() }) : t('due.kmLeft', { n: d.kmLeft.toLocaleString() })} (${t('due.at', { km: km(d.record.next_service_km, lang) })})`
      : d.record.next_service_km ? t('due.at', { km: km(d.record.next_service_km, lang) }) : null;
    const kmDecides = d.kmLeft != null && (d.kmLeft < 0 || (d.state === 'soon' && d.kmLeft <= 1000 && (d.daysLeft == null || d.daysLeft > 30)));
    const parts = (kmDecides ? [kmPart, datePart] : [datePart, kmPart]).filter(Boolean);
    return parts.join(` ${t('due.or')} `);
  };
}

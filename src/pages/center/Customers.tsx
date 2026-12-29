import { Empty, Err, Icon, LoadError, Loading } from '../../components/ui';
import { fmtDay, useI18n } from '../../lib/i18n';
import { centerName, egp, num, telLink, waLink, personName } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import { useCenter } from './CenterLayout';

export default function Customers() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const q = useQuery(() => store.centerCustomers(c.id), [c.id]);
  if (q.loading && !q.data) return <div className="page"><Loading /></div>;
  if (!q.data) return <div className="page"><LoadError msg={q.error ?? t('err.unknown')} retry={q.retry} /></div>;
  const rows = [...q.data].sort((a, b) => (b.last_visit ?? '').localeCompare(a.last_visit ?? ''));
  return (
    <div className="page stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <h1>{t('c.customers.title')}</h1>
      <Err msg={q.error} />
      {rows.length === 0 ? <div className="panel"><Empty text={t('c.noCustomers')} /></div> : (
        <div className="customer-list">
          <table>
            <thead><tr><th>{t('auth.name')}</th><th>{t('auth.phone')}</th><th>{t('c.visits')}</th><th>{t('c.spent')}</th><th>{t('c.last')}</th><th>{t('c.missedVisits')}</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const call = telLink(r.phone);
                const wa = waLink(r.phone, lang === 'ar' ? `أهلًا ${r.full_name.split(' ')[0]}، معاك ${centerName(c, 'ar')}` : `Hi ${r.full_name.split(' ')[0]}, this is ${centerName(c, lang)}`);
                return (
                  <tr key={r.id}>
                    <th scope="row"><bdi>{personName(r.full_name, lang)}</bdi></th>
                    <td className="customer-phone">{call
                      ? <a className="btn btn-sm btn-quiet" href={call}>
                          <Icon name="phone" size={16} /><span dir="ltr">{r.phone}</span>
                        </a>
                      : r.phone || '—'}</td>
                    <td><span>{t('c.visits')}</span>{num(r.visits, lang)}</td>
                    <td><span>{t('c.spent')}</span>{egp(r.spent, lang)}</td>
                    <td><span>{t('c.last')}</span>{r.last_visit ? fmtDay(r.last_visit, lang, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td>
                    <td className={r.no_show_count > 0 ? 'due-overdue strong' : 'muted'}>
                      <span>{t('c.missedVisits')}</span>{num(r.no_show_count, lang)}
                    </td>
                    <td className="customer-chat">{wa && <a className="btn btn-quiet btn-sm" href={wa} target="_blank" rel="noreferrer"
                      aria-label={`${t('c.f.whatsapp')} · ${r.full_name}`}><Icon name="chat" size={16} />{t('c.f.whatsapp')}</a>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

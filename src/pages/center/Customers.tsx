import { Empty, Icon, Loading } from '../../components/ui';
import { fmtDay, useI18n } from '../../lib/i18n';
import { centerName, egp, waLink } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import { useCenter } from './CenterLayout';

export default function Customers() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const q = useQuery(() => store.centerCustomers(c.id), [c.id]);
  if (q.loading) return <div className="page"><Loading /></div>;
  const rows = [...(q.data ?? [])].sort((a, b) => (b.last_visit ?? '').localeCompare(a.last_visit ?? ''));
  return (
    <div className="page stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <h1>{t('c.customers.title')}</h1>
      {rows.length === 0 ? <div className="panel"><Empty text="—" /></div> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>{t('auth.name')}</th><th>{t('auth.phone')}</th><th>{t('c.visits')}</th><th>{t('c.spent')}</th><th>{t('c.last')}</th><th>{t('st.no_show')}</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const wa = waLink(r.phone, lang === 'ar' ? `أهلًا ${r.full_name.split(' ')[0]}، معاك ${centerName(c, 'ar')}` : `Hi ${r.full_name.split(' ')[0]}, this is ${c.name}`);
                return (
                  <tr key={r.id}>
                    <td className="strong">{r.full_name}</td>
                    <td className="num">{r.phone ?? '—'}</td>
                    <td className="num">{r.visits}</td>
                    <td className="num">{egp(r.spent, lang)}</td>
                    <td>{r.last_visit ? fmtDay(r.last_visit, lang, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td>
                    <td className={r.no_show_count > 0 ? 'due-overdue strong' : 'muted'}>{r.no_show_count}</td>
                    <td>{wa && <a className="btn btn-quiet btn-sm" href={wa} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />WhatsApp</a>}</td>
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

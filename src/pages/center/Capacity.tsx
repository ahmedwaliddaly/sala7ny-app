import { Loading } from '../../components/ui';
import { dayName, useI18n, winKey } from '../../lib/i18n';
import { WINDOWS } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import { useCenter } from './CenterLayout';

export default function CapacityPage() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const w = useQuery(() => store.listWindows(c.id), [c.id]);
  const { error, run } = useAction();
  if (w.loading) return <div className="page"><Loading /></div>;
  const get = (d: number, win: (typeof WINDOWS)[number]) => w.data?.find((x) => x.weekday === d && x.win === win)?.slots ?? 0;
  const order = [6, 0, 1, 2, 3, 4, 5]; // Saturday-first week, as in Egypt
  return (
    <div className="page stack" style={{ '--gap': '20px', maxWidth: 820 } as React.CSSProperties}>
      <h1>{t('c.capacity.title')}</h1>
      <p className="muted">{t('c.capacity.d')}</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th />{WINDOWS.map((x) => <th key={x}>{t(winKey(x))}</th>)}</tr></thead>
          <tbody>
            {order.map((d) => (
              <tr key={d}>
                <td className="strong">{dayName(d, lang)}{c.closed_days.includes(d) && <span className="muted small"> ({t('book.closed')})</span>}</td>
                {WINDOWS.map((win) => (
                  <td key={win}>
                    <input className="input num" type="number" min={0} max={30} defaultValue={get(d, win)} disabled={c.closed_days.includes(d)}
                      aria-label={`${dayName(d, lang)} ${t(winKey(win))}`}
                      onBlur={(e) => { const n = Number(e.target.value); if (n !== get(d, win)) void run(() => store.saveWindow({ center_id: c.id, weekday: d, win, slots: n })); }} style={{ width: 80 }} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && <p className="error">{error}</p>}
      <p className="small muted">{lang === 'ar' ? 'التغيير بيتحفظ لما تسيب الخانة.' : 'Changes save when you leave the field.'}</p>
    </div>
  );
}

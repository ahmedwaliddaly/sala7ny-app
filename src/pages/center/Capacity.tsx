import { useId, useState } from 'react';
import { Err, LoadError, Loading } from '../../components/ui';
import { dayName, useI18n, winKey } from '../../lib/i18n';
import { WINDOWS, cleanNumber, readNumber } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import type { Win } from '../../lib/types';
import { useCenter } from './CenterLayout';

function CapacityField({ day, win, slots }: { day: number; win: Win; slots: number }) {
  const c = useCenter();
  const { t, lang } = useI18n();
  const [value, setValue] = useState<string | null>(null);
  const { busy, error, run, setError } = useAction();
  const id = useId();
  const save = () => {
    if (value === null || busy) return;
    const spots = readNumber(value);
    if (spots === null || spots > 30) { setError('c.capacity.range'); return; }
    if (spots === slots) { setValue(null); setError(null); return; }
    void run(async () => {
      await store.saveWindow({ center_id: c.id, weekday: day, win, slots: spots });
      setValue(null);
    });
  };
  return (
    <td>
      <label className="capacity-label" htmlFor={id}>{t(winKey(win))}</label>
      <input id={id} className="input num" inputMode="numeric" autoComplete="off"
        aria-label={`${dayName(day, lang)} ${t(winKey(win))}`} disabled={busy || c.closed_days.includes(day)}
        aria-invalid={!!error} aria-describedby={error ? id + '-error' : undefined} value={value ?? slots}
        onChange={(e) => { setValue(cleanNumber(e.target.value)); setError(null); }}
        onBlur={(e) => {
          if (e.currentTarget.parentElement?.contains(e.relatedTarget)) return;
          save();
        }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      {busy && <span className="small muted" role="status">{t('c.saving')}</span>}
      {error && <div id={id + '-error'}>
        <Err msg={error} />
        {error !== t('c.capacity.range') &&
          <button className="btn btn-sm btn-line" onClick={save}>{t('retry')}</button>}
      </div>}
    </td>
  );
}

export default function CapacityPage() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const w = useQuery(() => store.listWindows(c.id), [c.id]);
  if (!w.data) return <div className="page">{w.error ? <LoadError msg={w.error} retry={w.retry} /> : <Loading />}</div>;
  const get = (d: number, win: (typeof WINDOWS)[number]) => w.data?.find((x) => x.weekday === d && x.win === win)?.slots ?? 0;
  const order = [6, 0, 1, 2, 3, 4, 5]; // Saturday-first week, as in Egypt
  return (
    <div className="page stack" style={{ '--gap': '20px', maxWidth: 820 } as React.CSSProperties}>
      <h1>{t('c.capacity.title')}</h1>
      <p className="muted">{t('c.capacity.d')}</p>
      <p className="small muted">{t('c.capacity.autosave')}</p>
      <Err msg={w.error} />
      <div className="panel capacity-table">
        <table>
          <thead><tr><th scope="col">{t('book.day')}</th>{WINDOWS.map((x) => <th scope="col" key={x}>{t(winKey(x))}</th>)}</tr></thead>
          <tbody>
            {order.map((d) => (
              <tr key={d} data-closed={c.closed_days.includes(d)}>
                <th scope="row">{dayName(d, lang)}{c.closed_days.includes(d) && <span className="muted small"> ({t('book.closed')})</span>}</th>
                {WINDOWS.map((win) => <CapacityField key={win} day={d} win={win} slots={get(d, win)} />)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

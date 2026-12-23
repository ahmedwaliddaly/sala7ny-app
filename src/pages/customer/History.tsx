import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Empty, Err, Field, Icon, Loading, Modal, Plate, Stamp } from '../../components/ui';
import { m, spring } from '../../components/motion';
import { fmtDay, useI18n } from '../../lib/i18n';
import { carLabel, centerName, egp, km, nextDue, today } from '../../lib/logic';
import { useDueText } from '../../components/Due';
import { store, useAction, useQuery } from '../../lib/store';
import type { Car, Center } from '../../lib/types';

function AddRecord({ car, open, onClose }: { car: Car; open: boolean; onClose(): void }) {
  const { t } = useI18n();
  const [f, setF] = useState({ title: '', date: today(), mileage: '', price: '', nextDate: '', nextKm: '' });
  const { busy, error, run } = useAction();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const save = () => run(async () => {
    if (!f.title.trim()) throw new Error('Enter what was done');
    await store.addManualRecord({ car_id: car.id, title: f.title.trim(), service_date: f.date, mileage: Number(f.mileage) || null,
      price_egp: Number(f.price) || null, next_service_date: f.nextDate || null, next_service_km: Number(f.nextKm) || null, notes: null });
    onClose();
  });
  return (
    <Modal open={open} onClose={onClose} title={t('history.add')}
      footer={<><button className="btn btn-line" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" disabled={busy} onClick={save}>{t('save')}</button></>}>
      <div className="stack">
        <Field label={t('rec.title')}><input className="input" value={f.title} onChange={set('title')} placeholder="Oil change, brake pads…" /></Field>
        <div className="grid-3">
          <Field label={t('rec.date')}><input className="input" type="date" value={f.date} max={today()} onChange={set('date')} /></Field>
          <Field label={t('rec.mileage')}><input className="input num" inputMode="numeric" value={f.mileage} onChange={set('mileage')} /></Field>
          <Field label={t('rec.price')}><input className="input num" inputMode="numeric" value={f.price} onChange={set('price')} /></Field>
        </div>
        <div className="grid-2">
          <Field label={t('rec.nextDate')}><input className="input" type="date" value={f.nextDate} onChange={set('nextDate')} /></Field>
          <Field label={t('rec.nextKm')}><input className="input num" inputMode="numeric" value={f.nextKm} onChange={set('nextKm')} /></Field>
        </div>
        <Err msg={error} />
      </div>
    </Modal>
  );
}

export default function History() {
  const { t, lang } = useI18n();
  const dueText = useDueText();
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState(false);
  const cars = useQuery(() => store.myCars(), []);
  const carId = params.get('car') ?? cars.data?.[0]?.id ?? '';
  const car = cars.data?.find((c) => c.id === carId) ?? null;
  const records = useQuery(() => store.carRecords(car ? [car.id] : []), [car?.id]);
  const centerIds = [...new Set((records.data ?? []).map((r) => r.center_id).filter(Boolean))] as string[];
  const centers = useQuery(async () => {
    const list = await Promise.all(centerIds.map((id) => store.getCenter(id)));
    return Object.fromEntries(list.filter(Boolean).map((c) => [c!.id, c!])) as Record<string, Center>;
  }, [centerIds.join(',')]);

  if (cars.loading) return <div className="page"><Loading /></div>;
  if (!car) return <div className="page"><div className="panel"><Empty text={t('garage.empty')} action={<Link className="btn btn-primary" to="/app">{t('garage.add')}</Link>} /></div></div>;

  const sorted = [...(records.data ?? [])].sort((a, b) => b.service_date.localeCompare(a.service_date));
  const due = nextDue(car, records.data ?? []);

  const copy = async () => {
    const lines = [`${carLabel(car)} — ${t('history.title')} (Sala7ny)`, ...sorted.map((r) =>
      `${r.service_date} | ${r.title} | ${r.mileage ? r.mileage + ' km' : ''} | ${r.verified ? `Verified by ${centers.data?.[r.center_id!]?.name ?? 'center'}` : 'Added by owner'}`)];
    try { await navigator.clipboard.writeText(lines.join('\n')); setCopied(true); } catch { setCopied(false); }
  };

  return (
    <>
    <div className="band">
      <div className="band-in stack" style={{ '--gap': '16px', maxWidth: 900 } as React.CSSProperties}>
        <div className="spread">
          <h1>{t('history.title')}</h1>
          <div className="row" style={{ '--gap': '8px' } as React.CSSProperties}>
            <button className="btn btn-glass btn-sm" onClick={copy}>{t('history.share')}</button>
            <button className="btn btn-primary btn-sm" onClick={() => setAdding(true)}><Icon name="plus" size={16} />{t('history.add')}</button>
          </div>
        </div>
        {cars.data && cars.data.length > 1 && (
          <div className="chips" role="group">
            {cars.data.map((c) => (
              <button key={c.id} className="chip" aria-pressed={c.id === carId} onClick={() => setParams({ car: c.id })}
                style={c.id === carId ? undefined : { background: 'rgba(255,255,255,.08)', borderColor: 'rgba(255,255,255,.14)', color: '#E3E2F3' }}>
                {c.id === carId && <m.span layoutId="hist-chip" className="chip-bg" style={{ background: 'var(--orange)' }} transition={spring} />}
                <Icon name="car" size={16} />{carLabel(c, lang)}
              </button>
            ))}
          </div>
        )}
        <p className="muted small" style={{ maxWidth: '70ch' }}>{t('history.verified.d')}</p>
      </div>
    </div>
    <div className="page stack" style={{ '--gap': '18px', maxWidth: 900 } as React.CSSProperties}>
      {copied && <m.p className="okay" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>{t('history.copied')}</m.p>}
      <m.article className="book" aria-label={t('history.title')} key={car.id} initial={{ opacity: 0, y: 20, rotateX: 8 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} transition={spring} style={{ transformPerspective: 1200 }}>
        <div className="book-head">
          <div>
            <div className="strong" style={{ fontSize: '1.15rem' }}>{carLabel(car, lang)}</div>
            <div className="tiny muted num">{km(car.current_mileage, lang)}</div>
          </div>
          <Plate text={car.plate} />
        </div>
        {due.record && (
          <div className="book-entry">
            <div className="when">{lang === 'ar' ? 'الجاية' : 'Next'}</div>
            <div className={`what due-${due.state}`}>
              {due.state === 'overdue' ? t('due.overdue') : due.state === 'soon' ? t('due.soon') : t('due.ok')}
              <small>{dueText(due)}</small>
            </div>
            <Link className="btn btn-primary btn-sm" to={`/app/centers?car=${car.id}`}>{t('garage.book')}</Link>
          </div>
        )}
        {sorted.length === 0 && <div className="book-entry"><span /><p className="muted">{t('history.empty')}</p><span /></div>}
        {sorted.map((r) => {
          const c = r.center_id ? centers.data?.[r.center_id] : null;
          return (
            <div className="book-entry" key={r.id}>
              <div className="when">{fmtDay(r.service_date, lang, { day: 'numeric', month: 'short', year: 'numeric' })}<br /><span className="num">{km(r.mileage, lang)}</span></div>
              <div className="what">
                {r.title}
                <small>{[centerName(c, lang), r.price_egp ? egp(r.price_egp, lang) : null].filter(Boolean).join(lang === 'ar' ? '، ' : ', ')}</small>
              </div>
              {r.verified && c ? <Stamp center={centerName(c, lang)} day={r.service_date} small /> : <span className="manual-mark">{t('history.manual')}</span>}
            </div>
          );
        })}
      </m.article>
      <AddRecord key={String(adding)} car={car} open={adding} onClose={() => setAdding(false)} />
    </div>
    </>
  );
}

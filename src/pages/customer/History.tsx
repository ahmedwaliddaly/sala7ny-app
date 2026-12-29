import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Empty, Err, Field, Icon, LoadError, Loading, Modal, Plate, Stamp } from '../../components/ui';
import { m, spring } from '../../components/motion';
import { fmtDay, useI18n } from '../../lib/i18n';
import { carLabel, cleanNumber, egp, km, nextDue, numberToSave, readNumber, recordCenter, recordTitle, today } from '../../lib/logic';
import { useDueText } from '../../components/Due';
import { store, useAction, useQuery } from '../../lib/store';
import type { Car, PublicCenter, ServiceRecord } from '../../lib/types';

function AddRecord({ car, open, onClose }: { car: Car; open: boolean; onClose(): void }) {
  const { t } = useI18n();
  const [f, setF] = useState({ title: '', date: today(), mileage: '', price: '', nextDate: '', nextKm: '' });
  const { busy, error, code, run, setError } = useAction();
  const errId = useId();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const number = (k: 'mileage' | 'price' | 'nextKm', label: string) => (
    <Field label={label} errorId={code === 'err.number' && !!f[k] && readNumber(f[k]) === null && errId}>
      <input className="input num" inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: cleanNumber(e.target.value) })} />
    </Field>
  );
  const save = () => run(async () => {
    if (!f.title.trim()) throw new Error('Enter what was done');
    await store.addManualRecord({ car_id: car.id, title: f.title.trim(), service_date: f.date, mileage: numberToSave(f.mileage) || null,
      price_egp: numberToSave(f.price) || null, next_service_date: f.nextDate || null, next_service_km: numberToSave(f.nextKm) || null, notes: null });
    onClose();
  });
  return (
    <Modal open={open} onClose={onClose} title={t('history.add')}
      footer={<><button className="btn btn-line" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" disabled={busy} onClick={save}>{t('save')}</button></>}>
      <div className="stack" onChange={() => setError(null)}>
        <Field label={t('rec.title')} errorId={code === 'err.recordTitle' && errId}><input className="input" value={f.title} onChange={set('title')} placeholder={t('rec.title.ph')} /></Field>
        <div className="grid-3">
          <Field label={t('rec.date')}><input className="input" type="date" value={f.date} max={today()} onChange={set('date')} /></Field>
          {number('mileage', t('rec.mileage'))}
          {number('price', t('rec.price'))}
        </div>
        <div className="grid-2">
          <Field label={t('rec.nextDate')}><input className="input" type="date" value={f.nextDate} onChange={set('nextDate')} /></Field>
          {number('nextKm', t('rec.nextKm'))}
        </div>
        <Err id={errId} msg={error} />
      </div>
    </Modal>
  );
}

/** Browsers have no clipboard on plain http, such as a phone opening npm run dev:shared, so that needs the older way. */
async function copyText(text: string) {
  if (navigator.clipboard) { await navigator.clipboard.writeText(text); return true; }
  const box = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
  box.style.cssText = 'position:fixed;top:0;opacity:0;font-size:16px';
  document.body.append(box);
  box.focus({ preventScroll: true }); box.setSelectionRange(0, text.length);
  const done = document.execCommand('copy');
  box.remove();
  return done;
}

export default function History() {
  const { t, lang } = useI18n();
  const dueText = useDueText();
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  // One query, so the book never looks empty while its records load.
  const book = useQuery(async () => {
    const cars = await store.myCars();
    const records = await store.carRecords(cars.map((c) => c.id));
    // Only for older records: newer ones have the name of the day.
    const ids = [...new Set(records.filter((r) => !r.center_name).map((r) => r.center_id).filter(Boolean))] as string[];
    const list = await Promise.all(ids.map((id) => store.getCenter(id)));
    return { cars, records, centers: Object.fromEntries(list.filter(Boolean).map((c) => [c!.id, c!])) as Record<string, PublicCenter> };
  }, []);

  if (book.loading) return <div className="page"><Loading /></div>;
  if (!book.data) return <div className="page"><LoadError msg={book.error ?? t('err.unknown')} retry={book.retry} /></div>;
  const { cars, centers } = book.data;
  const car = cars.find((c) => c.id === params.get('car')) ?? cars[0];
  const carId = car?.id;
  if (!car) return <div className="page"><div className="panel"><Empty icon="book" text={t('history.noCar')} action={<Link className="btn btn-primary" to="/app?add=1">{t('garage.add')}</Link>} /></div></div>;

  const sorted = book.data.records.filter((r) => r.car_id === car.id).sort((a, b) => b.service_date.localeCompare(a.service_date));
  const due = nextDue(car, sorted);
  const by = (r: ServiceRecord) => recordCenter(r, r.center_id ? centers[r.center_id] : null, lang);

  const copy = async () => {
    const lines = [t('history.copyTitle', { car: carLabel(car, lang) }), ...sorted.map((r) => {
      return [
        [fmtDay(r.service_date, lang, { day: 'numeric', month: 'short', year: 'numeric' }), r.mileage && km(r.mileage, lang)].filter(Boolean).join(lang === 'ar' ? '، ' : ', '),
        recordTitle(r, lang),
        !r.verified ? t('history.manual') : by(r) ? t('history.copyBy', { center: by(r) }) : t('history.verified'),
      ].join(' | ');
    })];
    try { setCopied(await copyText(lines.join('\n')) ? 'yes' : 'failed'); } catch { setCopied('failed'); }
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
        {cars.length > 1 && (
          <div className="chips" role="group">
            {cars.map((c) => (
              <button key={c.id} className="chip" aria-pressed={c.id === carId} onClick={() => setParams({ car: c.id })}
                style={c.id === carId ? undefined : { background: 'rgba(255,255,255,.08)', borderColor: 'rgba(255,255,255,.14)', color: '#E3E2F3' }}>
                {c.id === carId && <m.span layoutId="hist-chip" className="chip-bg chip-orange" transition={spring} />}
                <Icon name="car" size={16} />{carLabel(c, lang)}
              </button>
            ))}
          </div>
        )}
        <p className="muted small" style={{ maxWidth: '70ch' }}>{t('history.verified.d')}</p>
      </div>
    </div>
    <div className="page stack" style={{ '--gap': '18px', maxWidth: 900 } as React.CSSProperties}>
      <Err msg={copied === 'failed' ? t('history.copyFailed') : null} />
      {copied === 'yes' && <m.p role="status" className="okay" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>{t('history.copied')}</m.p>}
      <article className="book" aria-label={t('history.title')} key={car.id}>
        <div className="book-head">
          <div>
            <div className="strong" style={{ fontSize: '1.15rem' }}>{carLabel(car, lang)}</div>
            <div className="tiny muted">{km(car.current_mileage, lang)}</div>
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
        {sorted.length === 0 && <div className="book-entry"><p className="muted">{t('history.empty')}</p>{!due.record && <Link className="btn btn-primary btn-sm" to={`/app/centers?car=${car.id}`}>{t('nav.centers')}</Link>}</div>}
        {sorted.map((r) => {
          const center = by(r);
          return (
            <div className="book-entry" key={r.id}>
              <div className="when">{fmtDay(r.service_date, lang, { day: 'numeric', month: 'short', year: 'numeric' })}{r.mileage != null && <><br />{km(r.mileage, lang)}</>}</div>
              <div className="what">
                {recordTitle(r, lang)}
                <small>{[center, r.price_egp ? egp(r.price_egp, lang) : null].filter(Boolean).join(lang === 'ar' ? '، ' : ', ')}</small>
              </div>
              {r.verified && center ? <Stamp center={center} day={r.service_date} small /> : <span className="manual-mark">{t(r.verified ? 'history.verified' : 'history.manual')}</span>}
            </div>
          );
        })}
      </article>
      <AddRecord key={String(adding)} car={car} open={adding} onClose={() => setAdding(false)} />
    </div>
    </>
  );
}

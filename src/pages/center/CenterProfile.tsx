import { useState, type ReactElement } from 'react';
import { Err, Field, LoadError } from '../../components/ui';
import { ContactUs } from '../../components/ContactUs';
import { Security } from '../../components/Password';
import { useAuth } from '../../components/shell';
import { areaName, dayName, groupName, useI18n } from '../../lib/i18n';
import { AREAS, BRANDS, cleanNumber, coordinateToSave, mobileToSave, nameToSave, phoneToSave, readNumber, westernDigits } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import type { Center } from '../../lib/types';

type Checked = 'name' | 'phone' | 'whatsapp' | 'response_hours' | 'brand_ids' | 'lat' | 'lng';
const ERR_ID = 'profile-error';

export default function CenterProfile({ setup = false }: { setup?: boolean }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const existing = useQuery(() => store.myCenter(), [user?.id]);
  if (existing.loading) return null;
  if (existing.data === undefined) return <div className="page"><LoadError msg={existing.error ?? t('err.unknown')} retry={existing.retry} /></div>;
  return <Form key={existing.data?.id ?? 'new'} setup={setup} c={existing.data ?? null} />;
}

function Form({ c, setup }: { c: Center | null; setup: boolean }) {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [f, setF] = useState({
    name: c?.name ?? '', name_ar: c?.name_ar ?? '', area: c?.area ?? 'Nasr City', address: c?.address ?? '',
    phone: c?.phone ?? user?.phone ?? '', whatsapp: c?.whatsapp ?? '', opens_at: c?.opens_at ?? '09:00', closes_at: c?.closes_at ?? '19:00',
    closed_days: c?.closed_days ?? [5], response_hours: String(c?.response_hours ?? 2), brand_ids: c?.brand_ids ?? [],
    lat: c?.lat != null ? String(c.lat) : '', lng: c?.lng != null ? String(c.lng) : '',
  });
  const [saved, setSaved] = useState(false);
  const [bad, setBad] = useState<Checked | null>(null);
  const { busy, error, run, setError } = useAction();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setSaved(false); setF({ ...f, [k]: e.target.value }); };
  const digits = (k: 'phone' | 'whatsapp' | 'lat' | 'lng' | 'response_hours') => (e: React.ChangeEvent<HTMLInputElement>) => {
    setSaved(false); setF({ ...f, [k]: (k === 'response_hours' ? cleanNumber : westernDigits)(e.target.value) });
  };
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const groups = [...new Set(BRANDS.map((b) => b.group))];

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false); setBad(null);
    /** Reads one field. When it's wrong, the error shows under it and the focus goes there. */
    const read = <T,>(field: Checked, value: () => T) => {
      try { return value(); } catch (problem) { setBad(field); document.getElementById(`profile-${field}`)?.focus(); throw problem; }
    };
    void run(async () => {
      // In the order of the page, so the first problem is the one shown.
      const name = read('name', () => nameToSave(f.name));
      const phone = read('phone', () => phoneToSave(f.phone, c?.phone));
      const whatsapp = read('whatsapp', () => (f.whatsapp.trim() ? mobileToSave(f.whatsapp, c?.whatsapp) : null));
      const response_hours = read('response_hours', () => {
        const hours = readNumber(f.response_hours);
        if (!hours || hours > 24) throw new Error('Enter a whole number from 1 to 24');
        return hours;
      });
      read('brand_ids', () => { if (!f.brand_ids.length) throw new Error('Pick at least one brand'); });
      const lat = read('lat', () => coordinateToSave(f.lat));
      const lng = read('lng', () => coordinateToSave(f.lng));
      await store.saveCenter({
        id: c?.id, name, name_ar: f.name_ar.trim() || null, area: f.area, address: f.address.trim(), phone, whatsapp,
        opens_at: f.opens_at, closes_at: f.closes_at, closed_days: f.closed_days, response_hours, brand_ids: f.brand_ids, lat, lng,
      });
      setSaved(true);
    });
  };

  const problem = (field: Checked) => bad === field && <Err id={ERR_ID} msg={error} />;
  const checked = (field: Checked, label: string, input: ReactElement, hint?: string) => (
    <div className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
      <Field label={label} hint={hint} errorId={bad === field && !!error && ERR_ID}>{input}</Field>
      {problem(field)}
    </div>
  );

  return (
    <div className="page stack" style={{ maxWidth: 820, '--gap': '28px' } as React.CSSProperties}>
      <form className="stack" style={{ '--gap': '22px' } as React.CSSProperties} onSubmit={save} onChange={() => setError(null)}>
        <header className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
          <h1>{setup ? t('c.setup.title') : t('nav.profile')}</h1>
          {setup && <p className="muted">{t('c.setup.d')}</p>}
        </header>
        <div className="grid-2">
          {checked('name', t('c.f.name'), <input id="profile-name" className="input" required value={f.name} onChange={set('name')} />)}
          <Field label={t('c.f.nameAr')}><input className="input" dir="rtl" value={f.name_ar} onChange={set('name_ar')} /></Field>
        </div>
        <div className="grid-2">
          <Field label={t('c.f.area')}><select className="select" value={f.area} onChange={set('area')}>{AREAS.map((a) => <option key={a} value={a}>{areaName(a, t)}</option>)}</select></Field>
          <Field label={t('c.f.address')}><input className="input" dir={f.address ? 'auto' : undefined} required value={f.address} onChange={set('address')} /></Field>
        </div>
        <div className="grid-2">
          {checked('phone', t('c.f.phone'), <input id="profile-phone" className="input num" required inputMode="tel" value={f.phone} onChange={digits('phone')} />)}
          {checked('whatsapp', t('c.f.whatsapp'), <input id="profile-whatsapp" className="input num" inputMode="tel" value={f.whatsapp} onChange={digits('whatsapp')} />)}
        </div>
        <div className="grid-3">
          <Field label={t('c.f.opens')}><input className="input" type="time" value={f.opens_at} onChange={set('opens_at')} /></Field>
          <Field label={t('c.f.closes')}><input className="input" type="time" value={f.closes_at} onChange={set('closes_at')} /></Field>
          {checked('response_hours', t('c.f.response'), <input id="profile-response_hours" className="input num" inputMode="numeric" value={f.response_hours} onChange={digits('response_hours')} />)}
        </div>
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, '--gap': '8px' } as React.CSSProperties}>
          <legend className="strong small" style={{ marginBottom: 8 }}>{t('c.f.closed')}</legend>
          <div className="row" style={{ '--gap': '6px' } as React.CSSProperties}>
            {[6, 0, 1, 2, 3, 4, 5].map((d) => (
              <button type="button" key={d} className="choice" style={{ padding: '6px 12px' }} aria-pressed={f.closed_days.includes(d)} onClick={() => setF({ ...f, closed_days: toggle(f.closed_days, d) })}>{dayName(d, lang)}</button>
            ))}
          </div>
        </fieldset>
        <fieldset id="profile-brand_ids" tabIndex={-1} aria-describedby={bad === 'brand_ids' && error ? ERR_ID : undefined} className="stack" style={{ border: 0, padding: 0, margin: 0, '--gap': '10px' } as React.CSSProperties}>
          <legend className="strong small" style={{ marginBottom: 8 }}>{t('c.f.brands')}</legend>
          {problem('brand_ids')}
          {groups.map((g) => (
            <div key={g} className="row" style={{ '--gap': '6px' } as React.CSSProperties}>
              <span className="small muted" style={{ minWidth: 120 }}>{groupName(g, t)}</span>
              {BRANDS.filter((b) => b.group === g).map((b) => (
                <button type="button" key={b.id} className="choice" style={{ padding: '6px 12px' }} aria-pressed={f.brand_ids.includes(b.id)} onClick={() => { setError(null); setF({ ...f, brand_ids: toggle(f.brand_ids, b.id) }); }}>
                  {lang === 'ar' ? b.name_ar : b.name}
                </button>
              ))}
            </div>
          ))}
        </fieldset>
        <div className="grid-2">
          {checked('lat', t('c.f.lat'), <input id="profile-lat" className="input num" value={f.lat} onChange={digits('lat')} placeholder="30.0561" />, lang === 'ar' ? 'من خرائط جوجل: اضغط مطولًا على مكان المركز' : 'From Google Maps: long-press your location')}
          {checked('lng', t('c.f.lng'), <input id="profile-lng" className="input num" value={f.lng} onChange={digits('lng')} placeholder="31.3459" />)}
        </div>
        {!bad && <Err msg={error} />}
        {saved && <p className="okay">{t('c.f.saved')}</p>}
        <div><button className="btn btn-primary" disabled={busy}>{t('c.f.save')}</button></div>
      </form>
      {!setup && <>
        <Security email={user?.email} />
        <section className="panel panel-pad stack" style={{ '--gap': '12px' } as React.CSSProperties}><h2>{t('c.del')}</h2><p className="muted">{t('c.del.d')}</p><ContactUs /></section>
      </>}
    </div>
  );
}

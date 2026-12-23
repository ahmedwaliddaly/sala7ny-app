import { useState } from 'react';
import { Err, Field } from '../../components/ui';
import { useAuth } from '../../components/shell';
import { dayName, useI18n } from '../../lib/i18n';
import { AREAS, BRANDS, mobileToSave, nameToSave } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import type { Center } from '../../lib/types';

export default function CenterProfile({ setup = false }: { setup?: boolean }) {
  const { user } = useAuth();
  const existing = useQuery(() => store.myCenter(), [user?.id]);
  if (existing.loading) return null;
  return <Form key={existing.data?.id ?? 'new'} setup={setup} c={existing.data ?? null} />;
}

function Form({ c, setup }: { c: Center | null; setup: boolean }) {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [f, setF] = useState({
    name: c?.name ?? '', name_ar: c?.name_ar ?? '', area: c?.area ?? 'Nasr City', address: c?.address ?? '',
    phone: c?.phone ?? user?.phone ?? '', whatsapp: c?.whatsapp ?? '', opens_at: c?.opens_at ?? '09:00', closes_at: c?.closes_at ?? '19:00',
    closed_days: c?.closed_days ?? [5], response_hours: c?.response_hours ?? 2, brand_ids: c?.brand_ids ?? [],
    lat: c?.lat != null ? String(c.lat) : '', lng: c?.lng != null ? String(c.lng) : '',
  });
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setSaved(false); setF({ ...f, [k]: e.target.value }); };
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const groups = [...new Set(BRANDS.map((b) => b.group))];

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (!f.brand_ids.length) throw new Error(lang === 'ar' ? 'اختار ماركة واحدة على الأقل' : 'Pick at least one brand');
      await store.saveCenter({
        id: c?.id, name: nameToSave(f.name), name_ar: f.name_ar.trim() || null, area: f.area, address: f.address.trim(), phone: f.phone.trim(),
        whatsapp: f.whatsapp.trim() ? mobileToSave(f.whatsapp, c?.whatsapp) : null, opens_at: f.opens_at, closes_at: f.closes_at, closed_days: f.closed_days,
        response_hours: Number(f.response_hours) || 2, brand_ids: f.brand_ids,
        lat: f.lat ? Number(f.lat) : null, lng: f.lng ? Number(f.lng) : null,
      });
      if (c) await store.setCenterBrands(c.id, f.brand_ids);
      setSaved(true);
    });
  };

  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <form className="stack" style={{ '--gap': '22px' } as React.CSSProperties} onSubmit={save}>
        <header className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
          <h1>{setup ? t('c.setup.title') : t('nav.profile')}</h1>
          {setup && <p className="muted">{t('c.setup.d')}</p>}
        </header>
        <div className="grid-2">
          <Field label={t('c.f.name')}><input className="input" required value={f.name} onChange={set('name')} /></Field>
          <Field label={t('c.f.nameAr')}><input className="input" dir="rtl" value={f.name_ar} onChange={set('name_ar')} /></Field>
        </div>
        <div className="grid-2">
          <Field label={t('c.f.area')}><select className="select" value={f.area} onChange={set('area')}>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></Field>
          <Field label={t('c.f.address')}><input className="input" required value={f.address} onChange={set('address')} /></Field>
        </div>
        <div className="grid-2">
          <Field label={t('c.f.phone')}><input className="input num" required inputMode="tel" value={f.phone} onChange={set('phone')} /></Field>
          <Field label={t('c.f.whatsapp')}><input className="input num" inputMode="tel" value={f.whatsapp} onChange={set('whatsapp')} /></Field>
        </div>
        <div className="grid-3">
          <Field label={t('c.f.opens')}><input className="input" type="time" value={f.opens_at} onChange={set('opens_at')} /></Field>
          <Field label={t('c.f.closes')}><input className="input" type="time" value={f.closes_at} onChange={set('closes_at')} /></Field>
          <Field label={t('c.f.response')}><input className="input num" type="number" min={1} max={24} value={f.response_hours} onChange={set('response_hours')} /></Field>
        </div>
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, '--gap': '8px' } as React.CSSProperties}>
          <legend className="strong small" style={{ marginBottom: 8 }}>{t('c.f.closed')}</legend>
          <div className="row" style={{ '--gap': '6px' } as React.CSSProperties}>
            {[6, 0, 1, 2, 3, 4, 5].map((d) => (
              <button type="button" key={d} className="choice" style={{ padding: '6px 12px' }} aria-pressed={f.closed_days.includes(d)} onClick={() => setF({ ...f, closed_days: toggle(f.closed_days, d) })}>{dayName(d, lang)}</button>
            ))}
          </div>
        </fieldset>
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, '--gap': '10px' } as React.CSSProperties}>
          <legend className="strong small" style={{ marginBottom: 8 }}>{t('c.f.brands')}</legend>
          {groups.map((g) => (
            <div key={g} className="row" style={{ '--gap': '6px' } as React.CSSProperties}>
              <span className="small muted" style={{ minWidth: 120 }}>{g}</span>
              {BRANDS.filter((b) => b.group === g).map((b) => (
                <button type="button" key={b.id} className="choice" style={{ padding: '6px 12px' }} aria-pressed={f.brand_ids.includes(b.id)} onClick={() => setF({ ...f, brand_ids: toggle(f.brand_ids, b.id) })}>
                  {lang === 'ar' ? b.name_ar : b.name}
                </button>
              ))}
            </div>
          ))}
        </fieldset>
        <div className="grid-2">
          <Field label={t('c.f.lat')} hint={lang === 'ar' ? 'من خرائط جوجل: اضغط مطولًا على مكان المركز' : 'From Google Maps: long-press your location'}><input className="input num" value={f.lat} onChange={set('lat')} placeholder="30.0561" /></Field>
          <Field label={t('c.f.lng')}><input className="input num" value={f.lng} onChange={set('lng')} placeholder="31.3459" /></Field>
        </div>
        <Err msg={error} />
        {saved && <p className="okay">{t('c.f.saved')}</p>}
        <div><button className="btn btn-primary" disabled={busy}>{t('c.f.save')}</button></div>
      </form>
    </div>
  );
}

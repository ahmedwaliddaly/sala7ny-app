import { useState } from 'react';
import { Err, Field, Icon, Loading, Modal, ConfirmButton } from '../../components/ui';
import { fmtDay, useI18n } from '../../lib/i18n';
import { MODELS, brandById, daysBetween, today } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import type { PackageKind, PackagePrice, PackageWithPrices } from '../../lib/types';
import { useCenter } from './CenterLayout';

function PriceRow({ pkgId, modelId, price }: { pkgId: string; modelId: number; price: PackagePrice | null }) {
  const { t, lang } = useI18n();
  const m = MODELS.find((x) => x.id === modelId)!;
  const [v, setV] = useState({ price: price ? String(price.price_egp) : '', km: price?.interval_km ? String(price.interval_km) : '', days: price?.interval_days ? String(price.interval_days) : '', includes: price?.includes ?? '' });
  const dirty = !price || String(price.price_egp) !== v.price || String(price.interval_km ?? '') !== v.km || String(price.interval_days ?? '') !== v.days || (price.includes ?? '') !== v.includes;
  const { busy, error, run } = useAction();
  const save = () => run(() => store.savePrice({
    package_id: pkgId, car_model_id: modelId, price_egp: Number(v.price), interval_km: Number(v.km) || null, interval_days: Number(v.days) || null, includes: v.includes || null,
  }));
  const num = (k: 'price' | 'km' | 'days') => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value.replace(/[^\d]/g, '') });
  const stale = price && daysBetween(price.updated_at.slice(0, 10), today()) > 30;
  return (
    <tr>
      <td><span className="strong">{brandById(m.brand)?.name} {m.name}</span> <span className="muted small">{m.engine}</span></td>
      <td><input className="input num" inputMode="numeric" value={v.price} onChange={num('price')} aria-label={`${t('c.prices.price')} ${m.name}`} placeholder="—" /></td>
      <td><input className="input num" inputMode="numeric" value={v.km} onChange={num('km')} aria-label={`${t('c.prices.km')} ${m.name}`} placeholder="—" /></td>
      <td><input className="input num" inputMode="numeric" value={v.days} onChange={num('days')} aria-label={`${t('c.prices.days')} ${m.name}`} placeholder="—" style={{ width: 72 }} /></td>
      <td><input className="input" value={v.includes} onChange={(e) => setV({ ...v, includes: e.target.value })} aria-label={`${t('pkg.includes')} ${m.name}`} style={{ width: 170 }} /></td>
      <td className={`small ${stale ? 'due-soon strong' : 'muted'}`}>{price ? fmtDay(price.updated_at.slice(0, 10), lang, { day: 'numeric', month: 'short' }) : '—'}</td>
      <td>
        <div className="row" style={{ '--gap': '4px', flexWrap: 'nowrap' } as React.CSSProperties}>
          <button className={`btn btn-sm ${dirty && v.price ? 'btn-primary' : 'btn-line'}`} disabled={busy || !dirty || !v.price} onClick={save}>{price ? t('save') : t('c.prices.set')}</button>
          {price && <button className="btn btn-quiet btn-sm" aria-label={t('delete')} disabled={busy} onClick={() => run(() => store.deletePrice(pkgId, modelId))}><Icon name="x" size={16} /></button>}
        </div>
        {error && <Err msg={error} />}
      </td>
    </tr>
  );
}

const KINDS: Record<PackageKind, [string, string]> = {
  scheduled: ['Scheduled service', 'صيانة دورية'], oil: ['Oil change', 'تغيير زيت'], brakes: ['Brakes', 'فرامل'],
  filters: ['Filters', 'فلاتر'], diagnostic: ['Diagnosis', 'كشف وفحص'], other: ['Other', 'أخرى'],
};

function FillAll({ pkgId, modelIds }: { pkgId: string; modelIds: number[] }) {
  const { t, lang } = useI18n();
  const L = (en: string, ar: string) => (lang === 'ar' ? ar : en);
  const [v, setV] = useState({ price: '', km: '', days: '' });
  const { busy, error, run } = useAction();
  const num = (k: 'price' | 'km' | 'days') => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value.replace(/[^\d]/g, '') });
  return (
    <div className="fill-all">
      <p className="small strong">{L('Same price for every model', 'نفس السعر لكل الموديلات')}</p>
      <div className="row" style={{ '--gap': '8px', alignItems: 'flex-end' } as React.CSSProperties}>
        <Field label={t('c.prices.price')}><input className="input num" inputMode="numeric" value={v.price} onChange={num('price')} style={{ width: 120 }} /></Field>
        <Field label={t('c.prices.km')}><input className="input num" inputMode="numeric" value={v.km} onChange={num('km')} style={{ width: 110 }} /></Field>
        <Field label={t('c.prices.days')}><input className="input num" inputMode="numeric" value={v.days} onChange={num('days')} style={{ width: 90 }} /></Field>
        <button className="btn btn-ink" disabled={busy || !v.price} onClick={() => run(async () => {
          for (const id of modelIds) await store.savePrice({ package_id: pkgId, car_model_id: id, price_egp: Number(v.price), interval_km: Number(v.km) || null, interval_days: Number(v.days) || null, includes: null });
          setV({ price: '', km: '', days: '' });
        })}>{L(`Apply to all ${modelIds.length} models`, `طبّق على الـ ${modelIds.length} موديلات`)}</button>
      </div>
      <p className="tiny muted">{L('You can still change any model below.', 'تقدر تعدّل أي موديل لوحده تحت.')}</p>
      <Err msg={error} />
    </div>
  );
}

function AddPackage({ centerId, open, onClose, onCreated }: { centerId: string; open: boolean; onClose(): void; onCreated(id: string): void }) {
  const { t, lang } = useI18n();
  const L = (en: string, ar: string) => (lang === 'ar' ? ar : en);
  const [f, setF] = useState({ name: '', name_ar: '', kind: 'scheduled' as PackageKind, duration_min: '60', description: '' });
  const { busy, error, run } = useAction();
  return (
    <Modal open={open} onClose={onClose} title={t('c.prices.addPkg')}
      footer={<><button className="btn btn-line" onClick={onClose}>{t('cancel')}</button>
        <button className="btn btn-primary" disabled={busy || !(f.name.trim() || f.name_ar.trim())} onClick={() => run(async () => {
          const created = await store.savePackage({ center_id: centerId, name: f.name.trim() || f.name_ar.trim(), name_ar: f.name_ar.trim() || null, kind: f.kind, duration_min: Number(f.duration_min) || 60, description: f.description || null, active: true });
          onCreated(created.id); onClose();
        })}>{t('save')}</button></>}>
      <div className="stack">
        <div className="grid-2">
          <Field label={L('Name in English', 'الاسم بالإنجليزي')}><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="20,000 km scheduled service" /></Field>
          <Field label={L('Name in Arabic', 'الاسم بالعربي')}><input className="input" dir="rtl" value={f.name_ar} onChange={(e) => setF({ ...f, name_ar: e.target.value })} /></Field>
        </div>
        <div className="grid-2">
          <Field label={L('Type', 'النوع')}>
            <select className="select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as PackageKind })}>
              {['scheduled', 'oil', 'brakes', 'filters', 'diagnostic', 'other'].map((k) => <option key={k} value={k}>{KINDS[k as PackageKind][lang === 'ar' ? 1 : 0]}</option>)}
            </select>
          </Field>
          <Field label={L('Duration (minutes)', 'المدة (بالدقايق)')}><input className="input num" inputMode="numeric" value={f.duration_min} onChange={(e) => setF({ ...f, duration_min: e.target.value })} /></Field>
        </div>
        <Field label={L('What it includes', 'بتشمل إيه')}><textarea className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Err msg={error} />
      </div>
    </Modal>
  );
}

export default function Prices() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const pkgs = useQuery(() => store.listPackages(c.id), [c.id]);
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { run } = useAction();

  if (pkgs.loading) return <div className="page"><Loading /></div>;
  const list = pkgs.data ?? [];
  const active: PackageWithPrices | undefined = list.find((p) => p.id === sel) ?? list[0];
  const models = MODELS.filter((m) => c.brand_ids.includes(m.brand));
  const staleCount = list.flatMap((p) => p.prices).filter((p) => daysBetween(p.updated_at.slice(0, 10), today()) > 30).length;

  return (
    <div className="page stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <div className="spread"><h1>{t('c.prices.title')}</h1><button className="btn btn-ink" onClick={() => setAdding(true)}><Icon name="plus" size={18} />{t('c.prices.addPkg')}</button></div>
      <p className="muted" style={{ maxWidth: '70ch' }}>{t('c.prices.d')}</p>
      {staleCount > 0 && <p className="notice">{t('c.prices.stale')}</p>}
      <div className="row" role="tablist">
        {list.map((p) => (
          <button key={p.id} role="tab" aria-selected={active?.id === p.id} className="choice" aria-pressed={active?.id === p.id} style={{ padding: '8px 12px' }} onClick={() => setSel(p.id)}>
            <span className="strong small">{lang === 'ar' && p.name_ar ? p.name_ar : p.name}</span>
            <span className="choice-meta">{p.prices.length}/{models.length}</span>
          </button>
        ))}
      </div>
      {!active && <p className="notice">{lang === 'ar' ? 'ضيف أول خدمة (مثلًا تغيير زيت) وحط سعرها لكل موديل. العملاء مش هيشوفوا مركزك غير لما يبقى فيه سعر لموديل عربيتهم.' : 'Add your first service (an oil change, say) and price it per model. Customers only see your center once their model has a price.'}</p>}
      {active && (
        <>
          <div className="spread">
            <p className="small muted">{active.description}</p>
            <ConfirmButton className="btn btn-danger btn-sm" label={t('delete')} question={lang === 'ar' ? 'تحذف الخدمة دي وأسعارها؟' : 'Delete this service and its prices?'} confirmLabel={t('delete')} onConfirm={() => void run(() => store.deletePackage(active.id))} />
          </div>
          <FillAll key={active.id} pkgId={active.id} modelIds={models.map((m) => m.id)} />
          <div className="table-wrap">
            <table>
              <thead><tr><th>{t('c.prices.model')}</th><th>{t('c.prices.price')}</th><th>{t('c.prices.km')}</th><th>{t('c.prices.days')}</th><th>{t('pkg.includes')}</th><th>{lang === 'ar' ? 'آخر تحديث' : 'Updated'}</th><th /></tr></thead>
              <tbody>
                {models.map((m) => <PriceRow key={`${active.id}-${m.id}-${active.prices.find((p) => p.car_model_id === m.id)?.updated_at ?? ''}`} pkgId={active.id} modelId={m.id} price={active.prices.find((p) => p.car_model_id === m.id) ?? null} />)}
              </tbody>
            </table>
          </div>
        </>
      )}
      <AddPackage key={String(adding)} centerId={c.id} open={adding} onClose={() => setAdding(false)} onCreated={setSel} />
    </div>
  );
}

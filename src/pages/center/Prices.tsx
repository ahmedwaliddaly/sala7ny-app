import { useState, useSyncExternalStore } from 'react';
import { Err, Field, Icon, LoadError, Loading, Modal, ConfirmButton } from '../../components/ui';
import { fmtDay, useI18n } from '../../lib/i18n';
import { BRANDS, MODELS, cleanNumber, daysBetween, egp, km, minutesToSave, nameToSave, num, numberToSave, pkgDescription, readNumber, today } from '../../lib/logic';
import { store, useAction, useQuery } from '../../lib/store';
import type { CarModel, PackageKind, PackagePrice, PackageWithPrices, ServicePackage } from '../../lib/types';
import { draftKey, equal, fields, type Draft, type PriceFields } from './priceDrafts';
import { useCenter, useDrafts } from './CenterLayout';

const compactPrices = window.matchMedia('(max-width: 1120px)');
const watchWidth = (notify: () => void) => {
  compactPrices.addEventListener('change', notify);
  return () => compactPrices.removeEventListener('change', notify);
};

/** What was typed, formatted. Text that isn't a number is shown as typed. */
const shown = (text: string, format: (n: number) => string) => { const n = readNumber(text); return n === null ? text : format(n); };

type RowProps = {
  pkg: string; model: CarModel; price?: PackagePrice; compact: boolean;
  busy: boolean; serviceName: string; save(drafts: Draft[]): void; error?: string | null;
};

function PriceRow({ pkg, serviceName, model, price, compact, busy, save, error }: RowProps) {
  const { t, lang } = useI18n();
  const { drafts, edit, drop } = useDrafts();
  const draft = drafts[draftKey(pkg, model.id)];
  const remove = useAction();
  const [removing, setRemoving] = useState(false);
  const closeRemove = () => { setRemoving(false); remove.setError(null); };
  const [open, setOpen] = useState(!!draft);
  const saved = fields(price);
  const value = draft?.value ?? saved;
  const conflict = !!draft && !equal(draft.base, saved) && !equal(value, saved);
  const stale = price && daysBetween(price.updated_at.slice(0, 10), today()) > 30;
  const updated = price ? fmtDay(price.updated_at.slice(0, 10), lang, { day: 'numeric', month: 'short' }) : '—';
  const label = `${model.name} · ${model.engine}`;
  const change = (field: keyof PriceFields, text: string) => {
    const next = { ...value, [field]: field === 'includes' ? text : cleanNumber(text) };
    if (equal(next, saved)) {
      if (draft) drop(draft);
    } else edit({ pkg, model: model.id, base: draft?.base ?? saved, value: next });
  };
  const input = (field: keyof PriceFields, title: string) => (
    <input className={field === 'includes' ? 'input' : 'input num'} inputMode={field === 'includes' ? 'text' : 'numeric'} dir={field === 'includes' ? 'auto' : undefined}
      disabled={busy || remove.busy} value={value[field]} aria-label={`${title} ${label}`} placeholder="—"
      onChange={(e) => change(field, e.target.value)} />
  );
  const name = <><strong dir="auto">{model.name}</strong> <span className="small muted" dir="ltr">{model.engine}</span>
    {draft && <span className="price-dirty">{t('c.unsaved')}</span>}</>;
  const actions = (
    <div className="row price-actions">
      <button className={`btn btn-sm ${draft ? 'btn-primary' : 'btn-line'}`} disabled={busy || !draft || conflict} onClick={() => draft && save([draft])}>
        {price ? t('save') : t('c.prices.set')}
      </button>
      {draft ? <button className="btn btn-sm btn-quiet" disabled={busy} onClick={() => drop(draft)}>{t('cancel')}</button>
        : price && <button className="btn btn-quiet btn-sm btn-remove" aria-label={`${t('c.removePrice')} ${label}`} disabled={busy || remove.busy}
          onClick={() => { remove.setError(null); setRemoving(true); }}><Icon name="x" size={17} /></button>}
      <Modal open={removing} onClose={closeRemove} title={t('c.removePrice.q', { model: label })}
        footer={<><button className="btn btn-line" onClick={closeRemove}>{t('cancel')}</button>
          <button className="btn btn-danger" disabled={remove.busy} onClick={() => remove.run(async () => { await store.deletePrice(pkg, model.id); setRemoving(false); })}>{t('c.removePrice')}</button></>}>
        <div className="stack"><p>{t('c.removePrice.d', { name: serviceName })}</p><Err msg={remove.error} /></div>
      </Modal>
    </div>
  );
  const describe = (v: PriceFields) => [
    v.price ? shown(v.price, (n) => egp(n, lang)) : t('c.unpriced'),
    v.km && shown(v.km, (n) => km(n, lang)), v.days && `${t('c.prices.days')} ${shown(v.days, (n) => num(n, lang))}`, v.includes,
  ].filter(Boolean).join(' · ');
  const feedback = (
    <>
      {conflict && <div className="notice stack price-conflict">
        <strong>{t('c.conflict')}</strong>
        <p><b>{t('c.savedVersion')}</b> · {describe(saved)}</p>
        <p><b>{t('c.myVersion')}</b> · {describe(value)}</p>
        <div className="row">
          <button className="btn btn-sm btn-line" onClick={() => drop(draft)}>{t('c.useSaved')}</button>
          <button className="btn btn-sm btn-ink" onClick={() => edit({ ...draft, base: saved })}>{t('c.keepMine')}</button>
        </div>
      </div>}
      <Err msg={error} />
    </>
  );
  if (compact) return (
    <div className="model-row" data-model={model.id}>
      <button className="model-summary" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{name}</span>
        <span className={stale ? 'due-soon' : ''}>{value.price ? shown(value.price, (n) => egp(n, lang)) : t('c.unpriced')}</span>
        <Icon name="chev" size={16} />
      </button>
      {open && <div className="model-editor">
        <Field label={t('c.prices.price')}>{input('price', t('c.prices.price'))}</Field>
        <Field label={t('c.prices.km')}>{input('km', t('c.prices.km'))}</Field>
        <Field label={t('c.prices.days')}>{input('days', t('c.prices.days'))}</Field>
        <Field label={t('pkg.includes')}>{input('includes', t('pkg.includes'))}</Field>
        {price && <span className={`small ${stale ? 'due-soon' : 'muted'}`}>{t('c.prices.updated', { date: updated })}</span>}
        {actions}
      </div>}
      {feedback}
    </div>
  );
  return (
    <>
      <tr data-model={model.id}>
        <td>{name}</td>
        <td>{input('price', t('c.prices.price'))}</td>
        <td>{input('km', t('c.prices.km'))}</td>
        <td>{input('days', t('c.prices.days'))}</td>
        <td>{input('includes', t('pkg.includes'))}</td>
        <td className={stale ? 'small due-soon' : 'small muted'}>{updated}</td>
        <td>{actions}</td>
      </tr>
      {(conflict || error) && <tr><td colSpan={7}>{feedback}</td></tr>}
    </>
  );
}

const KINDS: Record<PackageKind, [string, string]> = {
  scheduled: ['Scheduled service', 'صيانة دورية'], oil: ['Oil change', 'تغيير زيت'], brakes: ['Brakes', 'فرامل'],
  filters: ['Filters', 'فلاتر'], diagnostic: ['Diagnosis', 'كشف وفحص'], other: ['Other', 'أخرى'],
};

function FillAll({ pkg, models, blocked, refresh }: {
  pkg: PackageWithPrices; models: CarModel[]; blocked: boolean; refresh(): void;
}) {
  const { t, lang } = useI18n();
  const { fills, setFill } = useDrafts();
  const fill = fills[pkg.id];
  const v = fill?.value ?? fields();
  const setV = (value: PriceFields) => setFill(pkg.id, value, pkg.prices);
  const [confirm, setConfirm] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const { busy, error, run, setError } = useAction();
  const existing = new Map(pkg.prices.map((pr) => [pr.car_model_id, pr]));
  const priced = models.filter((m) => existing.has(m.id)).length;
  const changed = fill ? models.filter((m) => {
    const saved = existing.get(m.id)?.price_egp;
    return saved !== fill.originalPrices[m.id] && saved !== readNumber(v.price);
  }) : [];
  const apply = () => run(async () => {
    const price = numberToSave(v.price) ?? 0;
    setCount(0);
    const latest = (await store.listPackages(pkg.center_id)).find((p) => p.id === pkg.id);
    if (!latest || models.some((m) => !equal(fields(existing.get(m.id)), fields(latest.prices.find((p) => p.car_model_id === m.id))))) {
      setError('c.fillChanged');
      refresh();
      return;
    }
    for (const model of models) {
      const prev = existing.get(model.id);
      await store.savePrice({
        package_id: pkg.id, car_model_id: model.id, price_egp: price,
        interval_km: v.km ? numberToSave(v.km) || null : prev?.interval_km ?? null,
        interval_days: v.days ? numberToSave(v.days) || null : prev?.interval_days ?? null,
        includes: prev?.includes ?? null,
      });
      setCount((n) => (n ?? 0) + 1);
    }
    setV(fields());
    setConfirm(false);
  });
  const input = (k: 'price' | 'km' | 'days', title: string) => (
    <Field label={title}><input className="input num" inputMode="numeric" disabled={busy} value={v[k]} onChange={(e) => {
      setV({ ...v, [k]: cleanNumber(e.target.value) });
      setCount(null); setError(null);
    }} /></Field>
  );
  const result = <>
    {count !== null && <p role="status" className="small">{t('c.savedCount', { n: num(count, lang), total: num(models.length, lang) })}</p>}
    <Err msg={error} />
  </>;
  const close = () => { if (!busy) setConfirm(false); };
  return (
    <details className="fill-all">
      <summary>{t('c.fill')}{fills[pkg.id] && ` · ${t('c.unsaved')}`}</summary>
      <div className="stack">
        <p className="small">{t('c.fillHint')}</p>
        <div className="fill-fields">
          {input('price', t('c.prices.price'))}
          {input('km', t('c.prices.km'))}
          {input('days', t('c.prices.days'))}
          <button className="btn btn-ink" disabled={blocked || busy || !v.price || !models.length}
            onClick={() => { setCount(null); setError(null); if ([v.price, v.km, v.days].some((x) => x && readNumber(x) === null)) setError('err.number'); else if (priced || changed.length) setConfirm(true); else void apply(); }}>
            {t('c.fillApply', { n: num(models.length, lang) })}
          </button>
        </div>
        {fills[pkg.id] && <button className="btn btn-quiet btn-sm" disabled={busy}
          onClick={() => { setV(fields()); setCount(null); setError(null); }}>{t('cancel')}</button>}
        {blocked && <p className="small">{t('c.fillBlocked')}</p>}
        {!confirm && result}
      </div>
      <Modal open={confirm && !!fill} onClose={close} title={t('c.fillConfirm', { n: num(priced, lang) })}
        footer={<><button className="btn btn-line" disabled={busy} onClick={close}>{t('cancel')}</button>
          <button className="btn btn-primary" disabled={busy || blocked} onClick={apply}>{t('c.fillApply', { n: num(models.length, lang) })}</button></>}>
        <div className="stack">
          <p>{t('c.fillDetails', { name: lang === 'ar' && pkg.name_ar || pkg.name, price: shown(v.price, (n) => egp(n, lang)), n: num(models.length, lang) })}</p>
          {!busy && changed.length > 0 && <div className="notice" role="status">
            <strong>{t('c.fillReview')}</strong>
            {changed.map((model) => {
              const current = existing.get(model.id);
              return <p key={model.id}><bdi>{model.name} · {model.engine}</bdi> — {current ? egp(current.price_egp, lang) : t('c.unpriced')}</p>;
            })}
          </div>}
          <p className="small muted">{t('c.fillHint')}</p>
          {result}
        </div>
      </Modal>
    </details>
  );
}

/** Add or edit a service. Only the service itself is saved: its prices and any unsaved price edits stay as they are. */
function ServiceForm({ centerId, pkg, open, onClose, onSaved }: { centerId: string; pkg?: ServicePackage; open: boolean; onClose(): void; onSaved(id: string): void }) {
  const { t, lang } = useI18n();
  const L = (en: string, ar: string) => (lang === 'ar' ? ar : en);
  const [f, setF] = useState({ name: pkg?.name ?? '', name_ar: pkg?.name_ar ?? '', kind: pkg?.kind ?? 'scheduled' as PackageKind, duration_min: String(pkg?.duration_min ?? 60), description: pkg?.description ?? '' });
  const { busy, error, run, setError } = useAction();
  return (
    <Modal open={open} onClose={onClose} title={t(pkg ? 'c.prices.editPkg' : 'c.prices.addPkg')}
      footer={<><button className="btn btn-line" onClick={onClose}>{t('cancel')}</button>
        <button className="btn btn-primary" disabled={busy || !(f.name.trim() || f.name_ar.trim())} onClick={() => run(async () => {
          const saved = await store.savePackage({
            ...(pkg && { id: pkg.id }), center_id: centerId, name: nameToSave(f.name.trim() || f.name_ar), name_ar: f.name_ar.trim() || null,
            kind: f.kind, duration_min: minutesToSave(f.duration_min), description: f.description || null, active: pkg?.active ?? true,
          });
          onSaved(saved.id); onClose();
        })}>{t('save')}</button></>}>
      <div className="stack" onChange={() => setError(null)}>
        <div className="grid-2">
          <Field label={L('Name in English', 'الاسم بالإنجليزي')}><input className="input" dir={f.name ? 'auto' : undefined} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={L('e.g. 20,000 km scheduled service', 'مثلًا: 20,000 km scheduled service')} /></Field>
          <Field label={L('Name in Arabic', 'الاسم بالعربي')}><input className="input" dir="rtl" value={f.name_ar} onChange={(e) => setF({ ...f, name_ar: e.target.value })} placeholder={L('e.g. صيانة الـ 20,000 كم', 'مثلًا: صيانة الـ 20,000 كم')} /></Field>
        </div>
        <div className="grid-2">
          <Field label={L('Type', 'النوع')}>
            <select className="select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as PackageKind })}>
              {['scheduled', 'oil', 'brakes', 'filters', 'diagnostic', 'other'].map((k) => <option key={k} value={k}>{KINDS[k as PackageKind][lang === 'ar' ? 1 : 0]}</option>)}
            </select>
          </Field>
          <Field label={L('Duration (minutes)', 'المدة (بالدقايق)')}><input className="input num" inputMode="numeric" value={f.duration_min} onChange={(e) => setF({ ...f, duration_min: cleanNumber(e.target.value) })} /></Field>
        </div>
        <Field label={L('What it includes', 'بتشمل إيه')}><textarea className="textarea" dir="auto" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Err msg={error} />
      </div>
    </Modal>
  );
}

function DeleteService({ id, disabled }: { id: string; disabled: boolean }) {
  const { t } = useI18n();
  const { busy, error, run } = useAction();
  return (
    <div className="stack">
      <ConfirmButton className="btn btn-danger btn-sm" disabled={disabled || busy} label={t('delete')}
        question={t('c.service.delete.q')} detail={t('c.service.delete.d')}
        confirmLabel={t('delete')} onConfirm={() => void run(() => store.deletePackage(id))} />
      <Err msg={error} />
    </div>
  );
}

export default function Prices() {
  const c = useCenter();
  const { t, lang } = useI18n();
  const compact = useSyncExternalStore(watchWidth, () => compactPrices.matches);
  const [version, setVersion] = useState(0);
  const pkgs = useQuery(() => store.listPackages(c.id), [c.id, version]);
  const refresh = () => setVersion((n) => n + 1);
  const { drafts, drop, fills, setFill } = useDrafts();
  const changes = Object.values(drafts);
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ServicePackage | null>(null);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Draft | null>(null);
  const { busy, error, run, setError } = useAction();

  if (pkgs.loading && !pkgs.data) return <div className="page"><Loading /></div>;
  if (!pkgs.data) return <div className="page"><LoadError msg={pkgs.error ?? t('err.unknown')} retry={pkgs.retry} /></div>;
  const list = pkgs.data;
  const active = list.find((p) => p.id === sel) ?? list.find((p) => p.id === (changes[0]?.pkg ?? Object.keys(fills)[0])) ?? list[0];
  const models = MODELS.filter((m) => c.brand_ids.includes(m.brand));
  const prices = new Map(active?.prices.map((p) => [p.car_model_id, p]));
  const stale = active?.prices.some((p) => daysBetween(p.updated_at.slice(0, 10), today()) > 30);
  const name = (p: PackageWithPrices) => lang === 'ar' && p.name_ar || p.name;
  const hasRows = (p: PackageWithPrices) => changes.some((d) => d.pkg === p.id);
  const edited = (p: PackageWithPrices) => hasRows(p) || !!fills[p.id];
  const query = search.trim().toLowerCase();
  const groups = BRANDS.filter((b) => c.brand_ids.includes(b.id)).map((brand, index) => {
    const all = models.filter((m) => m.brand === brand.id);
    const matches = all.filter((m) => `${brand.name} ${brand.name_ar} ${m.name} ${m.engine}`.toLowerCase().includes(query));
    const count = all.filter((m) => prices.has(m.id)).length;
    const dirty = all.some((m) => drafts[draftKey(active?.id, m.id)]);
    const key = `${active?.id}:${brand.id}`;
    const open = !compact || (expanded[query ? key + ':search' : key] ?? (!!query || index === 0 || count < all.length));
    return { brand, key, matches, count, total: all.length, dirty, open };
  }).filter((g) => g.matches.length > 0);
  const orphan = changes.find((d) => !list.some((p) => p.id === d.pkg) || !models.some((m) => m.id === d.model));
  const select = (id: string) => { setSel(id); setSearch(''); };
  const review = (d: Draft) => {
    const model = models.find((m) => m.id === d.model);
    if (!model) return;
    select(d.pkg);
    setExpanded((e) => ({ ...e, [`${d.pkg}:${model.brand}`]: true }));
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`[data-model="${d.model}"]`);
      const toggle = row?.querySelector<HTMLButtonElement>('.model-summary');
      if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click();
      row?.scrollIntoView({ block: 'center' });
      (toggle ?? row?.querySelector('input'))?.focus({ preventScroll: true });
    });
  };
  const save = (batch: Draft[]) => run(async () => {
    if (active) setSel(active.id);
    const latest = await store.listPackages(c.id);
    for (const draft of batch) {
      setFailed(draft);
      const pkg = latest.find((p) => p.id === draft.pkg);
      const current = fields(pkg?.prices.find((p) => p.car_model_id === draft.model));
      if (pkg && equal(current, draft.value)) { drop(draft); continue; }
      if (!pkg || !equal(current, draft.base)) {
        refresh();
        setError('c.resolve');
        review(draft);
        return;
      }
      const v = draft.value;
      await store.savePrice({
        package_id: draft.pkg, car_model_id: draft.model, price_egp: numberToSave(v.price) ?? 0,
        interval_km: numberToSave(v.km) || null, interval_days: numberToSave(v.days) || null, includes: v.includes || null,
      });
      drop(draft);
    }
    setFailed(null);
  });
  const problem = failed && changes.includes(failed) ? failed : null;
  const message = !failed || problem ? error : null;
  return (
    <div className="page stack prices-page">
      <header className="spread">
        <h1>{t('c.prices.title')}</h1>
        <button className="btn btn-ink btn-sm" onClick={() => setAdding(true)}><Icon name="plus" size={18} />{t('c.prices.addPkg')}</button>
      </header>
      <Err msg={pkgs.error} />
      {active ? <>
        {compact ? (
          <select className="select service-select" aria-label={t('c.service')} value={active.id} onChange={(e) => select(e.target.value)}>
            {list.map((p) => <option key={p.id} value={p.id}>{name(p)} · {p.prices.length}/{models.length}{edited(p) ? ' • ' + t('c.unsaved') : ''}</option>)}
          </select>
        ) : (
          <div className="row service-choices" role="group" aria-label={t('c.service')}>
            {list.map((p) => (
              <button key={p.id} className="choice" aria-pressed={active.id === p.id} onClick={() => select(p.id)}>
                <span className="strong small">{name(p)}</span>
                <span className="choice-meta">{p.prices.length}/{models.length}{edited(p) && ' · ' + t('c.unsaved')}</span>
              </button>
            ))}
          </div>
        )}
        <div className="spread service-info">
          <p className="small muted" dir="auto">{pkgDescription(active, lang)}</p>
          <div className="row service-buttons">
            <button className="btn btn-line btn-sm" disabled={busy} onClick={() => setEditing(active)}>{t('c.prices.editPkg')}</button>
            <DeleteService key={active.id} id={active.id} disabled={edited(active) || busy} />
          </div>
        </div>
        {stale && <p className="notice">{t('c.prices.stale')}</p>}
        <div className="price-tools">
          <input className="input" type="search" aria-label={t('c.searchModels')} placeholder={t('c.searchModels')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <FillAll key={active.id} pkg={active} models={models} blocked={hasRows(active) || busy} refresh={refresh} />
        </div>
        {!groups.length && <p className="muted">{t('c.noModels')}</p>}
        {groups.map(({ brand, key, matches, count, total, dirty, open }) => {
          const rows = matches.map((m) => (
            <PriceRow key={m.id} pkg={active.id} serviceName={name(active)} model={m} price={prices.get(m.id)} compact={compact}
              save={save} busy={busy} error={problem?.pkg === active.id && problem.model === m.id ? message : null} />
          ));
          const title = <><span>{lang === 'ar' ? brand.name_ar : brand.name}</span>
            {dirty && <span className="price-dirty">{t('c.unsaved')}</span>}
            <span className="num small muted">{count}/{total}</span></>;
          return (
            <section className="panel price-brand" key={key}>
              {compact ? <h2><button className="brand-title" aria-expanded={open} onClick={() => {
                setExpanded({ ...expanded, [query ? key + ':search' : key]: !open });
              }}>{title}<Icon name="chev" size={18} /></button></h2> : <h2 className="brand-title">{title}</h2>}
              {open && (compact ? rows : (
                <table>
                  <thead><tr><th>{t('c.prices.model')}</th><th>{t('c.prices.price')}</th><th>{t('c.prices.km')}</th><th>{t('c.prices.days')}</th><th>{t('pkg.includes')}</th><th>{t('c.updated')}</th><th /></tr></thead>
                  <tbody>{rows}</tbody>
                </table>
              ))}
            </section>
          );
        })}
      </> : <p className="notice">{lang === 'ar' ? 'ضيف أول خدمة وحط سعرها لكل موديل. العملاء مش هيشوفوا مركزك غير لما يبقى فيه سعر لموديل عربيتهم.' : 'Add your first service and price it per model. Customers only see your center once their model has a price.'}</p>}
      {Object.keys(fills).filter((id) => !list.some((p) => p.id === id)).map((id) => (
        <div key={id} className="notice spread"><span>{t('c.gone')} · {shown(fills[id].value.price, (n) => egp(n, lang))}</span>
          <button className="btn btn-line btn-sm" onClick={() => setFill(id, fields())}>{t('cancel')}</button></div>
      ))}
      {orphan && <div className="notice spread"><span>{t('c.gone')} · {shown(orphan.value.price, (n) => egp(n, lang))}</span>
        <button className="btn btn-line btn-sm" onClick={() => drop(orphan)}>{t('cancel')}</button></div>}
      {changes.length > 0 && (
        <div className="draft-bar">
          {message && <Err msg={message} />}
          <div className="spread">
            <button className="btn btn-quiet btn-sm" title={t('c.review')} onClick={() => review(problem ?? changes[0])}>
              {t('c.unsavedCount', { n: num(changes.length, lang) })}<Icon name="chev" size={16} className="flip" />
            </button>
            <button className="btn btn-primary btn-sm" disabled={busy || !!orphan} onClick={() => save(changes)}>{t('c.saveChanges')}</button>
          </div>
        </div>
      )}
      <ServiceForm key={adding ? 'add-open' : 'add'} centerId={c.id} open={adding} onClose={() => setAdding(false)} onSaved={select} />
      <ServiceForm key={editing?.id ?? 'edit'} centerId={c.id} pkg={editing ?? undefined} open={!!editing} onClose={() => setEditing(null)} onSaved={setSel} />
    </div>
  );
}

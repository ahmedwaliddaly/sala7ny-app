import { useId, useMemo, useState } from 'react';
import { groupName, useI18n } from '../lib/i18n';
import { BRANDS, cleanNumber, modelById, modelsForBrand, numberToSave } from '../lib/logic';
import { store, useAction } from '../lib/store';
import type { Car } from '../lib/types';
import { Err, Field, Modal } from './ui';

export default function CarForm({ open, onClose, car }: { open: boolean; onClose(): void; car?: Car | null }) {
  const { t, lang } = useI18n();
  const initialModel = car ? modelById(car.car_model_id) : undefined;
  const [brand, setBrand] = useState<number>(initialModel?.brand ?? 0);
  const [model, setModel] = useState<number>(car?.car_model_id ?? 0);
  const [year, setYear] = useState<number>(car?.year ?? 0);
  const [plate, setPlate] = useState(car?.plate ?? '');
  const [mileage, setMileage] = useState<string>(car ? String(car.current_mileage) : '');
  const [nickname, setNickname] = useState(car?.nickname ?? '');
  const { busy, error, code, run, setError } = useAction();
  const errId = useId();

  const models = useMemo(() => (brand ? modelsForBrand(brand) : []), [brand]);
  const m = modelById(model);
  const years = m ? Array.from({ length: m.to - m.from + 1 }, (_, i) => m.to - i) : [];
  const groups = [...new Set(BRANDS.map((b) => b.group))];

  const save = () => run(async () => {
    if (!model || !year) throw new Error('Pick the model and year');
    const km = numberToSave(mileage);
    // 0 is fine for a new car, but it would hide when a car that has a reading is due.
    if (km === null || (km === 0 && car?.current_mileage)) throw new Error('Enter the mileage');
    await store.saveCar({ id: car?.id, car_model_id: model, year, plate: plate.trim() || null, current_mileage: km, nickname: nickname.trim() || null });
    onClose();
  });

  return (
    <Modal open={open} onClose={onClose} title={car ? t('car.edit') : t('garage.add')}
      footer={<>
        <button className="btn btn-line" onClick={onClose}>{t('cancel')}</button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>{t('car.save')}</button>
      </>}>
      <div className="stack" onChange={() => setError(null)}>
        <Field label={t('car.brand')} errorId={code === 'err.modelYear' && !brand && errId}>
          <select className="select" value={brand} onChange={(e) => { setBrand(Number(e.target.value)); setModel(0); setYear(0); }}>
            <option value={0}>—</option>
            {groups.map((g) => (
              <optgroup key={g} label={groupName(g, t)}>
                {BRANDS.filter((b) => b.group === g).map((b) => <option key={b.id} value={b.id}>{lang === 'ar' ? b.name_ar : b.name}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        <div className="grid-2">
          <Field label={t('car.model')} errorId={code === 'err.modelYear' && !model && errId}>
            <select className="select" value={model} disabled={!brand} onChange={(e) => { setModel(Number(e.target.value)); setYear(0); }}>
              <option value={0}>—</option>
              {models.map((x) => <option key={x.id} value={x.id}>{x.name} {x.engine} ({x.from}–{x.to})</option>)}
            </select>
          </Field>
          <Field label={t('car.year')} errorId={code === 'err.modelYear' && !year && errId}>
            <select className="select" value={year} disabled={!model} onChange={(e) => setYear(Number(e.target.value))}>
              <option value={0}>—</option>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
        </div>
        <div className="grid-2">
          <Field label={t('car.mileage')} errorId={(code === 'err.mileage' || code === 'err.number') && errId}><input className="input num" inputMode="numeric" value={mileage} onChange={(e) => setMileage(cleanNumber(e.target.value))} /></Field>
          <Field label={t('car.plate')}><input className="input" dir="rtl" value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="ر ص ب 4821" /></Field>
        </div>
        <Field label={t('car.nickname')}><input className="input" value={nickname} onChange={(e) => setNickname(e.target.value)} /></Field>
        <Err id={errId} msg={error} />
      </div>
    </Modal>
  );
}

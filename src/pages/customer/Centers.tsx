import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Empty, Icon, LoadError, Loading, Mono } from '../../components/ui';
import { m, spring } from '../../components/motion';
import { areaName, useI18n } from '../../lib/i18n';
import { AREAS, BRANDS, carBrandId, carLabel, centerName, distanceKm, egp, priceFor } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import { useOpeningHours } from './visit';

export default function Centers() {
  const { t, lang } = useI18n();
  const hours = useOpeningHours();
  const [params, setParams] = useSearchParams();
  const [area, setArea] = useState('');
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const cars = useQuery(() => store.myCars(), []);
  const car = cars.data?.find((c) => c.id === params.get('car')) ?? cars.data?.[0] ?? null;
  const carId = car?.id ?? '';
  const brandId = car ? carBrandId(car) : undefined;

  const centers = useQuery(async () => {
    if (!car) return null;
    const list = await store.listCenters({ brandId, area: area || undefined });
    return Promise.all(list.map(async (c) => {
      const pk = await store.listPackages(c.id);
      const mine = pk.filter((p) => p.active).map((p) => priceFor(p.prices, car.car_model_id)).filter(Boolean);
      return { c, from: mine.length ? Math.min(...mine.map((p) => p!.price_egp)) : null, count: mine.length };
    })).then((rs) => ({ for: `${car.id}/${area}`, rows: rs.filter((r) => r.count > 0) }));
  }, [car?.id, area]);

  const [locErr, setLocErr] = useState(false);
  const locate = () => {
    setLocErr(false);
    if (!navigator.geolocation) { setLocErr(true); return; }
    navigator.geolocation.getCurrentPosition((p) => setHere({ lat: p.coords.latitude, lng: p.coords.longitude }), () => setLocErr(true), { timeout: 8000 });
  };
  // Rows for another car or area don't count: they are on screen for a moment after a change.
  const ready = centers.data?.for === `${carId}/${area}`;
  const rows = [...(ready ? centers.data!.rows : [])].map((r) => ({ ...r, dist: here && r.c.lat != null && r.c.lng != null ? distanceKm(here, { lat: r.c.lat, lng: r.c.lng }) : null }))
    .sort((a, b) => (a.dist != null && b.dist != null ? a.dist - b.dist : b.c.rating_avg - a.c.rating_avg));

  if (cars.loading) return <div className="page"><Loading /></div>;
  if (!cars.data) return <div className="page"><LoadError msg={cars.error ?? t('err.unknown')} retry={cars.retry} /></div>;
  if (!cars.data.length) {
    return <div className="page"><div className="panel"><Empty text={t('centers.addCar')} action={<Link className="btn btn-primary" to="/app?add=1">{t('garage.add')}</Link>} /></div></div>;
  }
  const ar = lang === 'ar';

  return (
    <>
    <div className="band">
      <div className="band-in stack" style={{ '--gap': '18px' } as React.CSSProperties}>
        <h1>{t('centers.title', { car: carLabel(car, lang) })}</h1>
        {cars.data.length > 1 && (
          <div className="chips" role="group" aria-label={t('centers.pick')}>
            {cars.data.map((c) => (
              <button key={c.id} className="chip" aria-pressed={c.id === carId} onClick={() => setParams({ car: c.id })}
                style={c.id === carId ? undefined : { background: 'rgba(255,255,255,.08)', borderColor: 'rgba(255,255,255,.14)', color: '#E3E2F3' }}>
                {c.id === carId && <m.span layoutId="car-chip" className="chip-bg chip-orange" transition={spring} />}
                <Icon name="car" size={16} />{carLabel(c, lang)}
              </button>
            ))}
          </div>
        )}
        <div className="row" style={{ '--gap': '10px' } as React.CSSProperties}>
          <label className="row small" style={{ '--gap': '8px' } as React.CSSProperties}>
            <span className="sr-only">{t('centers.area')}</span>
            <select className="select" aria-label={t('centers.area')} style={{ width: 190, minHeight: 44, backgroundColor: '#fff' }} value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">{t('centers.any')}</option>
              {AREAS.map((a) => <option key={a} value={a}>{areaName(a, t)}</option>)}
            </select>
          </label>
          <button className="btn btn-glass btn-sm" style={{ minHeight: 44 }} onClick={locate}><Icon name="pin" size={18} />{ar ? 'الأقرب ليا' : 'Nearest to me'}</button>
        </div>
        {locErr && <p className="small muted">{ar ? 'مقدرناش نعرف مكانك هنا. اختار المنطقة من القايمة.' : "Your location isn't available here. Pick your area from the list."}</p>}
      </div>
    </div>

    <div className="page stack" style={{ '--gap': '18px' } as React.CSSProperties}>
      {!ready && (centers.loading || !centers.error ? <Loading rows={2} /> : <LoadError msg={centers.error} retry={centers.retry} />)}
      {ready && rows.length === 0 && <div className="panel"><Empty icon="search" text={t(area ? 'centers.none' : 'centers.noneAll')} action={area ? <button className="btn btn-line" onClick={() => setArea('')}>{t('centers.any')}</button> : undefined} /></div>}
      {rows.length > 0 && (
        <div className="center-grid">
          {rows.map(({ c, from, count, dist }) => {
            const name = centerName(c, lang);
            return (
                <Link key={c.id} to={`/app/centers/${c.id}?car=${carId}`} className="center-card">
                  <div className="center-cover">
                    <Cover seed={c.id} />
                    <Mono name={c.name} />
                    <div className="brands">{c.brand_ids.slice(0, 4).map((id) => <span key={id}>{BRANDS.find((b) => b.id === id)?.[ar ? 'name_ar' : 'name']}</span>)}</div>
                  </div>
                  <div className="center-body">
                    <div className="spread" style={{ alignItems: 'flex-start' }}>
                      <span className="strong" style={{ fontSize: '1.12rem' }}>{name}</span>
                      {c.rating_count > 0
                        ? <span className="rating small"><Icon name="star" size={16} />{c.rating_avg.toFixed(1)} <span className="muted" style={{ fontWeight: 400 }}>({c.rating_count})</span></span>
                        : <span className="tiny muted">{t('centers.noReviews')}</span>}
                    </div>
                    <span className="small muted row" style={{ '--gap': '6px', flexWrap: 'nowrap' } as React.CSSProperties}><Icon name="pin" size={15} style={{ flex: '0 0 auto' }} /><span>{areaName(c.area, t)}{dist != null && ` — ${t('centers.km', { n: dist.toFixed(1) })}`}</span></span>
                    <span className="small muted row" style={{ '--gap': '6px', flexWrap: 'nowrap' } as React.CSSProperties}><Icon name="clock" size={15} style={{ flex: '0 0 auto' }} />
                      <span>{hours(c)}</span>
                    </span>
                  </div>
                  <div className="center-foot">
                    <span className="tiny muted">{t('centers.count', { n: count })}</span>
                    <span className="price" style={{ color: 'var(--orange-ink)' }}>{from != null ? t('centers.from', { price: egp(from, lang) }) : t('centers.noPrice')}</span>
                  </div>
                </Link>
            );
          })}
        </div>
      )}
    </div>
    </>
  );
}

/** Abstract cover so every centre card has its own look without photos. */
export function Cover({ seed }: { seed: string }) {
  let h = 0; for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const x = 20 + (h % 60), y = 10 + ((h >> 8) % 60), r = 70 + ((h >> 16) % 50);
  return (
    <svg width="100%" height="100%" viewBox="0 0 320 104" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
      <defs><filter id={`blur-${seed}`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="22" /></filter></defs>
      <rect width="320" height="104" fill="#17143F" />
      <g filter={`url(#blur-${seed})`}>
        <circle cx={x * 3.2} cy={y + 20} r={r * 0.75} fill="#FF6B1A" opacity=".85" />
        <circle cx={320 - x * 2} cy={104 + y / 3} r={r * 0.8} fill="#4B42C9" opacity=".8" />
      </g>
      <path d="M0 80 Q 80 60 160 78 T 320 70 V104 H0Z" fill="rgba(255,255,255,.06)" />
    </svg>
  );
}

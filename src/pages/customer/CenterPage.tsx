import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Empty, Icon, LoadError, Loading, Mono, Stars } from '../../components/ui';
import { areaName, fmtDay, useI18n } from '../../lib/i18n';
import { carBrandId, carLabel, centerName, egp, km, pkgDescription, pkgName, placeLine, priceFor, priceIncludes, personName } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';
import { ContactRow, useOpeningHours } from './visit';

export default function CenterPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const { t, lang } = useI18n();
  const hours = useOpeningHours();
  const center = useQuery(() => store.getCenter(id), [id]);
  const cars = useQuery(() => store.myCars(), []);
  const pkgs = useQuery(() => store.listPackages(id), [id]);
  const reviews = useQuery(() => store.centerReviews(id), [id]);

  const car = cars.data?.find((c) => c.id === params.get('car')) ?? cars.data?.find((c) => center.data?.brand_ids.includes(carBrandId(c))) ?? cars.data?.[0] ?? null;
  if (center.loading || cars.loading || pkgs.loading) return <div className="page"><Loading /></div>;
  const failed = [center, cars, pkgs].find((q) => q.error && q.data === undefined);
  if (failed) return <div className="page"><LoadError msg={failed.error!} retry={() => [center, cars, pkgs].forEach((q) => q.error && q.retry())} /></div>;
  const c = center.data;
  if (!c) return <div className="page"><div className="panel"><Empty icon="search" text={t('err.notFound')} action={<Link className="btn btn-primary" to="/app/centers">{t('nav.centers')}</Link>} /></div></div>;

  const priced = (pkgs.data ?? []).filter((p) => p.active).map((p) => ({ p, price: car ? priceFor(p.prices, car.car_model_id) : null }))
    .filter((x) => x.price);
  const lastUpdate = priced.map((x) => x.price!.updated_at).sort().pop();

  const ar = lang === 'ar';
  const name = centerName(c, lang);
  const place = placeLine(c, areaName(c.area, t), lang);
  return (
    <>
    <div className="band band-compact">
      <div className="band-in stack" style={{ '--gap': '12px' } as React.CSSProperties}>
        <Link to={`/app/centers${car ? `?car=${car.id}` : ''}`} className="back" style={{ color: '#C9C7E8' }}><Icon name="back" size={18} />{t('back')}</Link>
        <div className="center-hero">
          <Mono name={c.name} />
          <div className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
            <h1 className={name.length > 40 ? 'long' : undefined}>{name}</h1>
            <div className="row small" style={{ '--gap': '10px', color: '#C9C7E8' } as React.CSSProperties}>
              {c.rating_count > 0 && <span className="rating" style={{ color: '#fff' }}><Icon name="star" size={16} />{c.rating_avg.toFixed(1)}</span>}
              <span>{c.rating_count > 0 ? t('centers.reviews', { n: c.rating_count }) : t('centers.noReviews')}</span>
            </div>
          </div>
        </div>
        {!c.closed_at && <div className="info-lines">
          <span><Icon name="pin" size={16} /><span>{place.area && `${place.area} — `}<bdi>{place.address}</bdi></span></span>
          <span><Icon name="clock" size={16} /><span>{hours(c)}</span></span>
        </div>}
        <ContactRow center={c} className="btn-glass" message={ar ? 'أهلًا، لقيتكم على صلّحني' : 'Hi, I found you on Sala7ny'} />
      </div>
    </div>

    <div className="page stack" style={{ '--gap': '30px' } as React.CSSProperties}>
      {c.closed_at ? <section className="panel panel-pad stack"><p className="strong">{t('centers.closedForGood')}</p><Link className="btn btn-primary" to="/app/centers">{t('nav.centers')}</Link></section>
      : <section className="panel panel-pad stack" style={{ '--gap': '14px' } as React.CSSProperties}>
        <div className="section-head">
          <h2>{car ? t('centers.services', { car: carLabel(car, lang) }) : t('centers.addCar')}</h2>
          {lastUpdate && <span className="small muted">{t('centers.updated', { date: fmtDay(lastUpdate.slice(0, 10), lang, { day: 'numeric', month: 'short' }) })}</span>}
        </div>
        {!car && <Link className="btn btn-primary" to="/app?add=1">{t('garage.add')}</Link>}
        {car && priced.length === 0 && <Empty icon="tag" text={t('centers.noPrices', { car: carLabel(car, lang) })} action={<Link className="btn btn-line" to={`/app/centers?car=${car.id}`}>{t('nav.centers')}</Link>} />}
        {priced.length > 0 && (
          <div className="menu">
            {priced.map(({ p, price }) => (
              <div key={p.id} className="service">
                <div className="service-top">
                  <h3>{pkgName(p, lang)}</h3>
                  <span className="price">{egp(price!.price_egp, lang)}</span>
                </div>
                {priceIncludes(price!, lang) && <p className="small">{t('pkg.includes')}: <bdi>{priceIncludes(price!, lang)}</bdi></p>}
                {(price!.interval_km || price!.interval_days) && (
                  <p className="tiny muted service-next"><Icon name="clock" size={14} />{t('pkg.interval', { when: [
                    price!.interval_km && km(price!.interval_km, lang),
                    price!.interval_days && t('pkg.months', { n: Math.max(1, Math.round(price!.interval_days / 30)) }),
                  ].filter(Boolean).join(` ${t('pkg.or')} `) })}</p>
                )}
                {pkgDescription(p, lang) && (pkgDescription(p, lang).length > 60
                  ? <details><summary>{t('pkg.details')}</summary><p className="small muted" dir="auto">{pkgDescription(p, lang)}</p></details>
                  : <p className="small muted" dir="auto">{pkgDescription(p, lang)}</p>)}
                <Link className="btn btn-primary btn-block" to={`/app/book/${c.id}/${p.id}?car=${car!.id}`}>{t('centers.book')}</Link>
              </div>
            ))}
          </div>
        )}
      </section>}

      <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
        <h2>{t('centers.reviewsTitle')}</h2>
        {reviews.error && !reviews.data && <LoadError msg={reviews.error} retry={reviews.retry} />}
        {reviews.data?.length === 0 && <p className="muted">{t('centers.noReviews')}</p>}
        {reviews.data && reviews.data.length > 0 && (
          <div className="grid-2" style={{ gap: 14 }}>
            {reviews.data.map((r) => (
              <div key={r.id} className="panel panel-pad stack" style={{ '--gap': '8px' } as React.CSSProperties}>
                <div className="spread"><Stars value={r.rating} size={17} /><span className="tiny muted">{fmtDay(r.created_at.slice(0, 10), lang, { month: 'short', year: 'numeric' })}</span></div>
                {r.comment && <p>{r.comment}</p>}
                <span className="small strong">{personName(r.reviewer_name, lang)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
    </>
  );
}

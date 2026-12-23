import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Empty, Icon, Loading, Mono, Stars } from '../../components/ui';
import { Rise, Stagger, m, spring } from '../../components/motion';
import { areaName, dayName, fmtDay, useI18n } from '../../lib/i18n';
import { carBrandId, carLabel, centerName, egp, km, mapsLink, priceFor, waLink } from '../../lib/logic';
import { store, useQuery } from '../../lib/store';

export default function CenterPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const { t, lang } = useI18n();
  const center = useQuery(() => store.getCenter(id), [id]);
  const cars = useQuery(() => store.myCars(), []);
  const pkgs = useQuery(() => store.listPackages(id), [id]);
  const reviews = useQuery(() => store.centerReviews(id), [id]);

  const car = cars.data?.find((c) => c.id === params.get('car')) ?? cars.data?.find((c) => center.data?.brand_ids.includes(carBrandId(c))) ?? null;
  if (center.loading || cars.loading) return <div className="page"><Loading /></div>;
  const c = center.data;
  if (!c) return <div className="page"><Empty text={t('err.notFound')} /></div>;

  const priced = (pkgs.data ?? []).filter((p) => p.active).map((p) => ({ p, price: car ? priceFor(p.prices, car.car_model_id) : null }))
    .filter((x) => x.price);
  const lastUpdate = priced.map((x) => x.price!.updated_at).sort().pop();
  const wa = waLink(c.whatsapp, lang === 'ar' ? 'أهلًا، لقيتكم على صلّحني' : 'Hi, I found you on Sala7ny');

  const ar = lang === 'ar';
  const name = centerName(c, lang);
  return (
    <>
    <div className="band">
      <div className="band-in stack" style={{ '--gap': '18px', paddingBottom: 96 } as React.CSSProperties}>
        <Link to={`/app/centers${car ? `?car=${car.id}` : ''}`} className="back" style={{ color: '#C9C7E8' }}><Icon name="back" size={18} />{t('back')}</Link>
        <div className="center-hero">
          <m.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring}><Mono name={c.name} /></m.div>
          <div className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
            <h1>{name}</h1>
            <div className="row small" style={{ '--gap': '10px', color: '#C9C7E8' } as React.CSSProperties}>
              {c.rating_count > 0 && <span className="rating" style={{ color: '#fff' }}><Icon name="star" size={16} />{c.rating_avg.toFixed(1)}</span>}
              <span>{c.rating_count > 0 ? t('centers.reviews', { n: c.rating_count }) : t('centers.noReviews')}</span>
            </div>
          </div>
        </div>
        <div className="info-chips">
          <span><Icon name="pin" size={16} />{areaName(c.area, t)} — {c.address}</span>
          <span><Icon name="clock" size={16} />{t('centers.open', { from: c.opens_at, to: c.closes_at })}{c.closed_days.length > 0 && `, ${t('centers.closed', { days: c.closed_days.map((d) => dayName(d, lang)).join(', ') })}`}</span>
        </div>
        <div className="row" style={{ '--gap': '8px' } as React.CSSProperties}>
          <a className="btn btn-glass btn-sm" href={mapsLink(c)} target="_blank" rel="noreferrer"><Icon name="pin" size={18} />{t('centers.maps')}</a>
          <a className="btn btn-glass btn-sm" href={`tel:${c.phone.replace(/\s/g, '')}`}><Icon name="phone" size={18} />{t('centers.call')}</a>
          {wa && <a className="btn btn-glass btn-sm" href={wa} target="_blank" rel="noreferrer"><Icon name="chat" size={18} />WhatsApp</a>}
        </div>
      </div>
    </div>

    <div className="page stack" style={{ '--gap': '30px' } as React.CSSProperties}>
      <section className="panel panel-pad stack" style={{ '--gap': '14px' } as React.CSSProperties}>
        <div className="section-head">
          <h2>{car ? t('centers.services', { car: carLabel(car, lang) }) : t('centers.addCar')}</h2>
          {lastUpdate && <span className="small muted">{t('centers.updated', { date: fmtDay(lastUpdate.slice(0, 10), lang, { day: 'numeric', month: 'short' }) })}</span>}
        </div>
        {car && priced.length === 0 && <Empty icon="tag" text={t('centers.none')} />}
        {priced.length > 0 && (
          <Stagger className="menu">
            {priced.map(({ p, price }) => (
              <Rise key={p.id} className="menu-item" style={{ background: '#FAFAFD', boxShadow: 'none' }}>
                <div className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
                  <h3>{ar && p.name_ar ? p.name_ar : p.name}</h3>
                  {p.description && <p className="small muted" style={{ maxWidth: '62ch' }}>{p.description}</p>}
                  {price!.includes && <p className="small"><span className="strong">{t('pkg.includes')}:</span> {price!.includes}</p>}
                  {(price!.interval_km || price!.interval_days) && (
                    <p className="tiny muted row" style={{ '--gap': '6px' } as React.CSSProperties}><Icon name="clock" size={14} />{t('pkg.interval', { km: km(price!.interval_km, lang), days: price!.interval_days ? `${Math.round(price!.interval_days / 30)} ${ar ? 'شهر' : 'months'}` : '—' })}</p>
                  )}
                </div>
                <div className="stack" style={{ '--gap': '8px', alignItems: 'flex-end' } as React.CSSProperties}>
                  <span className="price">{egp(price!.price_egp, lang)}</span>
                  <Link className="btn btn-primary btn-sm" to={`/app/book/${c.id}/${p.id}?car=${car!.id}`}>{t('centers.book')}</Link>
                </div>
              </Rise>
            ))}
          </Stagger>
        )}
      </section>

      <section className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
        <h2>{t('centers.reviewsTitle')}</h2>
        {reviews.data?.length === 0 && <p className="muted">{t('centers.noReviews')}</p>}
        {reviews.data && reviews.data.length > 0 && (
          <div className="grid-2" style={{ gap: 14 }}>
            {reviews.data.map((r) => (
              <m.div key={r.id} className="panel panel-pad stack" style={{ '--gap': '8px' } as React.CSSProperties} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
                <div className="spread"><Stars value={r.rating} size={17} /><span className="tiny muted">{fmtDay(r.created_at.slice(0, 10), lang, { month: 'short', year: 'numeric' })}</span></div>
                {r.comment && <p>{r.comment}</p>}
                <span className="small strong">{r.customer_name ?? ''}</span>
              </m.div>
            ))}
          </div>
        )}
      </section>
    </div>
    </>
  );
}

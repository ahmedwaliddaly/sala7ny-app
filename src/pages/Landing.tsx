import { Link } from 'react-router-dom';
import { DemoBar, LangToggle, useAuth } from '../components/shell';
import { Icon, Logo, Ring, Stamp, type IconName } from '../components/ui';
import { Rise, Stagger, m, spring } from '../components/motion';
import { useI18n } from '../lib/i18n';
import { egp, km } from '../lib/logic';
import { appUrl } from '../lib/product';

function PhoneDemo() {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  return (
    <m.div className="phone" initial={{ opacity: 0, y: 40, rotate: 2 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ type: 'spring', stiffness: 120, damping: 20, delay: 0.15 }}>
      <div className="phone-notch" />
      <div className="phone-screen">
        <div style={{ background: 'var(--night)', color: '#fff', padding: '52px 18px 56px' }}>
          <div className="tiny" style={{ color: '#C9C7E8' }}>{ar ? 'أهلًا أحمد' : 'Hi Ahmed'}</div>
          <div style={{ fontWeight: 700, fontSize: '1.2rem' }}>{ar ? 'عربياتي' : 'My garage'}</div>
        </div>
        <div style={{ padding: '0 12px 16px', marginTop: -40 }} className="stack">
          <div className="car-card">
            <div className="car-top" style={{ padding: '16px 16px 12px' }}>
              <div className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
                <span className="car-name" style={{ fontSize: '1.05rem' }}>{ar ? 'أودي A3 2019' : 'Audi A3 2019'}</span>
                <span className="car-meta"><span className="pill">{km(58200, lang)}</span></span>
              </div>
              <Ring used={0.86} state="soon" big="24" sub={ar ? 'يوم' : 'days'} size={74} />
            </div>
            <div className="car-due soon" style={{ margin: '0 10px 12px', fontSize: '.8rem' }}>
              <Icon name="bell" size={18} style={{ color: 'var(--orange-ink)' }} />
              <span><b>{ar ? 'الصيانة قربت' : 'Service due soon'}</b> — {ar ? 'صيانة 10,000 كم' : '10,000 km service'}</span>
            </div>
          </div>
          <div className="panel" style={{ padding: 14, borderRadius: 18 }}>
            <div className="spread">
              <div>
                <div className="strong small">{ar ? 'مركز إيليت' : 'Elite VAG Service'}</div>
                <div className="tiny muted">{ar ? 'بكرة، الصبح' : 'Tomorrow, morning'}</div>
              </div>
              <span className="status st-confirmed">{ar ? 'متأكد' : 'Confirmed'}</span>
            </div>
          </div>
        </div>
      </div>
      <m.div className="float fa" style={{ insetInlineEnd: -44, top: 46 }} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ ...spring, delay: 0.7 }}>
        <span style={{ width: 34, height: 34, borderRadius: 10, background: 'var(--orange-soft)', color: 'var(--orange-ink)', display: 'grid', placeItems: 'center' }}><Icon name="receipt" size={18} /></span>
        <span><span className="tiny muted" style={{ display: 'block' }}>{ar ? 'سعر عربيتك' : 'Your price'}</span><b>{egp(5800, lang)}</b></span>
      </m.div>
      <m.div className="float fb" style={{ insetInlineStart: -40, bottom: 34, padding: 8 }} initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ ...spring, delay: 0.9 }}>
        <Stamp center={ar ? 'كرافت لصيانة' : 'Kraft German'} day="2026-10-02" small />
      </m.div>
    </m.div>
  );
}

export default function Landing() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const ar = lang === 'ar';
  const features: { k: 'p1' | 'p2' | 'p3'; icon: IconName }[] = [{ k: 'p1', icon: 'tag' }, { k: 'p2', icon: 'shield' }, { k: 'p3', icon: 'book' }];

  return (
    <>
      <DemoBar />
      <div className="band" style={{ paddingBottom: 40 }}>
        <header className="topbar" style={{ background: 'transparent', backdropFilter: 'none', position: 'relative' }}>
          <div className="topbar-in site-header">
            <Logo light />
            <span className="grow" />
            <LangToggle light />
            {user
              ? user.role === 'customer'
                ? <a className="btn btn-glass btn-sm" href={appUrl()}>{user.full_name.split(' ')[0]}</a>
                : <Link className="btn btn-glass btn-sm" to={`/${user.role}`}>{user.full_name.split(' ')[0]}</Link>
              : <Link className="btn btn-glass btn-sm" to="/signin">{t('signin')}</Link>}
          </div>
        </header>
        <div className="band-in" style={{ paddingTop: 0, paddingBottom: 24 }}>
          <section className="hero">
            <Stagger>
              <Rise><h1>{t('home.title')}</h1></Rise>
              <Rise><p className="lede">{t('home.sub')}</p></Rise>
              <Rise>
                <div className="row" style={{ marginTop: 30 }}>
                  <a className="btn btn-primary" href={appUrl()}>{t('home.cta')}</a>
                  <Link className="btn btn-glass" to="/signin?as=center">{t('home.center')}</Link>
                </div>
              </Rise>
              <Rise>
                <div className="trust">
                  <span><Icon name="tag" size={18} />{ar ? 'سعر ثابت لموديلك' : 'Fixed price per model'}</span>
                  <span><Icon name="shield" size={18} />{ar ? 'مفيش شغل زيادة من غير موافقتك' : 'No extra work without your OK'}</span>
                  <span><Icon name="pin" size={18} />{ar ? 'مدينة نصر والتجمع' : 'Nasr City & New Cairo'}</span>
                </div>
              </Rise>
            </Stagger>
            <PhoneDemo />
          </section>
        </div>
      </div>

      <main className="page" style={{ paddingTop: 56 }}>
        <m.section className="feature-grid" aria-label={t('home.why')} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.15 }}
          variants={{ hidden: {}, show: { transition: { staggerChildren: 0.08 } } }}>
          {features.map(({ k, icon }) => (
            <m.div key={k} className="feature" variants={{ hidden: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0 } }}>
              <span className="ico"><Icon name={icon} size={26} /></span>
              <h3 style={{ fontSize: '1.15rem' }}>{t(`home.${k}.t`)}</h3>
              <p className="muted">{t(`home.${k}.d`)}</p>
            </m.div>
          ))}
        </m.section>

        <section style={{ marginTop: 64 }} className="stack">
          <h2 style={{ fontSize: '1.7rem' }}>{t('home.how')}</h2>
          <m.ol className="steps" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.15 }}
            variants={{ hidden: {}, show: { transition: { staggerChildren: 0.07 } } }}>
            {(['s1', 's2', 's3', 's4'] as const).map((s) => (
              <m.li key={s} variants={{ hidden: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0 } }}><span>{t(`home.${s}`)}</span></m.li>
            ))}
          </m.ol>
        </section>

        <m.section className="cta-band" style={{ marginTop: 64 }} initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
          <div className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
            <h2>{t('home.centers.t')}</h2>
            <p>{t('home.centers.d')}</p>
          </div>
          <Link className="btn" to="/signin?as=center">{t('home.center')}</Link>
        </m.section>

        <footer className="row small muted" style={{ marginTop: 48, justifyContent: 'space-between' }}>
          <Logo />
          <span>{ar ? 'صُنع في القاهرة' : 'Made in Cairo'}</span>
        </footer>
      </main>
    </>
  );
}

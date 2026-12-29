import { useNavigate } from 'react-router-dom';
import { LangToggle, useAuth } from '../../components/shell';
import { Logo } from '../../components/ui';
import { useI18n } from '../../lib/i18n';

export function AdminBar() {
  const { t } = useI18n();
  const nav = useNavigate();
  const { signOut } = useAuth();
  return (
    <header className="topbar"><div className="topbar-in site-header"><Logo light /><span className="status" style={{ background: 'rgba(255,255,255,.12)', color: '#fff' }}>{t('nav.admin')}</span><span className="grow" /><LangToggle light />
      <button className="btn btn-quiet btn-sm" onClick={async () => { await signOut(); nav('/'); }}>{t('signout')}</button></div></header>
  );
}

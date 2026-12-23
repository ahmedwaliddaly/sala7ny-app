// Website (index.html): landing page, center dashboard, admin. Keep customer page imports out of this file.
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import SignIn from '../components/SignIn';
import { Shell, ToOtherProduct, WrongAccount, useAuth } from '../components/shell';
import { Loading } from '../components/ui';
import { I18nProvider, mergeDicts } from '../lib/i18n';
import { appUrl } from '../lib/product';
import * as admin from '../locales/admin';
import * as center from '../locales/center';
import * as common from '../locales/common';
import Landing from '../pages/Landing';
import Admin from '../pages/admin/Admin';
import CapacityPage from '../pages/center/Capacity';
import CenterBooking from '../pages/center/CenterBooking';
import CenterLayout from '../pages/center/CenterLayout';
import CenterProfile from '../pages/center/CenterProfile';
import Customers from '../pages/center/Customers';
import Insights from '../pages/center/Insights';
import Plan from '../pages/center/Plan';
import Prices from '../pages/center/Prices';
import Schedule from '../pages/center/Schedule';
import Today from '../pages/center/Today';
import '../styles.css';
import '../styles/dashboard.css';

const dict = mergeDicts(common, center, admin);

/** Each role has exactly one home here, so these redirects can never loop. */
function Only({ role, children }: { role: 'center' | 'admin'; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="page"><Loading /></div>;
  if (!user) return <Navigate to={role === 'admin' ? '/signin?for=admin' : '/signin'} replace />;
  if (user.role === 'customer') return <WrongAccount user={user} />;
  if (user.role !== role) return <Navigate to={`/${user.role}`} replace />;
  return <>{children}</>;
}

/** Admins get here by opening #/admin directly; nothing on the site links to it. */
function SignInPage() {
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  if (loading) return <div className="page"><Loading /></div>;
  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : '/center'} replace />;
  return <SignIn role={params.get('for') === 'admin' ? 'admin' : 'center'} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider dict={dict}>
      <Shell>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/signin" element={<SignInPage />} />
          <Route path="/center" element={<Only role="center"><CenterLayout /></Only>}>
            <Route index element={<Today />} />
            <Route path="schedule" element={<Schedule />} />
            <Route path="prices" element={<Prices />} />
            <Route path="capacity" element={<CapacityPage />} />
            <Route path="customers" element={<Customers />} />
            <Route path="insights" element={<Insights />} />
            <Route path="plan" element={<Plan />} />
            <Route path="profile" element={<CenterProfile />} />
            <Route path="bookings/:id" element={<CenterBooking />} />
          </Route>
          <Route path="/admin" element={<Only role="admin"><Admin /></Only>} />
          <Route path="/app/*" element={<ToOtherProduct url={appUrl} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Shell>
    </I18nProvider>
  </StrictMode>,
);

// Website (index.html): landing page, center dashboard, admin. Keep customer page imports out of this file.
import '../lib/link'; // first: it cleans the address before anything reads it
import { StrictMode, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import LinkPage from '../components/LinkPage';
import { PageHeading } from '../components/PageHeading';
import SignIn from '../components/SignIn';
import { Shell, ToOtherProduct, WrongPage, useAuth, useNext, useSignInState } from '../components/shell';
import { LoadError, Loading } from '../components/ui';
import { I18nProvider, mergeDicts } from '../lib/i18n';
import { appUrl, sharedDemo } from '../lib/product';
import * as admin from '../locales/admin';
import * as center from '../locales/center';
import * as common from '../locales/common';
import * as shared from '../locales/shared-demo';
import Landing from '../pages/Landing';
import Admin from '../pages/admin/Admin';
import TwoStep from '../pages/admin/TwoStep';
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

const dict = mergeDicts(common, center, admin, ...(sharedDemo ? [shared] : []));

/** Someone with another kind of account gets a page that says so, never a silent redirect. */
function Only({ role, children }: { role: 'center' | 'admin'; children: ReactNode }) {
  const { user, elsewhere, loading, error, retry } = useAuth(), state = useSignInState();
  if (loading) return <div className="page"><Loading /></div>;
  if (!user && error && retry) return <div className="page"><LoadError msg={error} retry={retry} /></div>;
  // Somebody who became an admin after signing in is still on the center side. They sign in again here.
  const someone = user ?? elsewhere, other = someone?.role === role ? null : someone;
  if (other) return <WrongPage page={role} user={other} />;
  if (!user) return <Navigate to={role === 'admin' ? '/signin?for=admin' : '/signin'} replace state={state} />;
  return <>{children}</>;
}

/** Admins get here by opening #/admin directly; nothing on the site links to it. */
function SignInPage() {
  const { user, elsewhere, loading } = useAuth();
  const [params] = useSearchParams();
  const [signedIn, setSignedIn] = useState(false);
  const role = params.get('for') === 'admin' ? 'admin' : 'center', next = useNext(`/${role}`);
  if (loading) return <div className="page"><Loading /></div>;
  // Signing in here with the other kind of account also goes on, to the page that says so.
  if (user || (signedIn && elsewhere)) return <Navigate to={next} replace />;
  return <SignIn role={role} onSignedIn={() => setSignedIn(true)} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider dict={dict}>
      <Shell>
        <PageHeading />
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/signin" element={<SignInPage />} />
          <Route path="/link" element={<LinkPage />} />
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
          <Route path="/admin" element={<Only role="admin"><TwoStep><Admin /></TwoStep></Only>} />
          <Route path="/app/*" element={<ToOtherProduct url={appUrl} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Shell>
    </I18nProvider>
  </StrictMode>,
);

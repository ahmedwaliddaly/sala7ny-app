// Customer app (app.html): car owners. Keep center, admin and landing imports out of this file.
import '../lib/link'; // first: it cleans the address before anything reads it
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Navigate, Route, Routes } from 'react-router-dom';
import LinkPage from '../components/LinkPage';
import { PageHeading } from '../components/PageHeading';
import SignIn from '../components/SignIn';
import { Shell, ToOtherProduct, WrongAccount, useAuth, useNext, useSignInState } from '../components/shell';
import { LoadError, Loading } from '../components/ui';
import { I18nProvider, mergeDicts } from '../lib/i18n';
import { watchKeyboard } from '../lib/keyboard';
import { sharedDemo, websiteUrl } from '../lib/product';
import * as common from '../locales/common';
import * as customer from '../locales/customer';
import * as shared from '../locales/shared-demo';
import Account from '../pages/customer/Account';
import Book from '../pages/customer/Book';
import BookingPage from '../pages/customer/BookingPage';
import Bookings from '../pages/customer/Bookings';
import CenterPage from '../pages/customer/CenterPage';
import Centers from '../pages/customer/Centers';
import CustomerLayout from '../pages/customer/CustomerLayout';
import DeleteAccount, { Deleted } from '../pages/customer/DeleteAccount';
import Garage from '../pages/customer/Garage';
import History from '../pages/customer/History';
import Mobile, { Back } from '../pages/customer/Mobile';
import '../styles.css';
import '../styles/customer.css';

const dict = mergeDicts(common, customer, ...(sharedDemo ? [shared] : []));

function CustomerOnly({ children }: { children: ReactNode }) {
  const { user, loading, error, retry } = useAuth(), state = useSignInState();
  if (loading) return <div className="page"><Loading /></div>;
  if (!user && error) return <div className="page"><LoadError msg={error} retry={retry!} /></div>;
  if (!user) return <Navigate to="/signin" replace state={state} />;
  if (user.role !== 'customer') return <WrongAccount user={user} />;
  return <>{children}</>;
}

function SignInPage() {
  const { user, loading } = useAuth(), next = useNext('/app');
  if (loading) return <div className="page"><Loading /></div>;
  return user ? <Navigate to={next} replace /> : <SignIn role="customer" />;
}

watchKeyboard();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider dict={dict}>
      <Shell>
        <PageHeading />
        <Routes>
          <Route path="/signin" element={<SignInPage />} />
          <Route path="/link" element={<LinkPage />} />
          <Route path="/back" element={<Back />} />
          <Route path="/mobile" element={<CustomerOnly><Mobile /></CustomerOnly>} />
          <Route path="/deleted" element={<Deleted />} />
          <Route path="/app" element={<CustomerOnly><CustomerLayout /></CustomerOnly>}>
            <Route index element={<Garage />} />
            <Route path="centers" element={<Centers />} />
            <Route path="centers/:id" element={<CenterPage />} />
            <Route path="book/:centerId/:packageId" element={<Book />} />
            <Route path="bookings" element={<Bookings />} />
            <Route path="bookings/:id" element={<BookingPage />} />
            <Route path="history" element={<History />} />
            <Route path="account" element={<Account />} />
            <Route path="account/delete" element={<DeleteAccount />} />
          </Route>
          <Route path="/center/*" element={<ToOtherProduct url={websiteUrl} />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </Shell>
    </I18nProvider>
  </StrictMode>,
);

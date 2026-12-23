// Customer app (app.html): car owners. Keep center, admin and landing imports out of this file.
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Navigate, Route, Routes } from 'react-router-dom';
import SignIn from '../components/SignIn';
import { Shell, ToOtherProduct, WrongAccount, useAuth } from '../components/shell';
import { Loading } from '../components/ui';
import { I18nProvider, mergeDicts } from '../lib/i18n';
import { websiteUrl } from '../lib/product';
import * as common from '../locales/common';
import * as customer from '../locales/customer';
import Book from '../pages/customer/Book';
import BookingPage from '../pages/customer/BookingPage';
import Bookings from '../pages/customer/Bookings';
import CenterPage from '../pages/customer/CenterPage';
import Centers from '../pages/customer/Centers';
import CustomerLayout from '../pages/customer/CustomerLayout';
import Garage from '../pages/customer/Garage';
import History from '../pages/customer/History';
import '../styles.css';
import '../styles/customer.css';

const dict = mergeDicts(common, customer);

function CustomerOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="page"><Loading /></div>;
  if (!user) return <Navigate to="/signin" replace />;
  if (user.role !== 'customer') return <WrongAccount user={user} />;
  return <>{children}</>;
}

function SignInPage() {
  const { user, loading } = useAuth();
  if (loading) return <div className="page"><Loading /></div>;
  return user ? <Navigate to="/app" replace /> : <SignIn role="customer" />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider dict={dict}>
      <Shell>
        <Routes>
          <Route path="/signin" element={<SignInPage />} />
          <Route path="/app" element={<CustomerOnly><CustomerLayout /></CustomerOnly>}>
            <Route index element={<Garage />} />
            <Route path="centers" element={<Centers />} />
            <Route path="centers/:id" element={<CenterPage />} />
            <Route path="book/:centerId/:packageId" element={<Book />} />
            <Route path="bookings" element={<Bookings />} />
            <Route path="bookings/:id" element={<BookingPage />} />
            <Route path="history" element={<History />} />
          </Route>
          <Route path="/center/*" element={<ToOtherProduct url={websiteUrl} />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </Shell>
    </I18nProvider>
  </StrictMode>,
);

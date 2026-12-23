import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { I18nProvider, mergeDicts } from './lib/i18n';
import * as admin from './locales/admin';
import * as center from './locales/center';
import * as common from './locales/common';
import * as customer from './locales/customer';
import './styles.css';

const dict = mergeDicts(common, customer, center, admin);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider dict={dict}>
      <App />
    </I18nProvider>
  </StrictMode>,
);

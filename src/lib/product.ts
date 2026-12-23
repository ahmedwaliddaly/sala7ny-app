// One repo, two products on one origin: app.html (customer app) and index.html (website).
// Links between them live here only. In the packaged phone app, websiteUrl must become a full https:// address.
export type Product = 'customer' | 'website';

/** Set by <html data-product="..."> in app.html and index.html. */
export const product: Product =
  typeof document !== 'undefined' && document.documentElement.dataset.product === 'customer' ? 'customer' : 'website';

export const appUrl = (path = '/app') => `app.html#${path}`;
export const websiteUrl = (path = '/') => `index.html#${path}`;

// One repo, two products on one origin: app.html (customer app) and index.html (website).
// Links between them live here only. In the packaged phone app, websiteUrl must become a full https:// address.
export type Product = 'customer' | 'website';

/** Set by <html data-product="..."> in app.html and index.html. */
export const product: Product =
  typeof document !== 'undefined' && document.documentElement.dataset.product === 'customer' ? 'customer' : 'website';

/** The website has two sign-ins, for service centers and for the Sala7ny team. In demo mode each keeps its own user. */
export type Area = 'customer' | 'center' | 'admin';
/** Which sign-in the page being shown belongs to. Read from the address, so it's right before anything renders. */
export function areaNow(of: Product, hash = typeof location === 'undefined' ? '' : location.hash): Area {
  if (of === 'customer') return 'customer';
  return /^#\/(admin(?![\w-])|(signin|link)\?(.*&)?for=admin(&|$))/.test(hash) ? 'admin' : 'center';
}

/** npm run dev:shared. Always false in a build, which drops everything behind it. */
export const sharedDemo = import.meta.env.DEV && import.meta.env.MODE === 'shared';

/** Where the links in our emails lead: one of these two pages, never an address that came with something else. Both are on the list of allowed addresses in Supabase. In the packaged phone app this must become the full https:// address. */
export const emailHome = (of: Product) => `${typeof location === 'undefined' ? '' : location.origin}/${of === 'customer' ? 'app.html' : 'index.html'}`;

export const appUrl = (path = '/app') => `app.html#${path}`;
export const websiteUrl = (path = '/') => `index.html#${path}`;

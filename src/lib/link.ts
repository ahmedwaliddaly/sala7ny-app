// What an address may bring in. The entries import this file first, so it runs before the router, the store and React.
// Our emails link to ?token_hash=...&type=... Nothing else is ever read, and everything of a sign-in is removed from the address at once.
import { product } from './product';
export type EmailLink = { kind: 'confirm' | 'reset'; token: string };

/** Written down in this browser before it goes to Google, and taken away when somebody comes back. Without it, a code in the address is nothing. */
export const LEFT = 'sala7ny-auth-customer-google';
export type Left = { at: number; why: 'in' | 'delete'; provider: string; user: string | null; verifier: string };
/** Who came back, with the code that only this verifier can use, or why it did not work. */
export type Back = Left & ({ code: string; problem?: undefined } | { code?: undefined; problem: string });
/** Time to pick an account, type a password and answer a phone. */
const MINUTES = 10;

/** Also the names of links that we do not make: a session, a code or an error of the sign-in service. */
const NAMES = ['token_hash', 'token', 'type', 'access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'expires_in', 'expires_at', 'token_type', 'code', 'error', 'error_code', 'error_description', 'sb'];
const SECRET = new RegExp(`(^|[#?&])(${NAMES.join('|')})=`);
/** The page for links, in both products, and the one for coming back from Google, in the customer app. */
const PAGE = '#/link', BACK = '#/back';

/** Only when this browser left for Google a few minutes ago. An address by itself never starts a sign-in. */
export function readBack(search: string, left: string | null, now = Date.now()): Back | null {
  const asked = new URLSearchParams(search), code = asked.get('code'), error = asked.get('error');
  if (!left || !(code || error)) return null;
  let was: Left;
  try { was = JSON.parse(left) as Left; } catch { return null; }
  if (typeof was?.at !== 'number' || typeof was.verifier !== 'string' || !was.verifier) return null;
  if (error) return { ...was, problem: error === 'access_denied' ? 'You did not finish with Google' : 'Continuing with Google did not work' };
  return was.at > now || now - was.at > MINUTES * 60_000 ? { ...was, problem: 'Continuing with Google took too long' } : { ...was, code: code! };
}

/** The same words without the ones of a sign-in. The rest stays exactly as it was. */
const without = (words: string) => words.split('&').filter((w) => !NAMES.includes(w.split('=')[0])).join('&');

/** What is in this address, and what the address should become. clean: null when there is nothing to remove. */
export function readLink(search: string, hash: string): { clean: string | null; link: EmailLink | 'broken' | null } {
  if (!SECRET.test(search) && !SECRET.test(hash)) return { clean: null, link: null };
  const asked = new URLSearchParams(search), type = asked.get('type'), token = asked.get('token_hash');
  const kind = type === 'email' ? 'confirm' : type === 'recovery' ? 'reset' : null;
  const link = token && kind ? { kind, token } as const : asked.has('token_hash') || /[#?&]error(_code|_description)?=/.test(search + hash) ? 'broken' : null;
  const kept = without(search.replace(/^\?/, ''));
  const [path, ...rest] = hash.split('?'), words = without(rest.join('?'));
  const page = link ? PAGE : path.startsWith('#/') && !SECRET.test(path) ? path + (words && `?${words}`) : '';
  return { clean: (kept && `?${kept}`) + page, link };
}

let found: EmailLink | 'broken' | null = null, back: Back | null = null;
/** What this browser wrote down before it left. Read once, so nothing can be used twice. The website never looks. */
function takeLeft() {
  if (product !== 'customer') return null;
  try { const was = localStorage.getItem(LEFT); localStorage.removeItem(LEFT); return was; } catch { return null; }
}
function look() {
  const { clean, link } = readLink(location.search, location.hash);
  if (clean === null) return;
  const came = /[?&](code|error)=/.test(location.search) ? readBack(location.search, takeLeft()) : null;
  // Replaced, not added: the address with the secret is not a step to go back to.
  history.replaceState(history.state, '', location.pathname + (came ? clean.split('#')[0] + BACK : clean));
  if (came) back = came; else if (link) found = link;
}
if (typeof window !== 'undefined' && typeof location !== 'undefined') {
  look();
  // The address of an open page can change too. This listener comes before the router's.
  window.addEventListener('popstate', look); window.addEventListener('hashchange', look);
}

/** The link that opened this page. It is only here, in the memory of this tab, so a reload forgets it. */
export const openedLink = () => found;
export const forgetLink = () => { found = null; };
/** Whoever came back from Google just now. Once. */
export const takeBack = () => { const was = back; back = null; return was; };

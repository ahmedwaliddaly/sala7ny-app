// Live sign-ins. The customer app, the center dashboard and the admin page each have their own, side by side in one browser.
// supabase.ts has the data calls. This file decides which sign-in a call uses, and is the only place where one starts or ends.
import { createClient, isAuthApiError, isAuthRetryableFetchError, isAuthSessionMissingError, type AuthError, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { Human } from '../captcha';
import { uid } from '../logic';
import { LEFT, takeBack, type Back, type EmailLink, type Left } from '../link';
import { areaNow, emailHome, type Area, type Product } from '../product';
import type { Role } from '../types';
import { SupabaseStore, fail } from './supabase';
import type { Provider, Return, SignedIn, SignUpInput, Store } from './types';

const PREFIX = 'sala7ny-auth-';
const AREAS: Area[] = ['customer', 'center', 'admin'];
export const authKey = (area: Area) => PREFIX + area;
/** What the library saves. We only read it, to know who is signed in without asking the server. */
type Saved = Pick<Session, 'access_token' | 'refresh_token'> & { expires_at?: number; user?: { id: string; email?: string } };

/** localStorage, or this tab's memory when the browser blocks it. */
class Shelf {
  private memory = new Map<string, string>();
  getItem(k: string) { try { return this.memory.get(k) ?? localStorage.getItem(k); } catch { return null; } }
  setItem(k: string, v: string) { try { localStorage.setItem(k, v); this.memory.delete(k); } catch { this.memory.set(k, v); } }
  removeItem(k: string) { this.memory.delete(k); try { localStorage.removeItem(k); } catch { /* it was never there */ } }
  /** This name, and the ones the library makes from it, such as "...-user" and "...-code-verifier". */
  clear(key: string) {
    let names = [...this.memory.keys()];
    try { names = names.concat(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!)); } catch { /* memory only */ }
    for (const n of names) if (n === key || n.startsWith(`${key}-`)) this.removeItem(n);
  }
}

const LINK = 'This link does not work any more', WRONG = 'The password is wrong', FAILED = 'Continuing with Google did not work';
const WRONG_CODE = 'The code is wrong or too old', NO_CODE = 'Type the code from your phone too', GONE = 'This QR code does not work any more';
/** Who was asked for a mobile number already, so "Later" stays later. */
const ASKED = 'sala7ny-asked';
/** What to say when signing in or up fails. */
function authFail(e: AuthError) {
  if (e.status === 429) return new Error('Too many requests');
  if (e.code === 'otp_expired') return new Error(LINK); // used, too old or not real: the service does not say which
  if (e.code === 'same_password') return new Error('Pick a password that you do not use now');
  if (e.code === 'weak_password') return new Error('Choose a longer password, at least 8 characters');
  if (/current_password/.test(e.code ?? '')) return new Error(WRONG);
  if (e.code === 'invalid_credentials' || e.message === 'Invalid login credentials') return new Error('Email or password is wrong'); // the same for both, so nobody can find out which emails have an account
  if (e.code === 'captcha_failed' || /captcha/i.test(e.message)) return new Error('The security check did not work');
  if (/^mfa_(verification|challenge)_/.test(e.code ?? '')) return new Error(WRONG_CODE);
  if (e.code === 'mfa_factor_not_found') return new Error(GONE);
  if (e.code === 'mfa_ip_address_mismatch') return new Error('Failed to fetch'); // the phone or laptop changed its network at that moment
  if (e.code === 'insufficient_aal') return new Error(NO_CODE);
  return new Error(e.message);
}
/** This session is over, and not just this one question refused. */
const over = (e: AuthError) => isAuthSessionMissingError(e) || ['session_not_found', 'session_expired', 'bad_jwt', 'no_authorization', 'user_not_found'].includes(e.code ?? '');
/** The 6 digits were typed for this session. Only to choose a screen: the database looks into the token itself. */
function stepped(s: Pick<Saved, 'access_token'> | null) {
  try { return (JSON.parse(atob(s!.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { aal?: string }).aal === 'aal2'; } catch { return false; }
}
/** The phone of this admin, once its setup is finished. */
const phoneOf = (u: Pick<User, 'factors'> | null | undefined) => u?.factors?.find((f) => f.factor_type === 'totp' && f.status === 'verified')?.id;
/** The sign-in service itself said that this session is over. A connection problem, too many requests or an answer from something in between is not that. */
const ended = (e: AuthError) => isAuthSessionMissingError(e) || (isAuthApiError(e) && !!e.code && e.status < 500 && e.status !== 429);
async function isRefusal(res: Response) {
  if (res.status < 400 || res.status >= 500 || res.status === 429) return false;
  const body = await res.clone().json().catch(() => null) as { error_code?: unknown; code?: unknown } | null;
  return typeof body?.error_code === 'string' || typeof body?.code === 'string';
}
function within<T>(ms: number, p: Promise<T>) {
  return new Promise<T>((done, no) => { const t = setTimeout(() => no(new Error('Failed to fetch')), ms); p.then(done, no).finally(() => clearTimeout(t)); });
}

type Listener = () => void;
interface Seat { sb: SupabaseClient; data: SupabaseStore }
export type LiveStore = Store & { subscribe(fn: Listener): () => void; who(): string };

export function createLiveStore(url: string, key: string, product: Product = 'website', area: () => Area = () => areaNow(product), providers: Provider[] = [], human: Human = (call) => call()): LiveStore {
  const shelf = new Shelf();
  const listeners = new Set<Listener>();
  const emit = () => listeners.forEach((l) => l());
  const seats: Partial<Record<Area, Seat>> = {};
  /** Areas where this tab signed out. A late answer must not write the session back. */
  const shut = new Set<Area>();

  // Before there were three sign-ins there was one, under the library's own name. No area uses it.
  shelf.clear(`sb-${new URL(url).hostname.split('.')[0]}-auth-token`);

  const saved = (a: Area): Saved | null => {
    try { return JSON.parse(shelf.getItem(authKey(a)) ?? 'null') as Saved | null; } catch { return null; }
  };
  const userIn = (a: Area) => { const s = saved(a); return s ? s.user?.id ?? '?' : ''; };
  const leave = (a: Area) => { shut.add(a); shelf.clear(authKey(a)); emit(); };

  /** A new token, for one that was refused. Null: the server ended the session, so it is gone from here too. An error: could not ask. */
  async function renew(a: Area, refused = saved(a)?.access_token): Promise<string | null> {
    const before = saved(a);
    if (!before) return null;
    if (before.access_token !== refused) return before.access_token; // another call did it already
    const { data, error } = await seat(a).sb.auth.refreshSession();
    if (data.session) return data.session.access_token;
    const now = saved(a);
    if (now && now.access_token !== refused) return now.access_token; // another tab did it
    if (error && !ended(error)) throw authFail(error);
    if (now) leave(a);
    return null;
  }

  /** The library takes any refusal to renew as the end of the session, and sends a call without a token when it could not renew. Both would be wrong here. */
  const careful = (a: Area): typeof fetch => async (input, init) => {
    const address = input instanceof Request ? input.url : String(input);
    if (address.includes('/auth/v1/')) {
      const res = await fetch(input, init);
      return res.ok || !address.includes('grant_type=refresh_token') || await isRefusal(res) ? res : new Response('{}', { status: 503 });
    }
    const now = saved(a), headers = new Headers(init?.headers);
    if (!now) return fetch(input, init);
    const ask = (token: string) => { headers.set('authorization', `Bearer ${token}`); return fetch(input, { ...init, headers }); };
    const sent = (headers.get('authorization') ?? '').slice('Bearer '.length);
    const token = sent === key ? now.access_token : sent; // somebody is signed in, so never ask as nobody
    const res = await ask(token);
    if (res.status !== 401) return res; // 401: the token was refused before anything was done, so asking again is safe
    const renewed = await renew(a, token);
    return renewed ? ask(renewed) : res;
  };

  /** The client of an area, made when it is first needed. */
  function seat(a: Area): Seat {
    const has = seats[a];
    if (has) return has;
    const storage = {
      getItem: (k: string) => shelf.getItem(k), removeItem: (k: string) => shelf.removeItem(k),
      setItem: (k: string, v: string) => { if (k !== authKey(a) || !shut.has(a) || shelf.getItem(k) !== null) shelf.setItem(k, v); },
    };
    const sb = createClient(url, key, { auth: { storage, storageKey: authKey(a), persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }, global: { fetch: careful(a) } });
    sb.auth.onAuthStateChange(emit);
    return seats[a] = { sb, data: new SupabaseStore(sb, { renew: async () => !!(await renew(a)), leave: () => leave(a) }, emit) };
  }

  /** Runs a call for whoever is signed in now. When that changes on the way, the answer is not for the person who is here. */
  async function forOne<T>(a: Area, call: () => Promise<T>): Promise<T> {
    const before = userIn(a);
    const answer = await call().then((value) => ({ value }), (error: unknown) => ({ error }));
    if (userIn(a) !== before) throw new Error('Sign in first');
    if ('error' in answer) throw answer.error;
    return answer.value;
  }
  async function currentUser(a = area()) {
    for (;;) {
      const before = userIn(a);
      try { return await forOne(a, () => seat(a).data.currentUser()); } catch (e) { if (userIn(a) === before) throw e; } // somebody else by now: ask again
    }
  }

  /** A client that saves nothing, for a password that is still being checked and for a session that is over here. */
  const passing = () => createClient(url, key, { auth: { storageKey: `${PREFIX}passing-${uid()}`, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  /** Asks the server to end this one session. False: it could not be told. */
  async function tell(s: Saved) {
    const c = passing();
    try {
      let token = s.access_token;
      if ((s.expires_at ?? 0) * 1000 < Date.now() + 10_000) {
        const { data, error } = await c.auth.refreshSession({ refresh_token: s.refresh_token });
        if (error) return ended(error);
        token = data.session!.access_token;
      }
      const { error } = await c.auth.admin.signOut(token, 'local');
      return !error || ended(error);
    } catch { return false; } finally { void c.auth.dispose(); }
  }

  /** Same places as in the demo: the website puts an account in the area of its role, and a car owner stays where they are, on the page that says so. */
  const seatOf = (role: Role, here: Area): Area => (product === 'website' && role !== 'customer' ? role : here);
  async function roleIn(c: SupabaseClient, id: string) {
    const { data, error } = await c.from('profiles').select('role').eq('id', id).maybeSingle();
    if (error) throw fail(error);
    if (!data) throw new Error('Your profile did not load');
    return data.role as Role;
  }
  /** Starts a session with a passing client and gives it to the right area. When a step fails, the session ends and nobody is signed in. Null: the email has to be confirmed first. */
  async function enter(start: (c: SupabaseClient) => Promise<{ session: Session | null; error: AuthError | null }>, roleOf = roleIn, c = passing()): Promise<SignedIn | null> {
    const here = area();
    let session: Session | null = null, to: Area | undefined;
    try {
      const started = await start(c);
      if (started.error) throw authFail(started.error);
      session = started.session;
      if (!session) return null;
      const role = await roleOf(c, session.user.id);
      to = seatOf(role, here);
      shut.delete(to);
      const before = saved(to), { error } = await seat(to).sb.auth.setSession(session);
      if (error) throw authFail(error);
      if (before && before.refresh_token !== session.refresh_token) void tell(before); // a link took the place of somebody else's session, which nobody can use here any more
      return { email: session.user.email ?? '', role };
    } catch (e) {
      if (session) {
        if (to && saved(to)?.refresh_token === session.refresh_token) leave(to);
        void tell(session);
      }
      throw e;
    } finally { void c.auth.dispose(); } // it only forgets. Signing out here would end the session that was just moved
  }

  /** Ends every other session of the account on the server. An access token that is already out there works until it ends by itself, an hour at most. */
  const endOthers = async (c: SupabaseClient) => {
    for (let i = 0; i < 2; i++) if (await within(5000, c.auth.signOut({ scope: 'others' })).then(({ error }) => !error, () => false)) return true;
    return false;
  };
  const leaveAll = (user: string) => { for (const a of AREAS) if (userIn(a) === user) leave(a); };
  /** The person who is here types the password again. It starts a session of its own, which the caller ends or keeps. */
  async function again(password: string) {
    const a = area(), now = saved(a), c = passing();
    if (!now?.user?.email) throw new Error('Sign in first');
    const { data, error } = await human((captchaToken) => c.auth.signInWithPassword({ email: now.user!.email!, password, options: { captchaToken } }));
    if (error) throw error.code === 'invalid_credentials' ? new Error(WRONG) : authFail(error);
    if (data.session.user.id !== now.user.id || userIn(a) !== now.user.id) { void tell(data.session); throw new Error('Sign in first'); }
    return { a, c, session: data.session };
  }
  /** A question to the sign-in service for whoever is here. When it does not know the token any more, it is renewed once. */
  async function asMe<R extends { data: unknown; error: AuthError | null }>(a: Area, ask: (sb: SupabaseClient) => Promise<R>): Promise<Extract<R, { error: null }>['data']> {
    for (let second = false; ; second = true) {
      const { data, error } = await ask(seat(a).sb);
      if (!error) return data;
      if (!over(error)) throw authFail(error);
      if (second || !(await renew(a))) throw new Error('Sign in first');
    }
  }
  /** Types the 6 digits on a client of its own. */
  async function typeCode(c: SupabaseClient, user: User, code: string) {
    let phone = phoneOf(user);
    if (!phone) { const { data, error } = await c.auth.getUser(); if (error) throw authFail(error); phone = phoneOf(data.user); }
    const { error } = phone ? await c.auth.mfa.challengeAndVerify({ factorId: phone, code }) : { error: null }; // without a phone, what comes next is refused
    if (error) throw over(error) ? new Error('Sign in first') : authFail(error);
  }
  /** After a reset link: a session that only this page has, until the new password is saved. */
  let reset: { c: SupabaseClient; session: Session; coded: boolean; changed: boolean } | null = null;

  /** After continuing with Google again: a session that only the page for deleting has. */
  let shown: { c: SupabaseClient; session: Session } | null = null;
  const closeShown = () => { if (shown) { void tell(shown.session); void shown.c.auth.dispose(); } shown = null; };
  /** A client for one trip to Google. The library keeps the secret of a trip only in a storage, so it gets one in memory. */
  const TRIP = `${PREFIX}trip`, TRIP_SECRET = `${TRIP}-code-verifier`;
  const traveller = (desk: Map<string, string>) => createClient(url, key, { auth: { flowType: 'pkce', storageKey: TRIP, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
    storage: { getItem: (k: string) => desk.get(k) ?? null, setItem: (k: string, v: string) => { desk.set(k, v); }, removeItem: (k: string) => { desk.delete(k); } } } });
  /** The customer app only, and only when it is switched on. */
  const withProviders = product !== 'customer' || !providers.length ? {} : {
    providers,
    async startWith(provider: Provider, why: Return['why']) {
      const me = saved('customer')?.user;
      if (why === 'delete' && !me) throw new Error('Sign in first');
      // Once this page is gone it can't say what went wrong. So first: does the service answer, and does it know this provider?
      const res = await within(10_000, fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })).catch(() => { throw new Error('Failed to fetch'); });
      const can = res.ok && await res.json().then((s: { external?: Record<string, boolean> }) => s.external?.[provider], () => false);
      if (!can) throw new Error('Continuing with Google is switched off');
      const desk = new Map<string, string>(), c = traveller(desk);
      const { data, error } = await c.auth.signInWithOAuth({ provider, options: { redirectTo: emailHome(product), skipBrowserRedirect: true, queryParams: why === 'delete' && me?.email ? { login_hint: me.email } : { prompt: 'select_account' } } });
      void c.auth.dispose();
      if (error) throw authFail(error);
      const left: Left = { at: Date.now(), why, provider, user: me?.id ?? null, verifier: JSON.parse(desk.get(TRIP_SECRET)!) as string };
      try { localStorage.setItem(LEFT, JSON.stringify(left)); } catch { throw new Error('This browser saves nothing, so Google cannot bring you back'); }
      const to = new URL(data.url);
      to.searchParams.delete('skip_http_redirect'); // it asks for the address as text
      location.assign(to.href);
    },
    async finishWith(back: Back | null = takeBack()): Promise<Return | null> {
      if (!back) return null;
      const { why } = back, failed = (e: unknown): Return => (why === 'in' ? { why, first: false, problem: e as Error } : { why, problem: e as Error });
      if (back.code === undefined) return failed(new Error(back.problem));
      const c = traveller(new Map([[TRIP_SECRET, JSON.stringify(back.verifier)]])), { code } = back;
      const exchange = async () => {
        const { data, error } = await c.auth.exchangeCodeForSession(code);
        // Used, too old, or from somebody else's sign-in. Only a connection problem is something else.
        if (error && error.status !== 429 && !(isAuthRetryableFetchError(error) && !error.status)) throw new Error(FAILED);
        return { session: data.session, error };
      };
      try {
        if (why === 'in') {
          let first = false;
          await enter(exchange, async (by, id) => {
            const { data, error } = await by.from('profiles').select('role, phone, created_at').eq('id', id).maybeSingle();
            if (error) throw fail(error);
            if (!data) throw new Error('Your profile did not load');
            const { data: { session } } = await by.auth.getSession();
            // Both times are the server's. The clock of the phone can be wrong.
            const now = Date.parse(session?.user.last_sign_in_at ?? ''), made = Date.parse(data.created_at as string);
            first = data.role === 'customer' && !data.phone && now - made < 10 * 60_000 && shelf.getItem(ASKED) !== id;
            if (first) shelf.setItem(ASKED, id);
            return data.role as Role;
          }, c);
          return { why, first };
        }
        const { session, error } = await exchange();
        if (error) throw authFail(error);
        if (session!.user.id !== back.user || userIn('customer') !== back.user) { void tell(session!); throw new Error('This is another Google account'); }
        closeShown();
        shown = { c, session: session! };
        return { why };
      } catch (e) { return failed(e); }
    },
    shownAgain: () => !!shown && shown.session.user.id === userIn('customer'),
    closeShown,
  };

  const own = {
    ...withProviders,
    mode: 'supabase' as const,
    subscribe(fn: Listener) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    who() { const a = area(); return `${a}:${userIn(a)}`; },
    currentUser: () => currentUser(),
    async signedInElsewhere() {
      const here = area(), other = here === 'center' ? 'admin' as const : here === 'admin' ? 'center' as const : null;
      if (!other || saved(here) || !saved(other)) return null;
      return within(5000, currentUser(other)).catch(() => null); // a problem over there must not block the sign-in page here
    },
    signIn: (email: string, password: string) => enter(
      async (c) => { const { data, error } = await human((captchaToken) => c.auth.signInWithPassword({ email: email.trim(), password, options: { captchaToken } })); return { session: data.session, error }; }).then(() => {}),
    signUp: (i: SignUpInput) => enter(
      async (c) => {
        const { data, error } = await human((captchaToken) => c.auth.signUp({ email: i.email, password: i.password, options: { captchaToken, emailRedirectTo: emailHome(product), data: { full_name: i.full_name, phone: i.phone, role: i.role } } }));
        return { session: data.session, error };
      }, async () => i.role).then(() => {}),
    /** Only this area, only this device. The device comes first: it is signed out before anybody asks the server. */
    async signOut() {
      const a = area(), s = saved(a);
      leave(a);
      return { told: s ? within(5000, tell(s)).catch(() => false) : Promise.resolve(true) };
    },
    async resendConfirm(email: string) {
      const { error } = await human((captchaToken) => passing().auth.resend({ type: 'signup', email: email.trim(), options: { captchaToken, emailRedirectTo: emailHome(product) } }));
      if (error) throw authFail(error);
    },
    async sendReset(email: string) {
      const { error } = await human((captchaToken) => passing().auth.resetPasswordForEmail(email.trim(), { captchaToken, redirectTo: emailHome(product) }));
      // These two only happen when there is an account: it was sent a moment ago, or sending failed. Saying so would tell a stranger.
      if (error && !(error.code === 'over_email_send_rate_limit' || (error.code === 'unexpected_failure' && error.status === 500 && !/captcha/i.test(error.message)))) throw authFail(error);
    },
    signedInHere: () => (product === 'customer' ? ['customer' as const] : ['center' as const, 'admin' as const]).map((a) => saved(a)?.user?.email).filter((e) => e !== undefined),
    async openLink({ kind, token }: EmailLink) {
      if (kind === 'confirm') return (await enter(async (c) => { const { data, error } = await c.auth.verifyOtp({ token_hash: token, type: 'email' }); return { session: data.session, error }; }))!;
      const c = passing(), { data, error } = await c.auth.verifyOtp({ token_hash: token, type: 'recovery' });
      if (error) throw authFail(error);
      reset = { c, session: data.session!, coded: false, changed: false };
      return { email: data.session!.user.email ?? '', ...(phoneOf(data.session!.user) && { needsCode: true }) };
    },
    async setNewPassword(password: string, code?: string) {
      const now = reset;
      if (!now) throw new Error(LINK);
      if (!now.changed) {
        if (code && !now.coded) { await typeCode(now.c, now.session.user, code).catch((e: Error) => { throw e.message === 'Sign in first' ? new Error(LINK) : e; }); now.coded = true; }
        const { error } = await now.c.auth.updateUser({ password });
        if (error) throw ended(error) && !['same_password', 'weak_password', 'insufficient_aal'].includes(error.code ?? '') ? new Error(LINK) : authFail(error);
        now.changed = true; // from here on, trying again only finishes what is left
      }
      const others = await endOthers(now.c), { data } = await now.c.auth.getSession(), role = await roleIn(now.c, now.session.user.id);
      reset = null;
      try { return { ...(await enter(async () => ({ session: data.session ?? now.session, error: null }), async () => role, now.c))!, others }; }
      catch { throw new Error('Your new password is saved. Sign in with it'); } // the link is used up, so there is nothing to try again here
    },
    closeReset() { if (reset) void tell(reset.session); reset = null; },
    async changePassword(current: string, next: string) {
      const { a, c, session } = await again(current);
      if (stepped(saved(a))) { // an admin: the session that just began has only a password, and that is not enough here
        void tell(session); void c.auth.dispose();
        await asMe(a, (sb) => sb.auth.updateUser({ password: next, current_password: current }));
        return { others: await endOthers(seat(a).sb) };
      }
      // The server asks for the current password too (a setting, see section I of the plan). Asking only here would protect nothing.
      const { error } = await c.auth.updateUser({ password: next, current_password: current });
      if (error) { void tell(session); throw authFail(error); }
      const others = await endOthers(c); // also the one that this device had until now
      const { data } = await c.auth.getSession();
      if (userIn(a) !== session.user.id) { void tell(session); throw new Error('Sign in first'); }
      await seat(a).sb.auth.setSession(data.session ?? session);
      void c.auth.dispose();
      return { others };
    },
    secondStep() {
      const a = area();
      return forOne(a, async () => {
        if (!saved(a)) throw new Error('Sign in first');
        if (stepped(saved(a))) return 'done' as const;
        const { user } = await asMe(a, (sb) => sb.auth.getUser());
        return phoneOf(user) ? 'code' as const : 'setup' as const;
      });
    },
    startSecondStep() {
      const a = area();
      return forOne(a, async () => {
        const { user } = await asMe(a, (sb) => sb.auth.getUser());
        if (phoneOf(user)) { emit(); throw new Error(NO_CODE); } // finished in another tab: the page now asks for the code
        // Every setup that was not finished still counts for the service, so they go first.
        for (const f of user.factors ?? []) await seat(a).sb.auth.mfa.unenroll({ factorId: f.id });
        const made = await asMe(a, (sb) => sb.auth.mfa.enroll({ factorType: 'totp', issuer: 'Sala7ny', friendlyName: `Sala7ny ${uid().slice(0, 8)}` }));
        // The picture comes as plain SVG. Its # signs would end an address, so it is written in the safe way.
        return { id: made.id, secret: made.totp.secret, picture: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(made.totp.qr_code.replace(/^data:[^,]*,/, ''))}` };
      });
    },
    finishSecondStep(code: string, setup?: string) {
      const a = area();
      return forOne(a, async () => {
        const phone = setup ?? phoneOf((await asMe(a, (sb) => sb.auth.getUser())).user);
        if (!phone) { emit(); throw new Error(GONE); } // removed from the Supabase side: the page now starts the setup
        await asMe(a, (sb) => sb.auth.mfa.challengeAndVerify({ factorId: phone, code })).catch((e: Error) => { if (!setup && e.message === GONE) emit(); throw e; }); // the library saves the new token, and the page hears of it
      });
    },
    async signOutEverywhere() {
      const a = area(), s = saved(a);
      if (!s) throw new Error('Sign in first');
      const token = (s.expires_at ?? 0) * 1000 < Date.now() + 10_000 ? await renew(a) : s.access_token;
      const { error } = token ? await within(10_000, passing().auth.admin.signOut(token, 'global')) : { error: null };
      if (error && !ended(error)) throw authFail(error); // nothing happened, so this device stays signed in too
      if (!token || error) { leave(a); throw new Error('Sign in first'); } // this session was over already, so it could not end the others
      leaveAll(s.user?.id ?? '?');
    },
    async deleteAccount(password: string | null) {
      if (password === null && shown?.session.user.id !== userIn('customer')) throw new Error('Continue with Google again');
      const { c, session } = password === null ? shown! : await again(password);
      shown = null;
      const { error } = await c.rpc('delete_my_account'); // it looks into the token of the session that just began
      // An answer that got lost is not a refusal: ask whether the account is still there.
      if (error && (error.code || !await c.auth.getUser().then(({ error: gone }) => !!gone && ended(gone)))) {
        void tell(session);
        const why = fail(error);
        throw password === null && why.message === 'Type your password again to delete the account' ? new Error('Continue with Google again') : why;
      }
      void c.auth.dispose();
      shelf.removeItem(ASKED);
      leaveAll(session.user.id);
    },
    async closeCenter(id: string, name: string, password: string, code?: string) {
      const { c, session } = await again(password);
      if (code) try { await typeCode(c, session.user, code); } catch (e) { void tell(session); void c.auth.dispose(); throw e; }
      const { error } = await c.rpc('admin_close_center', { p_center: id, p_name: name });
      // The same as above: a lost answer is not a refusal.
      const lost = error && !error.code && !!(await c.from('centers').select('closed_at').eq('id', id).maybeSingle()).data?.closed_at;
      void tell(session); void c.auth.dispose();
      if (error && !lost) throw fail(error);
      emit();
    },
    personas: () => [],
    signInAs: async () => { throw new Error('Demo accounts are only available in demo mode'); },
    resetDemo: async () => { /* not available on a real database */ },
  };

  if (typeof window !== 'undefined') {
    const everyone = () => AREAS.map(userIn).join();
    let known = everyone();
    const look = () => { const now = everyone(); if (now !== known) { known = now; emit(); } };
    listeners.add(() => { known = everyone(); });
    window.addEventListener('storage', look); // another tab signed in or out
    window.addEventListener('pageshow', look); // the Back button can bring back a page as it was
  }

  // Everything else is a data call. Its area is read once, here, so it stays the same when the address changes on the way.
  return new Proxy(own, {
    get(_, name) {
      if (name in own) return own[name as keyof typeof own];
      if (typeof name !== 'string') return undefined;
      const a = area(), { data } = seat(a), call = data[name as keyof SupabaseStore] as unknown;
      return typeof call === 'function' ? (...args: unknown[]) => forOne(a, () => call.apply(data, args) as Promise<unknown>) : undefined;
    },
  }) as unknown as LiveStore;
}

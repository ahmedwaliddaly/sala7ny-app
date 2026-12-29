// The three live sign-ins (src/lib/store/live.ts) against a stand-in sign-in server. Two stores that share one localStorage are two tabs of one browser.
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as library from '@supabase/supabase-js';
import type { Human } from '../../src/lib/captcha';
import { errorKey } from '../../src/lib/errors';
import type { Area, Product } from '../../src/lib/product';
import { authKey, createLiveStore, type LiveStore } from '../../src/lib/store/live';
import { seenBy, watchQuery, type Answer } from '../../src/lib/store/query';
import type { Role } from '../../src/lib/types';

vi.mock('@supabase/supabase-js', async (real) => { const all = await real<typeof library>(); return { ...all, createClient: vi.fn(all.createClient) }; });

const URL_ = 'https://made-up.test.local', KEY = 'sb_publishable_made_up', OLD_KEY = 'sb-made-up-auth-token', PASSWORD = 'made-up-password';
type Person = { id: string; role: Role; name: string };
const PEOPLE: Record<string, Person> = {
  'customer@test.local': { id: 'u-customer', role: 'customer', name: 'Car Owner' }, 'center@test.local': { id: 'u-center', role: 'center', name: 'Center A' },
  'center2@test.local': { id: 'u-center2', role: 'center', name: 'Center B' }, 'admin@test.local': { id: 'u-admin', role: 'admin', name: 'Admin' },
};

// ---------- A browser: localStorage, and the note other tabs get when it changes ----------
let disk: Map<string, string>;
const localStorage_ = {
  getItem: (k: string) => disk.get(k) ?? null, key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; },
  setItem: (k: string, v: string) => { disk.set(k, String(v)); }, removeItem: (k: string) => { disk.delete(k); },
};
const otherTabs = () => window.dispatchEvent(new Event('storage'));

// ---------- The sign-in server ----------
interface Req { path: string; token: string; body: Record<string, string>; scope: string | null }
let sessions: Map<string, { email: string; refresh: string }>, log: Req[], life: number, issued: string[];
/** Answers instead of the server: a response, or 'offline', or 'silent' for one that never comes. */
let fault: ((r: Req) => Response | 'offline' | 'silent' | void | Promise<Response | 'offline' | void>) | null;
const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refuse = (status: number, error_code: string, msg = error_code) => json(status, { code: status, error_code, msg });
let n = 0;
function give(sid: string) {
  const s = sessions.get(sid)!, p = PEOPLE[s.email], exp = Math.floor(Date.now() / 1000) + life;
  s.refresh = `refresh-${++n}`;
  const access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: p.id, session_id: sid, exp, n: ++n })}.${b64({ sign: n })}`;
  issued.push(access_token, s.refresh);
  return { access_token, refresh_token: s.refresh, token_type: 'bearer', expires_in: life, expires_at: exp, user: { id: p.id, email: s.email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' } };
}
const read = (token: string) => { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { sub: string; session_id: string; exp: number }; } catch { return null; } };
async function server(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input)), headers = new Headers(init?.headers);
  const r: Req = { path: url.pathname + (url.searchParams.get('grant_type') ? `:${url.searchParams.get('grant_type')}` : ''), token: (headers.get('authorization') ?? '').slice(7), body: init?.body ? JSON.parse(String(init.body)) : {}, scope: url.searchParams.get('scope') };
  log.push(r);
  const wrong = await fault?.(r);
  if (wrong === 'offline') throw new TypeError('Failed to fetch');
  if (wrong === 'silent') return new Promise(() => {});
  if (wrong) return wrong;
  if (r.path === '/auth/v1/token:password') {
    if (!PEOPLE[r.body.email] || r.body.password !== PASSWORD) return refuse(400, 'invalid_credentials', 'Invalid login credentials');
    const sid = `s${++n}`; sessions.set(sid, { email: r.body.email, refresh: '' }); return json(200, give(sid));
  }
  if (r.path === '/auth/v1/token:refresh_token') {
    const found = [...sessions].find(([, s]) => s.refresh === r.body.refresh_token);
    return found ? json(200, give(found[0])) : refuse(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
  }
  const who = read(r.token);
  if (r.path.startsWith('/auth/v1/')) {
    if (!who || who.exp * 1000 < Date.now()) return refuse(403, 'bad_jwt', 'invalid JWT');
    if (!sessions.has(who.session_id)) return refuse(403, 'session_not_found', 'Session from session_id claim in JWT does not exist');
    if (r.path === '/auth/v1/logout') { if (r.scope === 'local') sessions.delete(who.session_id); else sessions.clear(); return json(204, null); }
    const email = sessions.get(who.session_id)!.email; return json(200, { id: who.sub, email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' });
  }
  // The data API. It only checks the token, as the real one does.
  if (r.token !== KEY && (!who || who.exp * 1000 < Date.now())) return json(401, { code: 'PGRST303', message: 'JWT expired' });
  const me = Object.values(PEOPLE).find((p) => p.id === who?.sub);
  if (r.path === '/rest/v1/profiles') return json(200, me ? [{ id: me.id, role: me.role, full_name: me.name, no_show_count: 0 }] : []);
  if (r.path === '/rest/v1/rpc/center_reviews') return json(200, [{ id: me?.id ?? 'nobody' }]);
  return json(404, { message: 'no such thing' });
}

let output: string[];
beforeEach(() => {
  disk = new Map(); sessions = new Map(); log = []; issued = []; life = 3600; fault = null; output = [];
  vi.stubGlobal('localStorage', localStorage_); vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('fetch', server);
  for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, k).mockImplementation((...a) => { output.push(a.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); });
  vi.mocked(library.createClient).mockClear();
});
afterEach(async () => {
  await Promise.all(vi.mocked(library.createClient).mock.results.map((r) => (r.value as library.SupabaseClient).auth.dispose())); // they renew by themselves, also in the next test
  // Every test: no token in the console
  for (const t of issued) expect(output.join('\n')).not.toContain(t);
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
});

/** One tab. go() moves it to another area, as changing the address does. */
function tab(start: Area) {
  let at = start; const product: Product = start === 'customer' ? 'customer' : 'website';
  const store = createLiveStore(URL_, KEY, product, () => at);
  return Object.assign(store, { go: (a: Area) => { at = a; } }) as LiveStore & { go(a: Area): void };
}
const areas = () => [...disk.keys()].filter((k) => k.startsWith('sala7ny-auth-')).sort();
const name = async (s: LiveStore) => (await s.currentUser())?.full_name ?? null;
const reviewer = async (s: LiveStore) => (await s.centerReviews('x'))[0].id;
const calls = (path: string) => log.filter((r) => r.path === path);
const made = () => vi.mocked(library.createClient).mock.calls.map((c) => c[2]!.auth!);
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Something to wait for, that the test opens. */
const gate = () => { let open = () => {}; const until = new Promise<void>((r) => { open = r; }); return { until, open }; };
async function three() {
  const app = tab('customer'), center = tab('center'), admin = tab('admin');
  await app.signIn('customer@test.local', PASSWORD); await center.signIn('center@test.local', PASSWORD); await admin.signIn('admin@test.local', PASSWORD);
  return { app, center, admin };
}

describe('B. separate sign-ins', () => {
  it('B1: each area has its own client and name in storage, made only when it is needed', async () => {
    const site = tab('center');
    expect(made()).toHaveLength(0);
    await site.currentUser();
    expect(made().map((a) => a.storageKey)).toEqual([authKey('center')]);
    site.go('admin'); await site.currentUser(); await site.currentUser(); site.go('center'); await site.currentUser();
    expect(made().map((a) => a.storageKey)).toEqual([authKey('center'), authKey('admin')]);
    await three();
    expect(areas()).toEqual([authKey('admin'), authKey('center'), authKey('customer')]);
  });

  it('B2: all three side by side, and signing out of one leaves the others', async () => {
    const { app, center, admin } = await three();
    expect(await Promise.all([app, center, admin].map(name))).toEqual(['Car Owner', 'Center A', 'Admin']);
    expect(await Promise.all([app, center, admin].map(reviewer))).toEqual(['u-customer', 'u-center', 'u-admin']);
    const before = disk.get(authKey('admin'));
    await (await center.signOut())!.told;
    expect(await Promise.all([app, center, admin].map(name))).toEqual(['Car Owner', null, 'Admin']);
    expect([areas(), disk.get(authKey('admin')), sessions.size]).toEqual([[authKey('admin'), authKey('customer')], before, 2]);
    await center.signIn('center2@test.local', PASSWORD);
    expect(await Promise.all([app, center, admin].map(name))).toEqual(['Car Owner', 'Center B', 'Admin']);
  });

  it('B3: a call stays with the area where it started, also when the address changes on the way', async () => {
    await three(); const site = tab('center'), door = gate();
    await site.currentUser(); fault = (r) => (r.path.endsWith('center_reviews') ? door.until : undefined);
    const slow = site.centerReviews('x'), user = site.currentUser();
    site.go('admin'); door.open();
    expect([(await slow)[0].id, (await user)!.full_name]).toEqual(['u-center', 'Center A']);
    expect(await reviewer(site)).toBe('u-admin');
    // Signing in and out too
    site.go('center'); const out = site.signOut(); site.go('admin'); await out;
    expect(areas()).toEqual([authKey('admin'), authKey('customer')]);
    const app = tab('customer'); await app.signOut(); const inn = app.signIn('center@test.local', PASSWORD); app.go('admin'); await inn;
    expect(areas()).toEqual([authKey('admin'), authKey('customer')]);
  });

  it('B4: a late answer for the previous user is thrown away, by the store and by the page', async () => {
    const a = tab('center'), b = tab('center'); await a.signIn('center@test.local', PASSWORD);
    const door = gate(); let slow = true;
    fault = (r) => (slow && r.path.endsWith('center_reviews') ? door.until : undefined);
    const shown: unknown[] = [];
    const load = () => watchQuery(a, () => a.centerReviews('x'), (x) => shown.push(x.data ?? x.error));
    // As the page does: it starts again when somebody else is signed in
    let who = a.who(), stop = load(); a.subscribe(() => { if (a.who() !== who) { who = a.who(); stop(); stop = load(); } });
    const direct = a.centerReviews('x').then(() => 'answered', (e: Error) => e.message);
    await wait(10); slow = false;
    await b.signOut(); otherTabs(); await b.signIn('center2@test.local', PASSWORD); otherTabs();
    await vi.waitFor(() => expect(shown.at(-1)).toEqual([{ id: 'u-center2' }])); // the new user's, before the old answer
    const until = shown.length; door.open(); await wait(20);
    expect([shown.length, await direct]).toEqual([until, 'Sign in first']); expect(JSON.stringify(shown)).not.toContain('"u-center"');
    stop();
  });
  it('B4: a page that is about to close asks nothing more for nobody', async () => {
    const s = tab('center'); await s.signIn('center@test.local', PASSWORD); let asked = 0;
    const stop = watchQuery(s, async () => { asked++; }, () => {});
    await s.signOut(); expect(asked).toBe(1); stop();
  });
  it('B4: what is on the page is gone in the same moment, before the new answer', async () => {
    const s = tab('center'); await s.signIn('center@test.local', PASSWORD);
    const mine: Answer<string> = { who: s.who(), data: 'secret', error: null, loading: false };
    expect(seenBy(mine, s.who())).toBe(mine);
    let first: unknown = null; s.subscribe(() => { first ??= seenBy(mine, s.who()); });
    void s.signOut(); // not awaited: it must be true at once
    expect(first).toEqual({ who: 'center:', error: null, loading: true });
    s.go('admin'); expect(seenBy(mine, s.who()).data).toBeUndefined();
  });
  it('B4: answers in the wrong order: only the newest one counts', async () => {
    const s = tab('center'); await s.signIn('center@test.local', PASSWORD);
    const doors = [gate(), gate()], shown: unknown[] = []; let i = 0, tell = () => {};
    const stop = watchQuery({ who: () => s.who(), subscribe: (fn) => { tell = fn; return () => {}; } }, async () => { const mine = i++; await doors[mine].until; return mine; }, (x) => shown.push(x.data));
    tell(); doors[1].open(); await wait(5); doors[0].open(); await wait(5);
    expect(shown).toEqual([1]); stop();
  });

  it('B5: two tabs of one area stay in step', async () => {
    const a = tab('center'), b = tab('center'); let told = 0; b.subscribe(() => { told++; });
    await a.signIn('center@test.local', PASSWORD); otherTabs();
    expect([await name(b), told > 0]).toEqual(['Center A', true]); told = 0;
    await a.signOut(); otherTabs();
    expect([await name(b), told > 0]).toEqual([null, true]);
  });

  it('B6: the old sign-in under the default name is not used, and is removed without touching anything else', async () => {
    sessions.set('old', { email: 'admin@test.local', refresh: '' });
    disk.set(OLD_KEY, JSON.stringify(give('old'))); disk.set(`${OLD_KEY}-code-verifier`, 'x'); disk.set(`${OLD_KEY}-user`, 'x');
    const keep = { 'sb-other-auth-token': 'x', [`${OLD_KEY}s`]: 'x', 'sala7ny-lang': 'ar', 'sala7ny-demo-session-center': 'u-elite' };
    for (const [k, v] of Object.entries(keep)) disk.set(k, v);
    const s = tab('admin');
    expect(await name(s)).toBeNull(); s.go('center'); expect(await name(s)).toBeNull();
    expect(Object.fromEntries(disk)).toEqual(keep);
  });

  it('B7: no client takes a sign-in from the address', async () => {
    const s = tab('admin'); await s.currentUser(); s.go('center'); await s.signIn('center@test.local', PASSWORD); await (await s.signOut())!.told;
    expect(made().length).toBeGreaterThan(3);
    expect(made().filter((a) => a.detectSessionInUrl !== false)).toEqual([]); // the library's default is yes
  });
});

describe('C. signing in', () => {
  it('C1: the other form of the website puts the session in the area of the account, and it still works there', async () => {
    const s = tab('center'); await s.signIn('admin@test.local', PASSWORD);
    expect(areas()).toEqual([authKey('admin')]);
    expect([await name(s), (await s.signedInElsewhere!())!.full_name]).toEqual([null, 'Admin']);
    s.go('admin'); expect([await name(s), await s.signedInElsewhere!()]).toEqual(['Admin', null]);
    expect([sessions.size, calls('/auth/v1/logout').length]).toEqual([1, 0]);
    const passing = made().filter((a) => a.storageKey!.includes('passing'));
    expect(passing).toHaveLength(1); expect(passing[0]).toMatchObject({ persistSession: false, autoRefreshToken: false, detectSessionInUrl: false });
    expect(disk.size).toBe(1);
  });
  it('C2: a car owner on the website and a center in the customer app stay where they are', async () => {
    const site = tab('center'), app = tab('customer');
    await site.signIn('customer@test.local', PASSWORD); await app.signIn('center@test.local', PASSWORD);
    expect([(await site.currentUser())!.role, (await app.currentUser())!.role, areas()]).toEqual(['customer', 'center', [authKey('center'), authKey('customer')]]);
  });
  it.each([
    ['the profile does not load', (r: Req) => (r.path === '/rest/v1/profiles' ? json(400, { message: 'broken' }) : undefined)],
    ['there is no profile', (r: Req) => (r.path === '/rest/v1/profiles' ? json(200, []) : undefined)],
    ['the last step is refused', (r: Req) => (r.path === '/auth/v1/user' ? refuse(403, 'session_not_found') : undefined)],
    ['the connection stops at the last step', (r: Req) => (r.path === '/auth/v1/user' ? 'offline' as const : undefined)],
  ])('C3: nobody is half signed in when %s', async (_, broken) => {
    const s = tab('center'), before = areas(); fault = broken;
    await expect(s.signIn('admin@test.local', PASSWORD)).rejects.toThrow();
    fault = null;
    expect([areas(), await name(s), await s.signedInElsewhere!()]).toEqual([before, null, null]);
    await vi.waitFor(() => expect(sessions.size).toBe(0)); // and the server ended it
    await s.signIn('admin@test.local', PASSWORD); s.go('admin'); expect(await name(s)).toBe('Admin');
  });
  it('C3: a failed sign-in leaves the person who is already in the other area', async () => {
    const { center, admin } = await three(); await center.signOut();
    fault = (r) => (r.path === '/auth/v1/user' ? 'offline' : undefined);
    await expect(center.signIn('admin@test.local', PASSWORD)).rejects.toThrow('Failed to fetch');
    fault = null; expect(await name(admin)).toBe('Admin');
  });
  it('C4: one message for a wrong email and a wrong password, and clear ones for too many tries and no connection', async () => {
    const s = tab('center'), says = async (email: string, password: string) => errorKey(await s.signIn(email, password).then(() => 'in', (e: Error) => e.message));
    expect(await says('nobody@test.local', PASSWORD)).toBe('err.login'); expect(await says('center@test.local', 'wrong')).toBe('err.login');
    fault = () => refuse(429, 'over_request_rate_limit', 'Request rate limit reached'); expect(await says('center@test.local', PASSWORD)).toBe('err.tooMany');
    fault = () => refuse(429, 'over_something_new', 'Slow down'); expect(await says('center@test.local', PASSWORD)).toBe('err.tooMany'); // whatever its words are
    fault = () => 'offline'; expect(await says('center@test.local', PASSWORD)).toBe('err.network');
    fault = null; expect(await s.signIn(' center@test.local ', PASSWORD)).toBeUndefined();
  });
});

describe('D. signing out', () => {
  it('D1: ends this session only, on this device only', async () => {
    const phone = tab('center'); await phone.signIn('center@test.local', PASSWORD); const phoneDisk = disk;
    disk = new Map(); const laptop = tab('center'); await laptop.signIn('center@test.local', PASSWORD);
    expect(await (await laptop.signOut())!.told).toBe(true);
    expect([calls('/auth/v1/logout').map((r) => r.scope), sessions.size]).toEqual([['local'], 1]);
    disk = phoneDisk; expect(await name(phone)).toBe('Center A');
  });
  it.each([['no connection', 'offline' as const], ['a server error', json(500, {})], ['too many requests', refuse(429, 'over_request_rate_limit')]])('D2, D3: signed out at once with %s, and it says that the server was not told', async (_, answer) => {
    const s = tab('center'); await s.signIn('center@test.local', PASSWORD); fault = () => (answer instanceof Response ? answer.clone() : answer);
    const out = s.signOut();
    expect([disk.size, s.who()]).toEqual([0, 'center:']); // before anything is awaited
    expect(await (await out)!.told).toBe(false);
    fault = null; expect([disk.size, await name(s), await name(tab('center'))]).toEqual([0, null, null]);
  });
  it('D2: the same with an expired token, while its renewal hangs, and a late renewal does not bring it back', async () => {
    life = 30; const s = tab('center'); await s.signIn('center@test.local', PASSWORD); // within 90 seconds of its end the library renews first
    const door = gate(); fault = (r) => (r.path.endsWith(':refresh_token') ? door.until : undefined);
    const waiting = [name(s), reviewer(s).catch((e: Error) => e.message)]; await wait(10);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fault = (r) => (r.path.endsWith(':refresh_token') ? door.until : 'silent');
    const { told } = (await s.signOut())!;
    expect([disk.size, s.who()]).toEqual([0, 'center:']);
    await vi.advanceTimersByTimeAsync(5000); expect(await told).toBe(false); // it does not wait for ever
    vi.useRealTimers(); fault = null; door.open();
    expect(await Promise.all(waiting)).toEqual([null, 'Sign in first']); await wait(20);
    expect([disk.size, await name(s)]).toEqual([0, null]);
  });
  it('D3: an expired session is renewed once to end it on the server too, and an ended one counts as told', async () => {
    life = -100; const s = tab('center'); sessions.set('x', { email: 'center@test.local', refresh: '' }); disk.set(authKey('center'), JSON.stringify(give('x'))); life = 3600;
    expect([await (await s.signOut())!.told, sessions.size]).toEqual([true, 0]);
    await s.signIn('center@test.local', PASSWORD); sessions.clear();
    expect(await (await s.signOut())!.told).toBe(true);
  });

  it('D4: when the server ends a session, the person is signed out here too', async () => {
    const s = tab('center'); let changed = 0;
    for (const end of ['the session is gone', 'the account is gone', 'an expired token']) {
      life = end === 'an expired token' ? 30 : 3600; await s.signIn('center@test.local', PASSWORD); s.subscribe(() => { changed++; });
      if (end === 'an expired token') life = -10;
      sessions.clear(); changed = 0;
      if (end === 'the account is gone') fault = (r) => (r.path === '/auth/v1/user' ? refuse(403, 'user_not_found') : undefined);
      expect([await s.currentUser(), disk.size, changed > 0], end).toEqual([null, 0, true]); fault = null;
    }
  });
  it('D4: an account that is refused again with a new token is signed out too', async () => {
    const s = tab('center'); await s.signIn('center@test.local', PASSWORD);
    fault = (r) => (r.path === '/auth/v1/user' ? refuse(403, 'user_not_found') : undefined);
    expect([await s.currentUser(), disk.size]).toEqual([null, 0]);
  });
  it('D2: signing out at any step of a renewal that is just being saved', async () => {
    for (let step = 0; step < 80; step++) {
      const s = tab('center'), door = gate(); await s.signIn('center@test.local', PASSWORD);
      disk.set(authKey('center'), JSON.stringify({ ...JSON.parse(disk.get(authKey('center'))!), expires_at: 1 }));
      fault = (r) => (r.path.endsWith(':refresh_token') ? door.until : undefined);
      const asked = s.currentUser(); await wait(); door.open();
      for (let i = 0; i < step; i++) await null;
      await s.signOut(); await asked; await wait();
      expect(disk.size, `step ${step}`).toBe(0); fault = null;
    }
  });
  it('D4: a data call that is refused signs out only when the sign-in service says it is over', async () => {
    const s = tab('center'); await s.signIn('center@test.local', PASSWORD);
    let old = true; fault = (r) => { if (old && r.path.endsWith('center_reviews')) { old = false; return json(401, { code: 'PGRST303', message: 'JWT expired' }); } }; // a device whose clock is behind
    expect([await reviewer(s), calls('/auth/v1/token:refresh_token').length]).toEqual(['u-center', 1]);
    old = true; sessions.clear();
    await expect(s.centerReviews('x')).rejects.toThrow('Sign in first');
    expect([disk.size, await name(s)]).toEqual([0, null]);
  });
  it.each<[string, () => Response | 'offline']>([['no connection', () => 'offline'], ['a server error', () => json(500, {})], ['503', () => new Response('busy', { status: 503 })], ['too many requests', () => refuse(429, 'over_request_rate_limit')],
    ['the sign-in page of a Wi-Fi', () => new Response('<html>', { status: 403 })], ['a refusal of the public key', () => json(401, { message: 'Invalid API key' })]])('D4: nobody is signed out by %s, with a good or an expired token', async (_, answer) => {
    for (const good of [true, false]) {
      const s = tab('center'); await s.signIn('center@test.local', PASSWORD);
      if (!good) { const saved = JSON.parse(disk.get(authKey('center'))!); saved.expires_at = Math.floor(Date.now() / 1000) - 60; disk.set(authKey('center'), JSON.stringify(saved)); }
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); fault = answer; log = [];
      const asked = Promise.allSettled([s.currentUser(), s.centerReviews('x')]); await vi.advanceTimersByTimeAsync(60_000);
      expect((await asked).map((x) => x.status)).toEqual(['rejected', 'rejected']); // an error, never "nobody" and never an empty list
      expect(log.filter((r) => r.path.startsWith('/rest') && r.token === KEY)).toEqual([]); // and never asked as nobody
      vi.useRealTimers(); fault = null;
      expect(disk.has(authKey('center'))).toBe(true);
      expect(await name(tab('center'))).toBe('Center A'); // after a reload
    }
  });

  it('an expired token is renewed once while several calls are waiting, and they all get their answer', async () => {
    const s = tab('center'); await s.signIn('center@test.local', PASSWORD); await s.currentUser(); log = [];
    disk.set(authKey('center'), JSON.stringify({ ...JSON.parse(disk.get(authKey('center'))!), expires_at: 1 }));
    fault = async (r) => { if (r.path.endsWith(':refresh_token')) await wait(30); };
    const all = await Promise.all([name(s), reviewer(s), reviewer(s), name(s), reviewer(s)]);
    expect([all, calls('/auth/v1/token:refresh_token').length]).toEqual([['Center A', 'u-center', 'u-center', 'Center A', 'u-center'], 1]);
  });
  it('several calls refused at the same time renew once', async () => {
    const s = tab('center'); await s.signIn('center@test.local', PASSWORD); await s.currentUser();
    const bad = JSON.parse(disk.get(authKey('center'))!).access_token; log = [];
    fault = (r) => (r.path.startsWith('/rest') && r.token === bad ? json(401, { code: 'PGRST303', message: 'JWT expired' }) : undefined);
    expect([await Promise.all([1, 2, 3, 4].map(() => reviewer(s))), calls('/auth/v1/token:refresh_token').length]).toEqual([Array(4).fill('u-center'), 1]);
  });
});

it('E3: no error message holds a token, and after signing out nothing of the area is left', async () => {
  const s = tab('center'), said: string[] = [];
  await s.signIn('center@test.local', PASSWORD); disk.set(`${authKey('center')}-code-verifier`, 'x');
  for (const answer of [() => 'offline' as const, () => json(400, { message: 'broken' }), () => refuse(403, 'bad_jwt', 'invalid JWT: token is malformed')]) {
    fault = (r) => (r.path.startsWith('/auth/v1/token') ? 'offline' : answer());
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const asked = [s.currentUser(), s.centerReviews('x'), s.myCars()].map((p) => p.catch((e: Error) => { said.push(`${e.message} ${e.stack}`); }));
    await vi.advanceTimersByTimeAsync(60_000); await Promise.all(asked); vi.useRealTimers();
  }
  expect(said.length).toBe(9); for (const t of issued) expect(said.join('\n')).not.toContain(t);
  await s.signOut(); expect([...disk.keys()]).toEqual([]);
});
it('works in one tab when the browser blocks its storage', async () => {
  vi.stubGlobal('localStorage', new Proxy({}, { get() { throw new Error('blocked'); } }));
  const s = tab('center'); await s.signIn('center@test.local', PASSWORD); expect(await name(s)).toBe('Center A');
  await s.signOut(); expect(await name(s)).toBeNull();
});

describe('E. the security check (CAPTCHA)', () => {
  /** Every call to the sign-in service that Supabase protects. */
  const GUARDED = /^\/auth\/v1\/(signup|recover|resend|otp|magiclink|token:password)$/;
  const sent = () => log.filter((r) => GUARDED.test(r.path)).map((r) => [r.path.slice(9), (r.body as unknown as { gotrue_meta_security?: { captcha_token?: string } }).gotrue_meta_security?.captcha_token]);
  /** Tries every function of the store that leads to such a call. Whether it works doesn't matter here. */
  async function everyWay(human?: Human) {
    let k = 0; const at: Area = 'customer', s = createLiveStore(URL_, KEY, 'customer', () => at, [], human ?? ((call) => call(`token-${++k}`))), quiet = (p: Promise<unknown>) => p.catch(() => {});
    await quiet(s.signIn('customer@test.local', 'wrong')); await quiet(s.signIn('customer@test.local', PASSWORD));
    await quiet(s.changePassword!('wrong', 'x'.repeat(9))); await quiet(s.closeCenter('x', 'x', PASSWORD, '123456')); await quiet(s.deleteAccount('wrong')); await quiet(s.changePassword!(PASSWORD, 'x'.repeat(9)));
    await quiet(s.resendConfirm!('a@test.local')); await quiet(s.sendReset!('a@test.local')); await quiet(s.signUp({ email: 'b@test.local', password: PASSWORD, full_name: 'B', phone: '01000000001', role: 'customer' }));
  }
  const PATHS = ['token:password', 'token:password', 'token:password', 'token:password', 'token:password', 'token:password', 'resend', 'recover', 'signup'];
  it('a token goes with each of them, and never the same one twice', async () => {
    await everyWay(); expect(sent()).toEqual(PATHS.map((p, i) => [p, `token-${i + 1}`]));
  });
  it('without the setting the same calls go out, without a token', async () => { await everyWay((call) => call()); expect(sent()).toEqual(PATHS.map((p) => [p, undefined])); });
  it('no other place in the code calls one of them', () => {
    const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${d}/${f.name}`) : [`${d}/${f.name}`]));
    const calls = files('src').flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').filter((l) => /auth\.(signInWithPassword|signUp|resend|resetPasswordForEmail|signInWithOtp|signInWithSSO|reauthenticate)\(/.test(l)).map((l) => [f, l]));
    expect(calls).toHaveLength(5); for (const [f, l] of calls) { expect(f).toBe('src/lib/store/live.ts'); expect(l).toContain('human((captchaToken) =>'); expect(l).toMatch(/captchaToken[ ,]/); }
  });
  it('says what happened: refused, or the check itself is broken. An email that could not be asked for is never called sent', async () => {
    const s = tab('customer'), says = async (p: Promise<unknown>) => errorKey(await p.then(() => 'fine', (e: Error) => e.message));
    fault = () => refuse(400, 'captcha_failed', 'captcha protection: request disallowed (timeout-or-duplicate)'); expect(await says(s.signIn('customer@test.local', PASSWORD))).toBe('err.check'); expect(await says(s.sendReset!('a@test.local'))).toBe('err.check');
    fault = () => refuse(500, 'unexpected_failure', 'captcha verification process failed'); expect(await says(s.sendReset!('a@test.local'))).toBe('err.check');
  });
});

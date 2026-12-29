// Batch 7B in the demo: closing a center, the mobile number, and coming back from Google. The SQL side is in tests/db/closing.test.ts and google.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readBack, readLink } from '../../src/lib/link';
import { endedByClosing, telLink, waLink } from '../../src/lib/logic';
import { KEY, LocalStore } from '../../src/lib/store/local';
import type { DB } from '../../src/lib/store/seed';
import { priceSeen } from './prices';

let data: Map<string, string>;
const db = () => JSON.parse(data.get(KEY)!) as DB;
const edit = (fn: (d: DB) => void) => { const d = db(); fn(d); data.set(KEY, JSON.stringify(d)); };
/** A page of the website, which decides whose sign-in it is. */
const at = (hash: string) => new Proxy(new LocalStore('website'), { get(s, key) {
  const v = Reflect.get(s, key, s);
  return typeof v !== 'function' ? v : (...args: unknown[]) => { vi.stubGlobal('location', { hash }); return v.apply(s, args); };
} });
beforeEach(() => {
  data = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } });
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-23T08:00:00+02:00'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('coming back from Google', () => {
  const NOW = Date.now(), left = (x: object = {}) => JSON.stringify({ at: NOW - 60_000, why: 'in', provider: 'google', user: null, verifier: 'secret', ...x });
  it('a code counts only with what this browser wrote down a few minutes ago', () => {
    expect(readBack('?code=abc', left(), NOW)).toMatchObject({ code: 'abc', verifier: 'secret', why: 'in' });
    for (const was of [null, '', 'x', '{}', 'null', '[]', left({ verifier: '' }), left({ verifier: 5 }), left({ at: 'now' })]) expect(readBack('?code=abc', was, NOW), String(was)).toBeNull();
    for (const at of [NOW - 10 * 60_000 - 1, NOW + 1]) expect(readBack('?code=abc', left({ at }), NOW)).toMatchObject({ problem: 'Continuing with Google took too long' });
    for (const search of ['', '?a=1', '?access_token=a&refresh_token=b', '?token_hash=a&type=email', '?code=']) expect(readBack(search, left(), NOW), search).toBeNull();
  });
  it('a cancelled and a failed sign-in say which one it was, and a code next to an error is not used', () => {
    expect(readBack('?error=access_denied&error_code=x', left(), NOW)).toMatchObject({ problem: 'You did not finish with Google' });
    const both = readBack('?error=server_error&code=abc', left(), NOW)!; expect([both.problem, both.code]).toEqual(['Continuing with Google did not work', undefined]);
  });
  it('the address is clean in every case', () => { for (const s of ['?code=abc', '?error=access_denied&error_code=x&error_description=y']) expect(readLink(s, '#error=access_denied&error_code=x&sb=').clean).not.toMatch(/code|error|sb/); });
});

describe('closing a center in the demo', () => {
  const people = async () => { const admin = at('#/admin'), app = new LocalStore('customer'); await admin.signInAs('u-admin'); await app.signInAs('u-ahmed'); return { admin, app }; };
  const suspend = (s: LocalStore) => s.setCenterStatus('c-elite', 'suspended', 'Asked to leave');
  const clearShop = () => edit((d) => { for (const b of d.bookings) if (['arrived', 'in_progress'].includes(b.status)) b.status = 'completed'; });
  it('the same rules and the same words as in the database', async () => {
    const { admin } = await people(); const no = (p: Promise<unknown>, what: string) => expect(p).rejects.toThrow(what);
    await no(admin.closeCenter('c-elite', 'Elite VAG Service', 'wrong'), 'The password is wrong');
    await no(admin.closeCenter('c-elite', 'Elite VAG Service', 'demo'), 'Suspend the center before you close it'); await suspend(admin);
    await no(admin.closeCenter('c-elite', 'Elite', 'demo'), 'Type the name of the center as it is written here');
    edit((d) => { d.bookings.find((b) => b.center_id === 'c-elite')!.status = 'in_progress'; }); const before = data.get(KEY);
    await no(admin.closeCenter('c-elite', 'Elite VAG Service', 'demo'), 'A car is still in the workshop of this center'); expect(data.get(KEY)).toBe(before);
  });
  it('the visits end without a missed visit, the owner is gone, and only the admin can still reach them', async () => {
    const { admin, app } = await people(); clearShop();
    const id = await app.createBooking({ car_id: 'car-a3', center_id: 'c-elite', package_id: 'c-elite-sched', day: '2026-12-28', win: 'afternoon', expected_price_egp: priceSeen('c-elite-sched', 201) });
    const site = at('#/center'); await site.signInAs('u-elite'); await site.centerRespond(id, 'accept'); await suspend(admin);
    const was = db().centers.find((c) => c.id === 'c-elite')!, owner = db().profiles.find((p) => p.id === 'u-elite')!, missed = db().profiles.find((p) => p.id === 'u-ahmed')!.no_show_count, stamps = db().records.length;
    await admin.closeCenter('c-elite', ` ${was.name_ar} `, 'demo');
    const b = (await app.getBooking(id))!; expect([b.status, endedByClosing(b), db().profiles.find((p) => p.id === 'u-ahmed')!.no_show_count, db().records.length]).toEqual(['cancelled', true, missed, stamps]);
    expect(b.center).toMatchObject({ name: was.name, phone: '', whatsapp: null, address: '', lat: null }); expect(b.center!.closed_at).toBeTruthy();
    expect((await admin.allCenters()).find((c) => c.id === 'c-elite')).toMatchObject({ phone: was.phone, whatsapp: was.whatsapp, address: was.address });
    expect((await admin.blockedVisits('c-elite')).map((x) => [x.id, x.customer?.phone])).toContainEqual([id, expect.stringMatching(/\d/)]);
    for (const secret of [owner.full_name, owner.email, '"u-elite"']) expect(data.get(KEY)!.includes(secret), secret).toBe(false);
    expect(await site.currentUser()).toBeNull(); expect(db().actions!.at(-1)).toMatchObject({ action: 'center_closed', target_id: 'c-elite' });
    for (const status of ['approved', 'suspended'] as const) await expect(admin.setCenterStatus('c-elite', status, 'x')).rejects.toThrow('This center is closed for good');
    await site.signUp({ email: owner.email, password: 'demo-demo', full_name: 'Again', phone: '01001234567', role: 'center' }); expect(await site.myCenter()).toBeNull();
  });
  it('data saved before this change opens without a reset', async () => {
    const { admin, app } = await people(), id = admin.demoId();
    edit((d) => { delete (d.settings as { support_phone?: string }).support_phone; delete d.closed; for (const c of d.centers) delete c.closed_at; });
    expect(await app.support()).toEqual({ whatsapp: '02 0000 9000', phone: '02 0000 9000' }); expect((await admin.allCenters()).length).toBeGreaterThan(3); expect(admin.demoId()).toBe(id);
    clearShop(); await suspend(admin); await admin.closeCenter('c-elite', 'elite vag service', 'demo'); expect(db().closed).toHaveLength(1);
  });
});

it('nobody books without a mobile number, also in the demo', async () => {
  const app = new LocalStore('customer'); await app.signInAs('u-ahmed');
  const book = () => app.createBooking({ car_id: 'car-a3', center_id: 'c-elite', package_id: 'c-elite-sched', day: '2026-12-28', win: 'afternoon', expected_price_egp: priceSeen('c-elite-sched', 201) });
  for (const phone of [null, '', '02 2345 6789']) { edit((d) => { d.profiles.find((p) => p.id === 'u-ahmed')!.phone = phone; }); await expect(book()).rejects.toThrow('Add your mobile number before you book'); }
  await app.updateProfile({ phone: '01001234567' }); expect(await book()).toBeTruthy();
});

it('a call and a WhatsApp button open the right thing, or are not there', () => {
  expect(['010 1234 5678', '+20 100 123 4567', '02 2345 6789', '19555', '٠١٠٠١٢٣٤٥٦٧'].map(telLink)).toEqual(['tel:01012345678', 'tel:+201001234567', 'tel:0223456789', 'tel:19555', 'tel:01001234567']);
  for (const bad of [null, undefined, '', ' ', 'call me', '12', '-']) { expect(telLink(bad), String(bad)).toBeNull(); expect(waLink(bad, 'x'), String(bad)).toBeNull(); }
  expect(['010 1234 5678', '+20 100 123 4567', '٠١٠٠١٢٣٤٥٦٧'].map((n) => waLink(n, 'a b'))).toEqual(['201012345678', '201001234567', '201001234567'].map((n) => `https://wa.me/${n}?text=a%20b`));
  for (const n of ['02 2345 6789', '19555']) expect(waLink(n, 'x'), n).toBeNull(); // WhatsApp needs a mobile
});

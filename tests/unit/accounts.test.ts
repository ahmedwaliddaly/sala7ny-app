// Batch 7: links in the address, and deleting an account in the demo. The SQL side is in tests/db/accounts.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FORMER, personName } from '../../src/lib/logic';
import { readLink } from '../../src/lib/link';
import { areaNow } from '../../src/lib/product';
import { KEY, LocalStore } from '../../src/lib/store/local';
import type { DB } from '../../src/lib/store/seed';
import { priceSeen } from './prices';

let data: Map<string, string>;
const db = () => JSON.parse(data.get(KEY)!) as DB;
const edit = (fn: (d: DB) => void) => { const d = db(); fn(d); data.set(KEY, JSON.stringify(d)); };
beforeEach(() => {
  data = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } });
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-23T08:00:00+02:00'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('what an address may bring in', () => {
  it('only our own links count', () => {
    expect(readLink('?token_hash=abc&type=email', '')).toEqual({ clean: '#/link', link: { kind: 'confirm', token: 'abc' } });
    expect(readLink('?token_hash=abc&type=recovery', '')).toEqual({ clean: '#/link', link: { kind: 'reset', token: 'abc' } });
    for (const type of ['signup', 'magiclink', 'email_change', 'invite', '']) expect(readLink(`?token_hash=abc&type=${type}`, ''), type).toEqual({ clean: '#/link', link: 'broken' });
    expect(readLink('?token_hash=&type=email', '')).toEqual({ clean: '#/link', link: 'broken' });
  });
  it('a session, a code or an error is removed and never used', () => {
    for (const [search, hash] of [['', '#access_token=a&refresh_token=b&type=signup'], ['?access_token=a&refresh_token=b', ''], ['?code=abc', ''], ['', '#/signin?a=1&access_token=a&refresh_token=b'], ['', '#/link?token_hash=a&type=email']]) {
      const r = readLink(search, hash); expect(r.link, search + hash).toBeNull(); expect(r.clean).not.toMatch(/token|code/);
    }
    expect(readLink('', '#error=access_denied&error_code=otp_expired&error_description=x')).toEqual({ clean: '#/link', link: 'broken' });
  });
  it('every other address stays as it is', () => {
    for (const [search, hash] of [['', ''], ['', '#/app/bookings/1'], ['?utm=1', '#/signin?as=center'], ['', '#/signin?for=admin']]) expect(readLink(search, hash)).toEqual({ clean: null, link: null });
    expect(readLink('?utm=1&code=x', '#/signin?for=admin').clean).toBe('?utm=1#/signin?for=admin');
  });
  it('the page after an admin link belongs to the admin sign-in', () => {
    expect([areaNow('website', '#/link'), areaNow('website', '#/link?for=admin'), areaNow('customer', '#/link?for=admin')]).toEqual(['center', 'admin', 'customer']);
  });
});

describe('deleting an account in the demo', () => {
  const closeAll = () => edit((d) => { for (const b of d.bookings) if (b.customer_id === 'u-ahmed' && ['requested', 'confirmed', 'arrived', 'in_service'].includes(b.status)) b.status = 'cancelled'; });
  const signedIn = async () => { const s = new LocalStore('customer'); await s.signInAs('u-ahmed'); return s; };

  it('has the same rules: password, open bookings, and only customers', async () => {
    const app = await signedIn(), site = new LocalStore('website');
    closeAll(); const before = data.get(KEY);
    await expect(app.deleteAccount('wrong')).rejects.toThrow('The password is wrong');
    await site.signInAs('u-elite'); await expect(site.deleteAccount('demo')).rejects.toThrow('A center account cannot be deleted here. Ask us to delete it');
    expect(db().bookings).toEqual((JSON.parse(before!) as DB).bookings);
    await app.createBooking({ car_id: 'car-a3', center_id: 'c-elite', package_id: 'c-elite-sched', day: '2026-12-24', win: 'afternoon', expected_price_egp: priceSeen('c-elite-sched', 201) });
    await expect(app.deleteAccount('demo')).rejects.toThrow('You still have an open booking. Cancel it, or wait until the visit is finished');
    expect((await app.currentUser())!.id).toBe('u-ahmed');
    await new LocalStore('customer').signOut(); await expect(new LocalStore('customer').deleteAccount('demo')).rejects.toThrow('Sign in first');
  });

  it('removes the person everywhere, and the totals of the center stay', async () => {
    const app = await signedIn(), site = new LocalStore('website'); await site.signInAs('u-elite');
    closeAll();
    const me = db().profiles.find((p) => p.id === 'u-ahmed')!, car = db().cars.find((c) => c.owner_id === 'u-ahmed')!;
    edit((d) => {
      d.cars.find((c) => c.id === car.id)!.nickname = 'My little car'; const mine = d.bookings.find((b) => b.customer_id === 'u-ahmed' && b.status === 'completed')!; mine.customer_notes = 'Ring twice';
      d.records.push({ ...d.records[0], id: 'own', car_id: car.id, verified: false, title: 'Oil at home', booking_id: null } as never);
      d.reviews.push({ id: 'rev-x', booking_id: mine.id, center_id: mine.center_id, customer_id: 'u-ahmed', rating: 4, comment: `Good. ${me.full_name}، ${me.email}`, reviewer_name: 'Ahmed', created_at: mine.created_at } as never);
    });
    const numbers = await site.centerNumbers('c-elite'), visits = db().bookings.length, stamps = db().records.filter((r) => r.verified).length;
    const secrets = ['u-ahmed', me.full_name, me.email!, car.plate!, 'My little car', 'Ring twice', 'Oil at home'].filter(Boolean);
    await app.deleteAccount('demo');
    const left = data.get(KEY)!; for (const s of secrets) expect(left.includes(JSON.stringify(s).slice(1, -1)), s).toBe(false);
    expect([await site.centerNumbers('c-elite'), db().bookings.length, db().records.filter((r) => r.verified).length]).toEqual([numbers, visits, stamps]);
    expect(db().reviews.find((r) => r.id === 'rev-x')).toMatchObject({ reviewer_name: FORMER, comment: 'Good. …، …' });
    expect((await site.centerCustomers('c-elite')).find((c) => c.full_name === FORMER)).toMatchObject({ phone: null });
    // Nobody is signed in, nobody can be, and the same email starts again as a new person
    expect(await app.currentUser()).toBeNull(); expect(app.personas().map((p) => p.id)).not.toContain('u-ahmed');
    for (const [e, p] of [['', ''], [me.email!, 'demo']]) await expect(app.signIn(e, p)).rejects.toThrow('Email or password is wrong');
    await app.signUp({ email: me.email!, password: 'demo-demo', full_name: 'Again', phone: '01001234567', role: 'customer' });
    expect([(await app.myCars()).length, (await app.myBookings()).length, (await app.currentUser())!.no_show_count]).toEqual([0, 0, 0]);
  });

  it('data from before this change opens without a reset', async () => {
    await signedIn(); edit((d) => { for (const p of d.profiles) delete p.deleted_at; });
    const before = data.get(KEY); const s = new LocalStore('customer');
    expect((await s.currentUser())!.id).toBe('u-ahmed'); expect(data.get(KEY)).toBe(before);
  });
  it('the name of a former customer is in the language of the page', () => { expect([personName(FORMER, 'en'), personName(FORMER, 'ar'), personName('Mona', 'ar'), personName(null, 'ar')]).toEqual(['Former customer', 'عميل سابق', 'Mona', '']); });
});

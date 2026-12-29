// The demo's half of tests/db/status.test.ts and privacy.test.ts: suspending, missed visits, hidden details and reviews, and the record of what admins did.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DB } from '../../src/lib/store/seed';
import { KEY, LocalStore } from '../../src/lib/store/local';
import type { Win } from '../../src/lib/types';
import { priceSeen } from './prices';

let data: Map<string, string>;
const db = () => JSON.parse(data.get(KEY)!) as DB;
const edit = (fn: (d: DB) => void) => { const d = db(); fn(d); data.set(KEY, JSON.stringify(d)); };
const setClock = (cairo: string) => vi.setSystemTime(new Date(`${cairo}:00+02:00`));
const refused = (p: Promise<unknown>, why: string) => expect(p).rejects.toThrow(why);
const NOT_ACTIVE = 'Your center is not active now. You can only finish the cars that are already in the workshop';

beforeEach(() => {
  data = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } });
  vi.useFakeTimers({ toFake: ['Date'] });
  setClock('2026-12-23T08:00'); // Wednesday
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** The admin page is a page of the website, so its store reads the address for each request. */
function adminPage() {
  return new Proxy(new LocalStore('website'), { get(s, key) {
    const v = Reflect.get(s, key, s);
    return typeof v !== 'function' ? v : (...args: unknown[]) => { vi.stubGlobal('location', { hash: '#/admin' }); try { return v.apply(s, args); } finally { vi.stubGlobal('location', { hash: '#/center' }); } };
  } });
}
async function people() {
  const app = new LocalStore('customer'), site = new LocalStore('website'), admin = adminPage();
  await app.signInAs('u-ahmed'); await site.signInAs('u-elite'); await admin.signInAs('u-admin');
  edit((d) => { d.bookings = []; d.events = []; d.extras = []; });
  const ask = (day = '2026-12-24', win: Win = 'morning') => app.createBooking({ car_id: 'car-a3', center_id: 'c-elite', package_id: 'c-elite-sched', day, win, expected_price_egp: priceSeen('c-elite-sched', 201) });
  const visit = async (day?: string, win?: Win) => { const id = await ask(day, win); await site.centerRespond(id, 'accept'); return id; };
  const suspend = (reason = 'Two complaints') => admin.setCenterStatus('c-elite', 'suspended', reason);
  return { app, site, admin, ask, visit, suspend };
}
const status = (id: string) => db().bookings.find((b) => b.id === id)!.status;
const last = (id: string) => { const e = db().events.filter((x) => x.booking_id === id).pop()!; return `${e.status} by ${e.actor}: ${e.note}`; };
const ahmed = () => db().profiles.find((p) => p.id === 'u-ahmed')!;

describe('suspending', () => {
  it('needs a reason, only goes the allowed ways, and writes one line for each change', async () => {
    const { admin } = await people();
    for (const none of [undefined, '', '  ']) await refused(admin.setCenterStatus('c-elite', 'suspended', none), 'Write a reason');
    await refused(admin.setCenterStatus('c-elite', 'rejected', 'x'), 'Cannot change a approved center to rejected');
    await refused(admin.setCenterStatus('c-seven', 'suspended', 'x'), 'Cannot change a pending center to suspended');
    expect(db().actions ?? []).toEqual([]);
    await admin.setCenterStatus('c-seven', 'rejected', ' No papers '); await admin.setCenterStatus('c-seven', 'approved');
    expect(db().actions!.map((a) => [a.admin_id, a.action, a.target_id, a.note])).toEqual([['u-admin', 'center_rejected', 'c-seven', 'No papers'], ['u-admin', 'center_approved', 'c-seven', null]]);
  });
  it('closes open requests, blocks answers and marks, and lets the workshop finish', async () => {
    const { app, site, ask, visit, suspend } = await people();
    const shop = await visit('2026-12-23'), booked = await visit('2026-12-24'), asked = await ask('2026-12-26'), moved = await ask('2026-12-27');
    await site.advanceBooking(shop, 'arrived'); await site.centerRespond(moved, 'propose', '2026-12-28', 'morning');
    await suspend();
    for (const id of [asked, moved]) expect([status(id), last(id)]).toEqual(['rejected', 'rejected by admin: The center is no longer available']);
    await refused(app.acceptProposal(moved), 'There is no new time to accept');
    await refused(site.advanceBooking(booked, 'arrived'), NOT_ACTIVE);
    setClock('2026-12-24T14:00'); await refused(site.advanceBooking(booked, 'no_show'), NOT_ACTIVE);
    await site.advanceBooking(shop, 'in_progress'); await site.requestExtra(shop, 'Brakes', 500);
    await app.decideExtra(db().extras[0].id, true);
    await site.completeBooking(shop, { final_price: db().bookings.find((b) => b.id === shop)!.quoted_price_egp + 500, mileage: 70000, next_date: null, next_km: null });
    expect(status(shop)).toBe('completed');
    await app.cancelBooking(booked); // after its time, and without a missed visit
    expect([status(booked), last(booked), ahmed().no_show_count]).toEqual(['cancelled', 'cancelled by customer: null', 0]);
  });
  it('approving again closes the visits whose time passed, and keeps the others', async () => {
    const { admin, visit, suspend } = await people();
    const past = await visit('2026-12-24'), next = await visit('2026-12-24', 'afternoon'); await suspend();
    setClock('2026-12-24T13:00'); await admin.setCenterStatus('c-elite', 'approved');
    expect([status(past), last(past), status(next), ahmed().no_show_count]).toEqual(['cancelled', 'cancelled by admin: Closed: the center was not available', 'confirmed', 0]);
  });
  it('shows the reason to the owner and the admin, and to nobody else', async () => {
    const { app, site, admin, visit, suspend } = await people(); const id = await visit(); await suspend('Secret words');
    expect((await site.myCenter())!.status_reason).toBe('Secret words');
    expect((await admin.allCenters()).find((c) => c.id === 'c-elite')!.status_reason).toBe('Secret words');
    const seen = [await app.getCenter('c-elite'), await app.getBooking(id), await app.myBookings(), await app.listCenters(), await site.getCenter('c-elite'), await site.getBooking(id)];
    expect(JSON.stringify(seen)).not.toMatch(/Secret words|status_reason/);
    expect((await app.getBooking(id))!.center!.status).toBe('suspended');
    await admin.setCenterStatus('c-elite', 'approved');
    expect((await site.myCenter())!.status_reason).toBeNull();
  });
  it('gives the admin the names and numbers of blocked visits only', async () => {
    const { admin, visit, suspend } = await people(); const id = await visit();
    expect(await admin.blockedVisits('c-elite')).toEqual([]);
    expect(await admin.getBooking(id)).toMatchObject({ customer: null, car: null, hidden: true });
    await suspend();
    expect((await admin.blockedVisits('c-elite')).map((b) => [b.id, b.customer!.full_name, b.customer!.phone])).toEqual([[id, 'Ahmed Bahy', '02 0000 1001']]);
  });
});

describe('what a center sees of a customer', () => {
  it('exactly the listed facts, for open, completed and missed visits only', async () => {
    const { app, site, ask } = await people(); const id = await ask();
    for (const [s, shown] of [['requested', true], ['confirmed', true], ['arrived', true], ['in_progress', true], ['completed', true], ['no_show', true], ['rejected', false], ['expired', false], ['cancelled', false]] as const) {
      edit((d) => { const b = d.bookings[0]; b.status = s; if (s !== 'requested') b.expires_at = null; });
      const b = (await site.getBooking(id))!;
      expect([!b.hidden, !!b.customer, !!b.car], s).toEqual([shown, shown, shown]);
      if (shown) expect([Object.keys(b.customer!).sort(), Object.keys(b.car!).filter((k) => k !== 'archived_at').sort()]).toEqual([['full_name', 'no_show_count', 'phone'], ['car_model_id', 'current_mileage', 'plate', 'year']]);
      else expect(JSON.stringify([b, await site.centerBookings('c-elite', '2026-01-01', '2027-12-31')])).not.toMatch(/Ahmed|1001|4821/);
      expect((await site.centerCustomers('c-elite')).length, s).toBe(shown ? 1 : 0);
      expect((await app.getBooking(id))!.car, s).not.toBeNull();
    }
  });
  it('the customer list counts completed visits as before', async () => {
    const { site, ask } = await people();
    const done = await ask('2026-12-24'), gone = await ask('2026-12-26');
    edit((d) => { Object.assign(d.bookings.find((b) => b.id === done)!, { status: 'completed', final_price_egp: 900 }); d.bookings.find((b) => b.id === gone)!.status = 'cancelled'; });
    expect(await site.centerCustomers('c-elite')).toMatchObject([{ id: 'u-ahmed', visits: 1, spent: 900, last_visit: '2026-12-24' }]);
  });
});

describe('support', () => {
  it('a new missed visit after 90 days makes the count 1', async () => {
    const { site, visit } = await people(); const id = await visit('2026-12-23');
    edit((d) => { Object.assign(d.profiles.find((p) => p.id === 'u-ahmed')!, { no_show_count: 3, last_no_show_at: '2026-09-24T11:00:00.000Z' }); });
    setClock('2026-12-23T13:00'); await site.advanceBooking(id, 'no_show');
    expect(ahmed().no_show_count).toBe(1);
  });
  it('finds a customer by the whole number and clears the count with a reason', async () => {
    const { admin, ask } = await people();
    edit((d) => { Object.assign(d.profiles.find((p) => p.id === 'u-ahmed')!, { phone: '01012345678', no_show_count: 3, last_no_show_at: new Date().toISOString() }); });
    for (const typed of ['01012345678', '+20 101 234 5678', '٠١٠١٢٣٤٥٦٧٨']) expect((await admin.findCustomer(typed)).map((c) => [c.id, c.no_show_count]), typed).toEqual([['u-ahmed', 3]]);
    for (const part of ['0101234567', '010', '', 'Ahmed', '02 0000', '02 0000 2001']) await refused(admin.findCustomer(part), 'Enter an Egyptian mobile number, like 010 1234 5678');
    expect(await admin.findCustomer('01099999999')).toEqual([]);
    await refused(ask(), 'Booking is paused after 3 missed visits');
    await refused(admin.clearNoShows('u-ahmed', ' '), 'Write a reason'); await refused(admin.clearNoShows('u-elite', 'x'), 'Customer not found');
    await admin.clearNoShows('u-ahmed', 'Was in hospital'); await ask();
    await refused(admin.clearNoShows('u-ahmed', 'x'), 'This customer has no missed visits');
    expect(db().actions!.map((a) => [a.action, a.target_id, a.note])).toEqual([['no_shows_cleared', 'u-ahmed', 'Was in hospital']]);
  });
  it('hides a review from the page and the rating, also after an edit, and shows it again', async () => {
    const { app, admin } = await people();
    edit((d) => { d.bookings.push({ ...({} as DB['bookings'][number]), id: 'b-1001', customer_id: 'u-ahmed', center_id: 'c-elite', car_id: 'car-a3', package_id: 'c-elite-sched', day: '2026-11-01', win: 'morning', status: 'completed' }); });
    const page = async () => { const c = (await app.getCenter('c-elite'))!; return [(await app.centerReviews('c-elite')).map((r) => r.id).sort(), c.rating_avg, c.rating_count]; };
    await refused(admin.hideReview('rv-1', true), 'Write a reason');
    await admin.hideReview('rv-1', true, 'Insults'); expect(await page()).toEqual([['rv-2'], 4, 1]);
    await app.addReview('b-1001', 1, 'New words'); expect(await page()).toEqual([['rv-2'], 4, 1]);
    expect((await app.getBooking('b-1001'))!.review_hidden).toBe(true);
    await refused(admin.hideReview('rv-1', true, 'x'), 'This review was already changed');
    await admin.hideReview('rv-1', false); expect(await page()).toEqual([['rv-1', 'rv-2'], 2.5, 2]);
    expect(db().actions!.map((a) => a.action)).toEqual(['review_hidden', 'review_shown']);
  });
  it('is only for admins', async () => {
    const { app, site } = await people(); const before = JSON.stringify(db());
    for (const s of [app, site]) for (const call of [() => s.setCenterStatus('c-elite', 'suspended', 'x'), () => s.blockedVisits('c-elite'), () => s.findCustomer('02 0000 1002'), () => s.clearNoShows('u-sara', 'x'), () => s.allReviews('c-elite'), () => s.hideReview('rv-1', true, 'x'), () => s.allCenters(), () => s.platformStats()]) await refused(call(), 'Not allowed');
    expect(JSON.stringify(db())).toBe(before);
  });
});

it('data saved before this change opens without a reset, and an open request at a suspended center is closed', async () => {
  const { app, site, admin, ask } = await people();
  const asked = await ask('2026-12-24'), booked = await ask('2026-12-26'); const demo = app.demoId();
  edit((d) => { delete d.actions; for (const r of d.reviews) delete (r as Partial<typeof r>).hidden_at; d.bookings.find((b) => b.id === booked)!.status = 'confirmed'; d.centers.find((c) => c.id === 'c-elite')!.status = 'suspended'; });
  expect((await app.getBooking(asked))!.status).toBe('rejected');
  expect((await app.getBooking(asked))!.events.map((e) => e.status)).toEqual(['requested', 'rejected']); // reading twice does not add a second line
  expect((await site.myCenter())!.status_reason).toBeNull();
  expect((await admin.blockedVisits('c-elite')).map((b) => b.id)).toEqual([booked]);
  expect((await app.centerReviews('c-elite')).length).toBe(2);
  await admin.setCenterStatus('c-elite', 'approved');
  expect([app.demoId(), status(asked), status(booked), db().actions!.length]).toEqual([demo, 'rejected', 'confirmed', 1]);
});

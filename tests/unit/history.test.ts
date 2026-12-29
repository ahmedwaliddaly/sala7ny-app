// Batch 3 in the demo store: the same rules and messages as migration 05, also with data saved before it existed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attention, carLabel, recordCenter, serviceName } from '../../src/lib/logic';
import { priceSeen } from './prices';
import { buildSeed, type DB } from '../../src/lib/store/seed';
import { KEY, LocalStore } from '../../src/lib/store/local';

let data: Map<string, string>;
const db = () => JSON.parse(data.get(KEY)!) as DB;
const edit = (fn: (d: DB) => void) => { const d = db(); fn(d); data.set(KEY, JSON.stringify(d)); };
beforeEach(() => {
  data = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } });
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-23T08:00:00+02:00'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
async function people(owner = 'u-ahmed') {
  const app = new LocalStore('customer'), site = new LocalStore('website');
  await app.signInAs(owner); await site.signInAs('u-elite');
  return { app, site };
}
/** What data from before this change looks like. */
const makeOld = () => edit((d) => {
  for (const b of d.bookings) { delete b.service_name; delete b.service_name_ar; }
  for (const r of d.records) { delete r.center_name; delete r.center_name_ar; }
  for (const r of d.reviews) delete r.reviewer_name;
});
const request = { car_id: 'car-a3', center_id: 'c-elite', package_id: 'c-elite-sched', day: '2026-12-24', win: 'afternoon' as const, expected_price_egp: priceSeen('c-elite-sched', 201) };
const SCHED = 'c-elite-sched';
const history = (d: DB) => [d.bookings, d.events, d.extras, d.records, d.reviews];

describe('removing a car', () => {
  it('hides the car and keeps all its history', async () => {
    const { app, site } = await people();
    const before = history(db());
    await app.deleteCar('car-a3');
    expect(history(db())).toEqual(before);
    expect((await app.myCars()).map((c) => c.id)).toEqual(['car-octavia']);
    for (const s of [app, site]) {
      const b = (await s.getBooking('b-1001'))!;
      expect([b.car, carLabel(b.car), serviceName(b, 'en'), serviceName(b, 'ar')]).toEqual([null, 'Removed car', b.pkg!.name, b.pkg!.name_ar]);
    }
  });
  it('is refused while a booking is open, also with a suggested time', async () => {
    const { app, site } = await people(); const NO = 'This car has an open booking. Cancel it first';
    await expect(app.deleteCar('car-octavia')).rejects.toThrow(NO); // confirmed
    const id = await app.createBooking(request);
    await expect(app.deleteCar('car-a3')).rejects.toThrow(NO);
    await site.centerRespond(id, 'propose', '2026-12-27', 'morning');
    await expect(app.deleteCar('car-a3')).rejects.toThrow(NO);
    await app.cancelBooking(id); await app.deleteCar('car-a3');
    expect(db().cars.find((c) => c.id === 'car-a3')!.archived_at).toBeTruthy();
  });
  it('closes it for edits, bookings, records and a second removal', async () => {
    const { app } = await people(); await app.deleteCar('car-a3'); const before = db(); const GONE = 'This car is not in your garage';
    await expect(app.saveCar({ id: 'car-a3', car_model_id: 201, year: 2019, current_mileage: 1 })).rejects.toThrow(GONE);
    await expect(app.createBooking(request)).rejects.toThrow(GONE);
    await expect(app.deleteCar('car-a3')).rejects.toThrow(GONE);
    await expect(app.deleteCar('car-golf')).rejects.toThrow(GONE); // someone else's
    await expect(app.addManualRecord({ car_id: 'car-a3', title: 'x', service_date: '2026-01-01', mileage: null, price_egp: null, next_service_date: null, next_service_km: null, notes: null })).rejects.toThrow('Not your car');
    expect(db()).toEqual(before);
  });
  it('stops the hint to book it again', async () => {
    const { app, site } = await people(); const id = await app.createBooking(request); await site.centerRespond(id, 'reject');
    const hint = async () => { const all = await app.myBookings(); return attention(all.find((b) => b.id === id)!, all); };
    expect(await hint()).toBe('declined');
    await app.deleteCar('car-a3');
    expect(await hint()).toBeNull();
  });
});

describe('deleting a service', () => {
  it('hides it from new customers, and an agreed visit goes on to its stamp', async () => {
    const { app, site } = await people(); const id = await app.createBooking(request); await site.centerRespond(id, 'accept');
    const prices = db().prices;
    await site.deletePackage(SCHED);
    expect(db().prices).toEqual(prices);
    for (const s of [app, site]) expect((await s.listPackages('c-elite')).some((p) => p.id === SCHED)).toBe(false);
    expect((await site.listPackages('c-elite', true)).find((p) => p.id === SCHED)!.prices.length).toBeGreaterThan(0); // for the next-visit date
    await site.advanceBooking(id, 'arrived');
    const b = (await site.getBooking(id))!;
    await site.completeBooking(id, { final_price: b.quoted_price_egp, mileage: b.car!.current_mileage + 10, next_date: null, next_km: null });
    expect(db().records.at(-1)).toMatchObject({ booking_id: id, title: b.pkg!.name, title_ar: b.pkg!.name_ar, center_name: b.center!.name, center_name_ar: b.center!.name_ar });
  });
  it('closes it for edits, prices, bookings and a second delete', async () => {
    const { app, site } = await people(); const pkg = (await site.listPackages('c-elite')).find((p) => p.id === SCHED)!; const { prices, ...service } = pkg;
    await site.deletePackage(SCHED); const before = db(); const GONE = 'Service not found';
    await expect(site.savePackage(service)).rejects.toThrow(GONE);
    await expect(site.savePrice(prices[0])).rejects.toThrow(GONE);
    await expect(app.createBooking(request)).rejects.toThrow(GONE);
    await expect(site.deletePackage(SCHED)).rejects.toThrow(GONE);
    await site.deletePrice(SCHED, prices[0].car_model_id);
    expect(db()).toEqual(before);
  });
});

describe('names stay as they were', () => {
  const rename = async (site: LocalStore) => {
    const c = (await site.myCenter())!, p = (await site.listPackages('c-elite')).find((x) => x.id === SCHED)!;
    await site.saveCenter({ ...c, name: 'New center', name_ar: 'مركز جديد' });
    await site.savePackage({ id: p.id, center_id: p.center_id, name: 'New service', name_ar: 'خدمة جديدة' });
  };
  it.each(['new', 'old'])('after a rename, with %s data', async (kind) => {
    const { app, site } = await people();
    if (kind === 'old') makeOld();
    const [r0] = await app.carRecords(['car-a3']); const c0 = (await site.myCenter())!; const b0 = serviceName((await app.getBooking('b-1001'))!, 'ar');
    const { name, name_ar } = c0;
    await rename(site);
    const [r] = await app.carRecords(['car-a3']); const now = await app.getCenter('c-elite');
    expect(now!.name).toBe('New center');
    expect([r.title, recordCenter(r, now, 'en'), recordCenter(r, now, 'ar')]).toEqual([r0.title, name, name_ar]);
    expect(serviceName((await app.getBooking('b-1001'))!, 'ar')).toBe(b0);
  });
  it('a review keeps the first name, and never gives the account or the booking away', async () => {
    const { app } = await people(); await app.updateProfile({ full_name: 'Someone Else' });
    const reviews = await app.centerReviews('c-elite');
    expect(reviews.map((r) => r.reviewer_name)).toEqual(['Ahmed', 'Omar']);
    for (const r of reviews) for (const hidden of ['customer_id', 'booking_id']) expect(r).not.toHaveProperty(hidden);
  });
});

describe('data saved before this change', () => {
  it('opens without a reset, and reading does not save anything', async () => {
    const { app } = await people(); makeOld(); const before = data.get(KEY); const id = app.demoId();
    expect((await app.myBookings()).every((b) => serviceName(b, 'en'))).toBe(true);
    expect(app.demoId()).toBe(id); expect(data.get(KEY)).toBe(before);
  });
  it('fills the same names as a new copy', () => {
    const fresh = buildSeed(); new LocalStore('customer');
    const names = (d: DB) => [d.bookings.map((b) => [b.id, b.service_name, b.service_name_ar]), d.records.map((r) => [r.id, r.center_name, r.center_name_ar]), d.reviews.map((r) => r.reviewer_name)];
    makeOld(); const s = new LocalStore('website') as unknown as { db: DB };
    expect(names(s.db)).toEqual(names(fresh));
    expect(fresh.records.find((r) => !r.verified)!.center_name).toBeUndefined();
  });
  it('still works where a car, service or center is really gone', async () => {
    const { app } = await people(); makeOld();
    edit((d) => { d.cars = d.cars.filter((c) => c.id !== 'car-a3'); d.packages = d.packages.filter((p) => p.id !== SCHED && p.id !== 'c-elite-oil'); });
    const names = Object.fromEntries((await app.myBookings()).map((b) => [b.id, [carLabel(b.car), serviceName(b, 'en'), serviceName(b, 'ar')]]));
    const title = db().records.find((r) => r.booking_id === 'b-1001')!;
    expect(names['b-1001']).toEqual(['Removed car', title.title, title.title_ar]); // the stamp still knows it
    expect(names['b-1002'].slice(1)).toEqual(['Removed service', 'خدمة محذوفة']); // nothing knows it
    expect(recordCenter({ center_name: null }, null, 'en')).toBe('');
  });
});

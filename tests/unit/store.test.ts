import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, nextDue, nextServiceKm, today, weekday } from '../../src/lib/logic';
import { buildSeed, type DB } from '../../src/lib/store/seed';
import { LocalStore } from '../../src/lib/store/local';
import { priceSeen } from './prices';

const KEY = 'sala7ny-demo-v3';
let data: Map<string, string>;
const db = () => JSON.parse(data.get(KEY)!) as DB;
const edit = (fn: (d: DB) => void) => { const d = db(); fn(d); data.set(KEY, JSON.stringify(d)); };
const setClock = (cairo: string) => vi.setSystemTime(new Date(`${cairo}:00+02:00`));

beforeEach(() => {
  data = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } });
  vi.useFakeTimers({ toFake: ['Date'] });
  setClock('2026-12-23T08:00'); // Wednesday
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Two tabs: Ahmed in the customer app, Elite on the website. Dec 24 is Thursday, Dec 25 Friday (closed). */
async function twoTabs(owner = 'u-ahmed') {
  const app = new LocalStore('customer'), site = new LocalStore('website');
  await app.signInAs(owner); await site.signInAs('u-elite');
  return { app, site };
}
const request = { car_id: 'car-a3', center_id: 'c-elite', package_id: 'c-elite-sched', day: '2026-12-24', win: 'afternoon' as const, expected_price_egp: priceSeen('c-elite-sched', 201) };

describe('two tabs', () => {
  it('keep separate users and see each other\'s changes', async () => {
    const { app, site } = await twoTabs();
    const id = await app.createBooking(request);
    await site.centerRespond(id, 'accept');
    await app.saveCar({ id: 'car-a3', car_model_id: 201, year: 2019, current_mileage: 70000 });
    expect((await app.getBooking(id))!.status).toBe('confirmed');
    expect((await app.currentUser())!.id).toBe('u-ahmed');
    expect((await site.currentUser())!.id).toBe('u-elite');
    await app.signOut();
    expect((await site.currentUser())!.id).toBe('u-elite');
  });
  it('start from the same seed', async () => {
    new LocalStore('customer'); const first = data.get(KEY);
    setClock('2026-12-23T08:10'); new LocalStore('website');
    expect(data.get(KEY)).toBe(first);
  });
  it('see a new demo id only after a reset, from either product', async () => {
    const { app, site } = await twoTabs(); const first = site.demoId();
    expect(first).toBeTruthy();
    await app.createBooking(request);
    expect(site.demoId()).toBe(first);
    await app.resetDemo(); const second = site.demoId();
    expect(second).not.toBe(first);
    await site.resetDemo();
    expect(app.demoId()).not.toBe(second);
  });
  it('do not save again when nothing expired', async () => {
    const { app } = await twoTabs(); const before = data.get(KEY);
    await app.myBookings();
    expect(data.get(KEY)).toBe(before);
  });
  it('keep working when storage is blocked', async () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {} });
    const s = new LocalStore('customer'); await s.signInAs('u-ahmed');
    await s.createBooking(request);
    expect((await s.myBookings()).some((b) => b.day === request.day && b.car_id === 'car-a3')).toBe(true);
  });
});

describe('booking', () => {
  it('refuses past days, started windows, full windows and closed days', async () => {
    const { app } = await twoTabs();
    await expect(app.createBooking({ ...request, day: '2026-12-22' })).rejects.toThrow('today or a later day');
    await expect(app.createBooking({ ...request, day: '2026-12-25' })).rejects.toThrow('full');
    edit((d) => d.windows.forEach((w) => { if (w.weekday === 4 && w.win === 'afternoon') w.slots = 0; }));
    await expect(app.createBooking(request)).rejects.toThrow('full');
    setClock('2026-12-23T09:00');
    await expect(app.createBooking({ ...request, day: '2026-12-23', win: 'morning' })).rejects.toThrow('already started');
    await app.createBooking({ ...request, day: '2026-12-23', win: 'dropoff' });
  });
  it('refuses a second open booking for the same car, day and window, even at another center', async () => {
    const { app } = await twoTabs();
    const id = await app.createBooking(request);
    await expect(app.createBooking({ ...request, center_id: 'c-kraft', package_id: 'c-kraft-sched', expected_price_egp: priceSeen('c-kraft-sched', 201) })).rejects.toThrow('already has an open booking');
    await app.cancelBooking(id);
    await app.createBooking(request);
  });
});

describe('suggested times', () => {
  it('must be possible when suggested', async () => {
    const { app, site } = await twoTabs(); const id = await app.createBooking(request);
    await expect(site.centerRespond(id, 'propose', '2026-12-22', 'morning')).rejects.toThrow('today or a later day');
    await expect(site.centerRespond(id, 'propose', '2026-12-25', 'morning')).rejects.toThrow('full');
    expect((await app.getBooking(id))!.proposed_day).toBeNull();
  });
  it('hold their spot, also when the center blocks or closes that time later', async () => {
    const { app, site } = await twoTabs(); const id = await app.createBooking(request);
    await site.centerRespond(id, 'propose', '2026-12-26', 'morning');
    edit((d) => d.blocks.push({ id: 'x', center_id: 'c-elite', day: '2026-12-26', win: 'morning', slots: 9, reason: null }));
    await app.acceptProposal(id);
    expect(await app.getBooking(id)).toMatchObject({ status: 'confirmed', day: '2026-12-26', win: 'morning' });
  });
  it('do not count the booking itself', async () => {
    const { app, site } = await twoTabs();
    edit((d) => d.windows.forEach((w) => { if (w.weekday === 4 && w.win === 'afternoon') w.slots = 1; }));
    const id = await app.createBooking(request); // takes the only spot
    await site.centerRespond(id, 'propose', request.day, request.win);
    await app.acceptProposal(id);
    expect((await app.getBooking(id))!.status).toBe('confirmed');
  });
});

describe('visits', () => {
  it('allow a no-show only after the window ended', async () => {
    const { app, site } = await twoTabs(); const id = await app.createBooking(request); await site.centerRespond(id, 'accept');
    await expect(site.advanceBooking(id, 'no_show')).rejects.toThrow('after the visit time has ended');
    setClock('2026-12-24T17:59'); await expect(site.advanceBooking(id, 'no_show')).rejects.toThrow('after the visit time');
    setClock('2026-12-24T18:00'); await site.advanceBooking(id, 'no_show');
  });
  it('are completed within the quote plus approved extras', async () => {
    const { app, site } = await twoTabs('u-omar'); // b-1004: in service, 2,400 EGP extra waiting
    const quote = db().bookings.find((b) => b.id === 'b-1004')!.quoted_price_egp;
    const input = { mileage: 113000, next_date: null, next_km: null };
    await app.decideExtra('x-1', true);
    await expect(site.completeBooking('b-1004', { ...input, final_price: 0 })).rejects.toThrow('above 0');
    await expect(site.completeBooking('b-1004', { ...input, final_price: quote + 2401 })).rejects.toThrow('agreed total');
    await expect(site.completeBooking('b-1004', { ...input, final_price: quote, mileage: 0 })).rejects.toThrow('Enter the mileage');
    await site.completeBooking('b-1004', { ...input, final_price: quote + 2400 });
  });
  it('replace a mistyped high mileage once the center confirms the lower one', async () => {
    const { app, site } = await twoTabs('u-omar');
    edit((d) => { d.cars.find((c) => c.id === 'car-golf')!.current_mileage = 684000; });
    await app.decideExtra('x-1', false);
    const input = { final_price: 1000, mileage: 68500, next_date: null, next_km: nextServiceKm(68500, 10000) };
    await expect(site.completeBooking('b-1004', input)).rejects.toThrow('lower than the last reading');
    await site.completeBooking('b-1004', { ...input, mileage_confirmed: true });
    const car = (await app.myCars()).find((c) => c.id === 'car-golf')!;
    expect(car.current_mileage).toBe(68500);
    const due = nextDue(car, await app.carRecords([car.id]));
    expect(due.record!.next_service_km).toBe(78500);
    expect(due).toMatchObject({ kmLeft: 10000, state: 'ok' });
  });
});

describe('capacity and price', () => {
  it('can leave out the booking being moved', async () => {
    const { app, site } = await twoTabs();
    edit((d) => { d.windows.filter((w) => w.center_id === 'c-elite' && w.win === 'afternoon').forEach((w) => { w.slots = 1; }); });
    const id = await app.createBooking(request);
    const free = async (except?: string) => (await site.freeSpots('c-elite', request.day, request.day, except))[request.day].afternoon.free;
    expect([await free(id), await free()]).toEqual([1, 0]);
  });
  it('refuse a booking at a price the customer did not see', async () => {
    const { app, site } = await twoTabs();
    const old = db().prices.find((p) => p.package_id === 'c-elite-sched' && p.car_model_id === 201)!;
    await site.savePrice({ ...old, price_egp: old.price_egp + 200 });
    const before = db().bookings.length;
    await expect(app.createBooking({ ...request, expected_price_egp: old.price_egp })).rejects.toThrow('The price changed');
    expect(db().bookings.length).toBe(before);
    const id = await app.createBooking({ ...request, expected_price_egp: old.price_egp + 200 });
    expect(db().bookings.find((b) => b.id === id)!.quoted_price_egp).toBe(old.price_egp + 200);
  });
});

describe('phones and names', () => {
  it('are checked at sign-up', async () => {
    const s = new LocalStore('customer'); const u = { email: 'a@b.co', password: 'password', full_name: ' Mona ', phone: '+20 101 234 5678', role: 'customer' as const };
    await expect(s.signUp({ ...u, full_name: '  ' })).rejects.toThrow('Enter a name');
    await expect(s.signUp({ ...u, phone: '02 2345 6789' })).rejects.toThrow('Egyptian mobile');
    await s.signUp(u);
    expect(await s.currentUser()).toMatchObject({ full_name: 'Mona', phone: '01012345678' });
  });
  it('let a demo user edit their name without changing the demo phone', async () => {
    const { app } = await twoTabs();
    await app.updateProfile({ full_name: 'Ahmed B', phone: '02 0000 1001' });
    await expect(app.updateProfile({ phone: '02 0000 9999' })).rejects.toThrow('Egyptian mobile');
    expect(await app.currentUser()).toMatchObject({ full_name: 'Ahmed B', phone: '02 0000 1001' });
  });
  it('allow a landline for a center, but not for WhatsApp', async () => {
    const { site } = await twoTabs(); const c = (await site.myCenter())!;
    await expect(site.saveCenter({ ...c, name: ' ' })).rejects.toThrow('Enter a name');
    await expect(site.saveCenter({ ...c, whatsapp: '02 2345 6789' })).rejects.toThrow('Egyptian mobile');
    expect(await site.saveCenter({ ...c, phone: '02 2345 6789', whatsapp: '+20 12 1234 5678' })).toMatchObject({ phone: '02 2345 6789', whatsapp: '01212345678' });
  });
});

describe('editing a service', () => {
  const change = { id: 'c-elite-sched', center_id: 'c-elite', name: 'Yearly service', duration_min: 90 };
  it('keeps its prices', async () => {
    const { site } = await twoTabs(); const prices = db().prices;
    await site.savePackage(change);
    expect(db().prices).toEqual(prices);
    expect(db().packages.find((p) => p.id === change.id)).toMatchObject({ name: 'Yearly service', duration_min: 90, kind: 'scheduled' });
  });
  it('needs a duration above 0', async () => {
    const { site } = await twoTabs(); const before = db().packages;
    for (const duration_min of [0, -5, 1.5, NaN]) await expect(site.savePackage({ ...change, duration_min })).rejects.toThrow('Enter a duration above 0');
    expect(db().packages).toEqual(before);
  });
  it('does not bring back a service deleted in another tab', async () => {
    const { site } = await twoTabs();
    await site.deletePackage(change.id);
    await expect(site.savePackage(change)).rejects.toThrow('Service not found');
    expect((await site.listPackages(change.center_id)).some((p) => p.id === change.id)).toBe(false);
  });
});

describe('seed', () => {
  it.each([0, 1, 2, 3, 4, 5, 6])('follows the rules on any weekday (Dec 23 + %i)', (n) => {
    for (const time of ['00:10', '12:00', '23:50']) {
      setClock(`${addDays('2026-12-23', n)}T${time}`);
      const d = buildSeed();
      for (const b of d.bookings) {
        const center = d.centers.find((c) => c.id === b.center_id)!;
        expect(center.closed_days, b.id).not.toContain(weekday(b.day));
        if (b.status === 'requested' || b.status === 'confirmed') expect(b.day > today(), b.id).toBe(true);
        if (b.status === 'completed') expect(b.final_price_egp, b.id).toBeLessThanOrEqual(b.quoted_price_egp);
      }
    }
  });
});

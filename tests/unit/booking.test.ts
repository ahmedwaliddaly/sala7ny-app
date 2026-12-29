// Batch 4 in the demo store: the same rules, in the same order and with the same messages, as migration 07.
// tests/db/booking.test.ts has the same rules in the database, and tests/db/rules.test.ts the shared list of cases.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attention, isPaused } from '../../src/lib/logic';
import type { DB } from '../../src/lib/store/seed';
import { KEY, LocalStore } from '../../src/lib/store/local';
import type { Win } from '../../src/lib/types';
import { priceSeen } from './prices';

let data: Map<string, string>;
const db = () => JSON.parse(data.get(KEY)!) as DB;
const edit = (fn: (d: DB) => void) => { const d = db(); fn(d); data.set(KEY, JSON.stringify(d)); };
const cairo = (time: string) => new Date(`${time}:00+02:00`);
const setClock = (time: string) => vi.setSystemTime(cairo(time));
beforeEach(() => {
  data = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } });
  vi.useFakeTimers({ toFake: ['Date'] });
  setClock('2026-12-23T10:00'); // Wednesday. Elite closes on Fridays, and is open from 9:00 to 19:00
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function people(owner = 'u-ahmed') {
  const app = new LocalStore('customer'), site = new LocalStore('website');
  await app.signInAs(owner); await site.signInAs('u-elite');
  edit((d) => { d.centers.find((c) => c.id === 'c-elite')!.response_hours = 2; });
  return { app, site };
}
const PRICE = priceSeen('c-elite-sched', 201);
const request = (day: string, win: Win = 'afternoon') => ({ car_id: 'car-a3', center_id: 'c-elite', package_id: 'c-elite-sched', day, win, expected_price_egp: PRICE });
const row = (id: string) => db().bookings.find((b) => b.id === id)!;
const free = async (s: LocalStore, day: string, win: Win) => (await s.freeSpots('c-elite', day, day))[day][win].free;
const DAY = '2026-12-24'; // Thursday

describe('the deadline of the center', () => {
  it.each([
    ['while open', '2026-12-23T10:00', '2026-12-26', '2026-12-23T12:00'],
    ['at night: the next morning', '2026-12-23T22:00', '2026-12-26', '2026-12-24T11:00'],
    ['late in the day: the rest of it the next morning', '2026-12-23T18:00', '2026-12-26', '2026-12-24T10:00'],
    ['over a closed Friday', '2026-12-24T22:00', '2026-12-27', '2026-12-26T11:00'],
  ])('%s', async (_name, now, day, until) => {
    setClock(now); const { app } = await people();
    expect(row(await app.createBooking(request(day))).expires_at).toBe(cairo(until).toISOString());
  });
  it('skips a day closed as an exception', async () => {
    const { app, site } = await people();
    await site.addBlock({ center_id: 'c-elite', day: DAY, win: null, slots: 0, reason: null });
    setClock('2026-12-23T22:00');
    expect(row(await app.createBooking(request('2026-12-27'))).expires_at).toBe(cairo('2026-12-26T11:00').toISOString());
  });
  it('does not move when the center changes its hours', async () => {
    const { app, site } = await people(); const id = await app.createBooking(request(DAY)); const until = row(id).expires_at;
    await site.saveCenter({ ...(await site.myCenter())!, response_hours: 24, opens_at: '12:00' });
    expect(row(id).expires_at).toBe(until);
  });
  it('refuses a request that the center has no time to answer', async () => {
    const { app, site } = await people();
    await site.saveCenter({ ...(await site.myCenter())!, opens_at: '14:00', closes_at: '22:00' });
    setClock('2026-12-23T23:00');
    await expect(app.createBooking(request(DAY, 'morning'))).rejects.toThrow('The center is closed until then, so it cannot answer in time. Pick a later time');
    await app.createBooking(request(DAY));
  });
  it('closes the request and frees everything it held', async () => {
    const { app, site } = await people(); const before = await free(app, DAY, 'afternoon');
    const id = await app.createBooking(request(DAY));
    expect(await free(app, DAY, 'afternoon')).toBe(before - 1);
    setClock('2026-12-23T12:00');
    expect(await free(app, DAY, 'afternoon')).toBe(before);
    await expect(site.centerRespond(id, 'accept')).rejects.toThrow('This request was already answered or expired');
    const b = (await app.getBooking(id))!;
    expect(b.status).toBe('expired');
    expect(b.events.at(-1)).toMatchObject({ status: 'expired', note: 'Center did not respond in time', created_at: cairo('2026-12-23T12:00').toISOString() });
    await app.deleteCar('car-a3');
  });
});

describe('sending a request', () => {
  it('needs a service of this center that is still offered', async () => {
    const { app, site } = await people();
    await expect(app.createBooking({ ...request(DAY), package_id: 'c-kraft-sched' })).rejects.toThrow('Service not found');
    const pkg = db().packages.find((p) => p.id === 'c-elite-sched')!;
    await site.savePackage({ ...pkg, active: false });
    await expect(app.createBooking(request(DAY))).rejects.toThrow('No price for this service on your car model yet');
  });
  it('is not possible at your own center, also from a second account with the same phone', async () => {
    const { app } = await people();
    edit((d) => { d.profiles.find((p) => p.id === 'u-ahmed')!.phone = '01012345678'; d.profiles.find((p) => p.id === 'u-elite')!.phone = '+20 101 234 5678'; });
    await expect(app.createBooking(request(DAY))).rejects.toThrow('You cannot book your own center');
  });
  it('is possible up to 30 days ahead', async () => {
    const { app } = await people();
    await expect(app.createBooking(request('2027-01-23'))).rejects.toThrow('Pick a day within the next 30 days');
    await app.createBooking(request('2027-01-21'));
  });
  it('stops at 5 waiting, and at 10 a day', async () => {
    const { app } = await people(); const days = ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30'];
    const five = async (win: Win) => { const ids: string[] = []; for (const d of days) ids.push(await app.createBooking(request(d, win))); return ids; };
    const first = await five('morning');
    await expect(app.createBooking(request('2026-12-31'))).rejects.toThrow('You have 5 requests waiting for an answer');
    for (const id of first) await app.cancelBooking(id);
    for (const id of await five('afternoon')) await app.cancelBooking(id);
    await expect(app.createBooking(request('2026-12-31'))).rejects.toThrow('You sent 10 requests today. Try again tomorrow');
    setClock('2026-12-24T00:00');
    await app.createBooking(request('2026-12-31'));
  });
  it('is paused after 3 missed visits, for 90 days', async () => {
    const { app } = await people(); const last = '2026-12-01T18:00';
    edit((d) => Object.assign(d.profiles.find((p) => p.id === 'u-ahmed')!, { no_show_count: 3, last_no_show_at: cairo(last).toISOString() }));
    await expect(app.createBooking(request(DAY))).rejects.toThrow('Booking is paused after 3 missed visits');
    setClock('2027-03-02T10:00'); // it used to last for ever
    expect(isPaused(3, cairo(last).toISOString())).toBe(false);
    await app.createBooking(request('2027-03-03'));
  });
  it('refuses a very long note', async () => {
    const { app } = await people();
    await expect(app.createBooking({ ...request(DAY), notes: 'x'.repeat(1001) })).rejects.toThrow('This text is too long');
  });
});

describe('a suggested time', () => {
  const suggest = async () => {
    const all = await people(); const id = await all.app.createBooking(request(DAY));
    await all.site.centerRespond(id, 'propose', '2026-12-26', 'morning');
    return { ...all, id };
  };
  it('holds both spots, and waits 24 hours', async () => {
    const { app, id } = await suggest(); const total = (await app.freeSpots('c-elite', '2026-12-26', '2026-12-26'))['2026-12-26'].morning.total;
    expect(row(id).expires_at).toBe(cairo('2026-12-24T10:00').toISOString());
    expect(await free(app, '2026-12-26', 'morning')).toBe(total - 1);
    expect(await free(app, DAY, 'afternoon')).toBe((await app.freeSpots('c-elite', DAY, DAY))[DAY].afternoon.total - 1);
  });
  it('waits no longer than it can be picked', async () => {
    const { app, site } = await people(); const id = await app.createBooking(request('2026-12-26'));
    await site.centerRespond(id, 'propose', DAY, 'morning');
    expect(row(id).expires_at).toBe(cairo('2026-12-24T09:00').toISOString());
  });
  it('ends without blaming the center', async () => {
    const { app, id } = await suggest();
    setClock('2026-12-24T10:00');
    await expect(app.acceptProposal(id)).rejects.toThrow();
    const b = (await app.getBooking(id))!;
    expect(b.events.at(-1)).toMatchObject({ status: 'expired', note: 'Customer did not answer in time' });
    expect([b.proposed_day, attention(b, [b])]).toEqual(['2026-12-26', 'noReply']);
    expect(await free(app, '2026-12-26', 'morning')).toBeGreaterThan(0);
  });
  it('is refused when the car got another booking then', async () => {
    const { app, id } = await suggest();
    await app.createBooking({ ...request('2026-12-26', 'morning'), center_id: 'c-kraft', package_id: 'c-kraft-sched', expected_price_egp: priceSeen('c-kraft-sched', 201) });
    await expect(app.acceptProposal(id)).rejects.toThrow('This car already has an open booking at that time');
  });
  it('is refused when the center stopped taking bookings', async () => {
    const { app, id } = await suggest(); edit((d) => { d.centers.find((c) => c.id === 'c-elite')!.status = 'suspended'; });
    await expect(app.acceptProposal(id)).rejects.toThrow('There is no new time to accept'); // suspending closed the request
  });
});

describe('a visit that the center never marked', () => {
  it('cannot be cancelled after it ended, and can be closed 3 full days later', async () => {
    const { app, site } = await people(); const id = await app.createBooking(request(DAY)); await site.centerRespond(id, 'accept');
    for (const now of ['2026-12-24T18:00', '2026-12-27T23:59']) {
      setClock(now);
      await expect(app.cancelBooking(id)).rejects.toThrow('The visit time has ended. If the center does not mark the visit, you can close it 3 days later');
    }
    setClock('2026-12-28T00:00');
    await app.cancelBooking(id);
    const b = (await app.getBooking(id))!;
    expect(b.events.at(-1)).toMatchObject({ status: 'cancelled', note: 'Closed: the center did not mark this visit' });
    expect((await app.currentUser())!.no_show_count).toBe(0);
    await app.deleteCar('car-a3');
  });
  it('can be cancelled until it ends', async () => {
    const { app, site } = await people(); const id = await app.createBooking(request(DAY)); await site.centerRespond(id, 'accept');
    setClock('2026-12-24T17:59'); await app.cancelBooking(id);
  });
});

describe('the rest of the rules', () => {
  it('keep the model of a car while it has an open booking', async () => {
    const { app } = await people(); const id = await app.createBooking(request(DAY)); const car = db().cars.find((c) => c.id === 'car-a3')!;
    await expect(app.saveCar({ ...car, car_model_id: 101 })).rejects.toThrow('This car has an open booking, so its model cannot change now');
    await app.saveCar({ ...car, nickname: 'Work' });
    await app.cancelBooking(id); await app.saveCar({ ...car, car_model_id: 101 });
  });
  it('have limits for prices, mileage and spots', async () => {
    const { app, site } = await people(); const car = db().cars.find((c) => c.id === 'car-a3')!;
    await expect(app.saveCar({ ...car, current_mileage: 2_000_001 })).rejects.toThrow('Enter a mileage up to 2,000,000');
    await expect(site.requestExtra('b-1004', 'Parts', 1_000_001)).rejects.toThrow('Enter a price up to 1,000,000');
    await expect(site.saveWindow({ center_id: 'c-elite', weekday: 1, win: 'morning', slots: 101 })).rejects.toThrow('Enter from 0 to 100 spots');
    const { id: _id, ...second } = (await site.myCenter())!;
    await expect(site.saveCenter(second)).rejects.toThrow('This account already has a center');
  });
  it('block only free spots, and always let a whole day close', async () => {
    const { app, site } = await people(); await app.createBooking(request(DAY)); const left = await free(site, DAY, 'afternoon');
    const block = (slots: number, win: Win | null = 'afternoon') => site.addBlock({ center_id: 'c-elite', day: DAY, win, slots, reason: null });
    await expect(block(left + 1)).rejects.toThrow('There are not that many free spots to block');
    await block(left); await block(0, null);
    expect((await site.freeSpots('c-elite', DAY, DAY))[DAY].afternoon).toEqual({ total: 0, used: 0, free: 0 });
  });
  it('show free spots for 31 days at most, and only of a center you may see', async () => {
    const { app, site } = await people();
    expect(Object.keys(await app.freeSpots('c-elite', '2026-12-23', '2027-01-22'))).toHaveLength(31);
    await expect(app.freeSpots('c-elite', '2026-12-23', '2027-01-23')).rejects.toThrow('Ask for 31 days at most');
    expect(await free(app, '2026-12-22', 'morning')).toBe(0);
    expect(await free(site, '2026-12-22', 'morning')).toBeGreaterThan(0);
    edit((d) => { d.centers.find((c) => c.id === 'c-kraft')!.status = 'pending'; });
    await expect(app.freeSpots('c-kraft', DAY, DAY)).rejects.toThrow('The free spots did not load');
  });
  it('say nothing about a booking of somebody else', async () => {
    const { app, site } = await people('u-omar');
    await expect(site.centerRespond('b-1005', 'accept')).rejects.toThrow('Request not found');
    await expect(site.advanceBooking('b-1005', 'arrived')).rejects.toThrow('Booking not found');
    await expect(app.cancelBooking('b-1002')).rejects.toThrow('Booking not found');
  });
});

describe('data saved before these rules', () => {
  it('opens as it is, and gets what is missing', async () => {
    const { app, site } = await people(); const waiting = await app.createBooking(request('2026-12-26'));
    const asked = await app.createBooking(request('2026-12-27')); await site.centerRespond(asked, 'propose', '2026-12-28', 'morning');
    edit((d) => {
      for (const b of d.bookings) delete b.completed_at;
      for (const p of d.profiles) delete p.last_no_show_at;
      d.bookings.find((b) => b.id === asked)!.expires_at = null;
      Object.assign(d.profiles.find((p) => p.id === 'u-sara')!, { no_show_count: 3 });
    });
    const again = new LocalStore('customer');
    expect((await again.myBookings()).map((b) => b.id)).toEqual(expect.arrayContaining([waiting, asked, 'b-1001', 'b-1002']));
    expect((await again.getBooking(asked))).toMatchObject({ status: 'requested', expires_at: cairo('2026-12-24T10:00').toISOString() });
    expect((await again.getBooking('b-1001'))!.completed_at).toBeTruthy();
    await again.signInAs('u-sara');
    const until = (await again.currentUser())!.last_no_show_at!;
    expect(isPaused(3, until)).toBe(true); // her last missed visit was about 30 days ago
  });
});

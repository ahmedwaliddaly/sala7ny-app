// The same two holes as in tests/db/late.test.ts, in the demo.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DB } from '../../src/lib/store/seed';
import { LocalStore } from '../../src/lib/store/local';
import { priceSeen } from './prices';

const KEY = 'sala7ny-demo-v3';
let data: Map<string, string>;
const db = () => JSON.parse(data.get(KEY)!) as DB;
const setClock = (cairo: string) => vi.setSystemTime(new Date(`${cairo}:00+02:00`));
const missed = () => db().profiles.find((p) => p.id === 'u-ahmed')!.no_show_count;

beforeEach(() => {
  data = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } });
  vi.useFakeTimers({ toFake: ['Date'] });
  setClock('2026-12-23T08:00'); // Wednesday
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** A request for Wednesday morning, sent before the center opens. The morning ends at 13:00. */
async function asked() {
  const app = new LocalStore('customer'), site = new LocalStore('website');
  await app.signInAs('u-ahmed'); await site.signInAs('u-elite');
  const id = await app.createBooking({ car_id: 'car-a3', center_id: 'c-elite', package_id: 'c-elite-sched', day: '2026-12-23', win: 'morning', expected_price_egp: priceSeen('c-elite-sched', 201) });
  return { app, site, id };
}

it('hole A1: a center that suggested another time cannot accept the original time after it ended', async () => {
  const { site, id } = await asked();
  await site.centerRespond(id, 'propose', '2026-12-30', 'morning');
  setClock('2026-12-23T13:00');
  await expect(site.centerRespond(id, 'accept')).rejects.toThrow('The requested time has ended. Suggest a new time or decline');
  expect((await site.getBooking(id))!.status).toBe('requested');
  await expect(site.advanceBooking(id, 'no_show')).rejects.toThrow('Cannot move a requested booking to no_show');
  expect(missed()).toBe(0);
});
it('hole A2: a no-show cannot be marked weeks after the visit', async () => {
  const { app, site, id } = await asked();
  await site.centerRespond(id, 'accept');
  setClock('2027-02-01T10:00'); // 40 days later
  await expect(site.advanceBooking(id, 'no_show')).rejects.toThrow('The time to mark this visit has ended. Only the customer can close it now');
  expect(missed()).toBe(0);
  await app.cancelBooking(id);
  expect((await app.getBooking(id))!.status).toBe('cancelled');
});

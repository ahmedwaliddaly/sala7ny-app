// The demo's half of tests/db/hours.test.ts: what a center changes in its own settings never changes an agreement that already exists.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildSeed, type DB } from '../../src/lib/store/seed';
import { KEY, LocalStore } from '../../src/lib/store/local';
import type { Center, Win } from '../../src/lib/types';
import { priceSeen } from './prices';

let data: Map<string, string>;
const db = () => JSON.parse(data.get(KEY)!) as DB;
const edit = (fn: (d: DB) => void) => { const d = db(); fn(d); data.set(KEY, JSON.stringify(d)); };
const setClock = (cairo: string) => vi.setSystemTime(new Date(`${cairo}:00+02:00`));
const refused = (p: Promise<unknown>, why: string) => expect(p).rejects.toThrow(why);
const booking = (id: string) => db().bookings.find((b) => b.id === id)!;
const missed = () => db().profiles.find((p) => p.id === 'u-ahmed')!.no_show_count;
const EARLY = 'You can mark a no-show after the visit time has ended';
const ENDED = 'The requested time has ended. Suggest a new time or decline';
const WAIT = 'The visit time has ended. If the center does not mark the visit, you can close it 3 days later';
const TOO_CLOSE = 'You accepted this booking less than 2 hours before the visit ended, so it cannot be marked as a no-show';
const [DAY, THU] = ['2026-12-23', '2026-12-24']; // Wednesday. Elite is open from 9:00 to 19:00

beforeEach(() => {
  data = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } });
  vi.useFakeTimers({ toFake: ['Date'] });
  setClock(`${DAY}T09:30`);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function people() {
  const app = new LocalStore('customer'), site = new LocalStore('website');
  await app.signInAs('u-ahmed'); await site.signInAs('u-elite');
  edit((d) => { d.bookings = []; d.events = []; d.extras = []; d.blocks = []; });
  const ask = (day = DAY, win: Win = 'dropoff', car = 'car-a3', model = 201) => app.createBooking({ car_id: car, center_id: 'c-elite', package_id: 'c-elite-sched', day, win, expected_price_egp: priceSeen('c-elite-sched', model) });
  const visit = async (day?: string, win?: Win) => { const id = await ask(day, win); await site.centerRespond(id, 'accept'); return id; };
  const save = async (change: Partial<Center>) => { const c = (await site.myCenter())!; await site.saveCenter({ ...c, ...change }); };
  return { app, site, ask, visit, save };
}

it('the hole: shorter hours do not end a visit that was agreed until 19:00', async () => {
  const { app, site, visit, save } = await people();
  const id = await visit();
  setClock(`${DAY}T10:00`); await save({ opens_at: '08:00', closes_at: '08:30' });
  await refused(site.advanceBooking(id, 'no_show'), EARLY);
  expect([booking(id).status, missed()]).toEqual(['confirmed', 0]);
  setClock(`${DAY}T18:59`); await refused(site.advanceBooking(id, 'no_show'), EARLY);
  await app.cancelBooking(id);
  expect(booking(id).status).toBe('cancelled');
});
it('from 19:00 it has ended, also when the center now closes later', async () => {
  const { app, site, visit, save } = await people();
  const id = await visit();
  await save({ closes_at: '23:00' });
  setClock(`${DAY}T19:00`);
  await refused(app.cancelBooking(id), WAIT);
  await site.advanceBooking(id, 'no_show');
  expect(missed()).toBe(1);
});
it('a request can be accepted until the end it was sent for', async () => {
  const { site, ask, save } = await people();
  const id = await ask();
  await save({ opens_at: '08:00', closes_at: '08:30' });
  await site.centerRespond(id, 'accept');
  const other = await ask(THU);
  await site.centerRespond(other, 'propose', '2026-12-30', 'morning'); // the customer has 24 hours, so the request is still open
  await save({ closes_at: '23:00' });
  setClock(`${THU}T08:30`); await refused(site.centerRespond(other, 'accept'), ENDED);
});
it.each<[string, (site: LocalStore, save: (c: Partial<Center>) => Promise<void>) => Promise<unknown>]>([
  ['hours', (_s, save) => save({ opens_at: '08:00', closes_at: '08:30' })],
  ['closed days', (_s, save) => save({ closed_days: [0, 1, 2, 3, 4, 5, 6] })],
  ['no spots', async (site) => { for (let weekday = 0; weekday < 7; weekday++) await site.saveWindow({ center_id: 'c-elite', weekday, win: 'dropoff', slots: 0 }); }],
  ['the whole day closed', (site) => site.addBlock({ center_id: 'c-elite', day: THU, win: null, slots: 0, reason: null })],
  ['no brands', (_s, save) => save({ brand_ids: [9] })],
  ['the service switched off', (site) => site.savePackage({ id: 'c-elite-sched', center_id: 'c-elite', name: 'Other name', active: false })],
  ['another price', (site) => site.savePrice({ package_id: 'c-elite-sched', car_model_id: 201, price_egp: 9999, includes: null, interval_km: null, interval_days: null })],
  ['the service archived', (site) => site.deletePackage('c-elite-sched')],
  ['24 hours to answer', (_s, save) => save({ response_hours: 24 })],
])('a suggested time stays as it was suggested: %s', async (_what, change) => {
  const { app, site, ask, save } = await people();
  const id = await ask();
  await site.centerRespond(id, 'propose', THU, 'dropoff');
  const before = booking(id);
  await change(site, save);
  expect(booking(id).expires_at).toBe(before.expires_at);
  setClock(`${THU}T09:25`);
  await app.acceptProposal(id);
  expect(booking(id)).toMatchObject({ status: 'confirmed', day: THU, win: 'dropoff', quoted_price_egp: before.quoted_price_egp, service_name: before.service_name });
  await refused(site.advanceBooking(id, 'no_show'), EARLY); // and it still ends at 19:00
  setClock(`${THU}T19:00`); await site.advanceBooking(id, 'no_show');
});
it('a new booking and a new suggestion follow the new settings', async () => {
  const { site, ask, save } = await people();
  const id = await ask(DAY, 'afternoon');
  await save({ opens_at: '08:00', closes_at: '08:30' });
  await refused(ask(DAY, 'dropoff', 'car-octavia', 302), 'That time has already started. Pick another time');
  await refused(site.centerRespond(id, 'propose', DAY, 'dropoff'), 'That time has already started. Pick another time');
  await save({ closed_days: [4] });
  await refused(site.centerRespond(id, 'propose', THU, 'dropoff'), 'That window is full. Pick another time');
});
it('accepted less than 2 hours before the end: no missed visit. Exactly 2 hours before, or a time that the customer accepted: it counts', async () => {
  const { app, site, ask } = await people();
  const late = await ask(), intime = await ask(DAY, 'dropoff', 'car-octavia', 302);
  edit((d) => { for (const b of d.bookings) b.expires_at = new Date(`${DAY}T19:00:00+02:00`).toISOString(); });
  setClock(`${DAY}T17:00`); await site.centerRespond(intime, 'accept');
  setClock(`${DAY}T17:01`); await site.centerRespond(late, 'accept');
  setClock(`${DAY}T19:00`); await refused(site.advanceBooking(late, 'no_show'), TOO_CLOSE);
  expect(missed()).toBe(0);
  await site.advanceBooking(intime, 'no_show');
  expect(missed()).toBe(1);

  setClock(`${THU}T09:30`);
  const moved = await ask('2026-12-26', 'morning');
  await site.centerRespond(moved, 'propose', THU, 'dropoff');
  setClock(`${THU}T18:30`); await app.acceptProposal(moved);
  setClock(`${THU}T19:00`); await site.advanceBooking(moved, 'no_show');
  expect(missed()).toBe(2);
});
it('data saved before the demo had these fields is filled from the hours of the center, and keeps everything else', async () => {
  await people();
  const old = JSON.parse(JSON.stringify(buildSeed())) as DB;
  const bare = (d: DB) => { for (const b of d.bookings as unknown as Record<string, unknown>[]) { delete b.ends_at; delete b.proposed_ends_at; delete b.confirmed_at; delete b.confirmed_by; } return d; };
  const text = JSON.stringify(bare(old));
  data.set(KEY, text);
  const site = new LocalStore('website'); await site.signInAs('u-elite');
  const now = db();
  expect(now.bookings.find((b) => b.id === 'b-1002')).toMatchObject({ ends_at: new Date(`${THU}T13:00:00+02:00`).toISOString(), proposed_ends_at: null, confirmed_by: 'center' });
  expect(now.bookings.every((b) => b.ends_at)).toBe(true);
  expect(bare(now).bookings).toEqual(JSON.parse(text).bookings);
});

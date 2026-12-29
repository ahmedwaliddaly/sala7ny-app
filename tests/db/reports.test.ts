// Batch 5B, migration 11: the numbers of a center. The same bookings in the demo and in the database have to give the same results,
// and only the owner gets them. How they behave with 2,500 bookings, through the real API, is in store.apitest.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalStore, KEY } from '../../src/lib/store/local';
import { buildSeed } from '../../src/lib/store/seed';
import type { Booking, BookingStatus, ExtraWork } from '../../src/lib/types';
import { CARS, CENTERS, GRANTS, SERVICES, USERS, type Bench, type Who } from './bench';
import { usePglite } from './pglite';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const refused = (p: Promise<unknown>, why: string | RegExp) => expect(p).rejects.toThrow(why);
const id = (kind: number, n: number) => `00000000-0000-4000-8000-00000${kind}${String(n).padStart(6, '0')}`;
/** 1 February 2027, 00:30 in Cairo. In UTC it is still January. */
const NOW = '2027-01-31T22:30:00Z';
const STATUSES: BookingStatus[] = ['requested', 'confirmed', 'rejected', 'expired', 'arrived', 'in_progress', 'completed', 'cancelled', 'no_show'];
/** Around midnight in Cairo at the start of the month, and long before. */
const MADE = ['2027-01-31T22:00:00.000Z', '2027-01-31T21:59:59.000Z', '2027-01-31T22:30:00.000Z', '2026-06-01T10:00:00.000Z'];

/** 180 bookings: every status, moment and answer in many combinations, for two customers at two centers. */
const rows = Array.from({ length: 180 }, (_, i) => {
  const status = STATUSES[i % 9], who = i % 5 === 0 || (i > 90 && i % 7 === 0) ? 'b' as const : 'a' as const, day = new Date(Date.UTC(2027, 1, 2) + i * 86_400_000).toISOString().slice(0, 10);
  return {
    b: { id: id(1, i), customer_id: who === 'a' ? USERS.customerA : USERS.customerB, car_id: who === 'a' ? CARS.a : CARS.b, center_id: i % 4 === 3 ? CENTERS.b : CENTERS.a, package_id: i % 4 === 3 ? SERVICES.b : SERVICES.a,
      day, win: 'morning', status, quoted_price_egp: 1000 + i, final_price_egp: status === 'completed' ? 900 + i : null, created_at: MADE[(i * 3 + (i >> 3)) % 4],
      // Every second request ran out a second ago and nothing has written it down yet
      expires_at: status === 'requested' ? (i % 2 ? '2027-01-31T22:29:59.000Z' : '2027-02-01T10:00:00.000Z') : null, ends_at: `${day}T11:00:00.000Z` },
    x: ['arrived', 'completed'].includes(status) ? { id: id(2, i), booking_id: id(1, i), price_egp: 100 + i, status: (['approved', 'declined', 'pending'] as const)[i % 5 % 3], description: 'Brakes', created_at: MADE[3], decided_at: null } : null,
  };
});
async function inDatabase(b: Bench) {
  await b.setClock(NOW);
  const extras = rows.flatMap((r) => r.x ?? []);
  await b.arrange(`insert into bookings (id, customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, final_price_egp, created_at, expires_at, ends_at)
    select id, customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, final_price_egp, created_at, expires_at, ends_at from jsonb_populate_recordset(null::bookings, $1::jsonb)`, [JSON.stringify(rows.map((r) => r.b))]);
  await b.arrange(`insert into extra_work (id, booking_id, price_egp, status, description, created_at) select id, booking_id, price_egp, status, description, created_at from jsonb_populate_recordset(null::extra_work, $1::jsonb)`, [JSON.stringify(extras)]);
  await b.arrange(`update profiles set no_show_count = 2, last_no_show_at = '2027-01-10' where id = $1`, [USERS.customerA]);
  await b.arrange(`update profiles set no_show_count = 4, last_no_show_at = '2026-06-10' where id = $1`, [USERS.customerB]); // more than 90 days ago
}
async function inDemo(owner: string) {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(NOW));
  const d = buildSeed();
  const person = (key: string, name: string, phone: string, role: 'customer' | 'center', count = 0, last: string | null = null) => ({ id: key, full_name: name, phone, role, email: key, password: 'x', no_show_count: count, last_no_show_at: last });
  d.profiles = [person(USERS.customerA, 'Customer A', '01000000001', 'customer', 2, '2027-01-10T00:00:00Z'), person(USERS.customerB, 'Customer B', '01000000002', 'customer', 4, '2026-06-10T00:00:00Z'), person(USERS.centerA, 'Owner A', '01000000003', 'center'), person(USERS.centerB, 'Owner B', '01000000004', 'center')];
  d.centers = [{ ...d.centers[0], id: CENTERS.a, owner_id: USERS.centerA }, { ...d.centers[1], id: CENTERS.b, owner_id: USERS.centerB }];
  d.bookings = rows.map((r) => ({ customer_notes: null, center_note: null, proposed_day: null, proposed_win: null, proposed_ends_at: null, confirmed_at: null, confirmed_by: null, customer_confirmed: false, mileage_at_service: null, updated_at: r.b.created_at, ...r.b }) as Booking);
  d.extras = rows.flatMap((r) => (r.x ? [r.x as ExtraWork] : [])); d.events = []; d.records = []; d.reviews = []; d.payments = [];
  const data = new Map([[KEY, JSON.stringify(d)]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } });
  const site = new LocalStore('website'); await site.signInAs(owner);
  return site;
}

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const test = usePglite(grants);
  const numbers = async (b: Bench, who: Who, center: string) => Object.fromEntries(Object.entries((await b.as(who, 'select * from center_numbers($1::uuid)', [center]))[0]).map(([k, v]) => [k, Number(v)]));
  const customers = async (b: Bench, who: Who, center: string) => (await b.as(who, 'select center_customers($1::uuid) c', [center]))[0].c;

  it('the demo and the database count the same', test(async (b) => {
    await inDatabase(b);
    for (const [who, center] of [['centerA', CENTERS.a], ['centerB', CENTERS.b]] as const) {
      const live = [await numbers(b, who, center), await customers(b, who, center)];
      const site = await inDemo(USERS[who]);
      const demo = [await site.centerNumbers(center), await site.centerCustomers(center)];
      vi.useRealTimers();
      expect(live).toEqual(demo);
      expect(live[0].work).toBeGreaterThan(0); expect(live[0].extras).toBeGreaterThan(0); expect(live[1]).toHaveLength(2);
    }
  }));
  it('counts the month by the day in Cairo, and a request whose time ran out does not count', test(async (b) => {
    await inDatabase(b);
    const mine = rows.filter((r) => r.b.center_id === CENTERS.a), late = (r: (typeof rows)[number]) => r.b.expires_at === '2027-01-31T22:29:59.000Z';
    const month = mine.filter((r) => !['cancelled', 'rejected', 'expired'].includes(r.b.status) && !late(r) && r.b.created_at >= '2027-01-31T22:00:00.000Z');
    expect(await numbers(b, 'centerA', CENTERS.a)).toMatchObject({ booked: month.length, work: month.reduce((s, r) => s + (r.b.final_price_egp ?? r.b.quoted_price_egp), 0), completed: mine.filter((r) => r.b.status === 'completed').length });
  }));
  it('an empty center gets zeros and an empty list', test(async (b) => {
    expect(await numbers(b, 'pendingCenter', CENTERS.pending)).toEqual({ work: 0, booked: 0, completed: 0, revenue: 0, customers: 0, repeat_customers: 0, no_shows: 0, extras: 0 });
    expect(await customers(b, 'pendingCenter', CENTERS.pending)).toEqual([]);
  }));
  it('a customer whose visits all came to nothing is not in the list, and only the listed facts are', test(async (b) => {
    const visit = await b.book(); expect(await customers(b, 'centerA', CENTERS.a)).toHaveLength(1);
    await b.as('customerA', 'select cancel_booking($1::uuid)', [visit]);
    expect(await customers(b, 'centerA', CENTERS.a)).toEqual([]);
    await b.completed();
    expect(await customers(b, 'centerA', CENTERS.a)).toEqual([{ id: USERS.customerA, full_name: 'Customer A', phone: '01000000001', no_show_count: 0, visits: 1, spent: 4200, last_visit: await b.day() }]);
  }));
  it('nobody else gets the numbers or the customers of a center, not even an admin', test(async (b) => {
    await b.completed();
    for (const who of ['customerA', 'customerB', 'centerB', 'pendingCenter', 'admin'] as Who[]) { await refused(numbers(b, who, CENTERS.a), 'Not your center'); await refused(customers(b, who, CENTERS.a), 'Not your center'); }
    for (const who of ['signedOut', 'service'] as Who[]) { await refused(numbers(b, who, CENTERS.a), 'permission denied'); await refused(customers(b, who, CENTERS.a), 'permission denied'); }
  }));
});

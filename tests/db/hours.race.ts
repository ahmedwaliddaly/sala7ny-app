// Real races of batch 5B, part A: the center saves new opening hours in the same moment as an answer to a visit that was agreed before.
// Each one runs 50 times as it is, and 50 times without the saved end, when it is worked out from the hours of the moment again. The second half has to go wrong.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CARS, CENTERS, PRICE, SERVICES, USERS, migrationFiles, prepare, readMigration, runAsOwner, saveCenter } from './bench';
import { ROUNDS, run, total, type Race } from './race';
import { startServer, type Connection } from './server';

let server: Awaited<ReturnType<typeof startServer>> | undefined;
let owner: Connection, customer: Connection, center: Connection, center2: Connection;
let booking = '';
const one = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows[0];
/** Wednesday 13 January 2027. Open from 9:00 to 19:00, so the drop-off visit of that day ends at 19:00. */
const clock = (cairo: string) => owner.query(`create or replace function private.clock() returns timestamptz language sql volatile set search_path = '' as $$ select '2027-01-13T${cairo}:00+02:00'::timestamptz $$`);
const saveHours = () => saveCenter((sql, params) => center2.query(sql, params), { id: CENTERS.a, name: 'Center A', area: 'Nasr City', address: '1 Test St', phone: '01000000003', opens_at: '08:00', closes_at: '08:30', closed_days: [3], response_hours: 2, brand_ids: [1, 2, 3] });
const accept = () => center.query(`select center_respond($1::uuid, 'accept')`, [booking]);
const clear = async () => {
  await owner.exec(`delete from booking_events; delete from bookings; update centers set opens_at = '09:00', closes_at = '19:00', closed_days = '{}'; update profiles set no_show_count = 0, last_no_show_at = null`);
  booking = (await customer.query(`select create_booking($1::uuid, $2::uuid, $3::uuid, '2027-01-13', 'dropoff', $4::int) id`, [CARS.a, CENTERS.a, SERVICES.a, PRICE.a])).rows[0].id;
};
const state = async () => one(`select b.status, b.ends_at = '2027-01-13T19:00:00+02:00' kept, c.closes_at::text closes, p.no_show_count missed from bookings b join centers c on c.id = b.center_id join profiles p on p.id = b.customer_id where b.id = $1`, [booking]);
/** The hours are saved, the visit still ends at 19:00, and the other person got this answer, whoever was first. */
const agreed = async (m: string[], answer: string, status: string) => {
  const s = await state();
  if (m[0] !== 'done' || s.closes !== '08:30:00') return 'the hours were not saved';
  return m[1] === answer && s.status === status && s.kept && s.missed === 0 ? null : `${s.status}, ${s.missed} missed visits, told: ${m[1].slice(0, 60)}`;
};
const LOCK = 'create function private.lock_booking(';
const text = readMigration(migrationFiles()[6]).replace(/\r\n/g, '\n');
const RESTORE = text.slice(text.indexOf(LOCK), text.indexOf('$$;', text.indexOf(LOCK)) + 3).replace('create function', 'create or replace function');
/** As before 09: the end of the visit follows the hours that the center has now. */
const WITHOUT: Race['without'] = ['the saved end', `create or replace function private.lock_booking(p_id uuid) returns public.bookings language plpgsql set search_path = '' as $$
  declare r public.bookings; begin select * into r from public.bookings where id = p_id for no key update;
    select private.window_end(r.day, r.win, c.opens_at, c.closes_at) into r.ends_at from public.centers c where c.id = r.center_id; return r; end $$`];

/** Cancelling is the quickest of all calls. It starts 0 to 5 ms later, so that it meets the new hours before, during and after they are saved. */
let round = 0;
const cancel = async () => { await new Promise((r) => setTimeout(r, round++ % 6)); return customer.query('select cancel_booking($1::uuid)', [booking]); };

const RACES: Race[] = [
  { title: 'new hours while the center accepts', without: WITHOUT, calls: () => [saveHours, accept], wrong: (m) => agreed(m, 'done', 'confirmed') },
  { title: 'new hours while the customer cancels', without: WITHOUT, prepare: accept, calls: () => [saveHours, cancel], wrong: (m) => agreed(m, 'done', 'cancelled') },
  { title: 'new hours while the center marks a no-show', without: WITHOUT, prepare: accept, calls: () => [saveHours, () => center.query(`select advance_booking($1::uuid, 'no_show')`, [booking])],
    wrong: (m) => agreed(m, 'You can mark a no-show after the visit time has ended', 'confirmed') },
];

beforeAll(async () => {
  server = await startServer();
  owner = await server.connect();
  await prepare(owner, 'old'); await clock('10:00');
  [customer, center, center2] = await Promise.all(Array.from({ length: 3 }, () => server!.connect()));
  await Promise.all([customer.become('customerA'), center.become('centerA'), center2.become('centerA')]);
  expect((await one('select count(*)::int n from profiles where id = $1', [USERS.customerA])).n).toBe(1);
});
afterAll(async () => { await server?.stop(); });
afterEach(async () => { await runAsOwner(owner, RESTORE); });

describe.each(RACES)('$title', (race) => {
  it(`is right ${ROUNDS} times`, async () => {
    const wrong = await run(race, clear);
    console.log(`RESULT ${race.title}: wrong in ${total(wrong)} of ${ROUNDS} rounds`);
    expect(wrong).toEqual({});
  });
  it('goes wrong without its protection', async () => {
    await runAsOwner(owner, race.without[1]);
    const wrong = await run(race, clear);
    console.log(`WITHOUT ${race.without[0]}, ${race.title}: wrong in ${total(wrong)} of ${ROUNDS} rounds ${JSON.stringify(wrong)}`);
    expect(total(wrong)).toBeGreaterThan(0);
  });
});

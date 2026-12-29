// Real races of batch 7: a customer deletes the account in the same moment as something else happens to it.
// Each one runs 50 times as it is, and 50 times without what protects it. The second half has to go wrong.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CARS, CENTERS, PRICE, SERVICES, USERS, migrationFiles, prepare, readMigration, runAsOwner, typed } from './bench';
import { ROUNDS, done, run, total, type Race } from './race';
import { startServer, type Connection } from './server';

const ME = USERS.customerA;
const OPEN = 'You still have an open booking. Cancel it, or wait until the visit is finished';
let server: Awaited<ReturnType<typeof startServer>> | undefined;
let owner: Connection, phone: Connection, tablet: Connection, center: Connection;
let booking = '';
const one = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows[0];
const count = async (sql: string) => Number((await one(`select count(*)::int n from ${sql}`)).n);
const leave = (on: Connection) => () => on.query('select delete_my_account()');
const book = () => phone.query(`select create_booking($1::uuid, $2::uuid, $3::uuid, current_date + 7, 'morning', $4::int) id`, [CARS.a, CENTERS.a, SERVICES.a, PRICE.a]);
/** 0 to 7 ms later, so that the two meet before, during and after. */
let round = 0;
const soon = (fn: () => Promise<unknown>) => async () => { await new Promise((r) => setTimeout(r, round++ % 8)); return fn(); };

/** The answer is given in time, and written down a moment later. */
const slowAccept = async () => {
  try { await center.exec(`begin; select center_respond('${booking}', 'accept'); select pg_sleep(0.012); commit`); } catch (e) { await center.exec('rollback'); throw e; }
};

/** The account is back, with one car and no history. */
const clear = async () => {
  await owner.exec(`set session_replication_role = replica;
    delete from booking_events; delete from extra_work; delete from reviews; delete from service_records; delete from bookings; delete from cars where owner_id not in ('${USERS.customerB}');
    delete from profiles where deleted_at is not null or id = '${ME}'; delete from auth.users where id = '${ME}'; set session_replication_role = origin;
    insert into auth.users (id, email, raw_user_meta_data) values ('${ME}', 'customer-a@test.local', '{"full_name":"Customer A","phone":"01000000001","role":"customer"}');
    insert into cars (id, owner_id, car_model_id, year, plate, current_mileage) values ('${CARS.a}', '${ME}', 201, 2019, 'A 1', 60000);`);
};
const request = async () => { booking = (await book()).rows[0].id; };
const working = async () => { await request(); await center.query(`select center_respond($1::uuid, 'accept')`, [booking]); await center.query(`select advance_booking($1::uuid, 'arrived')`, [booking]); };

/** Whole or gone, never half, and nobody has an open booking without an account. */
async function state() {
  const s = { account: await count(`auth.users where id = '${ME}'`), profile: await count(`profiles where id = '${ME}'`), former: await count('profiles where deleted_at is not null'),
    open: await count(`bookings b join profiles p on p.id = b.customer_id where p.deleted_at is not null and b.status in ('requested', 'confirmed', 'arrived', 'in_progress')`),
    traces: await count(`(select 1 from cars c join profiles p on p.id = c.owner_id where p.deleted_at is not null and (plate is not null or c.archived_at is null) union all select 1 from service_records where not verified and not exists (select 1 from profiles where id = '${ME}')
      union all select 1 from reviews r join profiles p on p.id = r.customer_id where p.deleted_at is not null and (r.reviewer_name <> 'Former customer' or r.comment like '%Customer A%')) x`) };
  return s;
}
const whole = async (left: boolean) => {
  const s = await state();
  if (s.open) return 'an open booking without an account';
  if (s.traces) return 'something personal was written after the deletion';
  if (left ? s.account || s.profile || s.former !== 1 : !s.account || !s.profile || s.former) return `half deleted: ${JSON.stringify(s)}`;
  return null;
};

const text = readMigration(migrationFiles()[12]).replace(/\r\n/g, '\n');
const part = (name: string) => { const from = text.indexOf(`function ${name}(`); return `create or replace ${text.slice(from, text.indexOf('$$;', from) + 3)}`; };
const DELETE = part('public.delete_my_account'), RESTORE = [DELETE, part('private.lock_me'), 'create or replace trigger cars_own before insert on public.cars for each row execute function private.check_own_car();'].join('\n');
const change = (sql: string, pairs: [string, string][]) => pairs.reduce((s, [a, b]) => { if (!s.includes(a)) throw new Error(`not found: ${a}`); return s.replaceAll(a, b); }, sql);
/** The deletion looks first and locks later, as it would be written without thinking about two people at once. */
const NO_LOCKS = change(DELETE, [[' for update;', ';'], [' order by id for no key update', '']]);
const SLOW = [`  select array[v_me.full_name,`, `  perform pg_sleep(0.004);\n  select array[v_me.full_name,`] as [string, string];

/** And the deletion takes a little longer at its end, so that the moment is not too short to meet. */
const NO_LOCK_ME: Race['without'] = ['the lock of the customer', `create or replace function private.lock_me() returns void language sql set search_path = '' as $$ select $$;
  ${change(DELETE, [['  update public.cars set owner_id', '  perform pg_sleep(0.004);\n  update public.cars set owner_id']])}`];

const RACES: Race[] = [
  { title: 'deleting while booking', without: ['the lock on the profile and the bookings', change(NO_LOCKS, [SLOW])], calls: () => [leave(tablet), soon(book)],
    wrong: async (m) => {
      if (done(m) === 1 && (m[0] === 'done' ? m[1] === 'Not allowed' : m[0] === OPEN)) return whole(m[0] === 'done');
      return await whole(m[0] === 'done') ?? `told: ${m.join(' | ')}`;
    } },
  { title: 'deleting while a center accepts', prepare: request, calls: () => [leave(tablet), () => center.query(`select center_respond($1::uuid, 'accept')`, [booking])],
    without: ['the question about open bookings', change(DELETE, [['if v_open is not null then', 'if false then']])],
    wrong: async (m) => (m[0] === OPEN && m[1] === 'done' ? whole(false) : await whole(m[0] === 'done') ?? `told: ${m.join(' | ')}`) },
  { title: 'deleting while a request runs out and a center accepts it', calls: () => [soon(leave(tablet)), slowAccept],
    prepare: async () => { await request(); await owner.query(`update bookings set expires_at = clock_timestamp() + interval '6 milliseconds' where id = $1`, [booking]); },
    // The center is in time by its own clock. The deletion looks a moment later, when the time is over, and does not wait for the answer.
    without: ['the lock on the bookings', change(DELETE, [[`where customer_id = v_me.id order by id for no key update`, 'where customer_id = v_me.id'], ['  perform private.expire_requests(c) from unnest(v_cars) c;\n', ''], SLOW])],
    wrong: async (m) => { const s = (await one('select status from bookings where id = $1', [booking])).status; return await whole(m[0] === 'done') ?? (m[0] === 'done' ? (m[1] !== 'done' && s === 'expired' ? null : `${s}: ${m.join(' | ')}`) : m[0] === OPEN ? null : m.join(' | ')); } },
  { title: 'deleting while a visit is completed', prepare: working, calls: () => [leave(tablet), soon(() => center.query('select complete_booking($1::uuid, $2::int, 61000)', [booking, PRICE.a]))],
    without: ['the question about open bookings', change(DELETE, [['if v_open is not null then', 'if false then']])],
    // Either the visit was finished first, or the deletion was refused. Never deleted while the car was in the workshop.
    wrong: async (m) => {
      const late = await count(`bookings b join profiles p on p.id = b.customer_id where p.deleted_at is not null and b.completed_at > p.deleted_at`);
      if (late) return 'deleted while the car was in the workshop';
      return await whole(m[0] === 'done') ?? (m[1] === 'done' && ['done', OPEN].includes(m[0]) ? null : `told: ${m.join(' | ')}`);
    } },
  { title: 'deleting from two devices', without: ['the lock on the profile and the bookings', NO_LOCKS], prepare: async () => { await working(); await center.query('select complete_booking($1::uuid, $2::int, 61000)', [booking, PRICE.a]); }, calls: () => [leave(phone), leave(tablet)],
    wrong: async (m) => (done(m) === 1 && m.includes('Sign in first') ? whole(true) : `told: ${m.join(' | ')}`) },
  { title: 'deleting while a review is written', without: NO_LOCK_ME,
    prepare: async () => { await working(); await center.query('select complete_booking($1::uuid, $2::int, 61000)', [booking, PRICE.a]); await phone.query(`select add_review($1::uuid, 5::smallint, 'early')`, [booking]); },
    calls: () => [leave(tablet), soon(() => phone.query(`select add_review($1::uuid, 4::smallint, 'late, says Customer A')`, [booking]))],
    // Written first, the name is taken out of it. A name that is still there came afterwards.
    wrong: async (m) => (m[0] === 'done' ? whole(true) : `told: ${m.join(' | ')}`) },
  { title: 'deleting while an own record is written', without: NO_LOCK_ME,
    calls: () => [leave(tablet), soon(() => phone.query(`insert into service_records (car_id, title, service_date, notes) values ($1, 'Mine', '2026-01-01', 'late')`, [CARS.a]).catch((e: Error) => { throw new Error(/row-level security/.test(e.message) ? 'Not allowed' : e.message); }))],
    wrong: async (m) => (m[0] === 'done' ? whole(true) : `told: ${m.join(' | ')}`) },
  // Batch 7B. The foreign key kept the data right before too, but the person read an error of the database.
  { title: 'deleting while a car is added', without: ['the lock before a new car', `drop trigger cars_own on public.cars; ${change(DELETE, [['  update public.cars set owner_id', '  perform pg_sleep(0.004);\n  update public.cars set owner_id']])}`],
    calls: () => [leave(tablet), soon(() => phone.query(`insert into cars (owner_id, car_model_id, year) values ($1, 201, 2020)`, [ME]).catch((e: Error) => { throw new Error(/row-level security/.test(e.message) ? 'Not allowed' : e.message); }))],
    wrong: async (m) => (m[0] === 'done' && ['done', 'Sign in first', 'Not allowed'].includes(m[1]) ? whole(true) : `told: ${m.join(' | ')}`) },
];

beforeAll(async () => {
  server = await startServer();
  owner = await server.connect();
  await prepare(owner, 'new');
  await owner.exec(`update capacity_windows set slots = 50`);
  [phone, tablet, center] = await Promise.all(Array.from({ length: 3 }, () => server!.connect()));
  await center.become('centerA');
  const claims = JSON.stringify({ sub: ME, role: 'authenticated', amr: [{ ...typed().amr[0], timestamp: typed(-3600).amr[0].timestamp }] }); // the races take longer than 5 minutes on a slow laptop
  for (const c of [phone, tablet]) { await c.query(`select set_config('request.jwt.claims', $1, false)`, [claims]); await c.exec('set role authenticated'); }
  expect((await phone.query('select id from cars')).rows).toEqual([{ id: CARS.a }]); // they act as the customer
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

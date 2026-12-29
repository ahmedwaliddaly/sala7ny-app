// Real races of batch 7B: an admin closes a center in the same moment as something else happens there.
// Each one runs 50 times as it is, and 50 times without what protects it. The second half has to go wrong.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CARS, CENTERS, PRICE, SERVICES, USERS, migrationFiles, prepare, readMigration, runAsOwner, typed } from './bench';
import { ROUNDS, done, run, total, type Race } from './race';
import { startServer, type Connection } from './server';

const ADMIN2 = '00000000-0000-4000-8000-0000000000ad', CLOSED = 'This center is closed for good', CAR = 'A car is still in the workshop of this center. That visit has to be completed first';
let server: Awaited<ReturnType<typeof startServer>> | undefined;
let owner: Connection, admin: Connection, admin2: Connection, phone: Connection, desk: Connection;
let booking = '', round = 0, half = 0;
const one = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows[0];
/** 0 to 7 ms later, so that the two meet before, during and after. */
const soon = (fn: () => Promise<unknown>) => async () => { await new Promise((r) => setTimeout(r, round++ % 8)); return fn(); };

const close = (on: Connection) => () => on.query('select admin_close_center($1::uuid, $2)', [CENTERS.a, 'Center A']);
/** A center has to be suspended first. Both at once is the quickest that it can ever go. */
const suspendAndClose = async () => {
  try { await admin.exec(`begin; select admin_set_center_status('${CENTERS.a}', 'suspended', 'Race'); select admin_close_center('${CENTERS.a}', 'Center A'); commit`); } catch (e) { await admin.exec('rollback'); throw e; }
};
const suspended = () => admin.query(`select admin_set_center_status($1::uuid, 'suspended', 'Race')`, [CENTERS.a]);
const book = () => phone.query(`select create_booking($1::uuid, $2::uuid, $3::uuid, current_date + 7, 'morning', $4::int) id`, [CARS.a, CENTERS.a, SERVICES.a, PRICE.a]);
const confirmed = async () => { booking = (await book()).rows[0].id; await desk.query(`select center_respond($1::uuid, 'accept')`, [booking]); };
const inWorkshop = async () => { await confirmed(); await desk.query(`select advance_booking($1::uuid, 'arrived')`, [booking]); await suspended(); };
const arrive = () => desk.query(`select advance_booking($1::uuid, 'arrived')`, [booking]);
const complete = () => desk.query('select complete_booking($1::uuid, $2::int, 61000)', [booking, PRICE.a]);

/** The center is open again, with its owner and no history. */
const clear = async () => {
  await owner.exec(`set session_replication_role = replica;
    delete from booking_events; delete from extra_work; delete from reviews; delete from service_records; delete from bookings; delete from closed_centers; delete from admin_actions;
    delete from profiles where deleted_at is not null or id = '${USERS.centerA}'; delete from auth.users where id = '${USERS.centerA}'; set session_replication_role = origin;
    insert into auth.users (id, email, raw_user_meta_data) values ('${USERS.centerA}', 'center-a@test.local', '{"full_name":"Owner A","phone":"01000000003","role":"center"}');
    set session_replication_role = replica; update centers set owner_id = '${USERS.centerA}', status = 'approved', closed_at = null, phone = '01000000003', address = '1 Test St' where id = '${CENTERS.a}'; set session_replication_role = origin;`);
};

/** Whole or not at all, and no open visit at a closed center. */
const whole = async (closed: boolean) => {
  const s = await one(`select (select closed_at is not null from centers where id = $1) closed, (select count(*)::int from closed_centers) kept, (select count(*)::int from profiles where id = $2) + (select count(*)::int from auth.users where id = $2) person,
    (select count(*)::int from profiles where full_name = 'Former owner') former, (select count(*)::int from admin_actions where action = 'center_closed') written, (select count(*)::int from bookings where center_id = $1 and status in ('requested', 'confirmed', 'arrived', 'in_progress')) open`, [CENTERS.a, USERS.centerA]);
  if (s.closed && s.open) return 'an open visit at a closed center';
  const right = closed ? s.closed && s.kept === 1 && s.person === 0 && s.former === 1 && s.written === 1 : !s.closed && s.kept === 0 && s.person === 2 && s.former === 0 && s.written === 0;
  return right ? null : `half closed: ${JSON.stringify(s)}`;
};
const status = async () => (await one('select status from bookings where id = $1', [booking])).status as string;

const all = migrationFiles().map((f) => readMigration(f).replace(/\r\n/g, '\n'));
/** The newest version of a function. */
const part = (name: string) => { const text = all.filter((t) => t.includes(`function ${name}(`)).at(-1)!, from = text.indexOf(`function ${name}(`); return `create or replace ${text.slice(from, text.indexOf('$$;', text.indexOf('$$', from) + 2) + 3)}`; };
const change = (sql: string, pairs: [string, string][]) => pairs.reduce((s, [a, b]) => { if (!s.includes(a)) throw new Error(`not found: ${a}`); return s.replaceAll(a, b); }, sql);
let RESTORE = '';
/** Everybody reads the center and nobody waits for it. The closing takes a little longer at its end, so that the moment is not too short to meet. */
const noLock = () => `create or replace function private.lock_center(p_id uuid, p_change boolean default false) returns public.centers language sql set search_path = '' as $$ select * from public.centers where id = p_id $$;
  ${change(part('public.admin_close_center'), [['p.id = (select owner_id from public.centers where id = p_center) for update;', 'p.id = (select owner_id from public.centers where id = p_center);'], ['  insert into public.closed_centers', '  perform pg_sleep(0.004);\n  insert into public.closed_centers']])}`;

const RACES: (Omit<Race, 'without'> & { without: [string, () => string] })[] = [
  { title: 'closing while a customer books', without: ['the lock on the center', noLock], calls: () => [soon(suspendAndClose), soon(book)],
    wrong: async (m) => (m[0] === 'done' && ['done', 'This center is not taking bookings'].includes(m[1]) ? whole(true) : `told: ${m.join(' | ')}`) },
  { title: 'closing while a car is marked arrived', prepare: confirmed, without: ['the lock on the center and the question about cars', () => change(noLock(), [["if exists (select 1 from public.bookings where id = any (v_ids) and status in ('arrived', 'in_progress')) then", 'if false then']])], calls: () => [soon(suspendAndClose), soon(arrive)],
    // Marked first: the center stays. Closed first: the visit is over, and the desk has no account any more.
    wrong: async (m) => (m[0] === 'done' ? (m[1] === 'done' ? 'closed with a car in the workshop' : (await status()) === 'cancelled' ? whole(true) : `the visit is ${await status()}`)
      : m[0] === CAR && m[1] === 'done' && (await status()) === 'arrived' ? whole(false) : `told: ${m.join(' | ')}`) },
  { title: 'closing while a visit is completed', prepare: inWorkshop, without: ['the question about cars', () => change(part('public.admin_close_center'), [["if exists (select 1 from public.bookings where id = any (v_ids) and status in ('arrived', 'in_progress')) then", 'if false then']])], calls: () => [half++ % 2 ? soon(close(admin)) : close(admin), soon(complete)],
    // The visit is always completed. The center closes only when that came first.
    wrong: async (m) => (m[1] === 'done' && (await status()) === 'completed' && ['done', CAR].includes(m[0]) ? whole(m[0] === 'done') : `told: ${m.join(' | ')}`) },
  { title: 'two admins close it', prepare: suspended, without: ['the locks on the owner and the center', noLock], calls: () => [close(admin), close(admin2)],
    wrong: async (m) => (done(m) === 1 && m.includes(CLOSED) ? whole(true) : `told: ${m.join(' | ')}`) },
];

beforeAll(async () => {
  server = await startServer();
  owner = await server.connect();
  await prepare(owner, 'new');
  await owner.exec(`update capacity_windows set slots = 50; insert into auth.users (id, email, raw_user_meta_data) values ('${ADMIN2}', 'admin2@test.local', '{"full_name":"Second admin","role":"customer"}'); select private.make_admin('admin2@test.local')`);
  RESTORE = [part('public.admin_close_center'), (await one(`select pg_get_functiondef('private.lock_center'::regproc) d`)).d].join(';\n');
  [admin, admin2, phone, desk] = await Promise.all(Array.from({ length: 4 }, () => server!.connect()));
  await phone.become('customerA'); await desk.become('centerA');
  const recent = { ...typed().amr[0], timestamp: typed(-3600).amr[0].timestamp }; // the races take longer than 5 minutes on a slow laptop
  for (const [c, sub] of [[admin, USERS.admin], [admin2, ADMIN2]] as const) { await c.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub, role: 'authenticated', aal: sub === USERS.customerA ? 'aal1' : 'aal2', amr: [recent] })]); await c.exec('set role authenticated'); }
});
afterAll(async () => { await server?.stop(); });
afterEach(async () => { await runAsOwner(owner, RESTORE); });

describe.each(RACES)('$title', (race) => {
  it(`is right ${ROUNDS} times`, async () => {
    const wrong = await run(race as unknown as Race, clear);
    console.log(`RESULT ${race.title}: wrong in ${total(wrong)} of ${ROUNDS} rounds`);
    expect(wrong).toEqual({});
  });
  it('goes wrong without its protection', async () => {
    await runAsOwner(owner, race.without[1]());
    const wrong = await run(race as unknown as Race, clear);
    console.log(`WITHOUT ${race.without[0]}, ${race.title}: wrong in ${total(wrong)} of ${ROUNDS} rounds ${JSON.stringify(wrong)}`);
    expect(total(wrong)).toBeGreaterThan(0);
  });
});

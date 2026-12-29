// Real races of batch 8: jobs and messages in the same moment as a person does something.
// Each one runs 50 times as it is, and 50 times without what protects it. The second half has to go wrong.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CARS, CENTERS, PRICE, SERVICES, USERS, prepare, runAsOwner, typed } from './bench';
import { NET, ADDRESS } from './mail';
import { ROUNDS, done, run, total, type Race } from './race';
import { startServer, type Connection } from './server';

let server: Awaited<ReturnType<typeof startServer>> | undefined;
let owner: Connection, one: Connection, two: Connection, phone: Connection, tablet: Connection, desk: Connection, admin: Connection;
let booking = '', round = 0, ticket = '', taken: string[][] = [], gone = false;
const row = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows[0];
/** 0 to 7 ms later, so that the two meet before, during and after. */
const soon = (fn: () => Promise<unknown>) => async () => { await new Promise((r) => setTimeout(r, round++ % 8)); return fn(); };
const book = () => phone.query(`select create_booking($1::uuid, $2::uuid, $3::uuid, current_date + 7, 'morning', $4::int) id`, [CARS.a, CENTERS.a, SERVICES.a, PRICE.a]);
const start = async () => { await owner.exec('delete from net.asked'); await owner.query('select private.start_sending()'); ticket = (await row(`select headers ->> 'x-sala7ny-ticket' t from net.asked`)).t; };
const take = (on: Connection, i: number) => async () => { taken[i] = []; taken[i] = (await on.query('select id from public.take_messages($1)', [ticket])).rows.map((r) => String(r.id)); };

/** Everybody is back, with no history. */
const clear = async () => {
  taken = [[], []]; gone = false;
  await owner.exec(`set session_replication_role = replica;
    delete from private.messages; delete from booking_events; delete from bookings; delete from closed_centers; delete from admin_actions; delete from cars where id = '${CARS.a}';
    delete from profiles where deleted_at is not null or id in ('${USERS.centerA}', '${USERS.customerA}'); delete from auth.users where id in ('${USERS.centerA}', '${USERS.customerA}'); set session_replication_role = origin;
    insert into auth.users (id, email, raw_user_meta_data) values ('${USERS.centerA}', 'center-a@test.local', '{"full_name":"Owner A","phone":"01000000003","role":"center"}'), ('${USERS.customerA}', 'customer-a@test.local', '{"full_name":"Customer A","phone":"01000000001","role":"customer"}');
    insert into cars (id, owner_id, car_model_id, year) values ('${CARS.a}', '${USERS.customerA}', 201, 2019);
    set session_replication_role = replica; update centers set owner_id = '${USERS.centerA}', status = 'approved', closed_at = null, phone = '01000000003', address = '1 Test St' where id = '${CENTERS.a}'; set session_replication_role = origin;`);
};
const many = async () => { await owner.exec(`insert into private.messages (kind, account_id, created_at, useful_until, next_try_at) select 'accepted', '${USERS.customerB}', now(), now() + interval '1 day', now() from generate_series(1, 12)`); await start(); };
/** A message that stays true, and that somebody has taken. */
const held = async () => { await start(); await owner.query('select public.take_messages($1)', [ticket]); };
const declined = async () => { booking = (await book()).rows[0].id; await desk.query(`select center_respond($1::uuid, 'reject')`, [booking]); await held(); };
const suspended = async () => { await admin.query(`select admin_set_center_status($1::uuid, 'suspended', 'Race')`, [CENTERS.a]); await held(); };
/** Reads the address as the function does. gone: the person was already deleted when it got it. */
const send = (person: string) => async () => {
  await one.exec('begin');
  try {
    const { rows } = await one.query('select public.message_to_send(id, lease) m from private.messages where account_id = $1', [person]);
    if (rows[0]?.m) gone = (await one.query('select 1 from public.profiles where id = $1', [person])).rows.length === 0;
    await one.exec('commit');
  } catch (e) { await one.exec('rollback'); throw e; }
};
const left = async (person: string) => Number((await row('select count(*)::int n from private.messages where account_id = $1', [person])).n);
const afterwards = (person: string) => async (m: string[]) => (m.some((x) => x !== 'done') ? `told: ${m.join(' | ')}` : gone ? 'the address of a deleted person was given out' : await left(person) ? 'a message of a deleted person is left' : null);

/** The functions as they are in the database, by name. */
const DEFS: Record<string, string> = {}, part = (name: string) => DEFS[name];
const change = (sql: string, pairs: [string, string][]) => pairs.reduce((s, [a, b]) => { if (!s.includes(a)) throw new Error(`not found: ${a}`); return s.replaceAll(a, b); }, sql);
const TICKET = `update private.sender s set ticket = null, answered_at = v_now where s.ticket = sha256(convert_to(p_ticket, 'UTF8')) and s.ticket_until > v_now;`;
/** For the second race: as if each of the two had a ticket of its own, so that only the locks on the messages are left. */
const OWN_TICKETS = () => change(part('public.take_messages'), [[TICKET, 'perform 1;']]);
/** The answer takes a little longer after it was made, so that the moment is not too short to meet. In both halves. */
const slowRead = (sql: string) => change(sql, [['  update private.messages set attempts', '  perform pg_sleep(0.004);\n  update private.messages set attempts']]);
const NO_KEY = () => slowRead(change(part('public.message_to_send'), [[' for key share;', ';'], ["and status = 'sending' for update;", "and status = 'sending';"]]));

const RACES: (Omit<Race, 'without'> & { with?: () => string; without: [string, () => string] })[] = [
  { title: 'the same ticket twice', prepare: many, calls: () => [take(one, 0), take(two, 1)],
    without: ['using up the ticket, and the locks', () => change(part('public.take_messages'), [[TICKET, `perform 1 from private.sender s where s.ticket = sha256(convert_to(p_ticket, 'UTF8')) and s.ticket_until > v_now;`], [' for update skip locked) x', ') x']])],
    wrong: (m) => (done(m) === 1 && m.includes('Not allowed') && taken.flat().length === 12 ? null : `told: ${m.join(' | ')}`) },
  { title: 'two senders at once', prepare: many, with: OWN_TICKETS, calls: () => [take(one, 0), take(two, 1)],
    without: ['the locks on the messages', () => change(OWN_TICKETS(), [[' for update skip locked) x', ') x']])],
    wrong: (m) => (m.some((x) => x !== 'done') ? `told: ${m.join(' | ')}` : new Set(taken.flat()).size !== taken.flat().length ? 'both took the same message' : taken.flat().length === 12 ? null : 'a message was left out') },
  { title: 'a request expires while the center accepts it', prepare: async () => { booking = (await book()).rows[0].id; await owner.query(`update bookings set expires_at = clock_timestamp() + interval '5 milliseconds' where id = $1`, [booking]); },
    calls: () => [soon(() => desk.query(`select center_respond($1::uuid, 'accept')`, [booking])), soon(async () => { await new Promise((r) => setTimeout(r, 3)); await owner.query('select private.expire_requests()'); }), soon(async () => { await new Promise((r) => setTimeout(r, 3)); await one.query('select private.expire_requests()'); })],
    without: ['the locks on the booking', () => change(part('private.expire_requests'), [[' order by id for no key update skip locked) x', ') x'], ['  with x as (', '  perform pg_sleep(0.004);\n  with x as (']])],
    wrong: async (m) => {
      await owner.query('select private.expire_requests()'); // the next run of the job, for a request that both left alone
      const s = await row(`select b.status::text s, (select string_agg(status::text, ',' order by id) from booking_events where booking_id = b.id and status <> 'requested') events, (select string_agg(kind, ',') from private.messages where booking_id = b.id and status = 'waiting' and kind <> 'new_request') told from bookings b where id = $1`, [booking]);
      return m[0] === 'done' ? (s.s === 'confirmed' && s.events === 'confirmed' && s.told === 'accepted' ? null : `accepted, but ${JSON.stringify(s)}`) : s.s === 'expired' && s.events === 'expired' && s.told === 'request_expired' ? null : `expired, but ${JSON.stringify(s)}`;
    } },
  { title: 'an account is deleted while its message is sent', prepare: declined, with: () => slowRead(part('public.message_to_send')), calls: () => [soon(() => phone.query('select delete_my_account()')), soon(send(USERS.customerA))], without: ['the locks on the person and the message', NO_KEY], wrong: afterwards(USERS.customerA) },
  { title: 'a center is closed while its message is sent', prepare: suspended, with: () => slowRead(part('public.message_to_send')), calls: () => [soon(() => admin.query(`select admin_close_center($1::uuid, 'Center A')`, [CENTERS.a])), soon(send(USERS.centerA))], without: ['the locks on the person and the message', NO_KEY], wrong: afterwards(USERS.centerA) },
  { title: 'the number is removed while a booking is made', calls: () => [soon(book), soon(() => tablet.query(`update profiles set phone = null where id = $1`, [USERS.customerA]))],
    without: ['the lock on the profile', () => change(part('private.lock_customer'), [[' for no key update', '']])],
    wrong: async (m) => (Number((await row(`select count(*)::int n from bookings b join profiles p on p.id = b.customer_id where p.phone is null and b.status = 'requested'`)).n) ? 'an open booking without a number' : done(m) === 1 ? null : `told: ${m.join(' | ')}`) },
];
let RESTORE = '';

beforeAll(async () => {
  server = await startServer();
  owner = await server.connect();
  await prepare(owner, 'new'); await owner.exec(NET); await owner.exec(`update capacity_windows set slots = 50; select private.set_sender('${ADDRESS}')`);
  for (const f of ['public.take_messages', 'public.message_to_send', 'private.expire_requests', 'private.lock_customer']) DEFS[f] = (await row('select pg_get_functiondef($1::regproc) d', [f])).d.replace(/\r\n/g, '\n');
  RESTORE = Object.values(DEFS).join(';\n');
  [one, two, phone, tablet, desk, admin] = await Promise.all(Array.from({ length: 6 }, () => server!.connect()));
  await tablet.become('customerA'); await desk.become('centerA');
  const recent = { ...typed().amr[0], timestamp: typed(-3600).amr[0].timestamp }; // the races take longer than 5 minutes on a slow laptop
  for (const [c, sub] of [[admin, USERS.admin], [phone, USERS.customerA]] as const) { await c.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub, role: 'authenticated', aal: sub === USERS.customerA ? 'aal1' : 'aal2', amr: [recent] })]); await c.exec('set role authenticated'); }
});
afterAll(async () => { await server?.stop(); });
afterEach(async () => { await runAsOwner(owner, RESTORE); });

describe.each(RACES)('$title', (race) => {
  it(`is right ${ROUNDS} times`, async () => {
    if (race.with) await runAsOwner(owner, race.with());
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

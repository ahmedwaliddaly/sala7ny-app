// Real races: separate connections to a real Postgres server, each one a server process of its own.
// Each race runs 50 times with the rules of 07 and 08, and 50 times without what protects it. The second half has to go wrong,
// which proves that the test can tell the difference. A deadlock, or an answer that is not one of our messages, counts as wrong in both.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { errorKey } from '../../src/lib/errors';
import { CARS, CENTERS, MODELS, PRICE, SERVICES, USERS, migrationFiles, prepare, readMigration, runAsOwner } from './bench';
import { startServer, type Connection } from './server';

const ROUNDS = Number(process.env.ROUNDS ?? 50);
let server: Awaited<ReturnType<typeof startServer>> | undefined;
/** many: 20 other customers. phones: customer A on 10 devices. */
let owner: Connection, a: Connection, a2: Connection, b: Connection, center: Connection, center2: Connection, admin: Connection, admin2: Connection;
let many: { c: Connection; car: string }[], phones: Connection[];
let day: string;
const id = (kind: number, i: number) => `00000000-0000-4000-8000-${String(kind * 1000 + i).padStart(12, '0')}`;

const plus = (n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const book = (c: Connection, car: string, { win = 'morning', at = 'a' as 'a' | 'b', price = car === CARS.b ? PRICE.b : PRICE.a, on = day } = {}) =>
  c.query('select create_booking($1::uuid, $2::uuid, $3::uuid, $4::date, $5::time_window, $6::int) id', [car, CENTERS[at], SERVICES[at], on, win, price]).then((r) => r.rows[0].id as string);
const respond = (c: Connection, booking: string, action: string, win: string | null = null, on = day) => c.query('select center_respond($1::uuid, $2, $3::date, $4::time_window)', [booking, action, win && on, win]);
const accept = (c: Connection, booking: string) => c.query('select accept_proposal($1::uuid)', [booking]);
const cancel = (c: Connection, booking: string) => c.query('select cancel_booking($1::uuid)', [booking]);
const advance = (c: Connection, booking: string, to: string) => c.query('select advance_booking($1::uuid, $2::booking_status)', [booking, to]);
const extra = (c: Connection, booking: string) => c.query(`select request_extra_work($1::uuid, 'Brakes', 500)`, [booking]);
const complete = (c: Connection, booking: string, price = PRICE.a) => c.query('select complete_booking($1::uuid, $2::int, 100000)', [booking, price]);
const block = (c: Connection, win: string | null = 'morning') => c.query('insert into capacity_blocks (center_id, day, win, slots) values ($1, $2::date, $3::time_window, $4)', [CENTERS.a, day, win, win ? 1 : 0]);
const archive = (c: Connection) => c.query('select archive_car($1::uuid)', [CARS.a]);
const model = (c: Connection) => c.query('update cars set car_model_id = $2 where id = $1', [CARS.a, MODELS.b]);
const suspended = { at: '' };
/** Also notes when the suspension was really in place, as text: a JavaScript date would drop the microseconds. */
const suspend = async (c: Connection) => {
  await c.exec('begin');
  try { await c.query(`select admin_set_center_status($1::uuid, 'suspended', 'Test')`, [CENTERS.a]); suspended.at = (await c.query('select clock_timestamp()::text t')).rows[0].t; await c.exec('commit'); } catch (e) { await c.exec('rollback'); throw e; }
};

const setCenter = (c: Connection, to: string, of: string = CENTERS.a) => c.query(`select admin_set_center_status($1::uuid, $2::center_status, 'Test')`, [of, to]);

const one = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows[0];
const spots = (n: number) => owner.query('update capacity_windows set slots = $1', [n]);
const HELD = `status in ('requested', 'confirmed', 'arrived', 'in_progress')`;
/** Every spot that is promised or blocked in one window of center A. */
const promised = async (win: string) => (await one(`select (select count(*)::int from bookings where center_id = $1 and ${HELD} and ((day = $2 and win = $3::time_window) or (proposed_day = $2 and proposed_win = $3::time_window)))
  + (select coalesce(sum(slots), 0)::int from capacity_blocks where center_id = $1 and win = $3::time_window) as n`, [CENTERS.a, day, win])).n as number;
const clear = () => owner.exec(`delete from reviews; delete from service_records; delete from extra_work; delete from booking_events; delete from bookings; delete from capacity_blocks; delete from admin_actions; update centers set status = case when id = '${CENTERS.pending}' then 'pending' else 'approved' end::center_status; update capacity_windows set slots = 1;
  update cars set archived_at = null, current_mileage = 60000, car_model_id = ${MODELS.a} where id = '${CARS.a}'; update profiles set no_show_count = 0, last_no_show_at = null`);
/** What the person was told. */
const told = (p: Promise<unknown>) => p.then(() => 'done', (e) => e.message as string);
const ours = (message: string) => { const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); try { return message === 'done' || errorKey(message) !== 'err.unknown'; } finally { warn.mockRestore(); } };
const waitsForLock = async (c: Connection) => {
  for (let i = 0; i < 500; i++) {
    if ((await one('select cardinality(pg_blocking_pids($1::int)) n', [c.pid])).n > 0) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('The second connection never waited for the first one');
};

// ---------- What protects each race, and the same without it ----------
const PAUSE = 'perform pg_sleep(0.01 + random() * 0.01);'; // the moment between looking and writing, longer than usual
const reads = (name: string, table: string, more = '') => `create or replace function private.${name}(p_id uuid${more}) returns public.${table} language plpgsql set search_path = '' as $$
  declare r public.${table}; begin select * into r from public.${table} where id = p_id; ${PAUSE} return r; end $$;`;
const WITHOUT = {
  slot: `create or replace function private.lock_slot(p_center uuid, p_day date, p_win public.time_window) returns void language plpgsql set search_path = '' as $$ begin ${PAUSE} end $$;`,
  booking: reads('lock_booking', 'bookings'),
  car: reads('lock_car', 'cars'),
  customer: reads('lock_customer', 'profiles'),
  center: reads('lock_center', 'centers', ', p_change boolean default false'),
  index: 'drop index public.bookings_one_open;',
  /** Suggested times hold no spot, as before 07. */
  suggestions: `create or replace function private.slot_used(p_center uuid, p_day date, p_win public.time_window, p_now timestamptz, p_except uuid default null) returns int language sql stable set search_path = '' as $$
    select count(*)::int from public.bookings b where b.center_id = p_center and b.day = p_day and b.win = p_win and b.id is distinct from p_except and private.is_open(b.status, b.expires_at, p_now) $$;`,
};
/** From the migration file, so the protection that comes back is the real one. */
const RESTORE = () => {
  const text = readMigration(migrationFiles()[6]).replace(/\r\n/g, '\n');
  const names = ['lock_slot', 'lock_booking', 'lock_car', 'lock_customer', 'lock_center', 'slot_used'];
  const back = names.map((n) => { const from = text.indexOf(`create function private.${n}(`); return text.slice(from, text.indexOf('$$;', from) + 3).replace('create function', 'create or replace function'); });
  return `${back.join('\n')}\ncreate unique index if not exists bookings_one_open on public.bookings (car_id, day, win) where ${HELD};`;
};

interface Race {
  title: string;
  without: (keyof typeof WITHOUT)[];
  prepare?: () => Promise<unknown>;
  /** Started together. The order changes every round. */
  calls: () => (() => Promise<unknown>)[];
  /** Null: the result is right. Otherwise what went wrong. */
  wrong: (told: string[]) => Promise<string | null> | string | null;
}
let booking = '', other = '';
const done = (all: string[]) => all.filter((m) => m === 'done').length;
const over = async (win = 'morning', n = 1) => ((await promised(win)) > n ? 'overbooked' : null);
const asked = async (win = 'morning') => { booking = await book(a, CARS.a, { win }); };
/** Everything that happened to the booking, in order. */
const story = async () => (await owner.query('select status from booking_events where booking_id = $1 order by created_at, id', [booking])).rows.map((e) => e.status).join(' ');
/** The booking ended in one of these ways, and nobody was told something else. first: what the other person did before the suspension. */
const either = async (m: string[], first: string, second: string) => { const s = await story(); return s === (m[1] === 'done' ? first : second) && m[0] === 'done' ? null : `${s}, told: ${m[1] === 'done' ? 'done' : 'refused'}`; };
const confirmedYesterday = async () => { await asked(); await respond(center, booking, 'accept'); await owner.query(`update bookings set day = $2::date - 8, ends_at = ends_at - interval '8 days', confirmed_at = confirmed_at - interval '8 days' where id = $1`, [booking, day]); };
const inWorkshop = async () => { await asked(); await respond(center, booking, 'accept'); await advance(center, booking, 'arrived'); };

const RACES: Race[] = [
  { title: 'the last spot, 2 people', without: ['slot'], calls: () => [() => book(a, CARS.a), () => book(b, CARS.b)], wrong: async (m) => (done(m) === 1 ? over() : `${done(m)} booked`) },
  { title: '3 spots, 20 people', without: ['slot'], prepare: () => spots(3), calls: () => many.map((p) => () => book(p.c, p.car)), wrong: async (m) => (done(m) === 3 ? over('morning', 3) : `${done(m)} booked`) },
  { title: 'the same car and time at two centers', without: ['customer', 'car', 'index'], calls: () => [() => book(a, CARS.a), () => book(a2, CARS.a, { at: 'b' })], wrong: (m) => (done(m) === 1 ? null : `${done(m)} booked`) },
  { title: 'the customer cancels while the center accepts', without: ['booking'], prepare: () => asked(), calls: () => [() => cancel(a, booking), () => respond(center, booking, 'accept')],
    wrong: async () => {
      const events = (await owner.query('select status from booking_events where booking_id = $1 order by created_at, id', [booking])).rows.map((e) => e.status).join(' ');
      const { status } = await one('select status from bookings where id = $1', [booking]);
      return status === 'cancelled' && ['requested cancelled', 'requested confirmed cancelled'].includes(events) ? null : `${status} after ${events}`;
    } },
  // Since 09 accepting does not look at the spots: the suggestion itself holds the spot. 'booking' only makes the accepting slower here, so that the other one can be first.
  { title: 'accepting a suggested time while another customer books it', without: ['suggestions', 'booking'], prepare: async () => { await asked(); await respond(center, booking, 'propose', 'afternoon'); },
    calls: () => [() => accept(a, booking), () => book(b, CARS.b, { win: 'afternoon' })], wrong: async (m) => (done(m) === 1 ? over('afternoon') : `${done(m)} got the spot`) },
  { title: 'suggesting a time while another customer books it', without: ['slot'], prepare: () => asked(), calls: () => [() => respond(center, booking, 'propose', 'afternoon'), () => book(b, CARS.b, { win: 'afternoon' })],
    wrong: async (m) => (done(m) === 1 ? over('afternoon') : `${done(m)} got the spot`) },
  { title: 'two suggestions for the last spot', without: ['slot'], prepare: async () => { await asked(); other = await book(b, CARS.b, { win: 'dropoff' }); }, calls: () => [() => respond(center, booking, 'propose', 'afternoon'), () => respond(center2, other, 'propose', 'afternoon')],
    wrong: async (m) => (done(m) === 1 ? over('afternoon') : `${done(m)} got the spot`) },
  { title: 'suspending the center while a customer books', without: ['center'], calls: () => [() => suspend(admin), () => book(a, CARS.a)],
    wrong: async () => ((await one(`select count(*)::int n from bookings where created_at > $1::timestamptz or status = 'requested'`, [suspended.at])).n ? 'an open request at a suspended center' : null) },
  { title: 'suspending the center while a customer accepts its suggested time', without: ['center', 'booking'], prepare: async () => { await asked(); await respond(center, booking, 'propose', 'afternoon'); }, calls: () => [() => suspend(admin), () => accept(a, booking)],
    wrong: (m) => either(m, 'requested requested confirmed', 'requested requested rejected') },
  { title: 'suspending while the center accepts', without: ['center', 'booking'], prepare: () => asked(), calls: () => [() => suspend(admin), () => respond(center, booking, 'accept')], wrong: (m) => either(m, 'requested confirmed', 'requested rejected') },
  { title: 'suspending while the center suggests a time', without: ['center', 'booking'], prepare: () => asked(), calls: () => [() => suspend(admin), () => respond(center, booking, 'propose', 'afternoon')], wrong: (m) => either(m, 'requested requested rejected', 'requested rejected') },
  { title: 'suspending while the customer cancels', without: ['center', 'booking'], prepare: () => asked(), calls: () => [() => suspend(admin), () => cancel(a, booking)], wrong: (m) => either(m, 'requested cancelled', 'requested rejected') },
  { title: 'suspending while the center marks a no-show', without: ['center'], prepare: confirmedYesterday, calls: () => [() => suspend(admin), () => advance(center, booking, 'no_show')],
    wrong: async (m) => {
      if ((await one(`select count(*)::int n from booking_events where status = 'no_show' and created_at > $1::timestamptz`, [suspended.at])).n) return 'missed visit at a suspended center';
      const { n } = await one('select no_show_count n from profiles where id = $1', [USERS.customerA]);
      return n === (m[1] === 'done' ? 1 : 0) ? null : `${n} missed visits`;
    } },
  { title: 'suspending while the center completes, from two devices', without: ['booking', 'car'], prepare: inWorkshop, calls: () => [() => suspend(admin), () => complete(center, booking), () => complete(center2, booking, 1)],
    wrong: async (m) => ((await one('select count(*)::int n from service_records')).n === 1 && done(m) === 2 && m[0] === 'done' ? null : `${done(m.slice(1))} completed`) },
  { title: 'approving again while the customer cancels the visit that passed', without: ['center', 'booking'], prepare: async () => { await confirmedYesterday(); await suspend(admin); }, calls: () => [() => setCenter(admin, 'approved'), () => cancel(a, booking)],
    wrong: async (m) => { const s = await story(); return s === 'requested confirmed cancelled' && m[0] === 'done' ? null : s; } },
  { title: 'two admins suspend one center', without: ['center'], calls: () => [() => setCenter(admin, 'suspended'), () => setCenter(admin2, 'suspended')],
    wrong: async (m) => { const { n } = await one('select count(*)::int n from admin_actions'); return done(m) === 1 && n === 1 ? null : `${done(m)} went through, ${n} lines`; } },
  { title: 'one admin approves a new center and another rejects it', without: ['center'], calls: () => [() => setCenter(admin, 'approved', CENTERS.pending), () => setCenter(admin2, 'rejected', CENTERS.pending)],
    wrong: async (m) => { // rejecting first is fine, because a rejected center can be approved
      const s = (await one('select status from centers where id = $1', [CENTERS.pending])).status; const { n } = await one('select count(*)::int n from admin_actions');
      return s === 'approved' && m[0] === 'done' && n === done(m) ? null : `${s}, ${done(m)} went through`;
    } },
  { title: 'completing twice', without: ['booking', 'car'], prepare: inWorkshop, calls: () => [() => complete(center, booking), () => complete(center2, booking, 1)],
    wrong: async (m) => ((await one('select count(*)::int n from service_records')).n === 1 && done(m) === 1 ? null : `${done(m)} completed`) },
  { title: 'extra work sent while completing', without: ['booking'], prepare: inWorkshop, calls: () => [() => complete(center, booking), () => extra(center2, booking)],
    wrong: async (m) => ((await one(`select count(*)::int n from bookings b join extra_work x on x.booking_id = b.id where b.status = 'completed' and x.status = 'pending'`)).n ? 'completed with extra work waiting' : done(m) === 1 ? null : `${done(m)} went through`) },
  { title: 'one customer sends 10 requests at once (5 may wait)', without: ['customer', 'car'], calls: () => phones.map((c, i) => () => book(c, CARS.a, { on: plus(i) })), wrong: (m) => (done(m) === 5 ? null : `${done(m)} waiting`) },
  { title: '5 at once after 8 today (10 a day)', without: ['customer', 'car'],
    prepare: () => owner.query(`insert into bookings (customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, created_at, ends_at) select $1, $2, $3, $4, $5::date, 'morning', 'cancelled', 1, clock_timestamp(), $5::date from generate_series(1, 8)`, [USERS.customerA, CARS.a, CENTERS.a, SERVICES.a, day]),
    calls: () => phones.slice(0, 5).map((c, i) => () => book(c, CARS.a, { on: plus(i) })), wrong: (m) => (done(m) === 2 ? null : `${done(m)} sent`) },
  { title: 'the center blocks the spot while someone books it', without: ['slot'], calls: () => [() => block(center), () => book(a, CARS.a)], wrong: async (m) => (done(m) === 1 ? over() : `${done(m)} got the spot`) },
  { title: 'removing the car while booking it', without: ['car'], calls: () => [() => archive(a), () => book(a2, CARS.a)],
    wrong: async (m) => ((await one(`select count(*)::int n from bookings b join cars c on c.id = b.car_id where c.archived_at is not null`)).n ? 'an open booking on a removed car' : done(m) === 1 ? null : `${done(m)} went through`) },
  { title: 'changing the model while booking', without: ['car'], calls: () => [() => model(a), () => book(a2, CARS.a)],
    wrong: async () => ((await one('select count(*)::int n from bookings b join cars c on c.id = b.car_id where c.car_model_id <> $1 and b.quoted_price_egp = $2', [MODELS.a, PRICE.a])).n ? 'the price of another model' : null) },
];

beforeAll(async () => {
  server = await startServer();
  owner = await server.connect();
  await prepare(owner, 'old');
  day = (await one(`select ((now() at time zone 'Africa/Cairo')::date + 7)::text d`)).d;
  [a, a2, b, center, center2, admin, admin2] = await Promise.all(Array.from({ length: 7 }, () => server!.connect()));
  await Promise.all([a.become('customerA'), a2.become('customerA'), b.become('customerB'), center.become('centerA'), center2.become('centerA'), admin.become('admin'), admin2.become('admin')]);
  phones = await Promise.all(Array.from({ length: 10 }, async () => { const c = await server!.connect(); await c.become('customerA'); return c; }));
  many = await Promise.all(Array.from({ length: 20 }, async (_, i) => {
    const c = await server!.connect();
    await owner.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id(1, i), `racer-${i}@test.local`, { full_name: `Racer ${i}`, phone: `0101000${String(i).padStart(4, '0')}` }]);
    await owner.query('insert into cars (id, owner_id, car_model_id, year) values ($1, $2, $3, 2020)', [id(2, i), id(1, i), MODELS.a]);
    await c.exec(`select set_config('request.jwt.claims', '{"sub":"${id(1, i)}","role":"authenticated"}', false); set role authenticated`);
    return { c, car: id(2, i) };
  }));
});
afterAll(async () => { await server?.stop(); });
afterEach(async () => { await Promise.all([a, a2, b, center, center2, admin, admin2].map((c) => c.exec('rollback'))); await clear(); await runAsOwner(owner, RESTORE()); });

it('uses a real server and a different server process for each person', async () => {
  const seen = await Promise.all([a, b, center].map(async (c) => (await c.query('select pg_backend_pid() pid, current_user::text as role, auth.uid() as uid')).rows[0]));
  expect(new Set(seen.map((s) => s.pid)).size).toBe(3);
  expect(seen.map((s) => [s.role, s.uid])).toEqual([USERS.customerA, USERS.customerB, USERS.centerA].map((u) => ['authenticated', u]));
  expect((await one('show server_version')).server_version).toMatch(/^17\./);
});

async function run(race: Race) {
  const wrong: Record<string, number> = {};
  for (let i = 0; i < ROUNDS; i++) {
    await clear(); await race.prepare?.();
    const calls = race.calls(); const turn = i % calls.length; // everyone goes first now and then
    const answers: string[] = Array(calls.length);
    await Promise.all([...calls.keys()].map((_, k) => (k + turn) % calls.length).map((k) => told(calls[k]()).then((m) => { answers[k] = m; })));
    const raw = answers.find((m) => !ours(m));
    const what = raw ? `raw error: ${raw.slice(0, 60)}` : await race.wrong(answers);
    if (what) wrong[what] = (wrong[what] ?? 0) + 1;
  }
  return wrong;
}
const total = (w: Record<string, number>) => Object.values(w).reduce((s, n) => s + n, 0);

describe.each(RACES)('$title', (race) => {
  it(`is right ${ROUNDS} times`, async () => {
    const wrong = await run(race);
    console.log(`RESULT ${race.title}: wrong in ${total(wrong)} of ${ROUNDS} rounds`);
    expect(wrong).toEqual({});
  });
  it('goes wrong without its protection', async () => {
    await runAsOwner(owner, race.without.map((w) => WITHOUT[w]).join('\n'));
    const wrong = await run(race);
    console.log(`WITHOUT ${race.without.join(' + ')}, ${race.title}: wrong in ${total(wrong)} of ${ROUNDS} rounds ${JSON.stringify(wrong)}`);
    expect(total(wrong)).toBeGreaterThan(0);
  });
});

it('in a fixed order: the second person waits for the first, and then gets the last spot only if the first one gave up', async () => {
  for (const [end, answer] of [['commit', 'That window is full. Pick another time'], ['rollback', 'done']]) {
    await clear();
    await a.exec('begin'); await book(a, CARS.a);
    const second = told(book(b, CARS.b));
    await waitsForLock(b); await a.exec(end);
    expect(await second).toBe(answer);
    expect(await promised('morning')).toBe(1);
  }
});

it('everything at once on the same few bookings: no deadlock, no raw error, no overbooking', async () => {
  const counted: Record<string, number> = {};
  for (let i = 0; i < ROUNDS; i++) {
    await clear(); await spots(2);
    await asked(); other = await book(b, CARS.b); await respond(center, other, 'propose', 'afternoon');
    const answers = await Promise.all([
      cancel(a, booking), respond(center, booking, i % 2 ? 'accept' : 'propose', i % 2 ? null : 'afternoon'), accept(b, other), respond(center2, other, 'reject'), book(a2, CARS.a, { win: 'afternoon' }), archive(phones[0]),
      block(phones[9]).catch((e) => { throw /row-level security/.test(e.message) ? new Error('Not allowed') : e; }), book(phones[1], CARS.a), model(phones[2]), owner.query('select private.expire_requests()'),
      // Suspended and approved at once, or one after the other in the middle of everything, or only suspended
      i % 3 === 1 ? suspend(admin).then(() => setCenter(admin, 'approved')) : suspend(admin), ...(i % 3 === 0 ? [setCenter(admin2, 'approved')] : []),
      ...many.slice(0, 6).map((p, k) => book(p.c, p.car, { win: k % 2 ? 'morning' : 'afternoon' })),
    ].map(told));
    for (const m of answers) { expect(ours(m), m).toBe(true); counted[m] = (counted[m] ?? 0) + 1; }
    for (const win of ['morning', 'afternoon']) expect(await promised(win)).toBeLessThanOrEqual(2);
    expect((await one(`select count(*)::int n from bookings b join cars c on c.id = b.car_id where c.archived_at is not null and b.${HELD}`)).n).toBe(0);
    expect((await one(`select count(*)::int n from bookings b join centers c on c.id = b.center_id where c.status <> 'approved' and b.status = 'requested'`)).n).toBe(0);
  }
  expect(Object.keys(counted)).not.toContain('Add your mobile number before you book'); // or nobody would have raced
  console.log(`RESULT everything at once, 17 or 18 requests in each of ${ROUNDS} rounds: ${JSON.stringify(counted)}`);
});

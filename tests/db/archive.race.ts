// Real races for Batch 3: a car or service is archived at the same moment as someone books it.
// Wanted: never an open booking on an archived car, and never a new booking for an archived service.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { CARS, CENTERS, PRICE, SERVICES, migrationFiles, prepare, readMigration, runAsOwner } from './bench';
import { startServer, type Connection } from './server';

const ROUNDS = 50;
let server: Awaited<ReturnType<typeof startServer>> | undefined;
/** phone and laptop: one customer on two devices. */
let owner: Connection, phone: Connection, laptop: Connection, center: Connection, center2: Connection;
let day: string;

const book = (c: Connection, win = 'morning') => c.query('select create_booking($1::uuid, $2::uuid, $3::uuid, $4::date, $6::time_window, $5::int) id', [CARS.a, CENTERS.a, SERVICES.a, day, PRICE.a, win]).then((r) => r.rows[0].id as string);
const removeCar = (c: Connection) => c.query('select archive_car($1::uuid)', [CARS.a]);
const deleteService = (c: Connection) => c.query('select archive_service($1::uuid)', [SERVICES.a]);
/** What the person was told. */
const answer = (p: Promise<unknown>) => p.then(() => 'done', (e) => e.message as string);
const state = async () => (await owner.query(`select (select archived_at is not null from cars where id = $1) car, (select archived_at is not null from service_packages where id = $2) service, (select count(*)::int from bookings) bookings`, [CARS.a, SERVICES.a])).rows[0];
const clear = () => owner.exec('delete from reviews; delete from service_records; delete from extra_work; delete from booking_events; delete from bookings; update cars set archived_at = null; update service_packages set archived_at = null');
const waitsForLock = async (c: Connection) => {
  for (let i = 0; i < 500; i++) {
    if ((await owner.query('select cardinality(pg_blocking_pids($1::int)) n', [c.pid])).rows[0].n > 0) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('The second connection never waited for the first one');
};
/** first does its work but has not finished yet. second starts, and really has to wait. Then first ends. */
async function inOrder(first: Connection, does: (c: Connection) => Promise<unknown>, second: Connection, wants: (c: Connection) => Promise<unknown>, end = 'commit') {
  await first.exec('begin'); await does(first);
  const told = answer(wants(second));
  await waitsForLock(second);
  await first.exec(end);
  return told;
}

beforeAll(async () => {
  server = await startServer();
  [owner, phone, laptop, center, center2] = await Promise.all([1, 2, 3, 4, 5].map(() => server!.connect()));
  await prepare(owner, 'new');
  await phone.become('customerA'); await laptop.become('customerA'); await center.become('centerA'); await center2.become('centerA');
  day = (await owner.query(`select ((now() at time zone 'Africa/Cairo')::date + 7)::text d`)).rows[0].d;
  await owner.query('update capacity_windows set slots = 100');
});
afterAll(async () => { await server?.stop(); });
beforeEach(clear);
afterEach(async () => { await Promise.all([phone, laptop, center, center2].map((c) => c.exec('rollback'))); });

const GONE = 'This car is not in your garage', OPEN = 'This car has an open booking. Cancel it first';
it('in a fixed order, booking first: the car is not removed', async () => {
  expect(await inOrder(phone, (c) => book(c), laptop, removeCar)).toBe(OPEN);
  expect(await state()).toMatchObject({ car: false, bookings: 1 });
});
it('in a fixed order, removing first: the car is not booked', async () => {
  expect(await inOrder(phone, removeCar, laptop, (c) => book(c))).toBe(GONE);
  expect(await state()).toMatchObject({ car: true, bookings: 0 });
});
it('if the first one fails after all, the second one goes through', async () => {
  expect(await inOrder(phone, removeCar, laptop, (c) => book(c), 'rollback')).toBe('done');
  expect(await state()).toMatchObject({ car: false, bookings: 1 });
  await clear();
  expect(await inOrder(phone, (c) => book(c), laptop, removeCar, 'rollback')).toBe('done');
  expect(await state()).toMatchObject({ car: true, bookings: 0 });
});
it(`by chance: booking and removing a car at the same moment, ${ROUNDS} times`, async () => {
  const won = { booked: 0, removed: 0 };
  for (let i = 0; i < ROUNDS; i++) {
    await clear();
    // Taking turns at going first, so that both outcomes happen.
    const [b, r] = i % 2 ? await Promise.all([answer(book(phone)), answer(removeCar(laptop))]) : (await Promise.all([answer(removeCar(laptop)), answer(book(phone))])).reverse();
    const s = await state();
    expect([['done', OPEN], [GONE, 'done']]).toContainEqual([b, r]);
    expect(s).toMatchObject(b === 'done' ? { car: false, bookings: 1 } : { car: true, bookings: 0 });
    won[b === 'done' ? 'booked' : 'removed']++;
  }
  console.log(`RESULT car: ${won.booked} times the booking won, ${won.removed} times the removal, 0 open bookings on a removed car`);
});

it('in a fixed order, deleting a service first: it is not booked', async () => {
  expect(await inOrder(center, deleteService, phone, (c) => book(c))).toBe('Service not found');
  expect(await state()).toMatchObject({ service: true, bookings: 0 });
});
it('in a fixed order, booking first: the service is deleted, and that visit goes on to its stamp', async () => {
  expect(await inOrder(phone, (c) => book(c), center, deleteService)).toBe('done');
  expect(await state()).toMatchObject({ service: true, bookings: 1 });
  const { id } = (await owner.query('select id from bookings')).rows[0];
  await center.query(`select center_respond($1::uuid, 'accept')`, [id]); await center.query(`select advance_booking($1::uuid, 'arrived')`, [id]);
  await center.query('select complete_booking($1::uuid, $2::int, 61000)', [id, PRICE.a]);
  expect((await owner.query('select title from service_records')).rows).toEqual([{ title: 'Oil change' }]);
});
it(`by chance: everything on one car and service at once, ${ROUNDS} times, without a deadlock`, async () => {
  let booked = 0;
  for (let i = 0; i < ROUNDS; i++) {
    await clear();
    const visit = await book(phone);
    await center.query(`select center_respond($1::uuid, 'accept')`, [visit]); await center.query(`select advance_booking($1::uuid, 'arrived')`, [visit]);
    const [again, , , finished] = await Promise.all([
      answer(book(phone, 'afternoon')), answer(removeCar(laptop)).then((m) => expect(['done', OPEN]).toContain(m)), answer(deleteService(center)).then((m) => expect(m).toBe('done')),
      answer(center2.query('select complete_booking($1::uuid, $2::int, 61000)', [visit, PRICE.a])),
    ]);
    expect(finished).toBe('done');
    expect(['done', GONE, 'Service not found']).toContain(again);
    const open = (await owner.query(`select count(*)::int n from bookings b join cars c on c.id = b.car_id where c.archived_at is not null and b.status in ('requested', 'confirmed', 'arrived', 'in_progress')`)).rows[0].n;
    expect(open).toBe(0);
    expect((await state()).bookings).toBe(again === 'done' ? 2 : 1);
    if (again === 'done') booked++;
  }
  console.log(`RESULT service: ${booked} of ${ROUNDS} new bookings came before the archive, no deadlock`);
});

it('without the locks on the car and the service, the same tests find the fault', async () => {
  const text = readMigration(migrationFiles()[6]).replace(/\r\n/g, '\n');
  const real = ['lock_car', 'lock_service'].map((n) => { const from = text.indexOf(`create function private.${n}(`); return text.slice(from, text.indexOf('$$;', from) + 3).replace('create function', 'create or replace function'); }).join('\n');
  expect(real.match(/ for (no key update|share)/g)).toHaveLength(2);
  await runAsOwner(owner, real.replace(/ for (no key update|share)/g, ''));
  try {
    await phone.exec('begin'); await removeCar(phone);
    expect(await answer(book(laptop))).toBe('done'); // it does not even wait
    await phone.exec('commit');
    expect(await state()).toMatchObject({ car: true, bookings: 1 }); // an open booking on a removed car
    await clear();
    await center.exec('begin'); await deleteService(center);
    expect(await answer(book(phone))).toBe('done');
    await center.exec('commit');
    expect(await state()).toMatchObject({ service: true, bookings: 1 }); // a new booking for a deleted service
  } finally { await runAsOwner(owner, real); }
});

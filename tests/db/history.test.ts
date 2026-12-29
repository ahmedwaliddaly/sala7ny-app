// Batch 3, migration 05: nothing a person does can erase history. Closes holes 5 and 10 (the Arabic columns).
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CARS, CENTERS, GRANTS, MODELS, PRICE, SERVICES, USERS, migrationFiles, prepare, readMigration, runAsOwner, type Bench, type Db, type Who } from './bench';
import { usePglite } from './pglite';

const refused = (p: Promise<unknown>, why: string) => expect(p).rejects.toThrow(why);
const FILE = migrationFiles()[4];
const HISTORY = ['bookings', 'booking_events', 'extra_work', 'service_records', 'reviews'];

/** Every link between tables, and what a delete on the other side does. Written by hand: a new link has to be added here on purpose. */
const LINKS: Record<string, 'refuse' | 'delete too' | 'empty the link'> = {
  'profiles.account_id -> auth.users': 'refuse',
  'centers.owner_id -> profiles': 'refuse',
  'cars.owner_id -> profiles': 'refuse',
  'cars.car_model_id -> car_models': 'refuse',
  'car_models.brand_id -> brands': 'refuse',
  'bookings.customer_id -> profiles': 'refuse',
  'bookings.car_id -> cars': 'refuse',
  'bookings.center_id -> centers': 'refuse',
  'bookings.package_id -> service_packages': 'refuse',
  'booking_events.booking_id -> bookings': 'refuse',
  'extra_work.booking_id -> bookings': 'refuse',
  'service_records.car_id -> cars': 'refuse',
  'service_records.booking_id -> bookings': 'refuse',
  'service_records.center_id -> centers': 'refuse',
  'reviews.booking_id -> bookings': 'refuse',
  'reviews.center_id -> centers': 'refuse',
  'reviews.customer_id -> profiles': 'refuse',
  'admin_actions.admin_id -> profiles': 'refuse',
  'center_brands.brand_id -> brands': 'refuse',
  'package_prices.car_model_id -> car_models': 'refuse',
  'center_payments.center_id -> centers': 'refuse',
  'closed_centers.center_id -> centers': 'refuse',
  'center_payments.recorded_by -> profiles': 'refuse',
  'center_payments.voided_by -> profiles': 'refuse',
  'app_settings.updated_by -> profiles': 'refuse',
  // Settings of a center that never had a booking
  'center_billing.center_id -> centers': 'delete too',
  'center_brands.center_id -> centers': 'delete too',
  'service_packages.center_id -> centers': 'delete too',
  'capacity_windows.center_id -> centers': 'delete too',
  'capacity_blocks.center_id -> centers': 'delete too',
  'package_prices.package_id -> service_packages': 'delete too',
  // A message about something that is gone
  'private.messages.booking_id -> bookings': 'delete too',
  'private.messages.extra_id -> extra_work': 'delete too',
  'private.messages.center_id -> centers': 'delete too',
};
async function links(db: Db) {
  const { rows } = await db.query(`select conrelid::regclass || '.' || (select string_agg(attname, ',') from pg_attribute where attrelid = conrelid and attnum = any (conkey)) || ' -> ' || confrelid::regclass as link,
    case when confdeltype in ('a', 'r') then 'refuse' when confdeltype = 'c' then 'delete too' else 'empty the link' end as then from pg_constraint where contype = 'f'`);
  return Object.fromEntries(rows.map((r) => [r.link, r.then])) as typeof LINKS;
}
/** A delete reaches history if one of these five tables follows it, whatever is in between. */
const dangerous = (all: typeof LINKS) => Object.entries(all).filter(([link, then]) => then !== 'refuse' && HISTORY.includes(link.split('.')[0])).map(([link]) => link);

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const test = usePglite(grants);
  const everything = async (b: Bench) => Object.fromEntries(await Promise.all(HISTORY.map(async (t) => [t, JSON.stringify(await b.sql(`select * from ${t} t order by t::text`))])));
  /** A finished visit with extra work and a review, so that all five tables have a row. */
  const fullVisit = async (b: Bench) => {
    const visit = await b.inWorkshop();
    const [{ x }] = await b.as('centerA', `select request_extra_work($1::uuid, 'Brakes', 500) x`, [visit]);
    await b.as('customerA', 'select decide_extra_work($1::uuid, true)', [x]);
    await b.complete(visit, PRICE.a + 500);
    await b.as('customerA', `select add_review($1::uuid, 4::smallint, 'Good')`, [visit]);
    for (const t of HISTORY) expect(await b.count(t), t).toBeGreaterThan(0);
    return visit;
  };
  const archiveCar = (b: Bench, who: Who = 'customerA', car = CARS.a) => b.as(who, 'select archive_car($1::uuid)', [car]);
  const archiveService = (b: Bench, who: Who = 'centerA', service = SERVICES.a) => b.as(who, 'select archive_service($1::uuid)', [service]);

  // ---------- Links ----------
  it('5: every link between tables is the intended one, and none of them reaches history', test(async (b) => {
    const all = await links(b.db);
    expect(all).toEqual(LINKS);
    expect(dangerous(all)).toEqual([]);
  }));
  it('the check above notices a cascade that someone adds later', test(async (b) => {
    await b.sql('alter table reviews drop constraint reviews_center_id_fkey, add constraint reviews_center_id_fkey foreign key (center_id) references centers(id) on delete cascade');
    await b.sql('alter table service_records drop constraint service_records_booking_id_fkey, add constraint service_records_booking_id_fkey foreign key (booking_id) references bookings(id) on delete set null');
    expect(dangerous(await links(b.db)).sort()).toEqual(['reviews.center_id -> centers', 'service_records.booking_id -> bookings']);
  }));
  it('5: even the SQL editor cannot delete an account, center, car, service or booking that has history', test(async (b) => {
    const visit = await fullVisit(b);
    const before = await everything(b);
    for (const [table, id] of [['auth.users', USERS.customerA], ['auth.users', USERS.centerA], ['profiles', USERS.customerA], ['profiles', USERS.centerA], ['centers', CENTERS.a],
      ['cars', CARS.a], ['service_packages', SERVICES.a], ['bookings', visit], ['car_models', MODELS.a], ['brands', 1]] as const) {
      await refused(b.sql(`delete from ${table} where id = $1`, [id]), 'violates foreign key constraint');
    }
    expect(await everything(b)).toEqual(before);
  }));
  it('5: the sign-in service cannot delete any account that has a profile, also without history', test(async (b) => {
    for (const id of Object.values(USERS)) await refused(b.deleteAccount(id), 'violates foreign key constraint');
    expect(await b.count('auth.users')).toBe(6);
  }));
  it('a center that never had a booking can still be removed in the SQL editor, with its settings', test(async (b) => {
    await b.sql('delete from centers where id = $1', [CENTERS.pending]);
    expect([await b.count('service_packages'), await b.count('capacity_windows', `center_id = '${CENTERS.pending}'`)]).toEqual([2, 0]);
  }));

  // ---------- Archiving a car ----------
  it('5: a removed car leaves the garage, and its visits, stamps and review stay', test(async (b) => {
    await fullVisit(b);
    const before = await everything(b);
    await archiveCar(b);
    expect(await everything(b)).toEqual(before);
    expect(await b.as('customerA', 'select 1 from cars where archived_at is null')).toEqual([]);
    expect(await b.as('customerA', 'select archived_at is not null as gone from cars where id = $1', [CARS.a])).toEqual([{ gone: true }]); // so the app can say "Removed car"
    expect(await b.as('centerA', `select b.visit_details -> 'car' ? 'archived_at' as gone, b.visit_details -> 'car' ? 'plate' as plate from bookings b`)).toEqual([{ gone: true, plate: false }]);
    for (const who of ['customerA', 'centerA', 'admin'] as Who[]) {
      expect(await b.as(who, 'select service_name from bookings')).toEqual([{ service_name: 'Oil change' }]);
    }
  }));
  it('a car with an open booking cannot be removed, in any open state', test(async (b) => {
    const NO = 'This car has an open booking. Cancel it first';
    const visit = await b.book();
    await refused(archiveCar(b), NO);                                     // requested
    await b.respond(visit, 'propose', await b.day(9), 'afternoon');
    await refused(archiveCar(b), NO);                                     // a suggested time
    await b.as('customerA', 'select accept_proposal($1::uuid)', [visit]);
    await refused(archiveCar(b), NO);                                     // confirmed
    await b.advance(visit, 'arrived'); await refused(archiveCar(b), NO);
    await b.advance(visit, 'in_progress'); await refused(archiveCar(b), NO);
    expect(await b.count('cars', 'archived_at is not null')).toBe(0);
    await b.complete(visit, PRICE.a);
    await archiveCar(b);
    expect(await b.count('cars', 'archived_at is not null')).toBe(1);
  }));
  it.each(['cancelled', 'rejected', 'expired', 'no_show'])('a booking that is %s does not hold the car', (status) => test(async (b) => {
    const visit = await b.book(); await b.arrange('update bookings set status = $2::booking_status where id = $1', [visit, status]);
    await archiveCar(b);
    expect(await b.count('cars', 'archived_at is not null')).toBe(1);
  })());
  it('a removed car cannot be edited, booked, removed again or given a record', test(async (b) => {
    await archiveCar(b);
    const car = () => b.one('select * from cars where id = $1', [CARS.a]);
    const before = await car();
    expect(await b.as('customerA', `update cars set plate = 'NEW' where id = $1 returning id`, [CARS.a])).toEqual([]);
    await refused(b.book(), 'This car is not in your garage');
    await refused(archiveCar(b), 'This car is not in your garage');
    await refused(b.as('customerA', `insert into service_records (car_id, title, service_date) values ($1, 'Old', '2026-01-01')`, [CARS.a]), 'row-level security');
    expect(await car()).toEqual(before);
    expect([await b.count('bookings'), await b.count('service_records')]).toEqual([0, 0]);
  }));

  // ---------- Archiving a service ----------
  it('5: a service that was booked can be deleted by its center, and the bookings keep it', test(async (b) => {
    await fullVisit(b);
    const before = await everything(b);
    await archiveService(b);
    expect(await everything(b)).toEqual(before);
    const seen = async (who: Who) => [(await b.as(who, 'select 1 from service_packages where id = $1', [SERVICES.a])).length, (await b.as(who, 'select 1 from package_prices where package_id = $1', [SERVICES.a])).length];
    // New customers see neither the service nor its prices. Its center, the admin and who booked it still find it.
    expect({ out: await seen('signedOut'), B: await seen('customerB'), otherCenter: await seen('centerB') }).toEqual({ out: [0, 0], B: [0, 0], otherCenter: [0, 0] });
    expect({ A: await seen('customerA'), center: await seen('centerA'), admin: await seen('admin') }).toEqual({ A: [1, 3], center: [1, 3], admin: [1, 3] });
  }));
  it('a deleted service cannot be edited, priced, booked or deleted again', test(async (b) => {
    await archiveService(b);
    const all = async () => JSON.stringify([await b.sql('select * from service_packages order by id'), await b.sql('select * from package_prices order by 1, 2')]);
    const before = await all();
    expect(await b.as('centerA', `update service_packages set name = 'Back' where id = $1 returning id`, [SERVICES.a])).toEqual([]);
    expect(await b.as('centerA', 'update package_prices set price_egp = 1 where package_id = $1 returning 1', [SERVICES.a])).toEqual([]);
    expect(await b.as('centerA', 'delete from package_prices where package_id = $1 returning 1', [SERVICES.a])).toEqual([]);
    await refused(b.as('centerA', 'insert into package_prices (package_id, car_model_id, price_egp) values ($1, 102, 5)', [SERVICES.a]), 'row-level security');
    await refused(b.as('centerA', `insert into package_prices (package_id, car_model_id, price_egp) values ($1, $2, 5) on conflict (package_id, car_model_id) do update set price_egp = excluded.price_egp`, [SERVICES.a, MODELS.a]), 'row-level security');
    await refused(b.book(), 'Service not found');
    await refused(archiveService(b), 'Service not found');
    expect(await all()).toBe(before);
    expect(await b.count('bookings')).toBe(0);
  }));
  it('a visit that was agreed before goes on to the stamp and the review', test(async (b) => {
    const visit = await b.book(); await b.respond(visit, 'accept');
    const waiting = await b.book('customerB'); // not answered yet
    await archiveService(b);
    await b.advance(visit, 'arrived'); await b.advance(visit, 'in_progress'); await b.complete(visit, PRICE.a);
    await b.as('customerA', 'select add_review($1::uuid, 5::smallint)', [visit]);
    await b.respond(waiting, 'accept');
    expect((await b.booking(waiting)).status).toBe('confirmed');
    expect(await b.one('select title, title_ar, center_name from service_records')).toEqual({ title: 'Oil change', title_ar: 'تغيير زيت', center_name: 'Center A' });
  }));

  // ---------- Who may ----------
  it('only the owner can archive a car or a service', test(async (b) => {
    for (const who of ['customerB', 'centerA', 'centerB', 'admin'] as Who[]) await refused(archiveCar(b, who), 'This car is not in your garage');
    for (const who of ['customerA', 'customerB', 'centerB', 'admin'] as Who[]) await refused(archiveService(b, who), 'Service not found');
    for (const who of ['signedOut', 'service'] as Who[]) {
      await refused(archiveCar(b, who), 'permission denied for function archive_car');
      await refused(archiveService(b, who), 'permission denied for function archive_service');
    }
    expect([await b.count('cars', 'archived_at is not null'), await b.count('service_packages', 'archived_at is not null')]).toEqual([0, 0]);
  }));
  it('nobody writes archived_at or a saved name through the API, nor deletes a car or service', test(async (b) => {
    await fullVisit(b); await b.arrange('update service_packages set archived_at = now() where id = $1', [SERVICES.b]);
    const tables = [...HISTORY, 'cars', 'service_packages'];
    const state = async () => JSON.stringify(await Promise.all(tables.map((t) => b.sql(`select * from ${t} t order by t::text`))));
    const before = await state();
    const writes = ['update cars set archived_at = now()', 'update cars set archived_at = null', 'update service_packages set archived_at = now()', 'update service_packages set archived_at = null',
      ...['service_name', 'service_name_ar'].map((c) => `update bookings set ${c} = 'x'`), ...['title', 'title_ar', 'center_name', 'center_name_ar'].map((c) => `update service_records set ${c} = 'x'`), `update reviews set reviewer_name = 'x'`,
      `insert into cars (owner_id, car_model_id, year, archived_at) values ('${USERS.customerA}', 201, 2020, now())`, `insert into service_packages (center_id, name, archived_at) values ('${CENTERS.a}', 'x', now())`,
      `insert into service_records (car_id, title, service_date, center_name) values ('${CARS.a}', 'x', '2026-01-01', 'Center A')`, 'delete from cars', 'delete from service_packages'];
    for (const who of ['signedOut', 'service', ...Object.keys(USERS)] as Who[]) for (const sql of writes) await refused(b.as(who, sql), 'permission denied for table');
    expect(await state()).toBe(before);
  }));
  it('and if someone grants too much one day, the policies still refuse', test(async (b) => {
    await b.arrange('update service_packages set archived_at = now() where id = $1', [SERVICES.b]);
    await b.sql('grant insert, update, delete on cars, service_packages, service_records, bookings, reviews to authenticated');
    await refused(b.as('customerA', 'update cars set archived_at = now()'), 'row-level security');
    await refused(b.as('centerA', 'update service_packages set archived_at = now()'), 'row-level security');
    expect(await b.as('centerB', 'update service_packages set archived_at = null returning id')).toEqual([]);
    await refused(b.as('customerA', `insert into service_records (car_id, title, service_date, center_name) values ($1, 'x', '2026-01-01', 'Center A')`, [CARS.a]), 'row-level security');
    await b.as('customerA', 'delete from cars'); await b.as('centerA', 'delete from service_packages');
    expect([await b.count('cars'), await b.count('service_packages')]).toEqual([2, 3]);
  }));

  // ---------- Names as they were ----------
  it('a rename or a suspension does not change what is written in the service book', test(async (b) => {
    await b.arrange(`update centers set name_ar = 'مركز أ' where id = $1`, [CENTERS.a]);
    const visit = await b.book();
    await b.as('centerA', `update service_packages set name = 'Full service', name_ar = 'صيانة كاملة' where id = $1`, [SERVICES.a]); // between booking and visit
    await b.respond(visit, 'accept'); await b.advance(visit, 'arrived'); await b.complete(visit, PRICE.a);
    await b.changeCenter({ name: 'New name', name_ar: 'اسم جديد' });
    await b.as('admin', `select admin_set_center_status($1::uuid, 'suspended', 'Test')`, [CENTERS.a]);
    expect(await b.as('customerA', 'select title, title_ar, center_name, center_name_ar, verified from service_records')).toEqual([
      { title: 'Oil change', title_ar: 'تغيير زيت', center_name: 'Center A', center_name_ar: 'مركز أ', verified: true }]);
    expect(await b.as('customerA', 'select service_name, service_name_ar from bookings')).toEqual([{ service_name: 'Oil change', service_name_ar: 'تغيير زيت' }]);
  }));
  it('a booking without a saved name gets the current name on its stamp', test(async (b) => {
    const visit = await b.inWorkshop(); await b.arrange('update bookings set service_name = null, service_name_ar = null');
    await b.complete(visit, PRICE.a);
    expect(await b.one('select title, title_ar from service_records')).toEqual({ title: 'Oil change', title_ar: 'تغيير زيت' });
  }));
  it.each([['Ahmed Fathy Hassan', 'Ahmed'], ['  Mona   Adel ', 'Mona'], ['أحمد فتحي', 'أحمد'], ['Omar\u00a0Said', 'Omar'], ['Sara', 'Sara'], ['', null]])('a review by "%s" shows only %s', (full, first) => test(async (b) => {
    await b.arrange('update profiles set full_name = $2 where id = $1', [USERS.customerA, full]);
    const visit = await b.completed();
    await b.as('customerA', `select add_review($1::uuid, 4::smallint, 'Good')`, [visit]);
    await b.arrange(`update profiles set full_name = 'Someone Else' where id = $1`, [USERS.customerA]);
    await b.as('customerA', `select add_review($1::uuid, 2::smallint, 'Changed')`, [visit]); // changing it keeps the name
    for (const who of ['signedOut', 'customerB'] as Who[]) {
      const [r] = await b.as(who, 'select * from center_reviews($1::uuid)', [CENTERS.a]);
      expect(Object.keys(r)).toEqual(['id', 'center_id', 'rating', 'comment', 'created_at', 'reviewer_name']);
      expect(r).toMatchObject({ rating: 2, reviewer_name: first });
    }
  })());

  // ---------- Arabic ----------
  it('10: the four Arabic texts can be saved and read', test(async (b) => {
    await b.sql(`update centers set address_ar = 'ش ١' where id = $1`, [CENTERS.a]);
    await b.as('centerA', `update service_packages set description = 'Oil', description_ar = 'زيت' where id = $1`, [SERVICES.a]);
    await b.as('centerA', `update package_prices set includes = 'Filter', includes_ar = 'فلتر' where package_id = $1`, [SERVICES.a]);
    await b.as('customerA', `insert into service_records (car_id, title, title_ar, service_date) values ($1, 'Oil', 'زيت', '2026-01-01')`, [CARS.a]);
    expect(await b.as('signedOut', `select c.address_ar, s.description_ar, p.includes_ar from centers c join service_packages s on s.center_id = c.id join package_prices p on p.package_id = s.id where c.id = $1 limit 1`, [CENTERS.a]))
      .toEqual([{ address_ar: 'ش ١', description_ar: 'زيت', includes_ar: 'فلتر' }]);
    expect(await b.as('customerA', 'select title_ar from service_records')).toEqual([{ title_ar: 'زيت' }]);
  }));
  it('10: a translation goes when its English text changes, and stays when anything else does', test(async (b) => {
    await b.arrange(`update centers set address_ar = 'ع'`); await b.arrange(`update service_packages set description_ar = 'ع'`); await b.arrange(`update package_prices set includes_ar = 'ع'`);
    const now = async () => Object.values(await b.one(`select c.address_ar, s.description_ar, p.includes_ar from centers c join service_packages s on s.center_id = c.id join package_prices p on p.package_id = s.id and p.car_model_id = $2 where c.id = $1`, [CENTERS.a, MODELS.a]));
    await b.changeCenter({ phone: '02 0000 0002' }); await b.as('centerA', `update service_packages set name = 'x'`); await b.as('centerA', 'update package_prices set price_egp = 5');
    expect(await now()).toEqual(['ع', 'ع', 'ع']);
    await b.changeCenter({ address: 'new' }); await b.as('centerA', `update service_packages set description = 'new'`); await b.as('centerA', `update package_prices set includes = 'new'`);
    expect(await now()).toEqual([null, null, null]);
    await b.sql(`update centers set address = 'newer', address_ar = 'أجدد' where id = $1`, [CENTERS.a]);
    expect((await now())[0]).toBe('أجدد');
  }));
});

// ---------- Rows from before 05 ----------
describe.each(GRANTS)('rows that existed before 05, with the %s default grants', (grants) => {
  let db: PGlite;
  const one = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;
  let before: unknown[];
  const kept = async () => [await one('select id, updated_at::text, status from bookings order by id'), await one('select id, rating_avg, rating_count from centers order by id'),
    await one('select count(*)::int n from booking_events'), await one('select id, title, center_id, booking_id from service_records order by id'), await one('select id, rating, comment from reviews order by id')];
  const id = (n: number) => `00000000-0000-4000-8000-0000000007${String(n).padStart(2, '0')}`;
  beforeAll(async () => {
    db = await PGlite.create({ extensions: { pgcrypto } });
    await prepare(db, grants, 4);
    const booking = (n: number, status: string) => `insert into bookings (id, customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, updated_at) values
      ('${id(n)}', '${USERS.customerA}', '${CARS.a}', '${CENTERS.a}', '${SERVICES.a}', '2026-01-0${n}', 'morning', '${status}', 100, '2026-01-01');`;
    const record = (n: number, title: string, center = `'${CENTERS.a}'`) => `insert into service_records (id, car_id, booking_id, center_id, title, service_date, verified) values ('${id(n + 10)}', '${CARS.a}', '${id(n)}', ${center}, '${title}', '2026-01-0${n}', true);`;
    await db.exec(`set session_replication_role = replica;
      ${booking(1, 'completed')} ${record(1, 'Oil change')}
      ${booking(2, 'completed')} ${record(2, 'Old name of the service')}
      ${booking(3, 'confirmed')}
      ${booking(4, 'completed')} ${record(4, 'Oil change', 'null')}
      insert into service_records (id, car_id, title, service_date) values ('${id(20)}', '${CARS.a}', 'Oil change', '2025-01-01');
      insert into reviews (id, booking_id, center_id, customer_id, rating, comment) values ('${id(21)}', '${id(1)}', '${CENTERS.a}', '${USERS.customerA}', 4, 'Good'), ('${id(22)}', '${id(2)}', '${CENTERS.a}', '${USERS.customerB}', 4, null);
      update profiles set full_name = '' where id = '${USERS.customerB}';
      update centers set name_ar = 'مركز أ', rating_avg = 4, rating_count = 2 where id = '${CENTERS.a}';
      set session_replication_role = origin;`);
    before = await kept();
    await runAsOwner(db, readMigration(FILE));
  }, 60_000);
  afterAll(async () => { await db?.close(); });

  it('get their names where they are known, and stay empty where they are not', async () => {
    expect(await one('select service_name n, service_name_ar a from bookings order by id')).toEqual([
      { n: 'Oil change', a: 'تغيير زيت' }, { n: 'Old name of the service', a: null }, { n: 'Oil change', a: 'تغيير زيت' }, { n: 'Oil change', a: 'تغيير زيت' }]);
    expect(await one('select title t, title_ar ta, center_name c, center_name_ar ca from service_records order by id')).toEqual([
      { t: 'Oil change', ta: 'تغيير زيت', c: 'Center A', ca: 'مركز أ' }, { t: 'Old name of the service', ta: null, c: 'Center A', ca: 'مركز أ' },
      { t: 'Oil change', ta: 'تغيير زيت', c: null, ca: null }, // its center is gone
      { t: 'Oil change', ta: null, c: null, ca: null }]);      // written by the owner
    expect(await one('select reviewer_name r from reviews order by id')).toEqual([{ r: 'Customer' }, { r: null }]);
  });
  it('and nothing else about them changed', async () => { expect(await kept()).toEqual(before); });
});

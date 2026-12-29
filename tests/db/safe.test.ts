// What the database already protects. These must stay green in every batch.
import { describe, expect, it } from 'vitest';
import { CARS, CENTERS, GRANTS, MODELS, PRICE, SERVICES, USERS, migrationFiles, saveCenter, type Bench, type User, type Who } from './bench';
import { usePglite } from './pglite';

const PRIVATE = ['profiles', 'cars', 'bookings', 'booking_events', 'extra_work', 'service_records'];

it('starts with the three original migrations, in order', () => {
  expect(migrationFiles().slice(0, 3)).toEqual(['20261220000001_schema.sql', '20261220000002_logic_and_security.sql', '20261220000003_catalog_seed.sql']);
});

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const test = usePglite(grants);

  it('runs on the same major Postgres version as Supabase', test(async (b) => {
    expect((await b.one('show server_version')).server_version).toMatch(/^17\./);
  }));

  it('really becomes another database role, so row level security applies', test(async (b) => {
    const me = 'select current_user::text as role, auth.uid() as uid, (select rolsuper or rolbypassrls from pg_roles where rolname = current_user) as skips';
    expect(await b.as('customerA', me)).toEqual([{ role: 'authenticated', uid: USERS.customerA, skips: false }]);
    expect(await b.as('admin', me)).toEqual([{ role: 'authenticated', uid: USERS.admin, skips: false }]);
    expect(await b.as('signedOut', me)).toEqual([{ role: 'anon', uid: null, skips: false }]);
    expect(await b.as('service', me)).toEqual([{ role: 'service_role', uid: null, skips: true }]);
    expect((await b.sql(me))[0]).toMatchObject({ uid: null, skips: true }); // and it goes back afterwards

    // The same question gets a different answer from each role. The bench opens the tables for this test only:
    // the rule on cars also looks in bookings, so reading cars needs both.
    await b.sql('grant select on cars, bookings, centers to anon, authenticated, service_role');
    const ids = async (who: Who) => (await b.as(who, 'select id from cars order by id')).map((r) => r.id);
    expect(await ids('service')).toEqual([CARS.a, CARS.b]);
    expect(await ids('customerA')).toEqual([CARS.a]);
    expect(await ids('customerB')).toEqual([CARS.b]);
    expect(await ids('signedOut')).toEqual([]);
    // Without row level security the same person sees everything, so it is what hides the rest.
    await b.sql('alter table cars disable row level security');
    expect(await ids('customerA')).toEqual([CARS.a, CARS.b]);
  }));

  it('has row level security on every table', test(async (b) => {
    expect(await b.sql(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`)).toEqual([]);
  }));

  it('has one version of each function', test(async (b) => {
    // Changing the parameters of a function adds a second one, and the old one stays callable (N1).
    expect(await b.sql(`select proname from pg_proc p where pronamespace::regnamespace::text in ('public', 'private')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') group by proname having count(*) > 1`)).toEqual([]);
  }));

  it('does not let strangers read cars, bookings, profiles or service books', test(async (b) => {
    const visit = await b.inWorkshop();
    await b.as('centerA', `select request_extra_work($1::uuid, 'Brakes', 500)`, [visit]);
    await b.arrange(`update extra_work set status = 'approved'`);
    await b.complete(visit, PRICE.a);
    const mine: Record<string, string> = {
      profiles: `id = '${USERS.customerA}'`, cars: `id = '${CARS.a}'`, bookings: `id = '${visit}'`,
      booking_events: `booking_id = '${visit}'`, extra_work: `booking_id = '${visit}'`, service_records: `car_id = '${CARS.a}'`,
    };
    for (const table of PRIVATE) {
      const sql = `select * from ${table} where ${mine[table]}`;
      expect((await b.sql(sql)).length, `${table} has something to steal`).toBeGreaterThan(0);
      for (const who of ['signedOut', 'customerB', 'centerB', 'pendingCenter'] as Who[]) {
        expect(await b.attack(who, sql), `${who} reads ${table}`).toEqual([]);
      }
      // The right people do see it, so the empty answers above mean something. A person and a car only show themselves to their owner: see privacy.test.ts.
      for (const who of (['profiles', 'cars'].includes(table) ? ['customerA'] : ['customerA', 'centerA', 'admin']) as Who[]) expect((await b.as(who, sql)).length, `${who} reads ${table}`).toBeGreaterThan(0);
    }
  }));

  it('does not let strangers change someone else\'s car, booking or prices', test(async (b) => {
    const asked = await b.book(); // still waiting for an answer
    const visit = await b.book('customerA', { win: 'afternoon' });
    await b.respond(visit, 'accept'); await b.advance(visit, 'arrived');
    await b.as('centerA', `select request_extra_work($1::uuid, 'Brakes', 500)`, [visit]);
    const { id: extra } = await b.one('select id from extra_work');
    const state = async () => JSON.stringify([await b.sql('select * from cars order by id'), await b.sql('select * from bookings order by id'), await b.sql('select * from booking_events order by id'),
      await b.sql('select * from extra_work'), await b.sql('select * from service_records'), await b.sql('select * from reviews'), await b.sql('select * from package_prices order by 1, 2')]);
    const before = await state();
    for (const who of ['signedOut', 'customerB', 'centerB'] as Who[]) {
      await b.attack(who, `update cars set plate = 'STOLEN' where id = $1`, [CARS.a]);
      await b.attack(who, 'delete from cars where id = $1', [CARS.a]);
      await b.attack(who, `update bookings set status = 'cancelled', quoted_price_egp = 1 where id = $1`, [asked]);
      await b.attack(who, 'delete from bookings where id = $1', [asked]);
      await b.attack(who, 'select cancel_booking($1::uuid)', [asked]);
      await b.attack(who, 'select accept_proposal($1::uuid)', [asked]);
      await b.attack(who, 'select decide_extra_work($1::uuid, true)', [extra]);
      await b.attack(who, 'select add_review($1::uuid, 1::smallint)', [visit]);
      await b.attack(who, `select center_respond($1::uuid, 'accept')`, [asked]);
      await b.attack(who, `select advance_booking($1::uuid, 'in_progress')`, [visit]);
      await b.attack(who, `select request_extra_work($1::uuid, 'More', 100)`, [visit]);
      await b.attack(who, 'select complete_booking($1::uuid, 1, 1, true)', [visit]);
      await b.attack(who, 'update package_prices set price_egp = 1 where package_id = $1', [SERVICES.a]);
      await b.attack(who, `select create_booking($1::uuid, $2::uuid, $3::uuid, $4::date, 'dropoff', $5::int)`, [CARS.a, CENTERS.a, SERVICES.a, await b.day(), PRICE.a]);
    }
    expect(await state()).toBe(before);
  }));

  it('does not let customers skip the functions', test(async (b) => {
    const asked = await b.book();
    await b.attack('customerA', `update bookings set status = 'completed', quoted_price_egp = 1 where id = $1`, [asked]);
    expect(await b.booking(asked)).toMatchObject({ status: 'requested', quoted_price_egp: PRICE.a });
    await b.attack('customerA', `insert into service_records (car_id, title, service_date, verified) values ($1, 'Fake stamp', '2026-01-01', true)`, [CARS.a]);
    expect(await b.count('service_records')).toBe(0);
  }));

  it('does not let anyone make themselves admin', test(async (b) => {
    await b.sql(`insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'evil@test.local', '{"full_name":"Evil","role":"admin"}')`);
    for (const who of ['signedOut', 'customerA', 'centerA'] as Who[]) {
      await b.attack(who, `update profiles set role = 'admin'`);
      await b.attack(who, `insert into profiles (id, role) values ('${USERS.customerA}', 'admin') on conflict (id) do update set role = 'admin'`);
    }
    expect(await b.sql(`select id from profiles where role = 'admin'`)).toEqual([{ id: USERS.admin }]);
  }));

  it('does not let anyone clear their missed visits, approve their center or change its plan', test(async (b) => {
    await b.arrange(`update profiles set no_show_count = 2 where id = $1`, [USERS.customerA]);
    await b.attack('customerA', 'update profiles set no_show_count = 0, last_no_show_at = null');
    expect(await b.one('select no_show_count from profiles where id = $1', [USERS.customerA])).toEqual({ no_show_count: 2 });
    await b.attack('pendingCenter', `update centers set status = 'approved'`);
    await b.attack('pendingCenter', `update center_billing set plan = 'pro', trial_ends_on = '2099-01-01', monthly_fee_egp = 0`);
    expect(await b.one('select c.status, b.plan, b.monthly_fee_egp, b.trial_ends_on from centers c join center_billing b on b.center_id = c.id where c.id = $1', [CENTERS.pending]))
      .toEqual({ status: 'pending', plan: 'trial', monthly_fee_egp: 800, trial_ends_on: null });
  }));

  it('updates the rating from a real review', test(async (b) => {
    const visit = await b.completed();
    await b.as('customerA', 'select add_review($1::uuid, 4::smallint)', [visit]);
    expect(await b.one('select rating_avg::float as avg, rating_count as n from centers where id = $1', [CENTERS.a])).toEqual({ avg: 4, n: 1 });
  }));

  // ---------- Closed by 04. Each was a KNOWN HOLE before (the number is the one in the plan) ----------
  // The right person is tested too, so none of these passes only because a table is closed to everyone.
  const EVERYONE: Who[] = ['signedOut', 'customerA', 'customerB', 'centerA', 'centerB', 'pendingCenter', 'admin'];
  const refused = (p: Promise<unknown>, why: string | RegExp) => expect(p).rejects.toThrow(why);

  it('1: make_admin works in the SQL editor, says who, and can run twice', test(async (b) => {
    for (let i = 0; i < 2; i++) expect(await b.sql(`select private.make_admin(' Customer-B@test.local ') r`)).toEqual([{ r: 'customer-b@test.local: admin' }]);
    expect(await b.count('profiles', `role = 'admin'`)).toBe(2);
    await refused(b.as('customerB', 'select * from platform_stats()'), 'Not allowed'); // not with a password alone
    expect((await b.asUser(USERS.customerB, 'select * from platform_stats()', [], { aal: 'aal2' }))[0].customers).toBe(1); // and with two steps it is a real admin
    for (const email of ['nobody@test.local', '', null]) await refused(b.sql('select private.make_admin($1::text)', [email]), 'No account uses this email');
    for (const who of [...EVERYONE, 'service'] as Who[]) await refused(b.as(who, `select private.make_admin('customer-a@test.local')`), /^permission denied for (schema private|function make_admin)$/);
  }));

  it('1: the SQL editor can approve a center, and only an admin can through the API', test(async (b) => {
    const status = async () => (await b.one('select status from centers where id = $1', [CENTERS.pending])).status;
    await b.sql(`update centers set status = 'approved' where id = $1`, [CENTERS.pending]);
    expect(await status()).toBe('approved');
    const set = (who: Who, to: string, id = CENTERS.pending) => b.as(who, `select admin_set_center_status($1::uuid, $2::center_status, 'Test')`, [id, to]);
    for (const to of ['suspended', 'approved']) { await set('admin', to); expect(await status()).toBe(to); }
    await refused(set('admin', 'approved', CARS.a), 'Center not found');
    for (const who of ['customerA', 'centerA', 'pendingCenter'] as Who[]) await refused(set(who, 'suspended'), 'Not allowed');
    await refused(set('signedOut', 'suspended'), 'permission denied for function');
    expect(await status()).toBe('approved');
  }));

  it('2: every page can read its tables, for every kind of user, and no policy loops', test(async (b) => {
    const visit = await b.completed();
    await b.as('customerA', 'select add_review($1::uuid, 4::smallint)', [visit]);
    const PUBLIC = ['brands', 'car_models', 'center_brands', 'service_packages', 'package_prices', 'capacity_windows'];
    const SIGNED_IN = ['profiles', 'capacity_blocks', 'cars', 'bookings', 'booking_events', 'extra_work', 'service_records', 'reviews'];
    for (const who of EVERYONE) {
      for (const t of PUBLIC) expect((await b.as(who, `select * from ${t}`)).length, `${who} ${t}`).toBeGreaterThan(0);
      expect((await b.as(who, 'select id, name, status, rating_avg from centers')).length).toBeGreaterThan(1);
      for (const t of SIGNED_IN) {
        if (who === 'signedOut') await refused(b.as(who, `select * from ${t}`), `permission denied for table ${t}`);
        else await b.as(who, `select * from ${t}`);
      }
    }
    for (const t of ['bookings', 'booking_events', 'service_records', 'reviews']) {
      expect((await b.as('admin', `select * from ${t}`)).length, `admin ${t}`).toBe(await b.count(t));
    }
  }));

  it('3: nobody can call the internal functions', test(async (b) => {
    const booking = await b.book();
    await b.arrange(`update bookings set expires_at = now() - interval '1 hour'`);
    for (const who of [...EVERYONE, 'service'] as Who[]) {
      await refused(b.as(who, `select private.log_event($1::uuid, 'confirmed', 'FORGED', 'center')`, [booking]), /^permission denied for (schema private|function log_event)$/);
      await refused(b.as(who, 'select private.expire_requests()'), /^permission denied for (schema private|function expire_requests)$/);
    }
    // The scheduled job can. Twice still gives one event.
    expect(await b.sql('select private.expire_requests() n')).toEqual([{ n: 1 }]);
    expect(await b.sql('select private.expire_requests() n')).toEqual([{ n: 0 }]);
    expect(await b.count('booking_events', `status = 'expired'`)).toBe(1);
  }));

  it('3: free spots are for people who are signed in, and only for centers they can see', test(async (b) => {
    const spots = async (who: Who, center: string) => (await b.as(who, `select total, free from free_spots($1::uuid, $2::date, $2::date) where win = 'morning'`, [center, await b.day()]))[0];
    await refused(spots('signedOut', CENTERS.a), 'permission denied for function free_spots');
    expect(await spots('customerA', CENTERS.a)).toEqual({ total: 2, free: 2 });
    expect(await spots('customerA', CENTERS.pending)).toBeUndefined();
    expect(await spots('pendingCenter', CENTERS.pending)).toEqual({ total: 2, free: 2 });
  }));

  it('4: a center cannot change its rating, by grant and by trigger, and a review still does', test(async (b) => {
    const fake = () => b.as('centerA', 'update centers set rating_avg = 5, rating_count = 999 where id = $1', [CENTERS.a]);
    await refused(fake(), 'permission denied for table centers');
    await b.sql('grant update on centers, profiles to authenticated'); // as if someone granted too much one day
    await fake(); // no policy lets it reach a row
    expect(await b.one('select rating_count n from centers where id = $1', [CENTERS.a])).toEqual({ n: 0 });
    await b.sql('create policy "by mistake" on centers for all to authenticated using (true) with check (true)');
    await refused(fake(), 'Not allowed');
    for (const set of [`status = 'suspended'`, `owner_id = '${USERS.centerB}'`]) {
      await refused(b.as('centerA', `update centers set ${set} where id = $1`, [CENTERS.a]), 'Not allowed');
    }
    for (const set of [`role = 'admin'`, 'no_show_count = 5', 'last_no_show_at = now()']) await refused(b.as('customerA', `update profiles set ${set} where id = $1`, [USERS.customerA]), 'Not allowed');
    const visit = await b.completed();
    await b.as('customerA', 'select add_review($1::uuid, 3::smallint)', [visit]);
    expect(await b.one('select rating_avg::float as avg, rating_count as n from centers where id = $1', [CENTERS.a])).toEqual({ avg: 3, n: 1 });
  }));

  it('4: only a center account creates a center, for itself, and never chooses its fee or status', test(async (b) => {
    const mine = { name: 'New center', area: 'Nozha', address: '9 Test St', phone: '01000000009', opens_at: '09:00', closes_at: '19:00', closed_days: [5], response_hours: 2, brand_ids: [1] };
    const create = (who: Who) => saveCenter((sql, params) => b.as(who, sql, params), mine);
    const insert = (who: User, columns = '', values = '', owner = USERS[who]) =>
      b.as(who, `insert into centers (owner_id, name, area, address, phone${columns}) values ($1, 'New center', 'Nozha', '9 Test St', '01000000009'${values}) returning id`, [owner]);
    await b.sql('delete from centers where id = $1', [CENTERS.pending]); // one center for each owner
    for (const who of ['customerA', 'admin'] as Who[]) await refused(create(who), 'Not allowed');
    await refused(create('signedOut'), 'permission denied for function create_center');
    await refused(create('centerA'), 'This account already has a center');
    expect(await create('pendingCenter')).toHaveLength(1);
    expect(await b.one(`select status, owner_id, plan, monthly_fee_egp as fee, trial_ends_on, rating_count as n from centers join center_billing on center_id = id where name = 'New center'`))
      .toEqual({ status: 'pending', owner_id: USERS.pendingCenter, plan: 'trial', fee: 800, trial_ends_on: null, n: 0 });
    // Not past the function either
    await b.sql(`delete from centers where name = 'New center'`);
    await refused(insert('pendingCenter'), 'permission denied for table centers');
    await b.sql('grant insert on centers to authenticated');
    await refused(insert('pendingCenter'), 'row-level security');
    await b.sql('create policy "by mistake" on centers for insert to authenticated with check (true)');
    for (const [c, v] of [['status', `'approved'`], ['rating_avg', '5'], ['rating_count', '9']]) await refused(insert('pendingCenter', `, ${c}`, `, ${v}`), 'Not allowed');
  }));

  it('4: a record added by hand cannot name a center, a booking or a stamp', test(async (b) => {
    const add = (extra = '', value = '') => b.as('customerA', `insert into service_records (car_id, title, service_date${extra}) values ($1, 'Old service', '2026-01-01'${value})`, [CARS.a]);
    await add();
    expect(await b.as('customerA', 'select title, verified, center_id from service_records')).toEqual([{ title: 'Old service', verified: false, center_id: null }]);
    const booking = await b.book();
    const forged = [['center_id', `'${CENTERS.b}'`], ['booking_id', `'${booking}'`], ['verified', 'true']];
    for (const [c, v] of forged) await refused(add(`, ${c}`, `, ${v}`), 'permission denied for table service_records');
    await b.sql('grant insert on service_records to authenticated');
    for (const [c, v] of forged) await refused(add(`, ${c}`, `, ${v}`), 'row-level security');
    // One that was forged before 04 is not shown (06 would have listed it, so its check goes for this test only) to the center it names.
    await b.sql('alter table service_records drop constraint service_records_stamp');
    await b.arrange(`insert into service_records (car_id, center_id, title, service_date) values ($1, $2, 'Never happened', '2026-01-01')`, [CARS.a, CENTERS.b]);
    expect(await b.as('centerB', 'select * from service_records')).toEqual([]);
  }));

  it('4: only the owner and the admin read the plan, trial date and fee', test(async (b) => {
    await b.book();
    for (const who of EVERYONE) for (const t of ['center_billing', 'center_payments']) await refused(b.as(who, `select * from ${t}`), `permission denied for table ${t}`);
    const plans = async (who: Who) => (await b.as(who, 'select * from center_plans()')).map((p) => p.center_id).sort();
    expect(await plans('customerA')).toEqual([]);
    expect(await plans('centerA')).toEqual([CENTERS.a]);
    expect(await plans('admin')).toEqual([CENTERS.a, CENTERS.b, CENTERS.pending]);
    expect((await b.as('centerA', 'select plan, monthly_fee_egp as fee from center_plans()'))[0]).toEqual({ plan: 'trial', fee: 800 });
    await refused(plans('signedOut'), 'permission denied for function center_plans');
  }));

  it('4: a center that is not approved shows nothing to others, and everything to its owner and the admin', test(async (b) => {
    const parts = { centers: 'id', center_brands: 'center_id', service_packages: 'center_id', capacity_windows: 'center_id' };
    for (const status of ['pending', 'rejected', 'suspended']) {
      await b.arrange('update centers set status = $1::center_status where id = $2', [status, CENTERS.pending]);
      const sees = async (who: Who) => [
        ...await Promise.resolve().then(async () => { const n = []; for (const [t, c] of Object.entries(parts)) n.push((await b.as(who, `select ${c} from ${t} where ${c} = $1`, [CENTERS.pending])).length); return n; }),
        (await b.as(who, 'select price_egp from package_prices where package_id = $1', [SERVICES.pending])).length,
      ];
      for (const who of ['signedOut', 'customerA', 'centerA'] as Who[]) expect(await sees(who), `${who} ${status}`).toEqual([0, 0, 0, 0, 0]);
      for (const who of ['pendingCenter', 'admin'] as Who[]) expect(await sees(who), `${who} ${status}`).toEqual([1, 3, 1, 21, 3]);
    }
    expect(await b.as('signedOut', 'select price_egp from package_prices where package_id = $1', [SERVICES.a])).toHaveLength(3);
  }));

  it('4: reviews do not say who wrote them, or for which booking', test(async (b) => {
    const visit = await b.completed();
    await b.as('customerA', `select add_review($1::uuid, 4::smallint, 'Good')`, [visit]);
    for (const who of ['signedOut', 'customerB', 'centerB'] as Who[]) {
      const [r] = await b.as(who, 'select * from center_reviews($1::uuid)', [CENTERS.a]);
      expect(Object.keys(r)).toEqual(['id', 'center_id', 'rating', 'comment', 'created_at', 'reviewer_name']); // the first name only: see history.test.ts
      expect(await b.attack(who, 'select customer_id, booking_id from reviews')).toEqual([]);
    }
    // The two sides of the booking still find it, which is what "reviewed" on a booking needs.
    for (const who of ['customerA', 'centerA'] as Who[]) expect(await b.as(who, 'select booking_id from reviews')).toEqual([{ booking_id: visit }]);
    await b.arrange(`update centers set status = 'suspended' where id = $1`, [CENTERS.a]);
    expect(await b.as('customerB', 'select * from center_reviews($1::uuid)', [CENTERS.a])).toEqual([]);
    expect(await b.as('customerA', 'select * from center_reviews($1::uuid)', [CENTERS.a])).toHaveLength(1);
  }));

  it('4: a past customer still sees a suspended center, through a booking or only a stamp', test(async (b) => {
    await b.completed();
    await b.book('customerB', { center: 'b' });
    await b.arrange(`update centers set status = 'suspended'`);
    const names = async (who: Who) => (await b.as(who, 'select name from centers order by name')).map((c) => c.name);
    expect([await names('customerA'), await names('customerB'), await names('signedOut')]).toEqual([['Center A'], ['Center B'], []]);
    expect(await b.as('customerA', 'select r.verified, c.name from service_records r left join centers c on c.id = r.center_id')).toEqual([{ verified: true, name: 'Center A' }]);
    await b.arrange('delete from bookings where customer_id = $1', [USERS.customerA]);
    expect(await names('customerA')).toEqual(['Center A']);
  }));

  it('N15: nobody changes the car list through the API, so prices cannot vanish with a brand', test(async (b) => {
    const prices = `car_model_id = ${MODELS.unused}`;
    for (const who of EVERYONE) for (const t of ['brands', 'car_models']) {
      expect((await b.as(who, `select id from ${t}`)).length).toBeGreaterThan(10);
      for (const sql of [`delete from ${t}`, `update ${t} set name = 'x'`]) await refused(b.as(who, sql), `permission denied for table ${t}`);
    }
    expect(await b.count('package_prices', prices)).toBe(3);
  }));

  // ---------- Every direct write of the app (F.1): the right person can, the others cannot ----------
  type Write = [name: string, table: string, right: User, sql: (b: Bench) => Promise<[string, unknown[]]>, works: (b: Bench) => Promise<unknown>, result: unknown];
  const has = (table: string, where: string) => (b: Bench) => b.count(table, where);
  const q = (sql: string, ...params: unknown[]) => async (): Promise<[string, unknown[]]> => [sql, params];
  const centerForm = (change: Record<string, unknown>) => () => saveCenter(async (sql, params): Promise<[string, unknown[]]> => [sql, params],
    { name: 'New name', name_ar: 'ج', area: 'Maadi', address: 'x', lat: 30, lng: 31, phone: '16000', opens_at: '08:00', closes_at: '20:00', closed_days: [5], response_hours: 3, brand_ids: [1], ...change });
  const newDay = "'2030-01-01'";
  const WRITES: Write[] = [
    ['updateProfile', 'profiles', 'customerA', q(`update profiles set full_name = 'New name', phone = '01000000010' where id = $1`, USERS.customerA), has('profiles', "full_name = 'New name'"), 1],
    ['saveCenter, edit', 'centers', 'centerA', centerForm({ id: CENTERS.a }), has('centers', "name = 'New name'"), 1],
    ['saveCenter, new', 'centers', 'pendingCenter', async (b) => { await b.arrange('delete from centers where id = $1', [CENTERS.pending]); return centerForm({})(); }, has('centers', "name = 'New name'"), 1],
    ['saveCenter, its brands', 'center_brands', 'centerA', centerForm({ id: CENTERS.a, brand_ids: [5] }), has('center_brands', `center_id = '${CENTERS.a}' and brand_id = 5`), 1],
    ['savePackage, new', 'service_packages', 'centerA', q(`insert into service_packages (center_id, name, name_ar, kind, description, duration_min, active) values ($1, 'New service', null, 'oil', null, 30, true)`, CENTERS.a), has('service_packages', "name = 'New service'"), 1],
    ['savePackage, edit', 'service_packages', 'centerA', q(`update service_packages set name = 'New service', name_ar = null, kind = 'oil', description = null, duration_min = 30, active = false where id = $1`, SERVICES.a), has('service_packages', "name = 'New service'"), 1],
    ['deletePackage', 'service_packages', 'centerA', q('select archive_service($1::uuid)', SERVICES.a), has('service_packages', `id = '${SERVICES.a}' and archived_at is null`), 0],
    ['savePrice', 'package_prices', 'centerA', q(`insert into package_prices (package_id, car_model_id, price_egp, updated_at) values ($1, $2, 777, now())
      on conflict (package_id, car_model_id) do update set package_id = excluded.package_id, car_model_id = excluded.car_model_id, price_egp = excluded.price_egp, updated_at = excluded.updated_at`, SERVICES.a, MODELS.a), has('package_prices', 'price_egp = 777'), 1],
    ['deletePrice', 'package_prices', 'centerA', q('delete from package_prices where package_id = $1', SERVICES.a), has('package_prices', `package_id = '${SERVICES.a}'`), 0],
    ['saveWindow, first ones', 'capacity_windows', 'centerA', async (b) => { await b.arrange('delete from capacity_windows where center_id = $1', [CENTERS.a]); return [`insert into capacity_windows (center_id, weekday, win, slots) values ($1, 1, 'morning', 9)`, [CENTERS.a]]; }, has('capacity_windows', 'slots = 9'), 1],
    ['saveWindow, edit', 'capacity_windows', 'centerA', q(`insert into capacity_windows (center_id, weekday, win, slots) values ($1, 1, 'morning', 9)
      on conflict (center_id, weekday, win) do update set center_id = excluded.center_id, weekday = excluded.weekday, win = excluded.win, slots = excluded.slots`, CENTERS.a), has('capacity_windows', 'slots = 9'), 1],
    ['addBlock', 'capacity_blocks', 'centerA', q(`insert into capacity_blocks (center_id, day, win, slots, reason) values ($1, ${newDay}, null, 0, 'Holiday')`, CENTERS.a), has('capacity_blocks', 'true'), 1],
    ['removeBlock', 'capacity_blocks', 'centerA', async (b) => { await b.arrange(`insert into capacity_blocks (center_id, day, slots) values ($1, ${newDay}, 0)`, [CENTERS.a]); return ['delete from capacity_blocks where center_id = $1', [CENTERS.a]]; }, has('capacity_blocks', 'true'), 0],
    ['saveCar, new', 'cars', 'customerA', q('insert into cars (owner_id, car_model_id, year, plate, current_mileage, nickname) values ($1, 101, 2020, null, 5, null)', USERS.customerA), has('cars', 'current_mileage = 5'), 1],
    ['saveCar, edit', 'cars', 'customerA', q(`update cars set car_model_id = 101, year = 2020, plate = 'N 1', current_mileage = 5, nickname = 'x' where id = $1`, CARS.a), has('cars', 'current_mileage = 5'), 1],
    ['deleteCar', 'cars', 'customerA', q('select archive_car($1::uuid)', CARS.a), has('cars', `id = '${CARS.a}' and archived_at is null`), 0],
    ['addManualRecord', 'service_records', 'customerA', q(`insert into service_records (car_id, title, service_date, mileage, price_egp, next_service_date, next_service_km, notes) values ($1, 'Old', '2026-01-01', 1, 1, null, null, null)`, CARS.a), has('service_records', "title = 'Old'"), 1],
  ];
  it.each(WRITES)('F.1 %s: the right person can, everyone else cannot', (_name, table, right, sql, works, result) => test(async (b) => {
    const [text, params] = await sql(b);
    const rows = async () => JSON.stringify(await b.sql(`select * from ${table} t order by t::text`));
    const before = await rows();
    for (const who of EVERYONE.filter((w) => w !== right)) {
      await b.attack(who, text, params);
      expect(await rows(), who).toBe(before);
    }
    await b.as(right, text, params);
    expect(await works(b)).toBe(result);
  })());

  it('moving a price or a window to another center is refused', test(async (b) => {
    await refused(b.as('centerA', 'update package_prices set package_id = $1 where package_id = $2 and car_model_id = $3', [SERVICES.b, SERVICES.a, MODELS.a]), 'row-level security');
    await refused(b.as('centerA', 'update capacity_windows set center_id = $1 where center_id = $2', [CENTERS.b, CENTERS.a]), 'row-level security');
    for (const [t, col, to] of [['cars', 'owner_id', USERS.customerB], ['service_packages', 'center_id', CENTERS.b], ['centers', 'owner_id', USERS.centerB]]) {
      for (const who of ['customerA', 'centerA'] as Who[]) await refused(b.as(who, `update ${t} set ${col} = $1`, [to]), `permission denied for table ${t}`);
    }
  }));

  // ---------- Every function still runs from start to finish after moving the helpers ----------
  it('a full visit works, from sign-up to the review', test(async (b) => {
    const [owner, driver] = ['00000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000902'];
    // The sign-in service has no rights on our tables. The trigger makes the profile.
    await b.signUp(owner, 'new-center@test.local', { full_name: 'New owner', phone: '01000000901', role: 'center' });
    await b.signUp(driver, 'new-driver@test.local', { full_name: 'New driver', phone: '01000000902', role: 'customer' });
    expect(await b.sql('select full_name, phone, role from profiles where id = any($1::uuid[]) order by id', [[owner, driver]])).toEqual([
      { full_name: 'New owner', phone: '01000000901', role: 'center' }, { full_name: 'New driver', phone: '01000000902', role: 'customer' }]);
    const me = { center: owner, driver }; const as = (who: keyof typeof me, sql: string, params: unknown[] = []) => b.asUser(me[who], sql, params);

    const [{ id: center }] = await saveCenter((sql, params) => as('center', sql, params), { name: 'Fresh', area: 'Nozha', address: '1 St', phone: '01000000901', opens_at: '09:00', closes_at: '19:00', closed_days: [], response_hours: 3, brand_ids: [2] });
    await as('center', `update capacity_windows set slots = 1 where center_id = $1 and win = 'morning'`, [center]);
    const [{ id: service }] = await as('center', `insert into service_packages (center_id, name) values ($1, 'Full service') returning id`, [center]);
    await as('center', 'insert into package_prices (package_id, car_model_id, price_egp) values ($1, $2, 5000)', [service, MODELS.a]);
    const [{ id: car }] = await as('driver', 'insert into cars (owner_id, car_model_id, year) values ($1, $2, 2021) returning id', [driver, MODELS.a]);

    const day = await b.day();
    const book = () => as('driver', `select create_booking($1::uuid, $2::uuid, $3::uuid, $4::date, 'morning', 5000, 'Noise at the front') id`, [car, center, service, day]);
    await refused(book(), 'This center is not taking bookings');
    await b.as('admin', `select admin_set_center_status($1::uuid, 'approved')`, [center]);
    const [{ id }] = await book();
    expect(await as('driver', `select used, free from free_spots($1::uuid, $2::date, $2::date) where win = 'morning'`, [center, day])).toEqual([{ used: 1, free: 0 }]);
    await as('center', `select center_respond($1::uuid, 'accept', null, null, 'See you')`, [id]);
    await as('driver', 'select confirm_attendance($1::uuid)', [id]);
    await as('center', `select advance_booking($1::uuid, 'arrived')`, [id]);
    await as('center', `select advance_booking($1::uuid, 'in_progress')`, [id]);
    const [{ x }] = await as('center', `select request_extra_work($1::uuid, 'Brake pads', 900) x`, [id]);
    await refused(as('center', 'select complete_booking($1::uuid, 5900, 40000)', [id]), 'Wait for the customer');
    await as('driver', 'select decide_extra_work($1::uuid, true)', [x]);
    await as('center', `select complete_booking($1::uuid, 5900, 40000, false, '2027-06-01', 50000, 'Done')`, [id]);
    await as('driver', `select add_review($1::uuid, 5::smallint, 'Great')`, [id]);

    expect(await as('driver', 'select status, final_price_egp, customer_confirmed from bookings')).toEqual([{ status: 'completed', final_price_egp: 5900, customer_confirmed: true }]);
    expect(await as('driver', 'select status, actor from booking_events order by id')).toEqual([['requested', 'customer'], ['confirmed', 'center'], ['arrived', 'center'], ['in_progress', 'center'], ['completed', 'center']].map(([status, actor]) => ({ status, actor })));
    expect(await as('driver', 'select title, verified, mileage, center_id from service_records')).toEqual([{ title: 'Full service', verified: true, mileage: 40000, center_id: center }]);
    expect(await as('driver', 'select current_mileage from cars')).toEqual([{ current_mileage: 40000 }]);
    expect(await b.as('signedOut', 'select rating_avg::float as avg, rating_count as n from centers where id = $1', [center])).toEqual([{ avg: 5, n: 1 }]);
  }));

  it('the other paths of a booking work too', test(async (b) => {
    const day = await b.day();
    const moved = await b.book(); await b.respond(moved, 'propose', day, 'afternoon');
    await b.as('customerA', 'select accept_proposal($1::uuid)', [moved]);
    expect(await b.booking(moved)).toMatchObject({ status: 'confirmed', day, win: 'afternoon' });
    await b.setClock(await b.at(7, '18:00')); await b.advance(moved, 'no_show'); await b.setClock(await b.at(0, '08:00'));
    expect(await b.one('select no_show_count from profiles where id = $1', [USERS.customerA])).toEqual({ no_show_count: 1 });
    const no = await b.book(); await b.respond(no, 'reject'); expect((await b.booking(no)).status).toBe('rejected');
    const off = await b.book(); await b.as('customerA', `select cancel_booking($1::uuid, 'Busy')`, [off]); expect((await b.booking(off)).status).toBe('cancelled');
    const visit = await b.inWorkshop('customerB');
    const [{ x }] = await b.as('centerA', `select request_extra_work($1::uuid, 'Brakes', 500) x`, [visit]);
    await b.as('customerB', 'select decide_extra_work($1::uuid, false)', [x]);
    expect(await b.one('select status from extra_work')).toEqual({ status: 'declined' });
    expect(await b.count('booking_events')).toBeGreaterThanOrEqual(10);
    await refused(b.advance(visit, 'no_show'), 'Cannot move a arrived booking to no_show');
  }));
});

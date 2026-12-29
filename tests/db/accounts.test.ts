// Batch 7, migration 13: deleting an account, what is left of the person, and what a token of a deleted account can still do (nothing).
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describe, expect, it } from 'vitest';
import { withoutPerson } from '../../src/lib/logic';
import { Bench, CARS, CENTERS, GRANTS, MODELS, PRICE, SERVICES, USERS, migrationFiles, permissions, prepare, readMigration, runAsOwner, structure, typed, type Db } from './bench';
import { usePglite } from './pglite';

const ME = USERS.customerA, OPEN = 'You still have an open booking. Cancel it, or wait until the visit is finished', AGAIN = 'Type your password again to delete the account';
const NAME = 'Hossam Fathy', MOBILE = '01012345678', PLATE = 'س ص ع 1234', EMAIL = 'customer-a@test.local';
/** Every way in which the person could be found again. */
const SECRETS = [NAME, 'Hossam', MOBILE, '1012345678', PLATE, EMAIL, ME, 'My little car', 'Ring the bell twice', 'I am travelling', 'Oil at home', 'My own note'];

/** Every text column of every table, and what a deletion does with it. A new column has to be added here on purpose. */
const TEXTS: Record<string, string> = {
  'profiles.full_name': 'becomes "Former customer"', 'profiles.phone': 'emptied', 'profiles.lang': 'starts again as ar: the row is new',
  'cars.plate': 'emptied', 'cars.nickname': 'emptied',
  'bookings.customer_notes': 'emptied', 'bookings.center_note': 'stays: written by the center', 'bookings.service_name': 'stays: name of the service', 'bookings.service_name_ar': 'stays: name of the service',
  'booking_events.note': 'emptied when the customer wrote it, stays when the center or the system did', 'extra_work.description': 'stays: written by the center',
  'service_records.title': 'own records are deleted, stamps stay', 'service_records.title_ar': 'own records are deleted, stamps stay', 'service_records.notes': 'own records are deleted, a stamp has a note of the center',
  'service_records.center_name': 'stays: name of the center', 'service_records.center_name_ar': 'stays: name of the center',
  'reviews.reviewer_name': 'becomes "Former customer"', 'reviews.comment': 'stays without the whole name, email, mobile and plates',
  'admin_actions.action': 'stays: a fixed word', 'admin_actions.note': 'stays: written by an admin',
  'app_settings.support_whatsapp': 'not about customers', 'app_settings.support_phone': 'not about customers', 'brands.name': 'not about customers', 'brands.name_ar': 'not about customers', 'brands.group_name': 'not about customers',
  'car_models.name': 'not about customers', 'car_models.engine': 'not about customers', 'capacity_blocks.reason': 'stays: written by the center',
  'center_payments.method': 'not about customers', 'center_payments.reference': 'not about customers', 'center_payments.note': 'not about customers', 'center_payments.void_reason': 'not about customers',
  ...Object.fromEntries(['name', 'name_ar', 'area', 'address', 'address_ar', 'phone', 'whatsapp'].map((c) => [`centers.${c}`, 'not about customers'])),
  ...Object.fromEntries(['address', 'address_ar', 'phone', 'whatsapp'].map((c) => [`closed_centers.${c}`, 'not about customers'])),
  ...Object.fromEntries(['name', 'name_ar', 'description', 'description_ar'].map((c) => [`service_packages.${c}`, 'not about customers'])),
  'package_prices.includes': 'not about customers', 'package_prices.includes_ar': 'not about customers',
};
const tablesOf = async (db: Db) => (await db.query(`select n.nspname || '.' || relname t from pg_class c join pg_namespace n on n.oid = relnamespace where relkind = 'r' and nspname in ('public', 'private', 'auth') order by 1`)).rows.map((r) => r.t as string);
/** Every row of the whole database, also of auth, that holds one of these. */
async function search(db: Db, secrets: string[]) {
  const found: string[] = [];
  for (const t of await tablesOf(db)) for (const { r } of (await db.query(`select to_jsonb(x)::text r from ${t} x`)).rows) for (const s of secrets) if ((r as string).toLowerCase().includes(s.toLowerCase())) {
    for (const [k, v] of Object.entries(JSON.parse(r as string) as Record<string, unknown>)) if (String(typeof v === 'object' ? JSON.stringify(v) : v).toLowerCase().includes(s.toLowerCase())) found.push(`${t.replace('public.', '')}.${k}: ${s}`);
  }
  return [...new Set(found)].sort();
}
const says = (p: Promise<unknown>) => p.then(() => 'done', (e: Error) => e.message);

/** A customer with a whole life: a finished visit with extra work and a review, a cancelled one, one that was missed, an own record and two cars. */
async function life(b: Bench) {
  await b.arrange('update profiles set full_name = $2, phone = $3 where id = $1', [ME, NAME, MOBILE]);
  await b.arrange('update cars set plate = $2, nickname = $3 where id = $1', [CARS.a, PLATE, 'My little car']);
  const me = (sql: string, params: unknown[] = []) => b.as('customerA', sql, params);
  await me(`insert into cars (owner_id, car_model_id, year, plate) values ($1, $2, 2018, 'QQQ 777')`, [ME, MODELS.unused]);
  const done = await b.inWorkshop();
  await b.arrange(`update bookings set customer_notes = 'Ring the bell twice' where id = $1`, [done]);
  const [{ x }] = await b.as('centerA', `select request_extra_work($1::uuid, 'Pads. Hossam said yes on the phone', 500) x`, [done]);
  await me('select decide_extra_work($1::uuid, true)', [x]);
  await b.as('centerA', `select complete_booking($1::uuid, $2::int, 61000, p_note => 'Told Hossam to come back in May')`, [done, PRICE.a + 500]);
  await me(`select add_review($1::uuid, 4::smallint, $2)`, [done, `Good work. ${NAME}, +20 10 1234-5678 or ٠١٠١٢٣٤٥٦٧٨, ${EMAIL.toUpperCase()}, plate ${PLATE}. Hossamy is not me.`]);
  const off = await b.book('customerA', { win: 'afternoon' }); await me(`select cancel_booking($1::uuid, 'I am travelling')`, [off]);
  const missed = await b.book('customerA', { center: 'b' }); await b.arrange(`update bookings set status = 'no_show' where id = $1`, [missed]);
  await b.arrange('update profiles set no_show_count = 1, last_no_show_at = now() where id = $1', [ME]);
  await me(`insert into service_records (car_id, title, service_date, mileage, notes) values ($1, 'Oil at home', '2026-01-01', 50000, 'My own note')`, [CARS.a]);
  await b.as('admin', `select admin_clear_no_shows($1::uuid, 'Hossam called us')`, [ME]);
  return { done, off, missed, extra: x as string };
}
const totals = async (b: Bench) => ({
  center: await b.as('centerA', 'select * from center_numbers($1)', [CENTERS.a]), people: (await b.as('centerA', 'select center_customers($1) c', [CENTERS.a]))[0].c.map(({ id: _i, full_name: _n, phone: _p, ...rest }: Record<string, unknown>) => rest),
  platform: await b.as('admin', 'select * from platform_stats()'), rating: await b.sql('select rating_avg, rating_count from centers order by id'), stamps: await b.count('service_records', 'verified'),
});

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const test = usePglite(grants);

  it('every text column is in the list above, so nobody adds one without deciding what a deletion does with it', test(async (b) => {
    const rows = await b.sql(`select table_name || '.' || column_name c from information_schema.columns where table_schema = 'public' and data_type in ('text', 'character varying', 'jsonb', 'json', 'ARRAY') and udt_name <> '_int2' order by 1`);
    expect(rows.map((r) => r.c)).toEqual(Object.keys(TEXTS).sort());
  }));

  it('D3, D4, D7, H4: the person is gone from every table, the visits, stamps and totals stay', test(async (b) => {
    const { done, off, missed } = await life(b);
    expect((await search(b.db, SECRETS)).length).toBeGreaterThan(15); // the search does find people
    const before = await totals(b), visits = await b.sql('select id, car_id, center_id, day, status, quoted_price_egp, final_price_egp, mileage_at_service, completed_at from bookings order by id');
    await b.leave(ME);
    // Only words of somebody else: the center and the admin
    expect(await search(b.db, SECRETS)).toEqual(['admin_actions.note: Hossam', 'booking_events.note: Hossam', 'bookings.center_note: Hossam', 'extra_work.description: Hossam', 'reviews.comment: Hossam', 'service_records.notes: Hossam']);
    expect((await b.one('select comment, reviewer_name, rating from reviews'))).toEqual({ comment: 'Good work. …, … or …, …, plate …. Hossamy is not me.', reviewer_name: 'Former customer', rating: 4 });
    expect(await totals(b)).toEqual(before);
    expect(await b.sql('select id, car_id, center_id, day, status, quoted_price_egp, final_price_egp, mileage_at_service, completed_at from bookings order by id')).toEqual(visits);
    const former = await b.one('select id, full_name, phone, role, account_id, deleted_at is not null gone from profiles where deleted_at is not null');
    expect(former).toMatchObject({ full_name: 'Former customer', phone: null, role: 'customer', account_id: null, gone: true });
    expect(await b.sql('select distinct customer_id from bookings')).toEqual([{ customer_id: former.id }]);
    expect(await b.sql('select plate, nickname, archived_at is not null archived from cars where owner_id = $1', [former.id])).toEqual([1, 2].map(() => ({ plate: null, nickname: null, archived: true })));
    expect(await b.sql('select verified from service_records')).toEqual([{ verified: true }]);
    expect((await b.sql(`select status, note from booking_events where booking_id = any ($1) and actor = 'customer' and status = 'cancelled'`, [[done, off, missed]]))).toEqual([{ status: 'cancelled', note: null }]);
    expect(await b.count('admin_actions', `target_id = '${former.id}'`)).toBe(1);
    // What the center and everybody else now sees
    const v = (await b.as('centerA', 'select b.visit_details v from bookings b where id = $1', [done]))[0].v;
    expect([v.customer.full_name, v.customer.phone, Object.keys(v.car)]).toEqual(['Former customer', null, ['archived_at']]);
    expect((await b.as('signedOut', 'select reviewer_name from center_reviews($1)', [CENTERS.a]))).toEqual([{ reviewer_name: 'Former customer' }]);
    expect(await b.as('admin', 'select * from admin_find_customer($1)', [MOBILE])).toEqual([]);
  }));

  it('D4: the same email signs up again as a new person, with nothing of the old one', test(async (b) => {
    await life(b); await b.leave(ME);
    const next = '00000000-0000-4000-8000-0000000000aa';
    await b.signUp(next, EMAIL, { full_name: NAME, phone: MOBILE, role: 'customer' });
    for (const t of ['bookings', 'cars', 'reviews', 'service_records', 'booking_events']) expect(await b.asUser(next, `select * from ${t}`), t).toEqual([]);
    expect(await b.asUser(next, 'select full_name, no_show_count from profiles')).toEqual([{ full_name: NAME, no_show_count: 0 }]);
    await b.asUser(next, 'insert into cars (owner_id, car_model_id, year) values ($1, $2, 2020)', [next, MODELS.a]);
    await b.leave(next); await b.signUp('00000000-0000-4000-8000-0000000000ab', EMAIL, {}); // and again
    expect(await b.count('profiles', 'deleted_at is not null')).toBe(2);
  }));

  it('D2: refused while a visit is open, with the bookings, and nothing changes. Closed and overdue ones do not count', test(async (b) => {
    const id = await b.book('customerA');
    const before = JSON.stringify([await b.sql('select * from profiles order by id'), await b.sql('select * from cars order by id'), await b.sql('select * from bookings'), await b.sql('select * from auth.users order by id')]);
    for (const status of ['requested', 'confirmed', 'arrived', 'in_progress']) {
      await b.arrange('update bookings set status = $2::booking_status where id = $1', [id, status]);
      const e = await b.leave(ME).then(() => null, (x: Error & { detail?: string }) => x);
      expect([e?.message, e?.detail], status).toEqual([OPEN, id]);
    }
    await b.arrange(`update bookings set status = 'requested' where id = $1`, [id]);
    expect(JSON.stringify([await b.sql('select * from profiles order by id'), await b.sql('select * from cars order by id'), await b.sql('select * from bookings'), await b.sql('select * from auth.users order by id')])).toBe(before);
    const other = await b.book('customerA', { win: 'dropoff', center: 'b' });
    expect((await b.leave(ME).catch((x: { detail?: string }) => x.detail) as string).split(',').sort()).toEqual([id, other].sort());
    await b.as('customerA', 'select cancel_booking($1::uuid)', [other]);
    await b.arrange(`update bookings set expires_at = now() - interval '1 minute' where id = $1`, [id]); // nobody wrote it down yet
    await b.leave(ME);
    expect((await b.booking(id)).status).toBe('expired');
  }));

  it('D1, H1: only with a password from the last 5 minutes. An older session, another way of signing in and a made-up shape are refused', test(async (b) => {
    const stamp = typed().amr[0].timestamp;
    for (const claims of [{}, typed(301), typed(3600), typed(0, 'otp'), typed(0, 'recovery'), typed(0, 'token_refresh'), { amr: ['password'] }, { amr: 'password' }, { amr: null }, { amr: [] }, { amr: [{ method: 'password' }] },
      { amr: [{ method: 'password', timestamp: String(stamp) }] }, { amr: [{ timestamp: stamp }] }, { auth_time: stamp, iat: stamp }, { user_metadata: typed() }]) expect(await says(b.leave(ME, claims)), JSON.stringify(claims)).toBe(AGAIN);
    expect(await b.count('profiles')).toBe(6);
    expect(await says(b.leave(ME, { amr: [...typed(5000, 'otp').amr, ...typed(290).amr] }))).toBe('done');
  }));

  it('H1: nobody deletes somebody else, a center or an admin, and nobody without an account can ask', test(async (b) => {
    expect((await b.sql(`select pronargs n from pg_proc where proname = 'delete_my_account'`))).toEqual([{ n: 0 }]); // there is no place to name another person
    await b.leave(ME, { ...typed(), user_id: USERS.customerB, user_metadata: { sub: USERS.customerB } });
    expect((await b.sql('select id from auth.users order by id')).map((r) => r.id)).toEqual(Object.values(USERS).filter((u) => u !== ME));
    for (const c of ['centerA', 'pendingCenter'] as const) expect(await says(b.leave(USERS[c]))).toBe('A center account cannot be deleted here. Ask us to delete it');
    expect(await says(b.leave(USERS.admin))).toBe('An admin account cannot be deleted here');
    for (const who of ['signedOut', 'service'] as const) expect(await says(b.as(who, 'select delete_my_account()'))).toContain('permission denied for function');
    for (const [table, id] of [['auth.users', USERS.customerB], ['profiles', USERS.customerB]]) expect(await says(b.as('customerB', `delete from ${table} where id = '${id}'`))).toContain('permission denied');
    expect(await says(b.deleteAccount(USERS.customerB))).toContain('violates foreign key constraint'); // as in the dashboard: never half
  }));

  it('D4: when any step fails, nothing at all was deleted', test(async (b) => {
    await life(b);
    const all = async () => { const out: Record<string, unknown> = {}; for (const t of await tablesOf(b.db)) out[t] = (await b.db.query(`select to_jsonb(x)::text r from ${t} x order by 1`)).rows; return JSON.stringify(out); };
    const before = await all();
    for (const [table, when] of [['public.bookings', 'update'], ['public.booking_events', 'update'], ['public.reviews', 'update'], ['public.service_records', 'delete'], ['public.cars', 'update'], ['public.admin_actions', 'update'], ['public.profiles', 'delete'], ['auth.users', 'delete']]) {
      await b.db.exec(`savepoint broken; create function pg_temp.broken() returns trigger language plpgsql as $$ begin raise exception 'broken on purpose'; end $$; create trigger broken before ${when} on ${table} for each row execute function pg_temp.broken()`);
      expect(await says(b.leave(ME)), table).toBe('broken on purpose');
      await b.db.exec(`drop trigger broken on ${table}`); expect(await all(), table).toBe(before);
      await b.db.exec('rollback to savepoint broken');
    }
    // A customer who was an admin before: the records of the team stay, so the account does too
    await b.arrange(`insert into admin_actions (admin_id, action, target_id, created_at) values ($1, 'review_hidden', $1, now())`, [ME]);
    const half = await all(); expect(await says(b.leave(ME))).toBe('An admin account cannot be deleted here'); expect(await all()).toBe(half);
  }));

  // ---------- A token works for up to an hour after the deletion ----------
  /** Every function that the API can call, asked by a deleted account about its own old things. */
  const calls = (o: Record<string, string>): Record<string, string> => ({
    free_spots: `free_spots('${CENTERS.a}', current_date, current_date + 3)`, center_reviews: `center_reviews('${CENTERS.a}')`,
    create_booking: `create_booking('${CARS.a}', '${CENTERS.a}', '${SERVICES.a}', current_date + 5, 'morning', ${PRICE.a})`, cancel_booking: `cancel_booking('${o.done}')`, confirm_attendance: `confirm_attendance('${o.done}')`,
    accept_proposal: `accept_proposal('${o.done}')`, decide_extra_work: `decide_extra_work('${o.extra}', true)`, add_review: `add_review('${o.done}', 1::smallint, 'changed')`,
    center_respond: `center_respond('${o.done}', 'accept')`, advance_booking: `advance_booking('${o.done}', 'arrived')`, request_extra_work: `request_extra_work('${o.done}', 'x', 1)`, complete_booking: `complete_booking('${o.done}', 1, 1)`,
    center_plans: 'center_plans()', center_reasons: 'center_reasons()', center_customers: `center_customers('${CENTERS.a}')`, center_numbers: `center_numbers('${CENTERS.a}')`, billing_payments: `billing_payments('${CENTERS.a}')`,
    visit_details: `(select '${o.done}'::uuid) x (id), lateral visit_details(row('${o.done}', '${ME}', '${CARS.a}', '${CENTERS.a}', '${SERVICES.a}', current_date, 'morning', 'completed', 1, 1, null, null, null, null, null, false, 1, now(), now(), null, null, now(), now(), null, null, null)::bookings) v where v is not null`,
    archive_car: `archive_car('${CARS.a}')`, archive_service: `archive_service('${SERVICES.a}')`,
    create_center: `create_center('X', null, 'Maadi', '1', null, null, '16000', null, '09:00', '19:00', '{}', 2, '{1}')`, save_center: `save_center('${CENTERS.a}', 'X', null, 'Maadi', '1', null, null, '16000', null, '09:00', '19:00', '{}', 2, '{1}')`,
    admin_set_center_status: `admin_set_center_status('${CENTERS.a}', 'suspended', 'x')`, admin_find_customer: `admin_find_customer('01000000002')`, admin_clear_no_shows: `admin_clear_no_shows('${USERS.customerB}', 'x')`,
    admin_hide_review: `admin_hide_review('${o.review}', true, 'x')`, admin_record_payment: `admin_record_payment(gen_random_uuid(), '${CENTERS.a}', 1, current_date, current_date, current_date, 'cash')`, admin_void_payment: `admin_void_payment(gen_random_uuid(), 'x')`,
    admin_set_plan: `admin_set_plan('${CENTERS.a}', 'free', 0, 'x')`, admin_set_support: `admin_set_support('', '')`, admin_close_center: `admin_close_center('${CENTERS.a}', 'Center A')`, platform_stats: 'platform_stats()', admin_messages: 'admin_messages()', delete_my_account: 'delete_my_account()',
  });
  it('D5: with the token of a deleted account every function refuses or gives nothing, and changes nothing', test(async (b) => {
    const { done, extra } = await life(b), review = (await b.one('select id from reviews')).id as string;
    await b.leave(ME);
    const list = calls({ done, extra, review }), granted = await b.sql(`select distinct proname n from pg_proc p where pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 1`);
    expect(Object.keys(list).sort()).toEqual(granted.map((r) => r.n)); // a new function has to be added here
    const all = async () => JSON.stringify(await Promise.all((await tablesOf(b.db)).map(async (t) => (await b.db.query(`select to_jsonb(x)::text r from ${t} x order by 1`)).rows)));
    const before = await all(), answers: Record<string, string> = {};
    for (const [name, sql] of Object.entries(list)) answers[name] = await b.asUser(ME, `select * from ${sql}`, [], typed()).then((r) => `${r.length} rows`, (e: Error) => e.message);
    expect(await all()).toBe(before);
    const own = 'Sign in first', theirs = 'Not allowed', none = '0 rows';
    expect(answers).toEqual({
      free_spots: none, center_reviews: none, create_booking: theirs, cancel_booking: own, confirm_attendance: own, accept_proposal: own, decide_extra_work: own, add_review: own, archive_car: own, delete_my_account: own,
      center_respond: 'Request not found', advance_booking: 'Booking not found', request_extra_work: 'Booking not found', complete_booking: 'Booking not found', center_plans: none, center_reasons: none, billing_payments: none, visit_details: none,
      center_customers: 'Not your center', center_numbers: 'Not your center', save_center: 'Not your center', archive_service: 'Service not found', create_center: theirs,
      ...Object.fromEntries(['admin_set_center_status', 'admin_find_customer', 'admin_clear_no_shows', 'admin_hide_review', 'admin_record_payment', 'admin_void_payment', 'admin_set_plan', 'admin_set_support', 'admin_close_center', 'platform_stats', 'admin_messages'].map((f) => [f, theirs])),
    });
  }));
  it('D5: and every table gives no row and takes none, also the ones that a visitor can read', test(async (b) => {
    await life(b); await b.leave(ME);
    const tables = (await tablesOf(b.db)).filter((t) => t.startsWith('public.')).map((t) => t.slice(7));
    for (const t of tables) {
      const columns = t === 'app_settings' ? 'support_whatsapp' : t === 'centers' ? 'id' : '*';
      expect(await b.asUser(ME, `select ${columns} from ${t}`).catch((e: Error) => (/permission denied/.test(e.message) ? [] : [e.message])), t).toEqual([]);
      if (['centers', 'brands', 'service_packages'].includes(t)) expect((await b.as('signedOut', `select ${columns} from ${t}`)).length, t).toBeGreaterThan(0);
    }
    for (const sql of [`insert into cars (owner_id, car_model_id, year) values ('${ME}', ${MODELS.a}, 2020)`, `insert into service_records (car_id, title, service_date) values ('${CARS.a}', 'x', '2026-01-01')`,
      `insert into service_packages (center_id, name) values ('${CENTERS.a}', 'x')`, `insert into capacity_blocks (center_id, day, win, slots) values ('${CENTERS.a}', current_date + 3, 'morning', 1)`]) expect(await says(b.asUser(ME, sql)), sql).toMatch(/row-level security|Sign in first/);
    for (const sql of [`update profiles set full_name = 'x'`, `update cars set plate = 'x'`, `update service_packages set name = 'x'`, `update package_prices set price_egp = 1`, `update capacity_windows set slots = 0`, 'delete from package_prices', 'delete from capacity_blocks']) expect(await b.asUser(ME, `${sql} returning 1`), sql).toEqual([]);
    // The rule is on top of all others: it is there for every table that the API can read, and it is restrictive
    const rows = await b.sql(`select tablename t, bool_or(permissive = 'RESTRICTIVE' and roles = '{authenticated}' and cmd = 'ALL' and qual like '%has_account%' and with_check like '%has_account%') ok from pg_policies where schemaname = 'public' group by 1`);
    expect(rows.filter((r) => !r.ok)).toEqual([]);
    expect(tables.filter((t) => !rows.some((r) => r.t === t))).toEqual(['center_billing', 'center_payments']); // closed to the API completely
  }));

  it('E2: the last admin stays, in the SQL editor too, and not two at once', test(async (b) => {
    const last = 'The last admin cannot be removed';
    for (const sql of [`update profiles set role = 'customer' where id = '${USERS.admin}'`, `update profiles set role = 'center' where role = 'admin'`, `delete from profiles where id = '${USERS.admin}'`]) expect(await says(b.sql(sql)), sql).toBe(last);
    await b.sql(`select private.make_admin('customer-b@test.local')`);
    expect(await says(b.sql(`update profiles set role = 'customer' where role = 'admin'`))).toBe(last); // both in one statement
    await b.sql(`update profiles set role = 'customer' where id = '${USERS.admin}'`);
    expect(await says(b.sql(`update profiles set role = 'customer' where id = '${USERS.customerB}'`))).toBe(last);
    expect(await says(b.as('customerB', `update profiles set role = 'customer'`))).toContain('permission denied');
    await b.sql(`update profiles set full_name = 'Only admin' where id = '${USERS.customerB}'`); // everything else still works
  }));

  it('signing up never fails, whatever comes with it', test(async (b) => {
    const BAD: [object | null | string | number, string][] = [[{}, 'customer'], [{ role: 'admin' }, 'customer'], [{ role: ['center'] }, 'customer'], [{ role: 'center', full_name: { a: 1 }, phone: 5 }, 'center'], [{ full_name: 'x'.repeat(5000), phone: '9'.repeat(5000) }, 'customer'], [{ full_name: '\u00a0 ', phone: '\n' }, 'customer'], [[], 'customer'], ['text', 'customer'], [7, 'customer'], [null, 'customer']];
    for (const [i, [data, role]] of BAD.entries()) { const id = `00000000-0000-4000-8000-0000000001${10 + i}`; await b.signUp(id, `bad${i}@test.local`, data as object); expect((await b.one('select role from profiles where id = $1', [id]))?.role, JSON.stringify(data)?.slice(0, 40)).toBe(role); }
    // Something of ours is broken: the sign-up still works, and the person has a profile
    await b.sql(`create or replace function private.normalize_mobile(p_phone text) returns text language plpgsql immutable set search_path = '' as $$ begin raise exception 'broken'; end $$`);
    await b.signUp('00000000-0000-4000-8000-000000000130', 'broken@test.local', { full_name: 'Somebody', phone: '01000000099', role: 'center' });
    expect(await b.one(`select full_name, phone, role from profiles where id = '00000000-0000-4000-8000-000000000130'`)).toEqual({ full_name: '', phone: null, role: 'center' });
  }));

  it('what is taken out of a review, and what is not', test(async (b) => {
    const clean = async (text: string | null, words: (string | null)[] = ['Ali (Bob) Samy', 'a.b+c@x.com', 'ق ل 12'], mobile: string | null = '01012345678') => {
      const { v } = await b.one('select private.without_person($1, $2::text[], $3) v', [text, words, mobile]);
      expect(withoutPerson(text, words, mobile), 'the demo does the same').toBe(v); return v;
    };
    expect(await clean(null)).toBeNull(); expect(await clean('Fine work, 010 is a prefix, 4200 EGP on 12/5/2026')).toBe('Fine work, 010 is a prefix, 4200 EGP on 12/5/2026');
    for (const n of ['01012345678', '+201012345678', '00201012345678', '010-1234-5678', '010 1234 5678', '٠١٠١٢٣٤٥٦٧٨', '+٢٠ ١٠ ١٢٣٤ ٥٦٧٨']) expect(await clean(`Call ${n} now`), n).toBe('Call … now');
    expect(await clean('ALI  (bob) samy, aXb+c@x.com, a.b+c@x.com')).toBe('…, aXb+c@x.com, …'); expect(await clean('عربية ق ل 12 تمام')).toBe('عربية … تمام');
    expect(await clean('علي قال عليه', ['علي'], null)).toBe('… قال عليه'); expect(await clean('أنا محمد علي، شكرًا. محمد علي؟ علي_x-y', ['محمد علي', 'x-y'], null)).toBe('أنا …، شكرًا. …؟ علي_…');
    expect(await clean('A', ['A', '', null], null)).toBe('A');
  }));
});

describe('the migration on a filled database', () => {
  const filled = async (grants: 'old' | 'new', upTo: number, fn: (db: PGlite, b: Bench) => Promise<void>) => { const db = await PGlite.create({ extensions: { pgcrypto } }); try { await prepare(db, grants, upTo); await fn(db, new Bench(db, grants)); } finally { await db.close(); } };
  const tx = async <T>(db: PGlite, fn: () => Promise<T>) => { await db.exec('begin'); try { const r = await fn(); await db.exec('commit'); return r; } catch (e) { await db.exec('rollback'); throw e; } };
  const file = readMigration(migrationFiles()[12]), undo = fs.readFileSync('supabase/undo/20261227000013_accounts_undo.sql', 'utf8');
  it.each(GRANTS)('H5: it changes no row, it can be undone and run again, and a deleted person stays deleted (%s grants)', async (grants) => {
    await filled(grants, 12, async (db, b) => {
      await tx(db, () => life(b));
      const rows = async () => JSON.stringify(await Promise.all(['bookings', 'cars', 'reviews', 'service_records', 'booking_events', 'admin_actions'].map(async (t) => (await db.query(`select to_jsonb(x)::text r from ${t} x order by 1`)).rows).concat((async () => (await db.query('select id, full_name, phone, role, no_show_count from profiles order by id')).rows)())));
      const before = await rows(), was = [await structure(db), await permissions(db)];
      await runAsOwner(db, file); expect(await rows()).toBe(before);
      await filled(grants, 13, async (empty) => { expect([await structure(db), await permissions(db)]).toEqual([await structure(empty), await permissions(empty)]); });
      await runAsOwner(db, undo); expect(await rows()).toBe(before); expect([await structure(db), await permissions(db)]).toEqual(was);
      await runAsOwner(db, file); await tx(db, () => b.leave(ME));
      const gone = await rows();
      await runAsOwner(db, undo); // with a former customer
      expect(await rows()).toBe(gone); expect((await search(db, SECRETS)).filter((x) => !x.endsWith(': Hossam'))).toEqual([]);
      expect((await db.query(`select convalidated v from pg_constraint where conname = 'profiles_id_fkey'`)).rows).toEqual([{ v: false }]);
      await expect(db.query(`insert into profiles (id, full_name) values (gen_random_uuid(), 'x')`)).rejects.toThrow('foreign key');
      await runAsOwner(db, file); expect(await rows()).toBe(gone);
      expect((await db.query('select count(*)::int n from profiles where deleted_at is not null and account_id is null')).rows).toEqual([{ n: 1 }]);
    });
  }, 90_000);
});

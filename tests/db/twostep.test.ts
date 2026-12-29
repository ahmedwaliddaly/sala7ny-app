// Two steps for admins (migration 17): every right of an admin needs the 6 digits, and nobody else notices anything.
// The lists come from the finished database, so a new admin function or policy is checked without anybody adding it here.
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describe, expect, it } from 'vitest';
import { Bench, CENTERS, CARS, GRANTS, PRICE, SERVICES, USERS, migrationFiles, permissions, prepare, readMigration, runAsOwner, structure, typed } from './bench';
import { usePglite } from './pglite';

const LEVELS: [string, object][] = [['a password only', { aal: 'aal1' }], ['no level', {}], ['an empty level', { aal: '' }], ['null', { aal: null }], ['another word', { aal: 'aal3' }], ['written differently', { aal: 'AAL2' }], ['only in amr', { amr: [{ method: 'totp', timestamp: 1 }] }]];
const TWO = { aal: 'aal2' };
const run = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);
/** Functions that only an admin may call, with input that works. */
const ID = '00000000-0000-4000-8000-000000000991';
const ONLY: Record<string, [sql: string, params?: unknown[]]> = {
  platform_stats: ['select * from platform_stats()'], admin_messages: ['select * from admin_messages()'],
  admin_find_customer: [`select * from admin_find_customer('01000000001')`], admin_clear_no_shows: [`select admin_clear_no_shows($1::uuid, 'Reason')`, [USERS.customerA]],
  admin_set_center_status: [`select admin_set_center_status($1::uuid, 'approved', 'Reason')`, [CENTERS.pending]],
  admin_hide_review: [`select admin_hide_review($1::uuid, true, 'Reason')`, [ID]],
  admin_set_plan: [`select admin_set_plan($1::uuid, 'pro', 900, 'Reason')`, [CENTERS.a]], admin_set_support: [`select admin_set_support('01001234567', '19555')`],
  admin_record_payment: ['select admin_record_payment(PAYMENT)'], admin_void_payment: [`select admin_void_payment($1::uuid, 'Reason')`, [ID]],
  admin_close_center: ['select admin_close_center($1::uuid, $2)', [CENTERS.pending, '']],
};
const PAY = `'ID'::uuid, 'CENTER'::uuid, 500, current_date, current_date + 400, current_date + 430, 'cash'`;
const OTHERS = 'center_message close_blocked_visits close_past_blocked close_requests ended_by_closing event_message expire_requests forget_stranger keep_an_admin make_admin message_content queue_timed'.split(' ');
/** Functions for others too, where an admin gets more. */
const MORE = ['billing_payments', 'center_plans', 'center_reasons', 'free_spots', 'visit_details', 'can_see_center'];

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const test = usePglite(grants);
  const callers = async (b: Bench) => (await b.sql(`select p.proname f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.proname <> 'is_admin' and p.prosrc ~ 'is_admin\\s*\\(' order by 1`)).map((r) => r.f as string);

  it('every function that asks for an admin is in this test, and none of them asks in another way', test(async (b) => {
    expect(await callers(b)).toEqual([...Object.keys(ONLY), ...MORE].sort());
    expect((await b.sql(`select proname f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where nspname = 'public' and proname like 'admin%' order by 1`)).map((r) => r.f)).toEqual(Object.keys(ONLY).filter((f) => f.startsWith('admin')).sort());
    // Everything else that knows the word: it looks at who somebody else is, or writes down who did it. None of it gives a right to the person who asks.
    const others = (await b.sql(`select p.proname f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.prosrc ~ '''admin''' and p.proname <> 'is_admin' and p.prosrc !~ 'is_admin\\s*\\(' order by 1`)).map((r) => r.f);
    expect(others).toEqual(OTHERS);
    // Policies and views
    expect(await b.sql(`select tablename, policyname from pg_policies where (coalesce(qual, '') || coalesce(with_check, '')) ~ '''admin''|aal'`)).toEqual([]);
    expect(await b.sql(`select table_name from information_schema.views where table_schema in ('public', 'private')`)).toEqual([]);
  }));

  it('is_admin(): the role and the second step, never one of them', test(async (b) => {
    const ask = async (id: string, claims: object) => (await b.asUser(id, 'select private.is_admin() r', [], claims))[0].r;
    for (const [what, claims] of LEVELS) expect(await ask(USERS.admin, claims), what).toBe(false);
    expect(await ask(USERS.admin, TWO)).toBe(true);
    for (const who of [USERS.customerA, USERS.centerA, USERS.pendingCenter, ID]) expect(await ask(who, TWO)).toBe(false);
    expect((await b.sql('select private.is_admin() r'))[0].r).toBe(false);
  }));

  const scene = async (b: Bench) => {
    const [{ id: center_id }] = await b.sql('select id from centers where id = $1', [CENTERS.a]);
    const book = await b.arrange(`insert into bookings (customer_id, car_id, center_id, package_id, service_name, day, win, quoted_price_egp, status, ends_at)
      select $1, $2, $3, (select id from service_packages where center_id = $3 limit 1), 'Oil', current_date - 9, 'morning', 100, 'completed', now() - interval '9 days' returning id`, [USERS.customerA, CARS.a, center_id]);
    await b.arrange(`insert into reviews (id, booking_id, center_id, customer_id, rating, comment, reviewer_name) values ($1, $2, $3, $4, 5, 'Good', 'Customer')`, [ID, book[0].id, CENTERS.a, USERS.customerA]);
    await b.arrange('update profiles set no_show_count = 1, last_no_show_at = now() where id = $1', [USERS.customerA]);
    return book[0].id as string;
  };
  const input = async (b: Bench, f: string): Promise<[string, unknown[]]> => {
    const [sql, params = []] = ONLY[f];
    if (f === 'admin_close_center') return [sql, [CENTERS.pending, (await b.sql('select name from centers where id = $1', [CENTERS.pending]))[0].name]];
    const pay = PAY.replace('CENTER', CENTERS.a).replace('ID', ID);
    if (f === 'admin_void_payment') { await b.asUser(USERS.admin, `select admin_record_payment(${pay})`, [], TWO); }
    return [sql.replace('PAYMENT', pay), params];
  };
  for (const f of Object.keys(ONLY)) it(`${f}: refused with a password alone, works with two steps`, test(async (b) => {
    await scene(b); const [sql, params] = await input(b, f), fresh = typed();
    const before = await everything(b);
    for (const [what, claims] of LEVELS) expect(await run(b.asUser(USERS.admin, sql, params, { ...fresh, ...claims })), what).toBe('Not allowed');
    for (const who of [USERS.customerA, USERS.centerA]) for (const claims of [{ aal: 'aal1' }, TWO]) expect(await run(b.asUser(who, sql, params, { ...fresh, ...claims }))).toBe('Not allowed');
    expect(await run(b.as('signedOut', sql, params))).toMatch(/^permission denied/);
    expect(await everything(b)).toEqual(before); // and nothing of it happened
    expect(await run(b.asUser(USERS.admin, sql, params, { ...fresh, ...TWO }))).toBe('ok');
  }));
  const everything = async (b: Bench) => (await b.sql(`select (select count(*) from admin_actions)::int a, (select count(*) from center_payments)::int p, (select string_agg(status::text, ',' order by id) from centers) c, (select bool_or(hidden_at is not null) from reviews) r, (select to_jsonb(s) from app_settings s) s`))[0];

  it('every table: an admin without the second step sees exactly what a new customer sees, plus the own profile', test(async (b) => {
    await scene(b); await b.close(CENTERS.pending, (await b.sql('select name from centers where id = $1', [CENTERS.pending]))[0].name); // so the log and the closed centers have a row
    const FRESH = '00000000-0000-4000-8000-000000000992'; await b.signUp(FRESH, 'fresh@test.local', { full_name: 'Fresh', role: 'customer' });
    const tables = (await b.sql(`select tablename t from pg_tables where schemaname = 'public' order by 1`)).map((r) => r.t as string); let more = 0;
    for (const t of tables) {
      const columns = (await b.sql(`select string_agg(quote_ident(attname), ', ' order by attnum) c from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped and has_column_privilege('authenticated', attrelid, attnum, 'select')`, [`public.${t}`]))[0].c;
      if (!columns) continue;
      const rows = async (id: string, claims: object) => (await b.asUser(id, `select ${columns} from ${t} order by 1`, [], claims)).map((r) => JSON.stringify(r)).filter((r) => t !== 'profiles' || !r.includes(id));
      const customer = await rows(FRESH, { aal: 'aal1' });
      for (const [what, claims] of LEVELS) expect(await rows(USERS.admin, claims), `${t}, ${what}`).toEqual(customer);
      expect(await rows(FRESH, TWO), `${t}: a customer with two steps`).toEqual(customer);
      expect(await rows(USERS.customerA, TWO), t).toEqual(await rows(USERS.customerA, { aal: 'aal1' })); expect(await rows(USERS.centerA, TWO), t).toEqual(await rows(USERS.centerA, { aal: 'aal1' }));
      if ((await rows(USERS.admin, TWO)).length > customer.length) more++;
    }
    // Each policy that has is_admin() gives rows to an admin with two steps
    const [{ n }] = await b.sql(`select count(distinct tablename)::int n from pg_policies where schemaname = 'public' and coalesce(qual, '') ~ 'is_admin' and cmd in ('SELECT', 'ALL')`);
    expect(n).toBeGreaterThan(5); expect({ n, more }).toMatchObject({ more: expect.any(Number) }); expect(more).toBeGreaterThan(3);
  }));

  it('functions for others too: without the second step an admin is a stranger there', test(async (b) => {
    const booking = await scene(b), q: [string, unknown[]][] = [['select * from billing_payments($1::uuid)', [CENTERS.a]], ['select * from center_plans()', []], ['select * from center_reasons()', []],
      ['select * from free_spots($1::uuid, current_date, current_date + 3)', [CENTERS.pending]], ['select * from visit_details($1::uuid[])', [[booking]]]];
    await b.asUser(USERS.admin, `select admin_record_payment(${PAY.replace('CENTER', CENTERS.a).replace('ID', ID)})`, [], TWO);
    const seen = async (id: string, claims: object) => { const out: string[] = []; for (const [sql, params] of q) out.push(await b.asUser(id, sql, params, claims).then((r) => JSON.stringify(r), (e: Error) => e.message)); return out; };
    const stranger = await seen(USERS.customerB, { aal: 'aal1' }), admin = await seen(USERS.admin, TWO);
    for (const [what, claims] of LEVELS) expect(await seen(USERS.admin, claims), what).toEqual(stranger);
    expect(await seen(USERS.customerB, TWO)).toEqual(stranger);
    expect(admin.filter((a, i) => a !== stranger[i]).length).toBeGreaterThanOrEqual(3);
  }));

  it('an admin with a password only still reads the own profile, so the app knows which page to show', test(async (b) => {
    for (const [what, claims] of LEVELS) expect(await b.asUser(USERS.admin, 'select id, role from profiles', [], claims), what).toEqual([{ id: USERS.admin, role: 'admin' }]);
  }));

  it('jobs and messages without anybody signed in keep working, and so does the last-admin rule', test(async (b) => {
    expect(await run(b.sql('select private.run_daily()'))).toBe('ok'); expect(await run(b.sql('select private.queue_timed()'))).toBe('ok'); expect(await run(b.sql('select private.expire_requests()'))).toBe('ok');
    expect(await run(b.sql(`update profiles set role = 'customer' where id = $1`, [USERS.admin]))).toBe('The last admin cannot be removed');
    expect(await run(b.leave(USERS.admin, { ...typed(), ...TWO }))).toBe('An admin account cannot be deleted here'); expect(await run(b.leave(USERS.admin))).toBe('An admin account cannot be deleted here');
  }));
});

describe('migration 17 on a database that is in use', () => {
  const FILE = '20261230000017_two_step.sql', UNDO = fs.readFileSync('supabase/undo/20261230000017_two_step_undo.sql', 'utf8');
  it('is the last one, and the files have an order without a gap', () => {
    expect(migrationFiles().at(-1)).toBe(FILE); expect(migrationFiles().map((f) => Number(f.slice(8, 14)))).toEqual(Array.from({ length: 17 }, (_, i) => i + 1));
  });
  it.each(GRANTS)('changes no row, can be taken back and run again, and ends like an empty one (%s default grants)', async (grants) => {
    const open = async (upTo: number) => { const db = await PGlite.create({ extensions: { pgcrypto } }); await prepare(db, grants, upTo); return db; };
    const db = await open(16), empty = await open(17), b = new Bench(db, grants);
    try {
      // Bookings, a payment, a suspended center, a line in the log, and emails that wait: one of them was tried already
      const day = (await db.query<{ d: string }>(`select ((now() at time zone 'Africa/Cairo')::date + 7)::text d`)).rows[0].d;
      await db.exec('begin'); await b.as('customerA', `select create_booking($1::uuid, $2::uuid, $3::uuid, $4::date, 'morning', $5)`, [CARS.a, CENTERS.a, SERVICES.a, day, PRICE.a]);
      await b.asUser(USERS.admin, `select admin_record_payment(${PAY.replace('CENTER', CENTERS.b).replace('ID', ID)})`, [], TWO); await b.asUser(USERS.admin, `select admin_set_center_status($1::uuid, 'suspended', 'Reason')`, [CENTERS.b], TWO);
      await db.exec(`update private.messages set attempts = 2, problem = 'provider_error' where id = (select min(id) from private.messages); commit`);
      const names = (await db.query<{ t: string }>(`select schemaname || '.' || tablename t from pg_tables where schemaname in ('public', 'private', 'auth') order by 1`)).rows.map((r) => r.t);
      const rows = async () => { const out: Record<string, unknown> = {}; for (const t of names) out[t] = (await db.query(`select to_jsonb(x) - 'held' r from ${t} x order by 1`)).rows; return out; };
      const before = await rows(), was = [await structure(db), await permissions(db)]; expect((before['private.messages'] as unknown[]).length).toBeGreaterThan(1); expect(before['public.bookings']).toHaveLength(1);
      for (let i = 0; i < 2; i++) {
        await runAsOwner(db, readMigration(FILE)); expect(await rows()).toEqual(before); expect([await structure(db), await permissions(db)]).toEqual([await structure(empty), await permissions(empty)]);
        await db.exec('begin'); expect(await run(b.asUser(USERS.admin, 'select * from platform_stats()', [], { aal: 'aal1' }))).toBe('Not allowed'); expect((await b.asUser(USERS.admin, 'select * from platform_stats()', [], TWO))[0].bookings).toBe(1); await db.exec('rollback');
        await runAsOwner(db, UNDO); expect(await rows()).toEqual(before); expect([await structure(db), await permissions(db)]).toEqual(was);
        await db.exec('begin'); expect(await run(b.asUser(USERS.admin, 'select * from platform_stats()', [], { aal: 'aal1' }))).toBe('ok'); await db.exec('rollback');
      }
    } finally { await db.close(); await empty.close(); }
  }, 60_000);
});

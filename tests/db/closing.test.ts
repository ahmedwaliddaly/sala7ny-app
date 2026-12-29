// Batch 7B, migration 14: closing a center, and what is left of its owner.
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describe, expect, it } from 'vitest';
import { Bench, CENTERS, GRANTS, MODELS, PRICE, USERS, migrationFiles, permissions, prepare, readMigration, runAsOwner, saveCenter, structure, typed, type Db, type Who } from './bench';
import { usePglite } from './pglite';

const says = (p: Promise<unknown>) => p.then(() => 'done', (e: Error) => e.message);
const AGAIN = 'Type your password again to close the center', CLOSED = 'This center is closed for good', NAME = 'Type the name of the center as it is written here', RECORDS = 'The account of this owner has other records, so it cannot be deleted';
const suspend = (b: Bench, center: string = CENTERS.a) => b.as('admin', `select admin_set_center_status($1::uuid, 'suspended', 'They do not answer')`, [center]);
/** A center with contact details that can be found again. */
const known = (b: Bench) => b.arrange(`update centers set name_ar = 'مركز أ', phone = '02 7777 1234', whatsapp = '01077771234', address = '77 Hidden St', address_ar = '٧٧ شارع', lat = 30.077, lng = 31.077 where id = $1`, [CENTERS.a])
  .then(() => b.arrange(`update profiles set full_name = 'Mounir Owner', phone = '01088881234' where id = $1`, [USERS.centerA]));
const SECRETS = ['Mounir', '01088881234', 'center-a@test.local', USERS.centerA], CONTACT = ['7777 1234', '01077771234', '77 Hidden St', '٧٧ شارع', '30.077', '31.077'];
const tablesOf = async (db: Db) => (await db.query(`select n.nspname || '.' || relname t from pg_class c join pg_namespace n on n.oid = relnamespace where relkind = 'r' and nspname in ('public', 'private', 'auth') order by 1`)).rows.map((r) => r.t as string);
/** The tables with a row that holds one of these. */
async function search(db: Db, words: string[]) {
  const found = new Set<string>();
  for (const t of await tablesOf(db)) for (const { r } of (await db.query(`select to_jsonb(x)::text r from ${t} x`)).rows) if (words.some((w) => (r as string).includes(w))) found.add(t);
  return [...found];
}
const all = async (db: Db) => { const out: Record<string, unknown> = {}; for (const t of await tablesOf(db)) out[t] = (await db.query(`select to_jsonb(x)::text r from ${t} x order by 1`)).rows; return JSON.stringify(out); };

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const test = usePglite(grants);

  it('C3, C4, C7: the visits end without a missed visit, the owner is gone, and the history stays', test(async (b) => {
    await known(b);
    const done = await b.completed(); await b.as('customerA', `select add_review($1::uuid, 5::smallint, 'Good')`, [done]);
    await b.as('admin', `select admin_record_payment(gen_random_uuid(), $1::uuid, 800, current_date, current_date + 100, current_date + 130, 'cash')`, [CENTERS.a]);
    const confirmed = await b.book('customerA', { win: 'afternoon' }); await b.respond(confirmed, 'accept');
    const requested = await b.book('customerB', { win: 'dropoff' }), late = await b.book('customerB', { win: 'afternoon', day: await b.day(8) });
    await suspend(b);
    // Suspending already closed the requests. Data from before 08 can still have one.
    await b.arrange(`update bookings set status = 'requested' where id = any ($1)`, [[requested, late]]); await b.arrange(`delete from booking_events where status = 'rejected'`);
    await b.arrange(`update bookings set expires_at = now() - interval '1 hour' where id = $1`, [late]);
    await b.asUser(USERS.centerA, 'insert into cars (owner_id, car_model_id, year, plate) values ($1, $2, 2018, $3)', [USERS.centerA, MODELS.a, 'Mounir 1']);
    const kept = async () => JSON.stringify([await b.sql('select * from reviews'), await b.sql('select * from service_records'), await b.sql('select * from center_payments'), await b.sql('select * from center_billing order by 1'), await b.sql('select * from bookings where id = $1', [done]), await b.sql('select name, name_ar, area, status, rating_avg, rating_count from centers order by id'), await b.sql('select id, no_show_count from profiles where role = $1 order by id', ['customer'])]);
    const before = await kept(), actions = await b.count('admin_actions');
    await b.close(CENTERS.a, ' center a ');
    expect(await kept()).toBe(before);
    expect(await b.sql('select id, status from bookings where id = any ($1) order by status', [[confirmed, requested, late]])).toEqual([{ id: requested, status: 'rejected' }, { id: late, status: 'expired' }, { id: confirmed, status: 'cancelled' }]);
    expect(await b.sql(`select booking_id, status, actor from booking_events where note = 'The center closed for good' order by status`)).toEqual([{ booking_id: requested, status: 'rejected', actor: 'admin' }, { booking_id: confirmed, status: 'cancelled', actor: 'admin' }]);
    // The person is in no table, the contact details are in one
    expect(await search(b.db, SECRETS)).toEqual([]); expect(await search(b.db, CONTACT)).toEqual(['public.closed_centers']);
    expect(await b.count('admin_actions')).toBe(actions + 1);
    expect(await b.one('select action, target_id, admin_id from admin_actions order by id desc limit 1')).toEqual({ action: 'center_closed', target_id: CENTERS.a, admin_id: USERS.admin });
    expect(await b.one('select p.full_name, p.phone, p.role, p.account_id, p.deleted_at = c.closed_at same from centers c join profiles p on p.id = c.owner_id where c.id = $1', [CENTERS.a])).toEqual({ full_name: 'Former owner', phone: null, role: 'center', account_id: null, same: true });
    // Who sees what. The customers who were there still find the center in their history
    const look = 'select phone, whatsapp, address, address_ar, lat, lng, closed_at is not null closed from centers where id = $1', empty = { phone: '', whatsapp: null, address: '', address_ar: null, lat: null, lng: null, closed: true };
    expect(await b.as('customerA', look, [CENTERS.a])).toEqual([empty]); expect(await b.as('admin', look, [CENTERS.a])).toEqual([empty]);
    for (const who of ['signedOut', 'centerB'] as Who[]) expect(await b.as(who, look, [CENTERS.a]), who).toEqual([]);
    expect(await b.as('admin', 'select phone, whatsapp, address, address_ar, lat, lng from closed_centers')).toEqual([{ phone: '02 7777 1234', whatsapp: '01077771234', address: '77 Hidden St', address_ar: '٧٧ شارع', lat: 30.077, lng: 31.077 }]);
    for (const who of ['customerA', 'customerB', 'centerB', 'pendingCenter'] as Who[]) expect(await b.as(who, 'select * from closed_centers'), who).toEqual([]);
    for (const who of ['signedOut', 'service'] as Who[]) expect(await says(b.as(who, 'select * from closed_centers')), who).toContain('permission denied');
    // The customers to call: only the visits that this ended, and only for the admin
    const seen = async (who: Who) => (await b.as(who, 'select id, b.visit_details v from bookings b where center_id = $1', [CENTERS.a])).filter((r) => r.v).map((r) => [r.id, r.v.customer.phone]).sort();
    expect(await seen('admin')).toEqual([[confirmed, '01000000001'], [requested, '01000000002']].sort()); expect(await seen('customerA')).toEqual([]);
  }));

  it('C1: not while it is approved, and not while a car is in its workshop', test(async (b) => {
    const id = await b.inWorkshop(), before = await all(b.db);
    expect(await says(b.close(CENTERS.a, 'Center A'))).toBe('Suspend the center before you close it');
    expect(await all(b.db)).toBe(before);
    await suspend(b);
    for (const status of ['arrived', 'in_progress']) { await b.arrange('update bookings set status = $2::booking_status where id = $1', [id, status]); const was = await all(b.db); expect(await says(b.close(CENTERS.a, 'Center A')), status).toMatch(/^A car is still in the workshop/); expect(await all(b.db)).toBe(was); }
    await b.complete(id, PRICE.a); await b.close(CENTERS.a, 'Center A');
    await b.close(CENTERS.pending, 'Center P'); // pending
    await suspend(b, CENTERS.b); await b.arrange(`update centers set status = 'rejected' where id = $1`, [CENTERS.b]); await b.close(CENTERS.b, 'Center B');
    expect(await b.count('centers', 'closed_at is not null')).toBe(3);
  }));

  it('C2: the right name, and a password typed in the last 5 minutes', test(async (b) => {
    await known(b); await suspend(b); const before = await all(b.db);
    for (const name of ['', ' ', 'Center B', 'Center', 'Center A.', 'مركز ب', null as unknown as string]) expect(await says(b.close(CENTERS.a, name)), String(name)).toBe(NAME);
    for (const claims of [{}, typed(301), typed(0, 'otp'), typed(0, 'recovery'), typed(0, 'token_refresh'), typed(0, 'oauth'), { amr: 'password' }]) expect(await says(b.close(CENTERS.a, 'Center A', claims)), JSON.stringify(claims)).toBe(AGAIN);
    expect(await says(b.close('00000000-0000-4000-8000-00000000dead', 'Center A'))).toBe('Center not found');
    expect(await all(b.db)).toBe(before);
    await b.close(CENTERS.a, 'مركز أ'); expect(await says(b.close(CENTERS.a, 'Center A'))).toBe(CLOSED);
  }));

  it('E1: nobody but an admin closes a center', test(async (b) => {
    await suspend(b); await b.leave(USERS.customerB); const before = await all(b.db);
    for (const who of ['customerA', 'customerB', 'centerA', 'centerB', 'pendingCenter'] as const) expect(await says(b.close(CENTERS.a, 'Center A', typed(), who)), who).toBe('Not allowed');
    for (const who of ['signedOut', 'service'] as Who[]) for (const call of [`admin_close_center('${CENTERS.a}', 'Center A')`, `private.ended_by_closing('${CENTERS.a}')`]) expect(await says(b.as(who, `select ${call}`)), who).toContain('permission denied');
    for (const who of ['centerA', 'admin'] as Who[]) for (const sql of [`update centers set closed_at = now()`, 'delete from closed_centers', `insert into closed_centers (center_id, closed_at, phone, address) values ('${CENTERS.a}', now(), 'x', 'x')`, `update closed_centers set phone = 'x'`]) expect(await says(b.as(who, sql)), sql).toContain('permission denied');
    expect(await all(b.db)).toBe(before);
  }));

  it('C5: never approved again, not even in the SQL editor, and the owner starts again as a new center', test(async (b) => {
    await b.completed(); await suspend(b); await b.close(CENTERS.a, 'Center A');
    for (const status of ['approved', 'suspended', 'rejected', 'pending']) expect(await says(b.as('admin', 'select admin_set_center_status($1::uuid, $2::center_status, $3)', [CENTERS.a, status, 'x'])), status).toBe(CLOSED);
    for (const change of [`status = 'approved'`, 'closed_at = null', `phone = '16000'`, `owner_id = '${USERS.centerB}'`, `address = 'x'`]) expect(await says(b.sql(`update centers set ${change} where id = '${CENTERS.a}'`)), change).toBe(CLOSED);
    await b.as('customerA', `select add_review(id, 3::smallint, 'After it closed') from bookings`); // its rating still changes
    expect((await b.one('select rating_avg::float r from centers where id = $1', [CENTERS.a])).r).toBe(3);
    const next = '00000000-0000-4000-8000-0000000000aa';
    await b.signUp(next, 'center-a@test.local', { full_name: 'Mounir', phone: '01000000003', role: 'center' });
    expect(await b.asUser(next, 'select id from bookings')).toEqual([]);
    const [{ id }] = await saveCenter((sql, params) => b.asUser(next, sql, params), { name: 'Center A', area: 'Nozha', address: '1', phone: '16000', opens_at: '10:00', closes_at: '22:00', closed_days: [5], response_hours: 3, brand_ids: [2] });
    await b.as('admin', `select admin_set_center_status($1::uuid, 'approved')`, [id]);
    expect(await b.sql(`select status, closed_at is null open from centers where name = 'Center A' order by created_at`)).toEqual([{ status: 'suspended', open: false }, { status: 'approved', open: true }]);
    await b.as('admin', `select admin_set_center_status($1::uuid, 'suspended', 'x')`, [id]); await b.close(id, 'Center A'); // and again
    expect(await b.count('profiles', `full_name = 'Former owner'`)).toBe(2);
  }));

  it('C7: when any step fails, nothing at all happened', test(async (b) => {
    const id = await b.book(); await b.respond(id, 'accept'); await suspend(b);
    const before = await all(b.db);
    for (const [table, when] of [['public.booking_events', 'insert'], ['public.bookings', 'update'], ['public.closed_centers', 'insert'], ['public.profiles', 'insert'], ['public.centers', 'update'], ['public.profiles', 'delete'], ['auth.users', 'delete'], ['public.admin_actions', 'insert']]) {
      await b.db.exec(`savepoint broken; create function pg_temp.broken() returns trigger language plpgsql as $$ begin raise exception 'broken on purpose'; end $$; create trigger broken before ${when} on ${table} for each row execute function pg_temp.broken()`);
      expect(await says(b.close(CENTERS.a, 'Center A')), table).toBe('broken on purpose');
      await b.db.exec(`drop trigger broken on ${table}`); expect(await all(b.db), table).toBe(before);
      await b.db.exec('rollback to savepoint broken');
    }
    // An owner with records of another kind: a former admin, somebody who was a customer, and an admin
    for (const [sql, back] of [[`insert into admin_actions (admin_id, action, target_id, created_at) values ('${USERS.centerA}', 'review_hidden', '${USERS.centerA}', now())`, `delete from admin_actions where admin_id = '${USERS.centerA}'`],
      [`update bookings set customer_id = '${USERS.centerA}'`, `update bookings set customer_id = '${USERS.customerA}'`], [`update profiles set role = 'admin' where id = '${USERS.centerA}'`, `update profiles set role = 'center' where id = '${USERS.centerA}'`]]) {
      await b.arrange(sql); const half = await all(b.db); expect(await says(b.close(CENTERS.a, 'Center A')), sql).toBe(RECORDS); expect(await all(b.db)).toBe(half); await b.arrange(back);
    }
  }));

  it('the token of the former owner opens nothing', test(async (b) => {
    const id = await b.completed(); await suspend(b); await b.close(CENTERS.a, 'Center A'); const before = await all(b.db);
    for (const t of ['centers', 'bookings', 'profiles', 'closed_centers', 'service_packages']) expect(await b.as('centerA', `select ${t === 'centers' ? 'id' : '*'} from ${t}`), t).toEqual([]);
    expect(await says(b.respond(id, 'accept'))).toBe('Request not found'); expect(await says(b.changeCenter({ phone: '16000' }))).toBe('Not your center');
    expect(await says(b.as('centerA', `insert into service_packages (center_id, name) values ('${CENTERS.a}', 'x')`))).toContain('row-level security');
    expect(await all(b.db)).toBe(before);
  }));
});

describe('the migration on a filled database', () => {
  const filled = async (grants: 'old' | 'new', upTo: number, fn: (db: PGlite, b: Bench) => Promise<void>) => { const db = await PGlite.create({ extensions: { pgcrypto } }); try { await prepare(db, grants, upTo); await fn(db, new Bench(db, grants)); } finally { await db.close(); } };
  const tx = async <T>(db: PGlite, fn: () => Promise<T>) => { await db.exec('begin'); try { const r = await fn(); await db.exec('commit'); return r; } catch (e) { await db.exec('rollback'); throw e; } };
  const file = readMigration(migrationFiles()[13]), undo = fs.readFileSync('supabase/undo/20261227000014_google_support_closing_undo.sql', 'utf8');
  it.each(GRANTS)('it changes no row, it can be undone and run again, and a closed center stays closed (%s grants)', async (grants) => {
    await filled(grants, 13, async (db, b) => {
      await tx(db, async () => { await known(b); await b.completed(); const id = await b.book('customerB'); await b.respond(id, 'accept'); await b.as('admin', `select admin_set_support('01001234567')`); });
      const rows = async () => JSON.stringify(await Promise.all(['bookings', 'cars', 'reviews', 'service_records', 'booking_events', 'admin_actions', 'profiles', 'center_payments'].map(async (t) => (await db.query(`select to_jsonb(x)::text r from ${t} x order by 1`)).rows).concat((async () => (await db.query('select id, owner_id, name, phone, whatsapp, address, address_ar, lat, status from centers order by id')).rows)(), (async () => (await db.query('select support_whatsapp from app_settings')).rows)())));
      const before = await rows(), was = [await structure(db), await permissions(db)];
      await runAsOwner(db, file); expect(await rows()).toBe(before);
      const now = [await structure(db), await permissions(db)];
      await filled(grants, 14, async (empty) => { expect(now).toEqual([await structure(empty), await permissions(empty)]); });
      await runAsOwner(db, undo); expect(await rows()).toBe(before); expect([await structure(db), await permissions(db)]).toEqual(was);
      await runAsOwner(db, file);
      await tx(db, async () => { await suspend(b); await b.close(CENTERS.a, 'Center A'); });
      const gone = await rows(), contact = async () => (await db.query('select * from closed_centers')).rows, kept = await contact(), closed = async () => (await db.query('select id, closed_at from centers where closed_at is not null')).rows, when = await closed();
      await runAsOwner(db, undo); // the owner does not come back, and the way to reach the center is kept, for nobody
      expect(await rows()).toBe(gone); expect(await contact()).toEqual(kept); expect(await search(db, SECRETS)).toEqual([]);
      for (const who of ['admin', 'customerA', 'signedOut'] as Who[]) expect(await tx(db, () => says(b.as(who, 'select * from closed_centers'))), who).toContain('permission denied');
      await runAsOwner(db, file); expect(await rows()).toBe(gone); expect(await closed()).toEqual(when); expect(when).toHaveLength(1);
      expect([await structure(db), await permissions(db)]).toEqual(now);
      expect(await tx(db, () => says(b.as('admin', `select admin_set_center_status($1::uuid, 'approved')`, [CENTERS.a])))).toBe(CLOSED);
    });
  }, 90_000);
});

// Batch 5B: what 09, 10 and 12 do with rows that exist, and that a database filled after 08 ends the same as an empty one.
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describe, expect, it } from 'vitest';
import { Bench, CENTERS, GRANTS, PRICE, USERS, migrationFiles, permissions, prepare, readMigration, runAsOwner, saveCenter, structure, type Grants } from './bench';

const FILES = migrationFiles();
const undo = (n: number) => fs.readFileSync(`supabase/undo/${FILES[n - 1].replace('.sql', '_undo.sql')}`, 'utf8');
const within = async (grants: Grants, upTo: number, fn: (db: PGlite, b: Bench) => Promise<void>) => {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  try { await prepare(db, grants, upTo); await fn(db, new Bench(db, grants)); } finally { await db.close(); }
};
/** Every call of a bench needs a transaction. */
const tx = async <T>(db: PGlite, fn: () => Promise<T>) => { await db.exec('begin'); try { const r = await fn(); await db.exec('commit'); return r; } catch (e) { await db.exec('rollback'); throw e; } };
const run = async (db: PGlite, from: number, to: number) => { for (let n = from; n <= to; n++) await runAsOwner(db, readMigration(FILES[n - 1])); };
const ONCE = '00000000-0000-4000-8000-000000000990';

/** What 08 leaves in real life: visits in every state, an admin's record, plans and dates of their own. */
async function fill(db: PGlite, b: Bench) {
  return tx(db, async () => {
    await b.setClock('2027-01-13T06:00:00Z'); // Wednesday, 8:00
    const day = (n: number) => new Date(Date.parse('2027-01-13') + n * 86_400_000).toISOString().slice(0, 10);
    const ids: Record<string, string> = {};
    ids.confirmed = await b.book('customerA', { day: day(1), win: 'dropoff' }); await b.respond(ids.confirmed, 'accept');
    ids.moved = await b.book('customerB', { day: day(2) }); await b.respond(ids.moved, 'propose', day(3), 'dropoff'); await b.as('customerB', 'select accept_proposal($1::uuid)', [ids.moved]);
    ids.suggested = await b.book('customerB', { day: day(5) }); await b.respond(ids.suggested, 'propose', day(6), 'dropoff');
    ids.requested = await b.book('customerA', { day: day(6), center: 'b' });
    ids.done = await b.book('customerA', { day: day(0), win: 'afternoon' }); await b.respond(ids.done, 'accept'); await b.advance(ids.done, 'arrived'); await b.complete(ids.done, PRICE.a);
    await b.sql(`update centers set plan = 'pro', monthly_fee_egp = 950, trial_ends_at = '2026-11-30' where id = $1`, [CENTERS.a]);
    await b.sql(`update centers set trial_ends_at = '2027-03-01' where id = $1`, [CENTERS.b]);
    await b.sql(`create or replace function private.clock() returns timestamptz language sql volatile set search_path = '' as $$ select now() $$`);
    return ids;
  });
}
const kept = async (db: PGlite) => (await db.query(`select b.id, b.status, b.day, b.win, b.expires_at, b.quoted_price_egp, b.final_price_egp, b.updated_at from bookings b order by id`)).rows;

describe.each(GRANTS)('with the %s default grants', (grants) => {
  it('an empty database and one that was filled after 08 end with the same tables, grants and functions', async () => {
    await within(grants, 8, async (db, b) => {
      const clock = `select pg_get_functiondef('private.clock()'::regprocedure) f`, was = (await db.query<{ f: string }>(clock)).rows[0].f;
      const ids = await fill(db, b), before = await kept(db);
      await db.exec(was); // the real clock, exactly as 07 made it
      await db.exec('alter function private.clock() owner to owner');
      await run(db, 9, FILES.length);
      await within(grants, Infinity, async (empty) => {
        expect(await structure(db)).toEqual(await structure(empty));
        expect(await permissions(db)).toEqual(await permissions(empty));
      });
      expect(await kept(db)).toEqual(before);
      const agreed = async (id: string) => (await db.query<Record<string, Date | string | null>>('select ends_at, proposed_ends_at, confirmed_by from bookings where id = $1', [id])).rows[0];
      expect(await agreed(ids.confirmed)).toEqual({ ends_at: new Date('2027-01-14T17:00:00Z'), proposed_ends_at: null, confirmed_by: 'center' });
      expect(await agreed(ids.moved)).toEqual({ ends_at: new Date('2027-01-16T17:00:00Z'), proposed_ends_at: null, confirmed_by: 'customer' });
      expect(await agreed(ids.suggested)).toEqual({ ends_at: new Date('2027-01-18T11:00:00Z'), proposed_ends_at: new Date('2027-01-19T17:00:00Z'), confirmed_by: null });
      expect((await db.query('select center_id, plan, trial_ends_on::text, monthly_fee_egp from center_billing order by center_id')).rows).toEqual([
        { center_id: CENTERS.a, plan: 'pro', trial_ends_on: '2026-11-30', monthly_fee_egp: 950 }, { center_id: CENTERS.b, plan: 'trial', trial_ends_on: '2027-03-01', monthly_fee_egp: 800 },
        { center_id: CENTERS.pending, plan: 'trial', trial_ends_on: null, monthly_fee_egp: 800 }]); // never approved
    });
  }, 90_000);

  it('after the cleanup a center can be made and edited, also in the SQL editor, and approved', async () => {
    await within(grants, 12, (db, b) => tx(db, async () => {
      await b.sql('delete from centers where id = $1', [CENTERS.pending]);
      const [{ id }] = await saveCenter((sql, params) => b.as('pendingCenter', sql, params), { name: 'New', area: 'Nozha', address: '1', phone: '16000', opens_at: '10:00', closes_at: '22:00', closed_days: [5], response_hours: 3, brand_ids: [2, 1, 2] });
      await saveCenter((sql, params) => b.as('pendingCenter', sql, params), { id, name: 'Newer', area: 'Nozha', address: '2', phone: '16000', opens_at: '10:00', closes_at: '22:00', closed_days: [], response_hours: 3, brand_ids: [3] });
      await b.sql(`update centers set name_ar = 'ج' where id = $1`, [id]);
      await b.as('admin', `select admin_set_center_status($1::uuid, 'approved')`, [id]);
      expect(await b.one('select name, name_ar, address, status, (select array_agg(brand_id) from center_brands where center_id = c.id) brands, (select sum(slots)::int from capacity_windows where center_id = c.id) spots from centers c where id = $1', [id]))
        .toEqual({ name: 'Newer', name_ar: 'ج', address: '2', status: 'approved', brands: [3], spots: 6 * 8 });
      // The guard of the row still stands behind the grants
      await db.exec('grant update on centers to authenticated; create policy "test" on centers for all to authenticated using (true)');
      for (const change of [`status = 'approved'`, 'rating_avg = 5', `owner_id = '${USERS.centerB}'`]) await expect(b.as('centerA', `update centers set ${change}${change.startsWith('status') ? ', rating_count = 9' : ''}`)).rejects.toThrow('Not allowed');
    }));
  }, 90_000);
});

it('saving a center is all or nothing, and only for its owner', async () => {
  await within('new', 12, (db, b) => tx(db, async () => {
    const before = JSON.stringify([await b.sql('select * from centers order by id'), await b.sql('select * from center_brands order by 1, 2')]);
    for (const [change, why] of [[{ name: 'X', brand_ids: [] }, 'Pick at least one brand'], [{ name: 'X', brand_ids: [1, 999] }, 'foreign key'], [{ name: 'X', brand_ids: null }, 'Pick at least one brand'], [{ name: ' ' }, 'centers_name'], [{ name: 'X', closed_days: [9] }, 'centers_closed_days'], [{ id: CENTERS.b, name: 'X' }, 'Not your center']] as const) await expect(b.changeCenter(change as object), why).rejects.toThrow(why);
    await expect(saveCenter((sql, params) => b.as('customerA', sql, params), { name: 'X', area: 'Maadi', address: '1', phone: '16000', opens_at: '09:00', closes_at: '19:00', closed_days: [], response_hours: 2, brand_ids: [1] })).rejects.toThrow('Not allowed');
    expect(JSON.stringify([await b.sql('select * from centers order by id'), await b.sql('select * from center_brands order by 1, 2')])).toBe(before);
    await b.sql('delete from centers where id = $1', [CENTERS.pending]);
    await expect(saveCenter((sql, params) => b.as('pendingCenter', sql, params), { name: 'X', area: 'Maadi', address: '1', phone: '16000', opens_at: '09:00', closes_at: '19:00', closed_days: [], response_hours: 2, brand_ids: [999] })).rejects.toThrow('foreign key');
    expect([await b.count('centers', `owner_id = '${USERS.pendingCenter}'`), await b.count('center_billing')]).toEqual([0, 2]); // nothing of the half center stays
  }));
}, 90_000);

it('12 stops on any difference between the two copies, names the centers, and changes nothing', async () => {
  await within('old', 11, async (db) => {
    const DIFFERENT: [string, string][] = [
      [`update centers set plan = 'free' where id = '${CENTERS.a}'`, `Center A (${CENTERS.a}): plan free and trial`],
      [`update centers set monthly_fee_egp = 5 where id = '${CENTERS.a}'`, `Center A (${CENTERS.a}): fee 5 and 800`],
      [`update centers set trial_ends_at = '2026-01-01' where id = '${CENTERS.b}'`, `Center B (${CENTERS.b}): trial until 2026-01-01 and `],
      [`delete from center_billing where center_id = '${CENTERS.b}'`, `Center B (${CENTERS.b}): missing in center_billing`],
      [`alter table center_billing disable trigger center_billing_copy; update center_billing set trial_ends_on = null where center_id = '${CENTERS.a}'; alter table center_billing enable trigger center_billing_copy`, `Center A (${CENTERS.a}): approved without a trial date`],
    ];
    const state = async () => JSON.stringify([await structure(db), await permissions(db), (await db.query('select * from centers order by id')).rows, (await db.query('select * from center_billing order by center_id')).rows]);
    const same = await state();
    for (const [change, message] of DIFFERENT) {
      const before = (await db.query<Record<string, unknown>>('select * from center_billing')).rows, centers = (await db.query<Record<string, unknown>>('select id, plan, monthly_fee_egp, trial_ends_at::text from centers')).rows;
      await db.exec(change);
      const changed = await state();
      const said = await runAsOwner(db, readMigration(FILES[11])).then(() => 'it ran', (e: Error) => e.message);
      expect(said).toContain('Migration 12 stopped and changed nothing. centers and center_billing are not the same:'); expect(said).toContain(message);
      expect(said.split('\n')).toHaveLength(2);
      expect(await state()).toBe(changed);
      await db.exec('delete from center_billing');
      for (const r of before) await db.query('insert into center_billing values ($1, $2, $3, $4)', [r.center_id, r.plan, r.trial_ends_on, r.monthly_fee_egp]);
      for (const c of centers) await db.query('update centers set plan = $2, monthly_fee_egp = $3, trial_ends_at = $4 where id = $1', [c.id, c.plan, c.monthly_fee_egp, c.trial_ends_at]);
    }
    expect((await state()).length).toBe(same.length);
    await runAsOwner(db, readMigration(FILES[11]));
  });
}, 90_000);

it('12 stops when a function still names a removed column', async () => {
  await within('new', 11, async (db) => {
    await db.exec(`create function private.forgotten() returns int language plpgsql as $$ declare c public.centers; begin select * into c from public.centers limit 1; return c.monthly_fee_egp; end $$`);
    await expect(runAsOwner(db, readMigration(FILES[11]))).rejects.toThrow('These functions still use the old columns: private.forgotten()');
    expect((await db.query(`select 1 from information_schema.columns where table_name = 'centers' and column_name = 'plan'`)).rows).toHaveLength(1);
  });
}, 90_000);

it('the undo of 10 stops while there is a payment, and the undo of 12 brings the values back', async () => {
  await within('new', 12, async (db, b) => {
    await tx(db, async () => {
      await b.as('admin', `select admin_set_plan($1::uuid, 'pro', 990, 'Test')`, [CENTERS.a]);
      await b.as('admin', `select admin_record_payment($1::uuid, $2::uuid, 990, current_date - 1, current_date + 100, current_date + 130, 'cash')`, [ONCE, CENTERS.a]);
    });
    await runAsOwner(db, undo(12));
    const rows = (await db.query('select c.plan, c.monthly_fee_egp fee, c.trial_ends_at = b.trial_ends_on same from centers c join center_billing b on b.center_id = c.id order by c.id')).rows;
    expect(rows).toEqual([{ plan: 'pro', fee: 990, same: true }, { plan: 'trial', fee: 800, same: true }, { plan: 'trial', fee: 800, same: null }]);
    await runAsOwner(db, undo(11));
    await expect(runAsOwner(db, undo(10))).rejects.toThrow('It would delete 1 payments');
    expect((await db.query('select count(*)::int n from center_payments')).rows).toEqual([{ n: 1 }]);
    await db.exec('truncate center_payments');
    await runAsOwner(db, undo(10));
    expect((await db.query('select plan, monthly_fee_egp fee from centers where id = $1', [CENTERS.a])).rows).toEqual([{ plan: 'pro', fee: 990 }]);
  });
}, 90_000);

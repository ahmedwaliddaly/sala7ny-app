// supabase/checks/after_migrations.sql: the owner runs it on the real project. Here it must say OK for a right database, PROBLEM for every door that is opened by mistake, and change nothing.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GRANTS, type Bench } from './bench';
import { CRON } from './mail';
import { usePglite } from './pglite';

const FILE = 'supabase/checks/after_migrations.sql', SQL = fs.readFileSync(FILE, 'utf8');
type Line = { '#': number; Question: string; Answer: 'OK' | 'PROBLEM'; What: string };

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const test = usePglite(grants), before = usePglite(grants, 16);
  // As on Supabase, somebody who owns our tables runs it. It says "read only" to the database, so a file that changes something fails.
  const run = async (b: Bench) => { await b.db.exec('savepoint check_; set local role owner'); try { return (await b.db.query(SQL)).rows as Line[]; } finally { await b.db.exec('rollback to savepoint check_'); } };
  const problems = async (b: Bench) => (await run(b)).filter((l) => l.Answer !== 'OK').map((l) => l['#']);
  /** Without the two extensions, which this database doesn't have. */
  const extensions = async (b: Bench) => { await b.db.exec(CRON); await b.db.exec('set local role owner; select private.schedule_jobs(); reset role'); };

  it('a right database: everything is OK, except the extensions that are off', test(async (b) => {
    const all = await run(b); expect(all.filter((l) => l.Answer !== 'OK' && l['#'] < 13)).toEqual([]);
    expect(all.map((l) => l['#'])).toEqual(Array.from({ length: 14 }, (_, i) => i + 1)); expect(all[12]).toMatchObject({ Answer: 'PROBLEM', What: 'Turn on Cron, then run: select private.schedule_jobs();: Cron is off' });
    await extensions(b); expect(await problems(b)).toEqual([14]);
  }));

  it('it only reads: a transaction that allows no change accepts it, and it is one statement', test(async (b) => {
    await b.db.exec('set transaction read only'); expect(await run(b)).toHaveLength(14);
    expect(SQL.replace(/--.*$/gm, '').trim().split(/;\s*$/)[0]).not.toMatch(/\b(insert into|update \w+ set|delete from|create |alter |drop |grant |revoke |truncate table)\b/i);
  }));

  it('it shows no person', test(async (b) => { const text = JSON.stringify(await run(b)); for (const secret of ['test.local', '0100000', 'Customer A']) expect(text).not.toContain(secret); }));

  it.each([
    [2, 'alter table public.cars disable row level security'], [1, 'drop table public.app_settings cascade'],
    [3, 'grant select on public.profiles to anon'], [3, 'grant select (owner_id) on public.cars to anon'], [3, 'revoke select on public.brands from anon'], [3, 'grant execute on function public.platform_stats() to public'],
    [4, 'grant update on public.bookings to authenticated'], [4, 'grant update (role) on public.profiles to authenticated'], [4, 'grant select on public.center_payments to authenticated'], [4, 'create view public.everybody as select * from public.profiles; grant select on public.everybody to authenticated'],
    [5, 'grant select on public.bookings to service_role'], [6, 'grant execute on function private.make_admin(text) to authenticated'], [6, 'grant execute on function private.expire_requests to public'],
    [7, 'alter default privileges in schema public grant select on tables to anon'], [7, 'alter default privileges in schema public grant execute on functions to authenticated'],
    [8, 'alter function public.free_spots reset search_path'],
    [9, `create or replace function private.is_admin() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') $$`],
    [9, `create or replace function private.is_admin() returns boolean language sql stable security definer set search_path = '' as $$ select coalesce(auth.jwt() ->> 'aal' = 'aal2', false) or exists (select 1 from public.profiles) $$`],
    [10, `create function public.admin_new() returns int language sql set search_path = '' as $$ select 1 $$`], [12, 'delete from public.package_prices; delete from public.bookings; delete from public.cars; delete from public.car_models'],
  ])('line %i says PROBLEM after: %s', (n, sql) => test(async (b) => { await b.db.exec('set local session_replication_role = replica'); await b.db.exec(`set local role owner; ${sql}; reset role`); expect(await problems(b)).toContain(n); })());

  it('jobs: one that is missing or has another time is a PROBLEM', test(async (b) => {
    await extensions(b); await b.db.exec(`savepoint one; delete from cron.job where jobname = 'sala7ny-send'`); expect(await problems(b)).toContain(13);
    await b.db.exec(`rollback to savepoint one; update cron.job set schedule = '0 0 * * *' where jobname = 'sala7ny-expire'`); expect(await problems(b)).toContain(13);
  }));

  // The owner copies these from docs/REHEARSAL.md. If the document changes, the test runs the new text.
  const snippet = (name: string, email: string) => {
    const all = [...fs.readFileSync('docs/REHEARSAL.md', 'utf8').replace(/\r/g, '').matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]).filter((s) => s.includes(`-- rehearsal: ${name}\n`));
    expect(all).toHaveLength(1); expect(all[0]).toContain('your-admin-email'); return all[0].replaceAll('your-admin-email', email);
  };
  const adminEmail = async (b: Bench) => (await b.db.query(`select u.email from auth.users u join public.profiles p using (id) where p.role = 'admin' limit 1`)).rows[0] as { email: string };
  const passwordOnly = async (b: Bench, email: string) => { await b.db.exec('savepoint snippet'); try { await b.db.exec(snippet('password only', email)); return 'no error'; } catch (e) { return (e as Error).message; } finally { await b.db.exec('rollback to savepoint snippet'); } };

  it('the rehearsal, a password only: "Not allowed" with 17, PROBLEM without it, and a wrong email says so', async () => {
    await test(async (b) => { const { email } = await adminEmail(b); expect(await passwordOnly(b, email)).toBe('Not allowed'); expect(await passwordOnly(b, 'nobody@test.local')).toContain('No account uses this email'); })();
    await before(async (b) => { const { email } = await adminEmail(b); expect(await passwordOnly(b, email)).toContain('PROBLEM'); })();
  });

  it('the rehearsal, a lost phone: removes the phone and the sessions of that admin, and of nobody else', test(async (b) => {
    const { email } = await adminEmail(b);
    await b.db.exec(`create table if not exists auth.sessions (id uuid default gen_random_uuid(), user_id uuid); create table if not exists auth.mfa_factors (id uuid default gen_random_uuid(), user_id uuid)`);
    await b.db.exec(`delete from auth.sessions; delete from auth.mfa_factors; insert into auth.sessions (user_id) select id from auth.users; insert into auth.mfa_factors (user_id) select id from auth.users`);
    const left = async (t: string) => (await b.db.query(`select u.email from auth.users u where not exists (select 1 from auth.${t} x where x.user_id = u.id)`)).rows;
    await b.db.exec(snippet('lost phone', email));
    expect(await left('sessions')).toEqual([{ email }]); expect(await left('mfa_factors')).toEqual([{ email }]);
  }));

  it('before migration 17 it says that the second step is missing', before(async (b) => { expect(await problems(b)).toContain(9); }));
});

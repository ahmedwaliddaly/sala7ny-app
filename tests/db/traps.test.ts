// Mistakes that look like a fix. They show how Postgres behaves, so these tests stay as they are after the fixes.
// They run on the first three migrations only, the database they were a trap for.
// Plan: N1, N2, and problems 1 and 3 in section 0.2.
import { describe, expect, it } from 'vitest';
import { CENTERS, type Bench } from './bench';
import { usePglite } from './pglite';

describe('traps for migration 04 and later', () => {
  const test = usePglite('old', 3);
  const fakeRating = (b: Bench) => b.as('centerA', 'update centers set rating_avg = 5 where id = $1', [CENTERS.a]);
  const rating = async (b: Bench) => (await b.one('select rating_avg::float as avg from centers where id = $1', [CENTERS.a])).avg;
  const review = async (b: Bench) => { const v = await b.completed(); await b.as('customerA', 'select add_review($1::uuid, 3::smallint)', [v]); };
  const guard = (security: string, when: string) => `create function guard() returns trigger language plpgsql ${security} set search_path = '' as $$
    begin if ${when} and new.rating_avg is distinct from old.rating_avg then raise exception 'Not allowed'; end if; return new; end $$`;
  const attach = 'create trigger guard before update on public.centers for each row execute function guard()';
  const byRole = `current_user in ('anon', 'authenticated')`;

  it('N1: a new parameter adds a second function, and the old one stays callable', test(async (b) => {
    await b.sql(`create or replace function cancel_booking(p_booking uuid, p_reason text, p_extra boolean) returns void language sql as $$ select $$`);
    expect(await b.sql(`select 1 from pg_proc where proname = 'cancel_booking'`)).toHaveLength(2);
    const booking = await b.book();
    await b.as('customerA', `select cancel_booking($1::uuid, 'Old copy')`, [booking]);
    expect((await b.booking(booking)).status).toBe('cancelled');
  }));

  it('N2: a guard that only asks "is this an admin?" also stops the real rating', test(async (b) => {
    await b.sql(guard('security definer', 'not public.is_admin()')); await b.sql(attach);
    await expect(fakeRating(b)).rejects.toThrow('Not allowed');
    await expect(review(b)).rejects.toThrow('Not allowed');
  }));

  it('a guard by database role does nothing when it is security definer', test(async (b) => {
    await b.sql(guard('security definer', byRole)); await b.sql(attach);
    await fakeRating(b);
    expect(await rating(b)).toBe(5);
  }));

  it('the same guard as security invoker refuses the center and lets the real review through', test(async (b) => {
    await b.sql(guard('security invoker', byRole)); await b.sql(attach);
    await expect(fakeRating(b)).rejects.toThrow('Not allowed');
    await review(b);
    expect(await rating(b)).toBe(3);
  }));

  it('closing later functions works only without "in schema"', test(async (b) => {
    const open = async (name: string) => {
      await b.sql(`create function ${name}() returns int language sql as $$ select 1 $$`);
      return b.as('signedOut', `select ${name}() n`).then(() => true, (e) => { expect(e.message).toBe(`permission denied for function ${name}`); return false; });
    };
    await b.sql('alter default privileges in schema public revoke execute on functions from anon, authenticated'); // what old projects add
    await b.sql('alter default privileges in schema public revoke execute on functions from public');
    expect(await open('one')).toBe(true);
    await b.sql('alter default privileges revoke execute on functions from public');
    expect(await open('two')).toBe(false);
  }));
});

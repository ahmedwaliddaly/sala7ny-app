// Batch 7B, migration 14: people who come with Google, the mobile number, and the recent sign-in.
import { describe, expect, it } from 'vitest';
import { normalizeCall } from '../../src/lib/logic';
import { CARS, CENTERS, GRANTS, MODELS, PRICE, SERVICES, USERS, typed, type Bench } from './bench';
import { usePglite } from './pglite';

const says = (p: Promise<unknown>) => p.then(() => 'done', (e: Error) => e.message);
const NEW = '00000000-0000-4000-8000-0000000000aa', EMAIL = 'real-owner@test.local', MOBILE = 'Add your mobile number before you book';
const person = (b: Bench, id = NEW) => b.one('select full_name, phone, role from profiles where id = $1', [id]);
/** What Supabase does when somebody comes with Google and the email is there but was never confirmed (internal/api/external.go, models/user.go): the password goes, the data becomes Google's, and then the email is confirmed. */
const linkUnconfirmed = async (b: Bench, id = NEW, data: object = { full_name: 'Real Owner', name: 'Real Owner', avatar_url: 'https://photo.test/1' }) => {
  const as = async (sql: string, params: unknown[]) => { await b.db.exec('savepoint s; set local role auth_service'); try { await b.db.query(sql, params); } finally { await b.db.exec('reset role'); } };
  await as('update auth.users set encrypted_password = null, raw_user_meta_data = $2 where id = $1', [id, JSON.stringify(data)]);
  await as(`update auth.users set raw_app_meta_data = '{"provider":"google","providers":["google"]}' where id = $1`, [id]);
  await as('update auth.users set email_confirmed_at = now() where id = $1', [id]);
};
const book = (b: Bench, id: string, car: string) => b.asUser(id, `select create_booking($1::uuid, $2::uuid, $3::uuid, $4::date, 'morning', $5::int) id`, [car, CENTERS.a, SERVICES.a, '2099-01-01', PRICE.a]);

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const test = usePglite(grants);

  it('A3, A5: always a customer, with the name from Google, without the photo and without a number', test(async (b) => {
    for (const [i, [data, name]] of ([[{ full_name: 'Mona Ali', name: 'x' }, 'Mona Ali'], [{ name: ' Mona Ali ' }, 'Mona Ali'], [{ role: 'center', name: 'Mona' }, 'Mona'], [{ role: 'admin', phone: '01012345678', full_name: 'Mona' }, 'Mona'], [{ full_name: ['x'], name: 5 }, ''], [{}, ''], [{ name: 'x'.repeat(500) }, 'x'.repeat(80)]] as [object, string][]).entries()) {
      const id = `00000000-0000-4000-8000-0000000002${10 + i}`; await b.google(id, `g${i}@test.local`, { ...data, avatar_url: 'https://photo.test/1', picture: 'https://photo.test/1' });
      expect(await person(b, id), JSON.stringify(data).slice(0, 60)).toEqual({ full_name: name, phone: null, role: 'customer' });
    }
    for (const t of (await b.sql(`select relname t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`)).map((r) => r.t)) expect((await b.db.query(`select 1 from ${t} x where to_jsonb(x)::text like '%photo.test%'`)).rows, t).toEqual([]);
    await b.asUser('00000000-0000-4000-8000-000000000210', `update profiles set full_name = 'Mona A.'`);
    expect((await person(b, '00000000-0000-4000-8000-000000000210')).full_name).toBe('Mona A.');
    // Our own form still makes centers
    await b.signUp(NEW, EMAIL, { role: 'center', full_name: 'C', phone: '01012345678' }); expect(await person(b)).toEqual({ full_name: 'C', phone: '01012345678', role: 'center' });
  }));

  it('A4: nothing that a stranger typed for somebody else\'s email stays when the owner comes with Google', test(async (b) => {
    for (const role of ['center', 'customer']) {
      await b.db.exec('savepoint one');
      await b.signUp(NEW, EMAIL, { full_name: 'Stranger', phone: '01099999999', role });
      await b.db.exec(`update auth.users set encrypted_password = 'hash of the stranger' where id = '${NEW}'`);
      expect((await person(b)).full_name).toBe('Stranger');
      await linkUnconfirmed(b);
      expect(await person(b), role).toEqual({ full_name: 'Real Owner', phone: null, role: 'customer' });
      await b.db.exec('rollback to savepoint one');
    }
  }));
  it('A4: confirming by email, and Google on an account that was confirmed before, change nothing', test(async (b) => {
    await b.signUp(NEW, EMAIL, { full_name: 'Mine', phone: '01012345678', role: 'center' });
    await b.db.exec(`update auth.users set encrypted_password = 'my hash' where id = '${NEW}'; update auth.users set email_confirmed_at = now() where id = '${NEW}'`);
    const mine = { full_name: 'Mine', phone: '01012345678', role: 'center' }; expect(await person(b)).toEqual(mine);
    await b.db.exec(`update auth.users set raw_user_meta_data = '{"full_name":"From Google"}', raw_app_meta_data = '{"provider":"email","providers":["email","google"]}' where id = '${NEW}'`);
    expect(await person(b)).toEqual(mine);
    // The seeded people were never confirmed here either: an admin keeps the role, and somebody with visits keeps them
    await b.book(); await linkUnconfirmed(b, USERS.customerA); await linkUnconfirmed(b, USERS.admin);
    expect([(await person(b, USERS.customerA)).full_name, (await person(b, USERS.admin)).role]).toEqual(['Customer A', 'admin']);
  }));

  it('A6: no booking without a mobile number, for new and for older accounts', test(async (b) => {
    await b.google(NEW, EMAIL);
    const [{ id: car }] = await b.asUser(NEW, 'insert into cars (owner_id, car_model_id, year) values ($1, $2, 2020) returning id', [NEW, MODELS.a]);
    expect(await says(book(b, NEW, car))).toBe(MOBILE);
    expect(await says(b.asUser(NEW, `update profiles set phone = '02 1234 5678'`))).toContain('Enter an Egyptian mobile number');
    await b.asUser(NEW, `update profiles set phone = '+20 101 234 5678'`);
    expect(await says(book(b, NEW, car))).toBe('Pick a day within the next 30 days'); // the next question
    for (const phone of [null, '', '16000', '0223456789']) { await b.arrange('update profiles set phone = $2 where id = $1', [USERS.customerB, phone]); expect(await says(b.book('customerB')), String(phone)).toBe(MOBILE); }
    expect(await b.count('bookings')).toBe(0);
  }));

  it('A8: a recent Google sign-in counts only for an account with Google, and nothing else counts', test(async (b) => {
    const AGAIN = 'Type your password again to delete the account';
    expect(await says(b.leave(USERS.customerA, typed(0, 'oauth')))).toBe(AGAIN); // this account has no Google
    await b.google(NEW, EMAIL);
    for (const claims of [typed(301, 'oauth'), typed(0, 'google'), typed(0, 'otp'), typed(0, 'magiclink'), typed(0, 'sso/saml'), typed(0, 'token_refresh'), typed(0, 'recovery'), typed(0, 'email/signup'), typed(0, 'OAuth'), {}, { amr: ['oauth'] }, { app_metadata: { providers: ['google'] } }, { amr: [{ method: 'oauth', timestamp: 'now' }] }])
      expect(await says(b.leave(NEW, claims)), JSON.stringify(claims)).toBe(AGAIN);
    // Nobody writes "I have Google" into their own account
    expect(await says(b.as('customerA', `update auth.users set raw_app_meta_data = '{"providers":["google"]}'`))).toContain('permission denied');
    expect(await says(b.leave(NEW, typed(290, 'oauth')))).toBe('done'); expect(await b.count('auth.users', `email = '${EMAIL}'`)).toBe(0);
    await b.google('00000000-0000-4000-8000-0000000000ab', EMAIL); // and signs up again, as somebody new
    expect(await b.count('profiles', `id = '00000000-0000-4000-8000-0000000000ab'`)).toBe(1);
  }));

  it('E1: the new internal functions cannot be called', test(async (b) => {
    for (const who of ['customerA', 'centerA', 'admin', 'signedOut', 'service'] as const) for (const call of [`private.name_in('{}')`, `private.normalize_call('19999')`, `private.ended_by_closing('${CARS.a}')`, 'private.signed_in_now()']) expect(await says(b.as(who, `select ${call}`)), who).toContain('permission denied');
  }));

  it('D: a car or a record of a deleted account says "Sign in first"', test(async (b) => {
    await b.leave(USERS.customerA);
    expect(await says(b.as('customerA', `insert into cars (owner_id, car_model_id, year) values ('${USERS.customerA}', ${MODELS.a}, 2020)`))).toBe('Sign in first');
    expect(await says(b.as('customerA', `insert into service_records (car_id, title, service_date) values ('${CARS.a}', 'x', '2026-01-01')`))).toBe('Sign in first');
  }));

  it('a number to call means the same in the app and in the database', test(async (b) => {
    for (const n of ['01001234567', '+20 100 123 4567', '02 2345 6789', '(02) 2345-6789', '+20 2 23456789', '03 456 7890', '+2034567890', '050 123 4567', '013 123 4567', '19xxx', '19999', '15 000', '١٦٠٠٠', '14000', '12345', '122', '123', '', ' ', '0100', '02 2345 678', '0212345678901', '010 1234 56789', '+1 212 555 0100', 'abc', '20 19999', '+2019999'])
      expect(normalizeCall(n), n).toBe((await b.one('select private.normalize_call($1) v', [n])).v);
  }));
});

// Real races of batch 5B, part B: two admins, or one admin who clicks twice, at the payments of one center.
// Each one runs 50 times as it is, and 50 times without the locks of the center and its billing row. The second half has to go wrong.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CENTERS, migrationFiles, prepare, readMigration, runAsOwner } from './bench';
import { ROUNDS, done, run, total, type Race } from './race';
import { startServer, type Connection } from './server';

let server: Awaited<ReturnType<typeof startServer>> | undefined;
let owner: Connection, admin: Connection, admin2: Connection, admin3: Connection;
let paid = '';
const record = (c: Connection, id: string, from = 0, to = 29) => c.query(`select admin_record_payment($1::uuid, $2::uuid, 800, private_day(0), private_day($3::int), private_day($4::int), 'cash')`, [id, CENTERS.a, from, to]);
const cancel = (c: Connection) => c.query(`select admin_void_payment($1::uuid, 'Typed twice')`, [paid]);
const fee = (c: Connection) => c.query(`select admin_set_plan($1::uuid, 'pro', 900, 'Agreed')`, [CENTERS.a]);
const clear = () => owner.exec(`truncate center_payments; delete from admin_actions; update center_billing set plan = 'trial', monthly_fee_egp = 800`);
/** Payments that count, all rows, and lines in the record. */
const now = async () => (await owner.query('select (select count(*)::int from center_payments where voided_at is null) counts, (select count(*)::int from center_payments) rows, (select count(*)::int from admin_actions) lines')).rows[0];

/** The lock functions as they are in the files, and the same without a lock and with a longer moment between looking and writing. */
const from = (n: number, name: string) => { const t = readMigration(migrationFiles()[n - 1]).replace(/\r\n/g, '\n'), i = t.indexOf(`create function private.${name}(`); return t.slice(i, t.indexOf('$$;', i) + 3).replace('create function', 'create or replace function'); };
const RESTORE = `${from(7, 'lock_center')}\n${from(10, 'lock_billing')}`;
const PAUSE = 'perform pg_sleep(0.01 + random() * 0.01);';
const WITHOUT: Race['without'] = ['the locks of the center and its billing row', `
  create or replace function private.lock_center(p_id uuid, p_change boolean default false) returns public.centers language plpgsql set search_path = '' as $$ declare r public.centers; begin select * into r from public.centers where id = p_id; return r; end $$;
  create or replace function private.lock_billing(p_center uuid) returns public.center_billing language plpgsql set search_path = '' as $$ declare r public.center_billing; begin select * into r from public.center_billing where center_id = p_center; ${PAUSE} return r; end $$;
  create or replace function private.pause_payment() returns trigger language plpgsql set search_path = '' as $$ begin ${PAUSE} return new; end $$;
  create or replace trigger pause_before_payment before insert on public.center_payments for each row execute function private.pause_payment();`];
const BACK = `drop trigger if exists pause_before_payment on public.center_payments; drop function if exists private.pause_payment();`;

const RACES: Race[] = [
  { title: 'the same payment sent twice', without: WITHOUT, prepare: async () => { paid = randomUUID(); }, calls: () => [() => record(admin, paid), () => record(admin2, paid)],
    wrong: async (m) => { const n = await now(); return done(m) === 2 && n.rows === 1 && n.lines === 1 ? null : `${n.rows} payments, ${n.lines} lines, ${done(m)} told done`; } },
  { title: 'two payments for some of the same days', without: WITHOUT, calls: () => [() => record(admin, randomUUID()), () => record(admin2, randomUUID(), 15, 44)],
    wrong: async (m) => { const n = await now(); return done(m) === 1 && n.rows === 1 && n.lines === 1 && m.includes('Some of these days are already paid for') ? null : `${n.rows} payments for the same days`; } },
  { title: 'voiding a payment while two admins record the same days again', without: WITHOUT, prepare: async () => { paid = randomUUID(); await record(admin, paid); }, calls: () => [() => cancel(admin), () => record(admin2, randomUUID()), () => record(admin3, randomUUID())],
    wrong: async (m) => { const n = await now(); return m[0] === 'done' && n.counts <= 1 && n.counts === done(m.slice(1)) && n.lines === 1 + done(m) ? null : `${n.counts} payments count for the same days`; } },
  { title: 'two admins change the fee', without: WITHOUT, calls: () => [() => fee(admin), () => fee(admin2)], wrong: async (m) => { const n = await now(); return done(m) === 1 && n.lines === 1 ? null : `${n.lines} lines for one change`; } },
];

beforeAll(async () => {
  server = await startServer();
  owner = await server.connect();
  await prepare(owner, 'old');
  await owner.exec(`create function public.private_day(n int) returns date language sql stable as $$ select (now() at time zone 'Africa/Cairo')::date + n $$; grant execute on function public.private_day(int) to authenticated`);
  [admin, admin2, admin3] = await Promise.all(Array.from({ length: 3 }, () => server!.connect()));
  await Promise.all([admin, admin2, admin3].map((c) => c.become('admin')));
});
afterAll(async () => { await server?.stop(); });
afterEach(async () => { await runAsOwner(owner, BACK); await runAsOwner(owner, RESTORE); });

describe.each(RACES)('$title', (race) => {
  it(`is right ${ROUNDS} times`, async () => {
    const wrong = await run(race, clear);
    console.log(`RESULT ${race.title}: wrong in ${total(wrong)} of ${ROUNDS} rounds`);
    expect(wrong).toEqual({});
  });
  it('goes wrong without its protection', async () => {
    await runAsOwner(owner, race.without[1]);
    const wrong = await run(race, clear);
    console.log(`WITHOUT ${race.without[0]}, ${race.title}: wrong in ${total(wrong)} of ${ROUNDS} rounds ${JSON.stringify(wrong)}`);
    expect(total(wrong)).toBeGreaterThan(0);
  });
});

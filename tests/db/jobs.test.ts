// Migration 15: the number of a customer with an open booking, and the jobs.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CARS, CENTERS, GRANTS, SERVICES, USERS, migrationFiles, readMigration, type Bench } from './bench';
import { CRON } from './mail';
import { usePglite } from './pglite';

const NEEDED = 'You have an open booking, so the center needs your number. You can change it, but not remove it';
const says = (p: Promise<unknown>) => p.then(() => 'done', (e: Error) => e.message);
const ME = USERS.customerA;
/** Without its own transaction, so that it can run inside the one of a test. */
const body = (sql: string) => sql.replace(/^begin;$/m, '').replace(/^commit;$/m, '');

describe('A: the number of a customer with an open booking', () => {
  const test = usePglite('new');
  const phone = (v: string | null) => [`update profiles set phone = $2 where id = $1`, [ME, v]] as [string, unknown[]];
  it('stays while a booking is open, whoever asks, and can still be changed', test(async (b) => {
    const id = await b.book();
    for (const step of ['requested', 'confirmed', 'arrived', 'in_progress'] as const) {
      if (step === 'confirmed') await b.respond(id, 'accept'); else if (step !== 'requested') await b.advance(id, step);
      expect(await says(b.as('customerA', ...phone(null))), step).toBe(NEEDED);
      expect(await says(b.sql(...phone(null))), step).toBe(NEEDED);
    }
    expect(await says(b.as('customerA', ...phone('')))).toBe(NEEDED);
    expect(await says(b.as('customerA', ...phone('+20 100 123 4567')))).toBe('done');
    expect((await b.one('select phone from profiles where id = $1', [ME])).phone).toBe('01001234567');
    await b.complete(id, 4200);
    expect(await says(b.as('customerA', ...phone(null)))).toBe('done');
  }));
});

const JOBS = ['sala7ny-daily', 'sala7ny-expire', 'sala7ny-send', 'sala7ny-timed'];
describe.each(GRANTS)('B: the jobs, with the %s default grants', (grants) => {
  const test = usePglite(grants), before = usePglite(grants, 14);
  /** The last migrations as somebody runs them who has pg_cron, or not. */
  const migrate = async (b: Bench) => { for (const f of migrationFiles().slice(14)) await b.db.exec(`set local role owner; ${body(readMigration(f))}; reset role`); };
  const jobs = async (b: Bench) => (await b.db.query('select jobname, schedule, command from cron.job order by jobname')).rows;

  it('B5: without pg_cron the migrations run, and say that nothing is scheduled', before(async (b) => {
    await migrate(b);
    expect((await b.one('select private.schedule_jobs() s')).s).toMatch(/^NOTHING IS SCHEDULED, because pg_cron is off/);
    await b.db.exec(CRON); // turned on later
    expect((await b.one('select private.schedule_jobs() s')).s).toMatch(/^Scheduled/);
    expect((await jobs(b)).map((j) => j.jobname)).toEqual(JOBS);
  }));
  it('with it there are four jobs, also after running it again, and every one of them works', before(async (b) => {
    await b.db.exec(CRON); await migrate(b);
    await b.one('select private.schedule_jobs()');
    const all = await jobs(b);
    expect(all.map((j) => [j.jobname, j.schedule])).toEqual([['sala7ny-daily', '*/15 * * * *'], ['sala7ny-expire', '*/5 * * * *'], ['sala7ny-send', '* * * * *'], ['sala7ny-timed', '*/5 * * * *']]);
    for (const j of all) await b.sql(j.command);
  }));
  it('the undo files take the jobs away again, one after the other', before(async (b) => {
    await b.db.exec(CRON); await migrate(b);
    const undo = (n: string) => b.db.exec(`set local role owner; ${body(fs.readFileSync(`supabase/undo/${n}_undo.sql`, 'utf8'))}; reset role`);
    await undo('20261229000016_messages'); expect((await jobs(b)).map((j) => j.jobname)).toEqual(['sala7ny-daily', 'sala7ny-expire']);
    await b.sql('select private.run_daily()');
    await undo('20261229000015_jobs'); expect(await jobs(b)).toEqual([]);
    await migrate(b); expect((await jobs(b)).map((j) => j.jobname)).toEqual(JOBS); // and forward again
  }));

  it('B1: an overdue request gets one event, however often the job runs', test(async (b) => {
    const id = await b.book(); await b.arrange(`update bookings set expires_at = now() - interval '1 minute' where id = $1`, [id]);
    expect([(await b.one('select private.expire_requests() n')).n, (await b.one('select private.expire_requests() n')).n]).toEqual([1, 0]);
    expect(await b.count('booking_events', `booking_id = '${id}' and status = 'expired'`)).toBe(1);
  }));

  it('B2: closes confirmed visits at a suspended center only when their time has passed, and gives nobody a missed visit', test(async (b) => {
    const day = await b.day(1), one = await b.book('customerA', { day }), two = await b.book('customerB', { day: await b.day(3) }), other = await b.book('customerB', { center: 'b', day });
    for (const x of [one, two]) await b.respond(x, 'accept'); await b.respond(other, 'accept', null, null, 'centerB');
    await b.as('admin', `select admin_set_center_status($1, 'suspended', 'x')`, [CENTERS.a]);
    const run = async () => (await b.one('select private.run_daily() r')).r;
    await b.setClock(await b.at(1, '12:59')); expect(await run()).toBe('0 past visits closed');
    await b.setClock(await b.at(2, '03:29')); expect(await run()).toBe('nothing to do');
    await b.setClock(await b.at(2, '03:30')); expect(await run()).toBe('1 past visits closed'); expect(await run()).toBe('nothing to do');
    expect([(await b.booking(one)).status, (await b.booking(two)).status, (await b.booking(other)).status]).toEqual(['cancelled', 'confirmed', 'confirmed']);
    expect(await b.count('profiles', 'no_show_count > 0')).toBe(0);
    // Off for two days: the next run does it all, once
    await b.setClock(await b.at(6, '15:00')); expect(await run()).toBe('1 past visits closed'); expect(await run()).toBe('nothing to do');
  }));

  it('B2: messages are deleted 30 days after they were finished, and one that still waits never is', test(async (b) => {
    for (const [status, ago] of [['sent', 31], ['sent', 29], ['late', 31], ['waiting', null]] as const) await b.sql(`insert into private.messages (kind, account_id, created_at, useful_until, next_try_at, status, done_at) values ('accepted', $1, now() - interval '40 days', now() + interval '9 days', now(), $2, now() - make_interval(days => $3))`, [ME, status, ago]);
    await b.setClock(await b.at(0, '04:00')); await b.sql('select private.run_daily()');
    expect((await b.sql('select status from private.messages order by id')).map((r) => r.status)).toEqual(['sent', 'waiting']);
  }));

  it('nobody can start a job or read its table through the API', test(async (b) => {
    for (const who of ['signedOut', 'customerA', 'centerA', 'admin', 'service'] as const) {
      for (const f of ['run_daily()', 'close_past_blocked()', `first_today('daily', '00:00')`, 'schedule_jobs()', 'clean_job_log()', 'queue_timed()', 'expire_requests()']) expect(await says(b.as(who, `select private.${f}`)), `${who} ${f}`).toMatch(/^permission denied for/);
      expect(await says(b.as(who, 'select * from private.job_days'))).toMatch(/^permission denied for/);
    }
  }));
});

describe('B3, B4: the clock in Cairo', () => {
  const test = usePglite('new');
  /** Runs the jobs every 5 minutes of real time, as pg_cron does, and writes down what they did. */
  const live = async (b: Bench, from: string, to: string) => {
    await b.sql(`create or replace function private.clock() returns timestamptz language sql volatile set search_path = '' as $$ select current_setting('test.now')::timestamptz $$`);
    await b.sql('create table if not exists private.did (job text, at timestamp)');
    await b.db.exec(`do $$ declare t timestamptz; begin for t in select generate_series('${from}'::timestamptz, '${to}'::timestamptz, interval '5 minutes') loop
      perform set_config('test.now', t::text, true);
      if private.run_daily() <> 'nothing to do' then insert into private.did values ('daily', t at time zone 'Africa/Cairo'); end if;
      perform private.queue_timed();
    end loop; end $$`);
    return { daily: (await b.sql(`select at::text from private.did order by at`)).map((r) => r.at), messages: (await b.sql(`select kind, (created_at at time zone 'Africa/Cairo')::text at, about_day::text d from private.messages order by created_at, id`)).map((r) => `${r.kind} ${r.at}`) };
  };
  const confirmed = (b: Bench, n: number, day: string) => b.arrange(`insert into bookings (id, customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, created_at, ends_at, confirmed_at, confirmed_by)
    values ($1, $2, $3, $4, $5, $6::date, 'morning', 'confirmed', 100, '2027-01-01', private.cairo_moment($6::date, '13:00'), '2027-01-02', 'center')`, [`00000000-0000-4000-8000-0000000009${String(n).padStart(2, '0')}`, ME, CARS.a, CENTERS.a, SERVICES.a, day]);

  // Friday 30 April: 00:00 becomes 01:00. Thursday 28 October: 24:00 becomes 23:00.
  it.each([['2027-04-28', ['2027-04-29', '2027-04-30', '2027-05-01']], ['2027-10-26', ['2027-10-27', '2027-10-28', '2027-10-29', '2027-10-30']]])('the days around %s: everything once a day, at the right hour', (from, days) => test(async (b) => {
    for (const [i, d] of days.entries()) await confirmed(b, i, d);
    const did = await live(b, `${from} 12:00+00`, `${days.at(-1)} 12:00+00`);
    expect(did.daily).toEqual([`${from} 14:00:00`, `${from} 15:00:00`].filter((x) => did.daily.includes(x)).concat(days.map((d) => `${d} 03:30:00`)));
    const eve = [from, ...days.slice(0, -1)];
    const kind = (k: string) => did.messages.filter((m) => m.startsWith(k));
    expect(kind('visit_tomorrow')).toEqual(eve.map((d) => `visit_tomorrow ${d} 18:00:00`));
    // The trials of the test centers are over by then, so there is something to sum up every day
    expect(kind('admin_summary').slice(1)).toEqual(days.map((d) => `admin_summary ${d} 10:00:00`)); expect(kind('admin_summary')[0]).toContain(from);
    expect(did.messages).toHaveLength(kind('visit_tomorrow').length + kind('admin_summary').length);
  })());

  it('a job that was off for two days sends no reminder of a day that is over', test(async (b) => {
    await b.arrange(`update center_billing set trial_ends_on = '2027-12-01'`);
    for (const [i, d] of ['2027-06-02', '2027-06-03', '2027-06-04', '2027-06-05'].entries()) await confirmed(b, i, d);
    await live(b, '2027-06-01 08:00+00', '2027-06-01 10:00+00'); // off before 6 PM
    const did = await live(b, '2027-06-03 17:00+00', '2027-06-04 08:00+00'); // on again two days later, at 8 PM
    expect(did.messages).toEqual(['visit_tomorrow 2027-06-03 20:00:00']);
    expect((await b.one('select about_day::text d from private.messages')).d).toBe('2027-06-04');
  }));

  it('the trial: one message 7 days before, in the morning. After a pause a late one, and none when it is over', test(async (b) => {
    await b.arrange(`update center_billing set trial_ends_on = '2027-06-20' where center_id = $1`, [CENTERS.a]);
    await b.arrange(`update center_billing set trial_ends_on = '2027-06-10' where center_id = $1`, [CENTERS.b]);
    const did = await live(b, '2027-06-11 12:00+00', '2027-06-14 12:00+00');
    expect(did.messages.filter((m) => m.startsWith('period_ends'))).toEqual(['period_ends 2027-06-13 10:00:00']);
    expect(did.messages.filter((m) => m.startsWith('admin_summary')).map((m) => m.slice(14))).toEqual(['2027-06-11 15:00:00', '2027-06-12 10:00:00', '2027-06-13 10:00:00', '2027-06-14 10:00:00']); // center B is overdue: one a day
  }));
});

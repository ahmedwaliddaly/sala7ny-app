// Migration 16: what is written into the outbox, when it is still true, and who can reach it.
import { describe, expect, it } from 'vitest';
import { CARS, CENTERS, GRANTS, PRICE, USERS, type Bench, type Who } from './bench';
import { NET, deliver, outbox, read, report, take, ticket, turnOn, type Sent } from './mail';
import { usePglite } from './pglite';
import { billing } from '../../src/lib/logic';

const says = (p: Promise<unknown>) => p.then(() => 'done', (e: Error) => e.message);
const brief = (all: Sent[]) => all.map((m) => `${m.kind} > ${m.to.split('@')[0]}`);
const status = (b: Bench, to: string, who = CENTERS.a) => b.as('admin', 'select admin_set_center_status($1, $2::center_status, $3)', [who, to, 'A secret reason']);
const cancel = (b: Bench, id: string) => b.as('customerA', 'select cancel_booking($1)', [id]);
const accept = (b: Bench, id: string) => b.as('customerA', 'select accept_proposal($1)', [id]);
const extra = async (b: Bench, id: string) => (await b.as('centerA', `select request_extra_work($1, 'New <b>brakes</b>', 500) x`, [id]))[0].x as string;
const decide = (b: Bench, x: string, yes: boolean) => b.as('customerA', 'select decide_extra_work($1, $2)', [x, yes]);

describe.each(GRANTS)('the outbox, with the %s default grants', (grants) => {
  const test = usePglite(grants);
  const on = (fn: (b: Bench) => Promise<void>) => test(async (b) => { await turnOn(b); await fn(b); });

  it('C2: a visit from the request to the end: every message, to the right person', on(async (b) => {
    const id = await b.book(); expect(brief(await deliver(b))).toEqual(['new_request > center-a']);
    await b.respond(id, 'propose', await b.day(8), 'afternoon'); expect(brief(await deliver(b))).toEqual(['new_time > customer-a']);
    await accept(b, id); expect(brief(await deliver(b))).toEqual(['new_time_accepted > center-a']);
    await b.advance(id, 'arrived'); expect(await deliver(b)).toEqual([]);
    const one = await extra(b, id), two = await extra(b, id); expect(brief(await deliver(b))).toEqual(['extra_waiting > customer-a', 'extra_waiting > customer-a']);
    await decide(b, one, true); await decide(b, two, false);
    const answers = await deliver(b); expect(brief(answers)).toEqual(['extra_answered > center-a', 'extra_answered > center-a']); expect(answers.map((m) => m.data.yes)).toEqual([true, false]);
    await b.complete(id, PRICE.a); expect(await deliver(b)).toEqual([]);
  }));
  it('C2: accepted, declined, expired and cancelled', on(async (b) => {
    const [yes, no, old, gone] = [await b.book(), await b.book('customerB'), await b.book('customerB', { win: 'afternoon' }), await b.book('customerA', { win: 'afternoon' })];
    await deliver(b);
    await b.respond(yes, 'accept'); await b.respond(no, 'reject'); await cancel(b, gone);
    expect(brief(await deliver(b))).toEqual(['accepted > customer-a', 'declined > customer-b', 'customer_cancelled > center-a']);
    await b.setClock((await b.one(`select to_json(expires_at) #>> '{}' t from bookings where id = $1`, [old])).t); await b.sql('select private.expire_requests()');
    const [m] = await deliver(b); expect([m.kind, m.data.customer_late]).toEqual(['request_expired', false]);
  }));
  it('C2: the center is told when it is approved, rejected and suspended, and never why', on(async (b) => {
    await status(b, 'approved', CENTERS.pending); expect(brief(await deliver(b))).toEqual(['center_approved > pending']);
    await status(b, 'suspended', CENTERS.pending); const m = await deliver(b);
    expect(brief(m)).toEqual(['center_suspended > pending']); expect(JSON.stringify(m)).not.toContain('secret reason');
    await b.arrange(`update centers set status = 'pending' where id = $1`, [CENTERS.b]); await status(b, 'rejected', CENTERS.b); expect(brief(await deliver(b))).toEqual(['center_rejected > center-b']);
  }));
  it('C2: a new center: every admin hears it once, and nobody when it was approved before the message left', on(async (b) => {
    const add = (who: string) => b.sql(`insert into centers (id, owner_id, name, area, address, phone) values (gen_random_uuid(), $1, 'New', 'Maadi', '1', '01000000009')`, [who]);
    await add(USERS.customerB); expect(brief(await deliver(b))).toEqual(['center_waiting > admin']);
    await b.sql(`delete from centers where name = 'New'`); await add(USERS.customerB); await b.sql(`update centers set status = 'approved' where name = 'New'`);
    expect(brief(await deliver(b))).not.toContain('center_waiting > admin');
  }));
  it('C2: suspending a center tells each customer with an open request or a confirmed visit, once', on(async (b) => {
    const visit = await b.book(), request = await b.book('customerB'); await b.respond(visit, 'accept'); await deliver(b);
    await status(b, 'suspended');
    const all = await deliver(b); expect(brief(all).sort()).toEqual(['center_gone > customer-a', 'center_gone > customer-b', 'center_suspended > center-a']);
    expect(Object.fromEntries(all.filter((m) => m.kind === 'center_gone').map((m) => [m.data.booking, m.data.open]))).toEqual({ [visit]: true, [request]: false });
    expect(await deliver(b)).toEqual([]);
  }));
  it('C2: the period that ends in 7 days, only of a center that pays, and the same day as billing() says', on(async (b) => {
    const end = (id: string) => b.one('select private.period_end($1)::text d', [id]).then((r) => r.d);
    const set = async (trial: number | null, plan = 'pro') => b.arrange('update center_billing set trial_ends_on = $2::date, plan = $3 where center_id = $1', [CENTERS.a, trial === null ? null : await b.day(trial), plan]);
    await b.setClock(await b.at(0, '11:00')); await b.arrange('update center_billing set trial_ends_on = $2::date where center_id = $1', [CENTERS.b, await b.day(60)]);
    const run = async () => { await b.sql('select private.queue_timed()'); return deliver(b); };
    await set(8); expect(await run()).toEqual([]);
    await set(7); const [m] = await run(); expect([m.kind, m.data.day, m.data.trial]).toEqual(['period_ends', await b.day(7), true]); expect(await run()).toEqual([]);
    await set(7, 'free'); expect(await end(CENTERS.a)).toBeNull(); await set(null); expect(await end(CENTERS.a)).toBeNull();
    await set(5); await b.arrange(`insert into center_payments (id, center_id, amount_egp, paid_on, covers_from, covers_to, method, recorded_by, created_at) values (gen_random_uuid(), $1, 800, $2, $3, $4, 'cash', $5, now())`, [CENTERS.a, await b.day(0), await b.day(6), await b.day(36), USERS.admin]);
    expect(await end(CENTERS.a)).toBe(await b.day(36)); expect(await run()).toEqual([]);
    for (const trial of [null, -5, 3, 40]) for (const plan of ['trial', 'pro', 'free'] as const) { // the app and the database name the same day
      await set(trial, plan); const [row] = await b.sql(`select trial_ends_on::text trial_ends_on, private.paid_until(trial_ends_on, array[$2::date], array[$3::date], $4::date)::text paid_until from center_billing where center_id = $1`, [CENTERS.a, await b.day(6), await b.day(36), await b.day(0)]);
      expect(await end(CENTERS.a), `${plan} ${trial}`).toBe(billing({ plan, trial_ends_on: row.trial_ends_on, paid_until: row.trial_ends_on && row.paid_until }).until);
    }
    await b.arrange('delete from center_payments'); await set(6); await b.sql('select private.queue_timed()'); await set(6, 'free'); // changed in the meantime: the message that waits is no longer true
    expect(await deliver(b)).toEqual([]);
  }));
  it('C2: the summary: at most one a day, and only when there is something to do', on(async (b) => {
    const run = async () => { await b.sql('select private.queue_timed()'); return (await deliver(b)).filter((m) => m.kind === 'admin_summary').map((m) => m.data); };
    await b.setClock(await b.at(0, '11:00')); expect(await run()).toEqual([]);
    await b.arrange('update center_billing set trial_ends_on = $1::date where center_id = $2', [await b.day(-1), CENTERS.a]);
    await b.arrange(`insert into private.messages (kind, account_id, created_at, useful_until, next_try_at, status, done_at) values ('accepted', $1, now(), now(), now(), 'failed', private.clock() - interval '1 minute')`, [USERS.customerA]);
    expect(await run()).toEqual([{ overdue: 1, not_sent: 1 }]); expect(await run()).toEqual([]);
    await b.setClock(await b.at(1, '09:59')); expect(await run()).toEqual([]);
    await b.setClock(await b.at(1, '10:00')); expect(await run()).toEqual([{ overdue: 1, not_sent: 0 }]);
  }));

  it('C1: a mistake while writing a message stops nothing', on(async (b) => {
    await b.db.exec(`create or replace function private.queue(p_kind text, p_account uuid, p_until timestamptz, p_booking uuid default null, p_extra uuid default null, p_center uuid default null, p_day date default null, p_urgent boolean default false, p_once text default null) returns void language plpgsql as $$ begin raise exception 'broken on purpose'; end $$`);
    const id = await b.book(); await b.respond(id, 'accept'); await b.advance(id, 'arrived'); await decide(b, await extra(b, id), true); await b.complete(id, PRICE.a + 500);
    expect((await b.booking(id)).status).toBe('completed'); expect(await b.count('booking_events', `booking_id = '${id}'`)).toBeGreaterThan(3);
    await status(b, 'suspended'); expect(await outbox(b)).toEqual([]);
  }));
  it('C1: a booking that fails leaves no message', on(async (b) => {
    const id = await b.book(); await deliver(b);
    expect(await says(b.db.exec(`savepoint x; select public.cancel_booking('${id}')`))).not.toBe('done'); await b.db.exec('rollback to savepoint x');
    expect(await b.count('private.messages', `status = 'waiting'`)).toBe(0);
  }));

  it('C4: a message holds ids, a kind and times, and no text of anybody', on(async (b) => {
    const id = await b.book(); await b.respond(id, 'accept'); await b.advance(id, 'arrived'); await extra(b, id); await status(b, 'suspended');
    const { rows } = await b.db.query(`select column_name c from information_schema.columns where table_schema = 'private' and table_name = 'messages' and data_type = 'text' order by 1`);
    expect(rows.map((r) => r.c)).toEqual(['channel', 'kind', 'once', 'problem', 'status']);
    expect(JSON.stringify(await outbox(b))).not.toMatch(/Customer A|Center A|@|0100000000|brakes|secret/);
    for (const bad of ['who@test.local', 'Customer A', '+2010']) expect(await says(b.sql('update private.messages set problem = $1', [bad]))).toContain('messages_problem');
    await deliver(b); // the address is read in that moment
  }));
  it('C4: the address and the language are the ones of the moment of sending', on(async (b) => {
    await b.respond(await b.book(), 'accept'); await b.as('customerA', `update profiles set lang = 'en' where id = $1`, [USERS.customerA]); await b.arrange(`update auth.users set email = 'new@test.local' where id = $1`, [USERS.customerA]);
    const all = await deliver(b); expect(all.map((m) => [m.kind, m.to, m.lang])).toEqual([['accepted', 'new@test.local', 'en']]); // the request itself was answered, so the center hears nothing
  }));
  it('E3: a center gets no number, note, plate or name of a customer, and a customer no plate', on(async (b) => {
    const id = await b.book(); await b.arrange(`update bookings set customer_notes = 'Ring the bell' where id = $1`, [id]); await b.arrange(`update cars set nickname = 'Betty' where id = $1`, [CARS.a]);
    const [m] = await deliver(b);
    expect(Object.keys(m.data).sort()).toEqual(['booking', 'car', 'center', 'day', 'deadline', 'service', 'win']);
    expect(m.data.car).toEqual({ brand: 'Audi', brand_ar: 'أودي', model: 'A3', year: 2019 });
    await b.respond(id, 'accept'); expect(JSON.stringify([m, ...await deliver(b)])).not.toMatch(/A 1|Ring|Betty|Customer A|01000000001/);
  }));

  // ---------- Still true? ----------
  const untrue: [string, string[], (b: Bench) => Promise<unknown>][] = [
    ['cancelled before the center heard of it', [], async (b) => cancel(b, await b.book())],
    ['answered before the message left', ['accepted'], async (b) => b.respond(await b.book(), 'accept')],
    ['two suggestions: only the last one', ['new_time'], async (b) => { const id = await b.book(); await b.respond(id, 'propose', await b.day(8), 'morning'); await b.respond(id, 'propose', await b.day(9), 'morning'); }],
    ['suggested, then accepted', ['accepted'], async (b) => { const id = await b.book(); await b.respond(id, 'propose', await b.day(8), 'morning'); await b.respond(id, 'accept'); }],
    ['accepted, then cancelled', ['customer_cancelled'], async (b) => { const id = await b.book(); await b.respond(id, 'accept'); await cancel(b, id); }],
    ['extra work that was answered', ['extra_answered'], async (b) => { const id = await b.inWorkshop(); await decide(b, await extra(b, id), true); }],
    ['suspended and approved again', ['center_approved'], async (b) => { await status(b, 'suspended'); await status(b, 'approved'); }],
  ];
  it.each(untrue)('C5: %s', (_, kinds, act) => on(async (b) => { await act(b); expect((await deliver(b)).map((m) => m.kind)).toEqual(kinds); expect(await b.count('private.messages', `status in ('waiting', 'sending')`)).toBe(0); })());

  it('C5: a visit moved after its reminder was written: no reminder of the old day, and one of the new day', on(async (b) => {
    const id = await b.book('customerA', { day: await b.day(1) }); await b.respond(id, 'accept'); await b.arrange('delete from private.messages');
    await b.setClock(await b.at(0, '18:00')); await b.arrange(`update bookings set confirmed_at = private.clock() - interval '1 hour' where id = $1`, [id]);
    await b.sql('select private.queue_timed()'); await b.sql('select private.queue_timed()'); expect((await outbox(b, `kind = 'visit_tomorrow'`)).map((m) => m.about_day)).toEqual([await b.day(1)]);
    await b.arrange(`update bookings set day = day + 3, ends_at = ends_at + interval '3 days' where id = $1`, [id]);
    expect((await deliver(b)).filter((m) => m.kind === 'visit_tomorrow')).toEqual([]);
    await b.setClock(await b.at(3, '18:05')); await b.sql('select private.queue_timed()'); await b.sql('select private.queue_timed()');
    expect((await deliver(b)).filter((m) => m.kind === 'visit_tomorrow').map((m) => m.data.day)).toEqual([await b.day(4)]);
  }));
  it('C5: each one is dropped as late after its time, without asking anybody', on(async (b) => {
    await b.respond(await b.book('customerA', { day: await b.day(1) }), 'accept'); await b.setClock(await b.at(1, '13:00'));
    expect(await ticket(b)).toBeNull(); expect((await outbox(b)).map((m) => [m.kind, m.status])).toEqual([['new_request', 'late'], ['accepted', 'late']]);
  }));

  // ---------- Deleting ----------
  it('C3: deleting an account with messages works, and nothing of it is left or sent', on(async (b) => {
    const id = await b.book(); await b.respond(id, 'accept'); await cancel(b, id); await b.respond(await b.book('customerB'), 'accept');
    const [held] = (await take(b)).filter((_, i) => i === 1); // somebody is just about to send
    await b.leave(USERS.customerA);
    expect(await b.count('private.messages', `account_id = '${USERS.customerA}'`)).toBe(0); expect(await read(b, held)).toBeNull(); await report(b, held, 'sent');
    await b.setClock(await b.at(0, '23:00')); expect((await deliver(b)).map((m) => m.to)).not.toContain('customer-a@test.local');
  }));
  it('C3: closing a center with messages works: the owner gets nothing more, and the customers still hear of it', on(async (b) => {
    await b.respond(await b.book(), 'accept'); await b.book('customerB'); await status(b, 'suspended'); await b.close(CENTERS.a, 'Center A');
    expect(await b.count('private.messages', `account_id = '${USERS.centerA}'`)).toBe(0);
    const all = await deliver(b); expect(brief(all).sort()).toEqual(['center_gone > customer-a', 'center_gone > customer-b']); expect(all.map((m) => m.data.open)).toEqual([false, false]);
  }));

  // ---------- Sending ----------
  it('D2: urgent ones first, 20 at a time, and what one run holds the other does not get', on(async (b) => {
    for (let i = 0; i < 25; i++) await b.arrange(`insert into private.messages (kind, account_id, urgent, created_at, useful_until, next_try_at) values ($2, $1, $3, now(), now() + interval '1 day', now())`, [USERS.centerA, i === 24 ? 'new_request' : 'accepted', i === 24]);
    const [one, two, three] = [await take(b), await take(b), await take(b)];
    expect([one.length, two.length, three.length]).toEqual([20, 5, 0]); expect((await outbox(b)).at(-1)!.id).toBe(one[0].id);
    expect(new Set([...one, ...two].map((m) => m.id)).size).toBe(25);
  }));
  it('D3: waits longer after every failure, five times, and then says that it failed', on(async (b) => {
    await b.book(); const at = (await b.one('select created_at::text t from private.messages')).t; const waits: number[] = [];
    let now = at; for (let i = 0; i < 5; i++) {
      await b.setClock(now); const [m] = await take(b); expect((await read(b, m))!.key).toBe(`sala7ny-message-${m.id}`); await report(b, m, 'later', 'down');
      const [row] = await outbox(b); if (row.status === 'waiting') { waits.push(Math.round((await b.one(`select extract(epoch from next_try_at - $1::timestamptz) / 60 n from private.messages`, [now])).n)); now = (await b.one('select next_try_at::text t from private.messages')).t; }
    }
    expect(waits).toEqual([1, 5, 20, 60]); expect((await outbox(b)).map((m) => [m.status, m.attempts, m.problem])).toEqual([['failed', 5, 'down']]);
  }));
  it('D3: a refused address is not tried again, a longer wait is kept but at most an hour, and what nobody tried costs no attempt', on(async (b) => {
    const go = async (result: string, wait: number | null = null) => { await b.arrange('delete from private.messages'); await b.arrange('delete from bookings'); await b.book(); const [m] = await take(b); if (result !== 'back') await read(b, m); await report(b, m, result, 'x', wait); return b.one('select status, attempts, extract(epoch from next_try_at - private.clock())::int wait from private.messages'); };
    await b.setClock(await b.at(1, '10:00'));
    expect(await go('refused')).toMatchObject({ status: 'failed', attempts: 1 }); expect(await go('later', 600)).toMatchObject({ status: 'waiting', wait: 600 });
    expect(await go('later', 999_999)).toMatchObject({ wait: 3600 }); expect(await go('back')).toMatchObject({ status: 'waiting', attempts: 0, wait: 60 });
  }));
  it('D3: a run that never came back: the message is free again after 3 minutes, the old run can change nothing, and after five times it has failed', on(async (b) => {
    await b.setClock(await b.at(1, '10:00')); await b.book('customerA', { day: await b.day(9) });
    const [first] = await take(b); await read(b, first); expect(await take(b)).toEqual([]);
    for (let i = 1; i < 5; i++) { await b.setClock(await b.at(1, `10:${String(i * 3).padStart(2, '0')}`)); const [m] = await take(b); expect(m.id).toBe(first.id); await read(b, m); }
    await report(b, first, 'sent'); expect((await outbox(b))[0].status).toBe('sending');
    await b.setClock(await b.at(1, '10:15')); expect(await take(b)).toEqual([]); expect((await outbox(b)).map((m) => [m.status, m.problem])).toEqual([['failed', 'no_report']]);
  }));

  // ---------- D4 and G1: who can reach it ----------
  it('D4: a ticket works once and for 2 minutes, is never saved, and only a start makes one', test(async (b) => {
    const go = (t: string | null) => says(b.as('service', 'select * from take_messages($1)', [t]));
    await b.book(); expect((await b.one('select private.start_sending() s')).s).toMatch(/^no address yet/);
    await b.sql(`select private.set_sender('https://made-up.supabase.co/functions/v1/send-messages')`); expect((await b.one('select private.start_sending() s')).s).toBe('pg_net is off');
    await b.db.exec(NET); for (const t of [null, '', 'a'.repeat(64)]) expect(await go(t)).toBe('Not allowed');
    const t = (await ticket(b))!; expect(t).toMatch(/^[0-9a-f]{64}$/); expect(JSON.stringify(await b.sql('select *, ticket::text from private.sender'))).not.toContain(t);
    expect(await go(t)).toBe('done'); expect(await go(t)).toBe('Not allowed');
    await b.book('customerB'); const late = (await ticket(b))!; await b.arrange(`update private.sender set ticket_until = now() - interval '1 second'`); expect(await go(late)).toBe('Not allowed');
    for (const bad of ['http://made-up.supabase.co/functions/v1/send-messages', 'https://x.test/other', 'https://a.test/x@b/functions/v1/send-messages']) expect(await says(b.sql('select private.set_sender($1)', [bad]))).toContain('sender_url');
  }));
  it('C6, G1: nobody can read, write or start a message through the API', on(async (b) => {
    const id = await b.book(), [m] = await take(b), before = JSON.stringify(await outbox(b)), gone = '00000000-0000-4000-8000-0000000000dd';
    await b.signUp(gone, 'gone@test.local', { full_name: 'Gone', role: 'customer' }); await b.leave(gone);
    const everybody: [string, (sql: string, p?: unknown[]) => Promise<unknown>][] = [...(['signedOut', 'customerA', 'customerB', 'centerA', 'centerB', 'pendingCenter', 'admin'] as Who[]).map((w) => [w, (s: string, p?: unknown[]) => b.as(w, s, p)] as [string, (sql: string, p?: unknown[]) => Promise<unknown>]), ['deleted', (s, p) => b.asUser(gone, s, p)]];
    const no = /^permission denied for/;
    for (const [who, ask] of [...everybody, ['service', (s: string, p?: unknown[]) => b.as('service', s, p)] as const]) {
      for (const sql of ['select * from private.messages', 'select * from private.sender', 'delete from private.messages', `update private.sender set url = null`, `insert into private.messages (kind) values ('accepted')`,
        `select private.queue('accepted', '${USERS.customerB}', now() + interval '1 day', '${id}')`, 'select private.start_sending()', `select private.set_sender('https://evil.test/functions/v1/send-messages')`, 'select private.mark_late()', 'select private.not_sent(now())', `select private.period_end('${CENTERS.a}')`]) expect(await says(ask(sql)), `${who}: ${sql}`).toMatch(no);
    }
    for (const [who, ask] of everybody) {
      expect(await says(ask('select * from take_messages($1)', ['a'])), who).toMatch(no); expect(await says(ask('select message_to_send($1, $2)', [m.id, m.lease])), who).toMatch(no); expect(await says(ask(`select message_done($1, $2, 'sent')`, [m.id, m.lease])), who).toMatch(no);
      if (who !== 'admin') expect(await says(ask('select * from admin_messages()')), who).toMatch(/^(Not allowed|permission denied)/);
    }
    // The secret key alone: no table with people in it, and no message without the ticket or the right lease
    for (const t of ['profiles', 'bookings', 'cars', 'centers']) expect(await says(b.as('service', `select * from ${t}`)), t).toMatch(no);
    expect(await says(b.as('service', 'select * from admin_messages()'))).toMatch(no); expect(await read(b, { id: m.id, lease: id })).toBeNull(); await report(b, { id: m.id, lease: id }, 'sent');
    expect(JSON.stringify(await outbox(b))).toBe(before);
  }));
  it('C6: a person changes only their own language, and only to one of the two', test(async (b) => {
    const set = (who: Who, whose: string, lang: string) => says(b.as(who, 'update profiles set lang = $2 where id = $1', [whose, lang]));
    expect((await b.one('select lang from profiles where id = $1', [USERS.customerA])).lang).toBe('ar');
    expect(await set('customerA', USERS.customerA, 'en')).toBe('done'); await set('customerA', USERS.customerB, 'en'); expect(await set('customerA', USERS.customerA, 'fr')).toContain('profiles_lang'); expect(await set('signedOut', USERS.customerA, 'ar')).toMatch(/permission denied/);
    expect(await b.count('profiles', `lang = 'en'`)).toBe(1);
  }));
  it('the admin page gets four numbers', on(async (b) => {
    await b.book(); const now = async () => (await b.as('admin', 'select waiting, oldest is not null o, not_sent, last_sent is not null s from admin_messages()'))[0];
    expect(await now()).toEqual({ waiting: 1, o: true, not_sent: 0, s: false }); await deliver(b); expect(await now()).toEqual({ waiting: 0, o: false, not_sent: 0, s: true });
    const m = (await outbox(b))[0]; await b.arrange(`update private.messages set status = 'failed' where id = $1`, [m.id]); expect((await now()).not_sent).toBe(1);
  }));
});

describe('G6: a filled database', () => {
  const test = usePglite('old', 14);
  it('16 runs on one with visits, writes no message about the past, and gives everybody Arabic', test(async (b) => {
    const fs = await import('node:fs'), body = (f: string) => fs.readFileSync(f, 'utf8').replace(/^begin;$/m, '').replace(/^commit;$/m, '');
    const id = await b.book(); await b.respond(id, 'accept'); await b.book('customerB');
    const run = (f: string) => b.db.exec(`set local role owner; ${body(f)}; reset role`);
    await run('supabase/migrations/20261229000015_jobs.sql'); await run('supabase/migrations/20261229000016_messages.sql');
    expect(await outbox(b)).toEqual([]); expect((await b.sql('select distinct lang from profiles')).map((r) => r.lang)).toEqual(['ar']);
    await cancel(b, id); expect((await outbox(b)).map((m) => m.kind)).toEqual(['customer_cancelled']);
    await run('supabase/undo/20261229000016_messages_undo.sql'); await b.book('customerA'); expect((await b.sql('select status from bookings order by created_at')).length).toBe(3);
  }));
});

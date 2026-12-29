// Batch 5A, migration 08: suspending and approving a center, missed visits, hidden reviews and the record of what admins did.
// What each person can read is in privacy.test.ts. The two holes of the review are in late.test.ts.
// The tests set the clock of the rules (private.clock), so they give the same answer at any hour of any day.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describe, expect, it } from 'vitest';
import { CARS, CENTERS, GRANTS, PRICE, SERVICES, USERS, migrationFiles, prepare, readMigration, runAsOwner, type Bench, type Who } from './bench';
import { usePglite } from './pglite';

const refused = (p: Promise<unknown>, why: string | RegExp) => expect(p).rejects.toThrow(why);
const NOT_ACTIVE = 'Your center is not active now. You can only finish the cars that are already in the workshop';
// Wednesday 13 January 2027, 8:00 in Cairo (UTC+2)
const NOW = '2027-01-13T06:00:00Z';
const [TODAY, THU, WED] = ['2027-01-13', '2027-01-14', '2027-01-20'];

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const inTransaction = usePglite(grants);
  const test = (fn: (b: Bench) => Promise<void>) => inTransaction(async (b) => { await b.setClock(NOW); b.day = async (n = 7) => new Date(Date.parse(NOW) + n * 86_400_000).toISOString().slice(0, 10); await fn(b); });
  const set = (b: Bench, status: string, reason: string | null = 'Two complaints', { who = 'admin' as Who, center = CENTERS.a } = {}) => b.as(who, 'select admin_set_center_status($1::uuid, $2::center_status, $3::text)', [center, status, reason]);
  const events = async (b: Bench, booking: string) => (await b.sql('select status, note, actor from booking_events where booking_id = $1 order by created_at, id', [booking])).map((e) => `${e.status} by ${e.actor}: ${e.note}`);
  const status = async (b: Bench, booking: string) => (await b.booking(booking)).status;
  const missed = async (b: Bench, who: 'customerA' | 'customerB' = 'customerA') => (await b.one('select no_show_count n from profiles where id = $1', [USERS[who]])).n;
  const cancel = (b: Bench, booking: string, who: Who = 'customerA') => b.as(who, 'select cancel_booking($1::uuid)', [booking]);
  const actions = (b: Bench) => b.sql('select admin_id, action, target_id, note from admin_actions order by id');
  const confirmed = async (b: Bench, day = WED, who: 'customerA' | 'customerB' = 'customerA', win = 'morning') => { const id = await b.book(who, { day, win }); await b.respond(id, 'accept'); return id; };

  // ---------- Status changes ----------
  it('only the listed changes go through, each with one line in the record', test(async (b) => {
    const all = ['pending', 'approved', 'rejected', 'suspended'], done: string[] = [];
    for (const from of all) for (const to of all) {
      await b.arrange('update centers set status = $2::center_status where id = $1', [CENTERS.a, from]);
      const answer = await set(b, to).then(() => 'done', (e: Error) => e.message);
      if (answer === 'done') done.push(`${from} to ${to}`); else expect(answer).toBe(`Cannot change a ${from} center to ${to}`);
      expect((await b.one('select status from centers where id = $1', [CENTERS.a])).status).toBe(answer === 'done' ? to : from);
    }
    expect(done).toEqual(['pending to approved', 'pending to rejected', 'approved to suspended', 'rejected to approved', 'suspended to approved']);
    expect(await actions(b)).toEqual(['approved', 'rejected', 'suspended', 'approved', 'approved'].map((s) => ({ admin_id: USERS.admin, action: `center_${s}`, target_id: CENTERS.a, note: 'Two complaints' })));
    await refused(b.as('admin', 'select admin_set_center_status($1::uuid, null)', [CENTERS.a]), 'Cannot change a suspended center to');
  }));
  it('suspending and rejecting need a reason, approving does not, and a refused change leaves nothing behind', test(async (b) => {
    const booking = await b.book();
    for (const none of [null, '', '  \n', '\u00a0']) { await refused(set(b, 'suspended', none), 'Write a reason'); await refused(set(b, 'rejected', none, { center: CENTERS.pending }), 'Write a reason'); }
    await refused(set(b, 'suspended', 'x'.repeat(1001)), 'This text is too long. Shorten it');
    expect([await status(b, booking), await b.count('admin_actions'), await b.count('centers', `status = 'approved'`)]).toEqual(['requested', 0, 2]);
    await set(b, 'rejected', '  No address  ', { center: CENTERS.pending }); await set(b, 'approved', null, { center: CENTERS.pending });
    expect((await actions(b)).map((a) => a.note)).toEqual(['No address', null]);
  }));

  // ---------- Suspending ----------
  it('closes every open request in the same moment, also one with a suggested time, and gives its spots back', test(async (b) => {
    const asked = await b.book('customerA', { day: WED }), moved = await b.book('customerB', { day: WED }), late = await b.book('customerA', { day: THU });
    await b.respond(moved, 'propose', THU, 'afternoon'); await b.arrange(`update bookings set expires_at = '2027-01-13T06:01:00Z' where id = $1`, [late]);
    const elsewhere = await b.book('customerA', { center: 'b', day: WED, win: 'afternoon' });
    await b.setClock('2027-01-13T06:02:00Z'); await set(b, 'suspended');
    expect([await status(b, asked), await status(b, moved), await status(b, late), await status(b, elsewhere)]).toEqual(['rejected', 'rejected', 'expired', 'requested']);
    for (const id of [asked, moved]) expect((await events(b, id)).pop()).toBe('rejected by admin: The center is no longer available');
    expect((await events(b, late)).pop()).toBe('expired by admin: Center did not respond in time'); // it had already run out, so that is what is written
    expect(await b.one('select sum(private.slot_used($1, day, win, private.clock()))::int n from (values ($2::date, $4::time_window), ($3::date, $5::time_window)) v (day, win)', [CENTERS.a, WED, THU, 'morning', 'afternoon'])).toEqual({ n: 0 });
    await refused(b.as('customerB', 'select accept_proposal($1::uuid)', [moved]), 'There is no new time to accept');
    await refused(b.book('customerA', { day: WED, win: 'afternoon' }), 'This center is not taking bookings');
    expect([await missed(b), await missed(b, 'customerB')]).toEqual([0, 0]);
    // The car is free again for another center at the same time
    await b.book('customerA', { center: 'b', day: WED });
  }));
  it('hole 8: a suspended center answers nothing and marks nothing', test(async (b) => {
    const visit = await confirmed(b, TODAY, 'customerA', 'afternoon');
    await set(b, 'suspended');
    const open = await b.book('customerB', { center: 'b', day: WED }); // a request that is still open, moved to center A behind the back of the rules
    await b.arrange('update bookings set center_id = $2, package_id = $3 where id = $1', [open, CENTERS.a, SERVICES.a]);
    for (const [action, day, win] of [['accept', null, null], ['reject', null, null], ['propose', THU, 'morning']] as const) await refused(b.respond(open, action, day, win), NOT_ACTIVE);
    await refused(b.advance(visit, 'arrived'), NOT_ACTIVE);
    await b.setClock('2027-01-13T16:00:00Z');
    for (const to of ['arrived', 'no_show'] as const) await refused(b.advance(visit, to), NOT_ACTIVE);
    expect([await status(b, open), await status(b, visit), await missed(b)]).toEqual(['requested', 'confirmed', 0]);
  }));
  it('finishes the cars that are already in the workshop: start, extra work, the answer of the customer, complete', test(async (b) => {
    const visit = await b.inWorkshop();
    await set(b, 'suspended');
    await b.advance(visit, 'in_progress');
    const [{ x }] = await b.as('centerA', `select request_extra_work($1::uuid, 'Brakes', 500) x`, [visit]);
    await b.as('customerA', 'select decide_extra_work($1::uuid, true)', [x]);
    await b.complete(visit, PRICE.a + 500);
    await b.as('customerA', 'select add_review($1::uuid, 5::smallint)', [visit]);
    expect([await status(b, visit), await b.count('service_records'), await b.count('reviews')]).toEqual(['completed', 1, 1]);
  }));
  it('its customer can cancel the blocked visit before, during and long after it, and never gets a missed visit', test(async (b) => {
    for (const at of [NOW, '2027-01-20T08:00:00Z', '2027-01-20T11:00:00Z', '2027-01-22T08:00:00Z', '2027-03-01T08:00:00Z']) {
      await b.setClock(NOW); await b.arrange(`update centers set status = 'approved'`);
      const visit = await confirmed(b);
      await set(b, 'suspended'); await b.setClock(at);
      await refused(b.advance(visit, 'no_show'), NOT_ACTIVE);
      await refused(cancel(b, visit, 'customerB'), 'Booking not found');
      await cancel(b, visit);
      expect([await status(b, visit), (await events(b, visit)).pop(), await missed(b)], at).toEqual(['cancelled', 'cancelled by customer: null', 0]);
      await b.arrange('delete from booking_events'); await b.arrange('delete from bookings');
    }
  }));

  // ---------- Approving again ----------
  it('closes the visits whose time passed, without a missed visit, and the others go on', test(async (b) => {
    const past = await confirmed(b, TODAY), other = await confirmed(b, THU, 'customerB'), next = await confirmed(b);
    const shop = await b.book('customerB', { day: WED }); await b.respond(shop, 'accept'); await b.advance(shop, 'arrived');
    await set(b, 'suspended');
    await b.setClock('2027-01-14T11:00:00Z'); // Thursday 13:00, the second the morning ends
    await set(b, 'approved');
    expect(await Promise.all([past, other, next, shop].map((x) => status(b, x)))).toEqual(['cancelled', 'cancelled', 'confirmed', 'arrived']);
    expect((await events(b, past)).pop()).toBe('cancelled by admin: Closed: the center was not available');
    await refused(b.advance(past, 'no_show'), 'Cannot move a cancelled booking to no_show');
    await b.advance(next, 'arrived');
    expect([await missed(b), await missed(b, 'customerB')]).toEqual([0, 0]);
    expect(await b.as('admin', 'select * from center_reasons()')).toEqual([]); // the reason was for the suspension
  }));
  it('a visit whose window is still running goes on', test(async (b) => {
    const visit = await confirmed(b, TODAY, 'customerA', 'afternoon');
    await set(b, 'suspended'); await b.setClock('2027-01-13T15:59:59Z'); await set(b, 'approved');
    await b.advance(visit, 'arrived');
  }));

  // ---------- Missed visits ----------
  it('hole 8: after 90 days without a missed visit the count starts again, without any job', test(async (b) => {
    for (const [hours, count, now] of [[2160, 3, 1], [2159, 1, 2], [2184, 9, 1], [2159, 0, 1]] as const) {
      await b.setClock(NOW); await b.arrange('delete from booking_events'); await b.arrange('delete from bookings');
      const visit = await confirmed(b, TODAY);
      await b.setClock('2027-01-13T11:00:00Z');
      await b.arrange(`update profiles set no_show_count = $2, last_no_show_at = '2027-01-13T11:00:00Z'::timestamptz - make_interval(hours => $3) where id = $1`, [USERS.customerA, count, hours]);
      await b.advance(visit, 'no_show');
      expect(await missed(b), `${count} missed, ${hours} hours ago`).toBe(now);
      await b.book('customerA', { day: WED }); // not paused
    }
  }));
  it('support finds a customer by the whole number only, and clears the count with a reason', test(async (b) => {
    const find = (mobile: string | null, who: Who = 'admin') => b.as(who, 'select id, full_name, phone, no_show_count from admin_find_customer($1::text)', [mobile]);
    const clear = (reason: string | null, id: string = USERS.customerA, who: Who = 'admin') => b.as(who, 'select admin_clear_no_shows($1::uuid, $2::text)', [id, reason]);
    await b.arrange(`update profiles set no_show_count = 3, last_no_show_at = '2027-01-10T08:00:00Z' where id = $1`, [USERS.customerA]);
    const a = { id: USERS.customerA, full_name: 'Customer A', phone: '01000000001', no_show_count: 3 };
    for (const typed of ['01000000001', ' 010 0000 0001 ', '+20 100 000 0001', '٠١٠٠٠٠٠٠٠٠١']) expect(await find(typed), typed).toEqual([a]);
    for (const part of ['0100000000', '1000000001', '010%', '%', '0100000000_', '', null, 'Customer A', 'customer-a@test.local']) await refused(find(part), 'Enter an Egyptian mobile number, like 010 1234 5678');
    expect(await find('01099999999')).toEqual([]);
    expect(await find('01000000003')).toEqual([]); // an owner of a center is not a customer
    await b.arrange(`update profiles set phone = '01000000001' where id = $1`, [USERS.customerB]);
    expect((await find('01000000001')).map((r) => r.id).sort()).toEqual([USERS.customerA, USERS.customerB]);

    await refused(b.book('customerA', { day: WED }), 'Booking is paused after 3 missed visits');
    for (const none of [null, ' ']) await refused(clear(none), 'Write a reason');
    await clear('Was in hospital');
    expect(await b.one('select no_show_count n, last_no_show_at l from profiles where id = $1', [USERS.customerA])).toEqual({ n: 0, l: null });
    await b.book('customerA', { day: WED });
    await refused(clear('Again'), 'This customer has no missed visits');
    await b.arrange(`update profiles set no_show_count = 3, last_no_show_at = '2026-10-01T08:00:00Z' where id = $1`, [USERS.customerA]);
    expect((await find('01000000001')).find((r) => r.id === USERS.customerA)!.no_show_count).toBe(0); // over 90 days ago
    await refused(clear('Again'), 'This customer has no missed visits');
    for (const id of [CARS.a, USERS.centerA, USERS.admin]) await refused(clear('x', id), 'Customer not found');
    expect(await actions(b)).toEqual([{ admin_id: USERS.admin, action: 'no_shows_cleared', target_id: USERS.customerA, note: 'Was in hospital' }]);
  }));

  // ---------- Reviews ----------
  it('a hidden review leaves the page and the rating, stays hidden when it is edited, and can come back', test(async (b) => {
    const review = async (who: 'customerA' | 'customerB', stars: number, text: string) => {
      const v = await b.book(who, { day: WED, win: stars === 1 ? 'morning' : 'afternoon' }); await b.respond(v, 'accept'); await b.advance(v, 'arrived'); await b.complete(v, 100);
      await b.as(who, 'select add_review($1::uuid, $2::smallint, $3)', [v, stars, text]); return v;
    };
    const visit = await review('customerA', 1, 'Rude words'); await review('customerB', 5, 'Good');
    const page = async () => (await b.as('signedOut', 'select comment, rating from center_reviews($1::uuid)', [CENTERS.a])).map((r) => `${r.rating} ${r.comment}`).sort();
    const rating = async () => { const r = await b.one('select rating_avg::float a, rating_count n from centers where id = $1', [CENTERS.a]); return [r.a, r.n]; };
    const { id } = await b.one('select id from reviews where booking_id = $1', [visit]);
    const hide = (hidden: boolean | null, reason: string | null = 'Insults', target = id, who: Who = 'admin') => b.as(who, 'select admin_hide_review($1::uuid, $2::boolean, $3::text)', [target, hidden, reason]);
    expect([await page(), await rating()]).toEqual([['1 Rude words', '5 Good'], [3, 2]]);
    await refused(hide(true, null), 'Write a reason'); await refused(hide(null), 'Unknown action'); await refused(hide(true, 'x', CARS.a), 'Review not found'); await refused(hide(false), 'This review was already changed');
    await hide(true);
    expect([await page(), await rating()]).toEqual([['5 Good'], [5, 1]]);
    await refused(hide(true), 'This review was already changed');
    await b.as('customerA', `select add_review($1::uuid, 2::smallint, 'New words')`, [visit]);
    expect([await page(), await rating()]).toEqual([['5 Good'], [5, 1]]);
    await hide(false, null);
    expect([await page(), await rating()]).toEqual([['2 New words', '5 Good'], [3.5, 2]]);
    expect((await actions(b)).map((x) => [x.action, x.target_id, x.note])).toEqual([['review_hidden', id, 'Insults'], ['review_shown', id, null]]);
  }));
  it('hiding the only review leaves an empty rating', test(async (b) => {
    const v = await b.completed(); await b.as('customerA', 'select add_review($1::uuid, 1::smallint)', [v]);
    await b.as('admin', `select admin_hide_review((select id from reviews), true, 'x')`);
    expect(await b.one('select rating_avg::float a, rating_count n from centers where id = $1', [CENTERS.a])).toEqual({ a: 0, n: 0 });
  }));

  // ---------- The record ----------
  it('only admins read it, and nobody can write, change or delete a line through the API', test(async (b) => {
    await set(b, 'suspended');
    const before = await b.sql('select * from admin_actions');
    const all: Who[] = ['signedOut', 'customerA', 'centerA', 'centerB', 'admin', 'service'];
    for (const who of all) {
      const read = await b.as(who, 'select * from admin_actions').catch((e: Error) => e.message);
      expect(read, who).toEqual(who === 'admin' ? before : ['signedOut', 'service'].includes(who) ? 'permission denied for table admin_actions' : []);
      for (const sql of [`insert into admin_actions (admin_id, action, target_id, created_at) values ('${USERS.admin}', 'center_approved', '${CENTERS.a}', now())`, `update admin_actions set note = 'x'`, 'delete from admin_actions', 'truncate admin_actions'])
        await refused(b.as(who, sql), 'permission denied for table admin_actions');
    }
    expect(await b.sql('select * from admin_actions')).toEqual(before);
  }));
  it('a change whose line cannot be written does not happen', test(async (b) => {
    const booking = await b.book(); await b.arrange(`update profiles set no_show_count = 1, last_no_show_at = $2 where id = $1`, [USERS.customerA, NOW]);
    await b.sql(`create or replace function private.log_admin(p_action text, p_target uuid, p_note text, p_at timestamptz) returns void language plpgsql set search_path = '' as $$ begin raise exception 'no line'; end $$`);
    await refused(set(b, 'suspended'), 'no line');
    await refused(b.as('admin', `select admin_clear_no_shows($1::uuid, 'x')`, [USERS.customerA]), 'no line');
    expect([await status(b, booking), await missed(b), (await b.one('select status from centers where id = $1', [CENTERS.a])).status]).toEqual(['requested', 1, 'approved']);
  }));

  // ---------- Attacks ----------
  it('G1: nobody but an admin gets anything from an admin function', test(async (b) => {
    const visit = await b.completed(); await b.as('customerA', 'select add_review($1::uuid, 1::smallint)', [visit]);
    await b.arrange(`update profiles set no_show_count = 2, last_no_show_at = $1`, [NOW]);
    await set(b, 'suspended', 'Kept secret', { center: CENTERS.b }); // center B is the suspended one
    const { id: review } = await b.one('select id from reviews');
    const calls = [`admin_set_center_status('${CENTERS.b}', 'approved')`, `admin_set_center_status('${CENTERS.a}', 'suspended', 'x')`, `admin_set_center_status('${CENTERS.pending}', 'approved')`, `admin_find_customer('01000000001')`,
      `admin_clear_no_shows('${USERS.customerA}', 'x')`, `admin_hide_review('${review}', true, 'x')`, `admin_hide_review('${review}', false)`, 'platform_stats()'];
    const state = async () => JSON.stringify([await b.sql('select * from centers order by id'), await b.sql('select * from profiles order by id'), await b.sql('select * from reviews'), await b.sql('select * from admin_actions'), await b.sql('select * from bookings order by id')]);
    const before = await state();
    for (const who of ['customerA', 'customerB', 'centerA', 'centerB', 'pendingCenter'] as Who[]) for (const call of calls) await refused(b.as(who, `select * from ${call}`), 'Not allowed');
    for (const who of ['signedOut', 'service'] as Who[]) for (const call of [...calls, 'center_reasons()']) await refused(b.as(who, `select * from ${call}`), /^permission denied for function/);
    for (const f of ['log_admin(\'x\', null, null, now())', 'close_requests(null)', 'close_blocked_visits(null)', `reason('x')`]) for (const who of ['centerA', 'admin'] as Who[]) await refused(b.as(who, `select private.${f}`), /^permission denied for function/);
    expect(await state()).toBe(before);
  }));
});

it('requests that are open at a center that is not approved are closed when 08 runs, and nothing else changes', async () => {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  try {
    await prepare(db, 'new', 7);
    const add = (n: number, center: string, status: string, expires: string) => db.query(`insert into bookings (id, customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, expires_at)
      values ($1, $2, $3, $4, $5, current_date + 5 + $6::int, 'morning', $7::booking_status, 100, now() + $8::interval)`, [`00000000-0000-4000-8000-00000000090${n}`, USERS.customerA, CARS.a, center, center === CENTERS.a ? SERVICES.a : SERVICES.b, n, status, expires]);
    await add(1, CENTERS.a, 'requested', '1 day'); await add(2, CENTERS.a, 'requested', '-1 day'); await add(3, CENTERS.a, 'confirmed', '1 day'); await add(4, CENTERS.b, 'requested', '1 day'); await add(5, CENTERS.a, 'in_progress', '1 day');
    await db.exec(`set session_replication_role = replica; update centers set status = 'suspended' where id = '${CENTERS.a}'; set session_replication_role = origin`);
    await runAsOwner(db, readMigration(migrationFiles()[7]));
    expect((await db.query('select status from bookings order by id')).rows.map((r) => (r as { status: string }).status)).toEqual(['rejected', 'expired', 'confirmed', 'requested', 'in_progress']);
    expect((await db.query('select note, actor from booking_events order by note')).rows).toEqual([{ note: 'Center did not respond in time', actor: 'admin' }, { note: 'The center is no longer available', actor: 'admin' }]);
    expect((await db.query('select count(*)::int n from admin_actions')).rows).toEqual([{ n: 0 }]);
  } finally { await db.close(); }
}, 60_000);

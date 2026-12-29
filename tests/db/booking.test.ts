// Batch 4, migration 07: the booking rules in the live database. Closes 6, 7, 8, 9, 10, N3, N4, N5, N9, N17 and J7.
// The tests set the clock of the rules (private.clock), so they give the same answer at any hour of any day.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describe, expect, it } from 'vitest';
import { CARS, CENTERS, GRANTS, MODELS, PRICE, SERVICES, USERS, migrationFiles, prepare, readMigration, runAsOwner, type Bench, type Who } from './bench';
import { usePglite } from './pglite';

const refused = (p: Promise<unknown>, why: string | RegExp) => expect(p).rejects.toThrow(why);
const [FULL, STARTED, LATE, DUPLICATE, GONE] = ['That window is full. Pick another time', 'That time has already started. Pick another time', 'This request was already answered or expired',
  'This car already has an open booking at that time', 'There is no new time to accept'];
// Wednesday 13 January 2027, 10:00 in Cairo (winter, UTC+2). The centers open 09:00 to 19:00, answer in 2 hours, and never close here.
const NOW = '2027-01-13T08:00:00Z';
const [TODAY, THU, FRI, WED] = ['2027-01-13', '2027-01-14', '2027-01-15', '2027-01-20'];

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const inTransaction = usePglite(grants);
  /** Starts at NOW. */
  const test = (fn: (b: Bench) => Promise<void>) => inTransaction(async (b) => { await b.setClock(NOW); await fn(b); });
  const create = (b: Bench, who: Who, change: Record<string, unknown> = {}) => {
    const args: Record<string, unknown> = { p_car: CARS.a, p_center: CENTERS.a, p_package: SERVICES.a, p_day: WED, p_win: 'morning', p_expected_price: PRICE.a, ...change };
    const types: Record<string, string> = { p_day: 'date', p_win: 'time_window', p_expected_price: 'int', p_notes: 'text' };
    return b.as(who, `select create_booking(${Object.keys(args).map((k, i) => `${k} => $${i + 1}::${types[k] ?? 'uuid'}`).join(', ')}) id`, Object.values(args)).then((r) => r[0].id as string);
  };
  const accept = (b: Bench, booking: string, who: Who = 'customerA') => b.as(who, 'select accept_proposal($1::uuid)', [booking]);
  const cancel = (b: Bench, booking: string, reason: string | null = null, who: Who = 'customerA') => b.as(who, 'select cancel_booking($1::uuid, $2::text)', [booking, reason]);
  const until = async (b: Bench, booking: string) => (await b.one(`select to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') t from bookings where id = $1`, [booking])).t;
  const events = async (b: Bench, booking: string) => (await b.sql('select status, note, actor from booking_events where booking_id = $1 order by created_at, id', [booking])).map((e) => `${e.status} by ${e.actor}: ${e.note}`);
  const used = async (b: Bench, day: string, win = 'morning') => (await b.free(CENTERS.a, day, win, 'centerA')).used;
  /** One more car for customer A or B. */
  const car = async (b: Bench, n: number, owner: 'customerA' | 'customerB' = 'customerA') => {
    const id = `00000000-0000-4000-8000-0000000003${n}`;
    await b.arrange('insert into cars (id, owner_id, car_model_id, year) values ($1, $2, $3, 2020)', [id, USERS[owner], MODELS.a]);
    return id;
  };

  // ---------- Who may book what ----------
  it('6: a center account cannot book, also not its own center, and neither can an admin', test(async (b) => {
    await b.arrange('insert into cars (id, owner_id, car_model_id, year) select gen_random_uuid(), id, $1, 2020 from profiles where role <> $2::user_role', [MODELS.a, 'customer']);
    for (const who of ['centerA', 'centerB', 'admin'] as const) {
      const { id } = await b.one('select id from cars where owner_id = $1', [USERS[who]]);
      await refused(create(b, who, { p_car: id }), 'Not allowed');
    }
    expect(await b.count('bookings')).toBe(0);
  }));
  it('6: a customer account with the phone of the owner cannot book that center, and can book another', test(async (b) => {
    await b.arrange(`update profiles set phone = '+20 100 000 0003' where id = $1`, [USERS.customerA]);
    await refused(create(b, 'customerA'), 'You cannot book your own center');
    await create(b, 'customerA', { p_center: CENTERS.b, p_package: SERVICES.b });
    await b.arrange(`update profiles set phone = case when id = $1 then '01000000001' end`, [USERS.customerA]); // the owner has no number, so there is nothing to compare
    await create(b, 'customerA', { p_day: THU, p_win: 'dropoff' });
  }));
  it('the car, center, brand, service and price are checked, each with its own message', test(async (b) => {
    await refused(create(b, 'customerA', { p_car: CARS.b }), 'This car is not in your garage');
    await refused(create(b, 'customerA', { p_center: CENTERS.pending, p_package: SERVICES.pending }), 'This center is not taking bookings');
    await refused(create(b, 'customerA', { p_center: USERS.admin }), 'This center is not taking bookings');
    await refused(create(b, 'customerA', { p_package: SERVICES.b }), 'Service not found');
    await b.sql('update service_packages set active = false where id = $1', [SERVICES.a]);
    await refused(create(b, 'customerA'), 'No price for this service on your car model yet');
    await b.sql('delete from center_brands where center_id = $1', [CENTERS.a]);
    await refused(create(b, 'customerA'), 'This center does not service your car brand');
    for (const missing of [{ p_day: null }, { p_win: null }]) await refused(create(b, 'customerA', { ...missing, p_center: CENTERS.b, p_package: SERVICES.b }), 'Pick a day and a time');
  }));
  it('8 and 10: a price that changed after the customer saw it is not booked, and the price is required', test(async (b) => {
    await b.as('centerA', 'update package_prices set price_egp = 9999 where package_id = $1', [SERVICES.a]);
    for (const seen of [PRICE.a, 9998, 0, null]) await refused(create(b, 'customerA', { p_expected_price: seen }), 'The price changed. Check the new price before sending');
    expect(await b.count('bookings')).toBe(0);
    expect((await b.booking(await create(b, 'customerA', { p_expected_price: 9999 }))).quoted_price_egp).toBe(9999);
    await refused(b.as('customerA', `select create_booking($1::uuid, $2::uuid, $3::uuid, $4::date, 'morning'::time_window)`, [CARS.a, CENTERS.a, SERVICES.a, WED]), 'does not exist');
    expect(await b.sql(`select 1 from pg_proc where proname in ('create_booking', 'complete_booking', 'cancel_booking', 'expire_requests', 'log_event')`)).toHaveLength(5); // no old version stays callable
  }));

  // ---------- Which time ----------
  it('8: a time in the past, after closing, already started or more than 30 days ahead is refused, for a booking and for a suggestion', test(async (b) => {
    await b.sql('update centers set response_hours = 24'); // so that the request still waits at the end of this test
    const waiting = await create(b, 'customerA');
    const both = async (day: string, win: string, why: string) => {
      await refused(create(b, 'customerB', { p_car: CARS.b, p_expected_price: PRICE.b, p_day: day, p_win: win }), why);
      await refused(b.respond(waiting, 'propose', day, win), why);
    };
    await both('2027-01-12', 'morning', 'Pick today or a later day');
    await both(TODAY, 'morning', STARTED);
    await both('2027-02-13', 'morning', 'Pick a day within the next 30 days');
    await b.setClock('2027-01-13T17:00:00Z'); // 19:00, closed
    await both(TODAY, 'dropoff', STARTED);
    await b.setClock('2027-01-13T22:30:00Z'); // 00:30 on Thursday in Cairo, still Wednesday in UTC
    await both(TODAY, 'dropoff', 'Pick today or a later day');
    expect((await b.booking(waiting)).proposed_day).toBeNull();
    await create(b, 'customerB', { p_car: CARS.b, p_expected_price: PRICE.b, p_day: '2027-02-13' });
  }));
  it('8: one car, day and time is open once, also at two centers', test(async (b) => {
    await create(b, 'customerA');
    await refused(create(b, 'customerA'), DUPLICATE);
    await refused(create(b, 'customerA', { p_center: CENTERS.b, p_package: SERVICES.b }), DUPLICATE);
    await create(b, 'customerA', { p_win: 'afternoon' });
  }));

  // ---------- Time to answer (J14, J15) ----------
  it('J14: a request at 22:00 has until 11:00 the next open day, and the hours of the center decide', test(async (b) => {
    expect(await until(b, await create(b, 'customerA'))).toBe('2027-01-13T10:00:00Z');
    await b.setClock('2027-01-13T20:00:00Z');
    expect(await until(b, await create(b, 'customerA', { p_win: 'afternoon' }))).toBe('2027-01-14T09:00:00Z');
    await b.sql(`update centers set closed_days = '{4,5}' where id = $1`, [CENTERS.a]); // Thursday and Friday
    expect(await until(b, await create(b, 'customerA', { p_win: 'dropoff' }))).toBe('2027-01-16T09:00:00Z');
    await b.sql(`insert into capacity_blocks (center_id, day, slots) values ($1, '2027-01-16', 0)`, [CENTERS.a]);
    expect(await until(b, await create(b, 'customerA', { p_day: '2027-01-19' }))).toBe('2027-01-17T09:00:00Z');
  }));
  it('J14: without any time to answer, the booking is refused', test(async (b) => {
    await b.setClock('2027-01-13T20:00:00Z');
    await b.sql(`update centers set opens_at = '14:00', closes_at = '22:00' where id = $1`, [CENTERS.a]);
    await refused(create(b, 'customerA', { p_day: THU }), 'The center is closed until then, so it cannot answer in time. Pick a later time');
    await create(b, 'customerA', { p_day: THU, p_win: 'afternoon' });
  }));
  it('J15: changing the opening hours later does not move a deadline', test(async (b) => {
    const booking = await create(b, 'customerA'); const before = await until(b, booking);
    await b.changeCenter({ opens_at: '12:00', closes_at: '23:00', response_hours: 24, closed_days: [3] });
    expect(await until(b, booking)).toBe(before);
  }));

  // ---------- Nobody answered ----------
  it('8 and N5: from the second its time runs out, a request is expired for everyone, before any job runs', test(async (b) => {
    const booking = await create(b, 'customerA');
    await b.setClock('2027-01-13T09:59:59Z'); expect(await used(b, WED)).toBe(1);
    await b.setClock('2027-01-13T10:00:00Z'); expect(await used(b, WED)).toBe(0);
    expect((await b.booking(booking)).status).toBe('requested'); // no job ran yet
    for (const action of ['accept', 'reject', 'propose'] as const) await refused(b.respond(booking, action, FRI, 'morning'), LATE);
    await refused(cancel(b, booking), 'This booking can no longer be cancelled');
    // It stands in nobody's way: the same time can be booked again, and the car can go.
    const again = await create(b, 'customerA');
    expect((await b.booking(booking)).status).toBe('expired');
    await b.setClock('2027-01-13T12:00:00Z');
    await b.as('customerA', 'update cars set car_model_id = $2 where id = $1', [CARS.a, MODELS.b]);
    await b.as('customerA', 'select archive_car($1::uuid)', [CARS.a]);
    expect(await events(b, again)).toEqual(['requested by customer: null', 'expired by admin: Center did not respond in time']);
    expect(await b.count('cars', 'archived_at is not null')).toBe(1);
  }));
  it('the job writes one event with the time it really ended, says who did not answer, and leaves the rest', test(async (b) => {
    const asked = await create(b, 'customerA'); const suggested = await create(b, 'customerA', { p_day: FRI }); const fine = await create(b, 'customerB', { p_car: CARS.b, p_expected_price: PRICE.b });
    await b.respond(suggested, 'propose', FRI, 'afternoon'); await b.respond(fine, 'accept');
    await b.setClock('2027-01-14T09:00:00Z');
    expect(await b.sql('select private.expire_requests() n')).toEqual([{ n: 2 }]);
    expect(await b.sql('select private.expire_requests() n')).toEqual([{ n: 0 }]);
    expect((await events(b, asked)).at(-1)).toBe('expired by admin: Center did not respond in time');
    expect((await events(b, suggested)).at(-1)).toBe('expired by admin: Customer did not answer in time');
    expect((await b.booking(suggested))).toMatchObject({ status: 'expired', proposed_day: FRI });
    expect((await b.booking(fine)).status).toBe('confirmed');
    expect(await b.count('booking_events e join bookings k on k.id = e.booking_id', `e.status = 'expired' and e.created_at = k.expires_at`)).toBe(2);
  }));

  // ---------- A suggested time (J16) ----------
  it('N3: a suggested time holds both spots for 24 hours, and then none', test(async (b) => {
    const booking = await create(b, 'customerA');
    await b.respond(booking, 'propose', WED, 'afternoon');
    expect(await until(b, booking)).toBe('2027-01-14T08:00:00Z');
    expect([await used(b, WED), await used(b, WED, 'afternoon')]).toEqual([1, 1]);
    await b.setClock('2027-01-14T08:00:00Z');
    expect([await used(b, WED), await used(b, WED, 'afternoon')]).toEqual([0, 0]);
    await refused(accept(b, booking), GONE);
  }));
  it('N3: a suggestion for tomorrow ends when that time can no longer be picked', test(async (b) => {
    const booking = await create(b, 'customerA');
    await b.respond(booking, 'propose', THU, 'morning');
    expect(await until(b, booking)).toBe('2027-01-14T07:00:00Z');
    await b.respond(booking, 'propose', THU, 'dropoff'); // a newer suggestion replaces it
    expect(await until(b, booking)).toBe('2027-01-14T08:00:00Z');
    expect([await used(b, THU), await used(b, THU, 'dropoff')]).toEqual([0, 1]);
    await accept(b, booking);
    expect(await b.booking(booking)).toMatchObject({ status: 'confirmed', day: THU, win: 'dropoff', proposed_day: null, proposed_win: null, expires_at: null });
    expect([await used(b, WED), await used(b, THU, 'dropoff')]).toEqual([0, 1]);
  }));
  it('8: moving a booking never counts itself, and a full window cannot be suggested or booked', test(async (b) => {
    await b.arrange('update capacity_windows set slots = 1');
    const mine = await create(b, 'customerA');
    await b.respond(mine, 'propose', WED, 'morning'); // the same time: its own spot
    expect(await used(b, WED)).toBe(1);
    await b.respond(mine, 'propose', WED, 'afternoon');
    const theirs = { p_car: CARS.b, p_expected_price: PRICE.b };
    for (const win of ['morning', 'afternoon']) await refused(create(b, 'customerB', { ...theirs, p_win: win }), FULL);
    const other = await create(b, 'customerB', { ...theirs, p_day: FRI });
    for (const win of ['morning', 'afternoon']) await refused(b.respond(other, 'propose', WED, win), FULL);
    await accept(b, mine);
    await create(b, 'customerB', { ...theirs, p_win: 'morning' }); // the old spot is free again
  }));
  it('8: accepting a suggested time asks only what can still be wrong: the car, the center, and who it is', test(async (b) => {
    const booking = await create(b, 'customerA');
    await b.respond(booking, 'propose', WED, 'afternoon');
    const other = await create(b, 'customerA', { p_center: CENTERS.b, p_package: SERVICES.b, p_win: 'afternoon' }); // the same car, meanwhile
    await refused(accept(b, booking), DUPLICATE);
    await cancel(b, other);
    await b.arrange(`update centers set status = 'suspended' where id = $1`, [CENTERS.a]);
    await refused(accept(b, booking), 'This center is not taking bookings');
    await b.arrange(`update centers set status = 'approved' where id = $1`, [CENTERS.a]);
    await b.sql(`insert into capacity_blocks (center_id, day, slots) values ($1, $2, 0)`, [CENTERS.a, WED]);
    await refused(accept(b, booking, 'customerB'), 'Booking not found');
    await accept(b, booking); // the day was closed after the suggestion, which holds its spot (hours.test.ts)
    await refused(accept(b, booking), GONE);
  }));
  it('accepting a request uses the spot it already holds, and forgets an older suggestion', test(async (b) => {
    const booking = await create(b, 'customerA');
    await b.respond(booking, 'propose', WED, 'afternoon');
    await b.arrange('update capacity_windows set slots = 0'); // the center made room for nobody new
    await b.respond(booking, 'accept');
    expect(await b.booking(booking)).toMatchObject({ status: 'confirmed', day: WED, win: 'morning', proposed_day: null, expires_at: null });
    await refused(b.respond(booking, 'reject'), LATE);
    await refused(b.respond(booking, 'accept', null, null, 'centerB'), 'Request not found');
    await refused(b.as('centerA', `select center_respond($1::uuid, 'other')`, [booking]), 'Unknown action');
    await refused(b.as('centerA', `select center_respond($1::uuid, 'propose')`, [booking]), 'Pick the new day and window');
  }));

  // ---------- Limits (J7) and the pause ----------
  it('J7: 5 requests can wait at a time. An answered or overdue one makes room', test(async (b) => {
    const days = [15, 16, 17, 18, 19].map((d) => `2027-01-${d}`); const sent: string[] = [];
    for (const p_day of days) sent.push(await create(b, 'customerA', { p_day }));
    await b.respond(sent[1], 'propose', days[1], 'afternoon'); // still waiting, for the customer now
    await refused(create(b, 'customerA'), 'You have 5 requests waiting for an answer. Wait for one, or cancel one');
    await create(b, 'customerB', { p_car: CARS.b, p_expected_price: PRICE.b }); // only their own count
    await b.respond(sent[0], 'accept');
    await create(b, 'customerA');
    await refused(create(b, 'customerA', { p_day: '2027-01-21' }), 'You have 5 requests');
    await b.setClock('2027-01-13T10:00:00Z');
    await create(b, 'customerA', { p_day: '2027-01-21' });
  }));
  it('J7: 10 new requests a day, and the day is the one in Cairo', test(async (b) => {
    await b.setClock('2027-01-12T21:59:00Z'); // 23:59 on Tuesday
    await cancel(b, await create(b, 'customerA'));
    await b.setClock('2027-01-12T22:00:00Z'); // Wednesday 00:00
    for (let i = 0; i < 10; i++) await cancel(b, await create(b, 'customerA'));
    await refused(create(b, 'customerA'), 'You sent 10 requests today. Try again tomorrow');
    await b.setClock('2027-01-13T21:59:59Z'); await refused(create(b, 'customerA'), 'You sent 10 requests today');
    await b.setClock('2027-01-13T22:00:00Z'); await create(b, 'customerA');
  }));
  it('the pause after 3 missed visits ends 90 days after the last one', test(async (b) => {
    await b.arrange(`update profiles set no_show_count = 3, last_no_show_at = '2026-10-15T08:00:01Z' where id = $1`, [USERS.customerA]);
    await refused(create(b, 'customerA'), 'Booking is paused after 3 missed visits. Contact support to continue');
    await b.setClock('2027-01-13T08:00:01Z');
    await create(b, 'customerA');
  }));

  // ---------- Cancelling and missed visits ----------
  it('N4 and J17: no cancelling after the visit time. 3 full days later the customer closes it, without a missed visit, and the car can go', test(async (b) => {
    const booking = await create(b, 'customerA', { p_day: THU }); await b.respond(booking, 'accept');
    await b.setClock('2027-01-14T11:00:00Z'); // Thursday 13:00
    await refused(cancel(b, booking), 'The visit time has ended. If the center does not mark the visit, you can close it 3 days later');
    await refused(b.as('customerA', 'select archive_car($1::uuid)', [CARS.a]), 'This car has an open booking');
    await b.setClock('2027-01-17T21:59:59Z'); await refused(cancel(b, booking), 'The visit time has ended');
    await b.setClock('2027-01-17T22:00:00Z'); // Monday 00:00
    await cancel(b, booking, 'Never there');
    expect((await events(b, booking)).at(-1)).toBe('cancelled by customer: Closed: the center did not mark this visit');
    expect(await b.one('select no_show_count from profiles where id = $1', [USERS.customerA])).toEqual({ no_show_count: 0 });
    await refused(b.advance(booking, 'no_show'), 'Cannot move a cancelled booking to no_show');
    await b.as('customerA', 'select archive_car($1::uuid)', [CARS.a]);
  }));
  it('N17: the reason of the customer is in the timeline, and the note of the center stays', test(async (b) => {
    const booking = await create(b, 'customerA');
    await b.as('centerA', `select center_respond($1::uuid, 'accept', null, null, 'Bring the service book')`, [booking]);
    await cancel(b, booking, 'Plans changed');
    expect((await b.booking(booking)).center_note).toBe('Bring the service book');
    expect((await events(b, booking)).at(-1)).toBe('cancelled by customer: Plans changed');
    await refused(cancel(b, booking), 'This booking can no longer be cancelled');
    await refused(cancel(b, booking, null, 'customerB'), 'Booking not found');
  }));
  it('8: a no-show only after the window, so three false ones cannot pause a customer', test(async (b) => {
    const booking = await create(b, 'customerA', { p_day: THU }); await b.respond(booking, 'accept');
    for (const at of [NOW, '2027-01-14T10:59:59Z']) { await b.setClock(at); await refused(b.advance(booking, 'no_show'), 'You can mark a no-show after the visit time has ended'); }
    await b.setClock('2027-01-14T11:00:00Z'); await b.advance(booking, 'no_show');
    expect(await b.one(`select no_show_count as n, last_no_show_at = '2027-01-14T11:00:00Z' as at from profiles where id = $1`, [USERS.customerA])).toEqual({ n: 1, at: true });
    await refused(b.as('centerA', 'select advance_booking($1::uuid, null)', [booking]), 'Cannot move a');
  }));
  it('confirming attendance is only for a confirmed booking of your own', test(async (b) => {
    const booking = await create(b, 'customerA'); const confirm = (who: Who) => b.as(who, 'select confirm_attendance($1::uuid)', [booking]);
    await refused(confirm('customerA'), 'Only confirmed bookings can be confirmed');
    await b.respond(booking, 'accept'); await refused(confirm('customerB'), 'Booking not found'); await confirm('customerA');
    expect((await b.booking(booking)).customer_confirmed).toBe(true);
  }));

  // ---------- In the workshop ----------
  const visit = async (b: Bench) => { const v = await create(b, 'customerA', { p_day: THU }); await b.respond(v, 'accept'); await b.setClock('2027-01-14T08:00:00Z'); await b.advance(v, 'arrived'); return v; };
  const extra = (b: Bench, booking: string, description: string | null, price: number | null) => b.as('centerA', 'select request_extra_work($1::uuid, $2::text, $3::int) x', [booking, description, price]).then((r) => r[0].x as string);
  it('7: the final price is above 0 and at most the quote and the approved extra work', test(async (b) => {
    const v = await visit(b);
    const HIGH = 'The final price is above the agreed total. Ask the customer to approve extra work first';
    for (const price of [0, -500, null]) await refused(b.complete(v, price), 'Enter a price above 0');
    for (const price of [PRICE.a + 1, 99_999]) await refused(b.complete(v, price), HIGH);
    const yes = await extra(b, v, 'Brakes', 500); const no = await extra(b, v, 'Tires', 900);
    await refused(b.complete(v, PRICE.a), 'Wait for the customer to answer the extra-work request');
    await b.as('customerA', 'select decide_extra_work($1::uuid, true)', [yes]); await b.as('customerA', 'select decide_extra_work($1::uuid, false)', [no]);
    await refused(b.complete(v, PRICE.a + 501), HIGH);
    await b.complete(v, PRICE.a + 500);
    expect(await b.one('select price_egp, verified from service_records')).toEqual({ price_egp: PRICE.a + 500, verified: true });
    await refused(b.complete(v, PRICE.a), 'Start the service before completing it');
    expect(await b.count('service_records')).toBe(1);
  }));
  it('7: the mileage is required, and a lower one needs a confirmation and then replaces the reading of the car', test(async (b) => {
    const v = await visit(b); const reading = async () => (await b.one('select current_mileage as m from cars where id = $1', [CARS.a])).m;
    for (const m of [null, 0, -5]) await refused(b.complete(v, PRICE.a, m), 'Enter the mileage');
    await refused(b.complete(v, PRICE.a, 2_000_001), 'Enter a mileage up to 2,000,000');
    await refused(b.complete(v, PRICE.a, 59_999), 'This mileage is lower than the last reading. Confirm it is correct');
    expect(await reading()).toBe(60_000);
    await b.complete(v, PRICE.a, 59_999, 'centerA', true);
    expect(await reading()).toBe(59_999);
    expect(await b.one('select mileage from service_records')).toEqual({ mileage: 59_999 });
  }));
  it('7: extra work needs a description and a price, and only while the car is there', test(async (b) => {
    const v = await visit(b); const EMPTY = 'Describe the work and enter a price';
    for (const d of ['  ', '', null, '\u00a0']) await refused(extra(b, v, d, 500), EMPTY);
    for (const p of [0, -1, null]) await refused(extra(b, v, 'Brakes', p), EMPTY);
    await refused(extra(b, v, 'Brakes', 1_000_001), 'Enter a price up to 1,000,000');
    await refused(extra(b, v, 'x'.repeat(1001), 5), 'This text is too long. Shorten it');
    const x = await extra(b, v, ' Brakes ', 500);
    expect(await b.one('select description from extra_work')).toEqual({ description: 'Brakes' });
    const decide = (who: Who) => b.as(who, 'select decide_extra_work($1::uuid, true)', [x]);
    await refused(decide('customerB'), 'Request not found'); await decide('customerA'); await refused(decide('customerA'), 'This request was already answered');
    await b.complete(v, PRICE.a); await refused(extra(b, v, 'More', 5), 'Booking not in service');
    await refused(b.as('centerB', `select request_extra_work($1::uuid, 'x', 5)`, [v]), 'Booking not found');
  }));
  it('9: the stamp has the date in Cairo, whatever clock setting the server has', test(async (b) => {
    const v = await visit(b);
    await b.setClock('2027-01-14T22:30:00Z'); // 00:30 on Friday in Cairo
    for (const zone of ['UTC', 'Pacific/Kiritimati', 'Etc/GMT+12']) await b.sql(`set local timezone = '${zone}'`);
    await b.complete(v, PRICE.a);
    expect(await b.one('select service_date::text as d from service_records')).toEqual({ d: FRI });
    expect(await b.count('bookings', `completed_at = '2027-01-14T22:30:00Z'`)).toBe(1);
  }));
  it('a review has 1 to 5 stars', test(async (b) => {
    const v = await visit(b); const review = (stars: number | null, text = '') => b.as('customerA', 'select add_review($1::uuid, $2::smallint, $3::text)', [v, stars, text]);
    await refused(review(5), 'You can review a center after a completed visit');
    await b.complete(v, PRICE.a);
    for (const stars of [0, 6, null]) await refused(review(stars), 'Pick 1 to 5 stars');
    await refused(review(5, 'x'.repeat(1001)), 'This text is too long. Shorten it');
    await review(5);
  }));
  it('N12: a text that is too long is refused with our own message', test(async (b) => {
    const long = 'x'.repeat(1001); const TOO = 'This text is too long. Shorten it';
    await refused(create(b, 'customerA', { p_notes: long }), TOO);
    const booking = await create(b, 'customerA', { p_notes: '  ' });
    expect((await b.booking(booking)).customer_notes).toBeNull();
    await refused(b.as('centerA', `select center_respond($1::uuid, 'accept', null, null, $2)`, [booking, long]), TOO);
    await refused(cancel(b, booking, long), TOO);
  }));

  // ---------- The model of the car ----------
  it('N9: the model cannot change while a booking is open, and everything else can', test(async (b) => {
    const booking = await create(b, 'customerA');
    const change = () => b.as('customerA', 'update cars set car_model_id = $2 where id = $1', [CARS.a, MODELS.b]);
    await refused(change(), 'This car has an open booking, so its model cannot change now');
    await b.as('customerA', `update cars set car_model_id = $2, plate = 'NEW 1', current_mileage = 70000 where id = $1`, [CARS.a, MODELS.a]);
    await cancel(b, booking); await change();
  }));

  // ---------- Blocks ----------
  it('a block takes only free spots. Closing the whole day always works, and the bookings stay', test(async (b) => {
    const block = (win: string | null, slots: number, day = WED, who: Who = 'centerA') => b.as(who, 'insert into capacity_blocks (center_id, day, win, slots) values ($1, $2::date, $3::time_window, $4) returning slots', [CENTERS.a, day, win, slots]);
    const booking = await create(b, 'customerA');
    await refused(block('morning', 2), 'There are not that many free spots to block');
    await refused(block('morning', 0), 'Enter how many spots, 1 or more'); await refused(block('morning', 1, '2027-01-12'), 'Pick today or a later day');
    await block('morning', 1);
    expect(await b.free(CENTERS.a, WED)).toEqual({ total: 2, used: 2, free: 0 });
    expect(await block(null, 5)).toEqual([{ slots: 0 }]);
    expect(await b.free(CENTERS.a, WED)).toEqual({ total: 0, used: 0, free: 0 });
    expect((await b.booking(booking)).status).toBe('requested');
    for (const who of ['centerB', 'customerA'] as Who[]) await refused(block('afternoon', 1, WED, who), 'row-level security');
  }));

  // ---------- Free spots ----------
  it('free spots: a whole range at once, numbers only', test(async (b) => {
    await create(b, 'customerB', { p_car: CARS.b, p_expected_price: PRICE.b, p_day: FRI });
    const rows = await b.as('customerA', `select day::text, win, total, used, free from free_spots($1::uuid, $2, '2027-01-26')`, [CENTERS.a, TODAY]);
    expect(rows).toHaveLength(14 * 3);
    expect(Object.keys(rows[0])).toEqual(['day', 'win', 'total', 'used', 'free']);
    expect(rows.slice(5, 8)).toEqual([{ day: THU, win: 'dropoff', total: 2, used: 0, free: 2 }, { day: FRI, win: 'morning', total: 2, used: 1, free: 1 }, { day: FRI, win: 'afternoon', total: 2, used: 0, free: 2 }]);
  }));
  it('free spots: 31 days at most, only the next 30 days, and only for a center you may see', test(async (b) => {
    const spots = async (who: Who, from: string, to: string, center = CENTERS.a) => (await b.as(who, 'select total from free_spots($1::uuid, $2::date, $3::date)', [center, from, to])).map((r) => r.total);
    for (const [from, to] of [[TODAY, '2027-02-13'], [FRI, THU], [null, TODAY]]) await refused(spots('customerA', from!, to!), 'Ask for 31 days at most');
    expect(await spots('customerA', TODAY, '2027-02-12')).toEqual(Array(93).fill(2));
    expect(await spots('customerA', '2027-01-12', TODAY)).toEqual([0, 0, 0, 2, 2, 2]);
    expect(await spots('customerA', '2027-02-12', '2027-02-13')).toEqual([2, 2, 2, 0, 0, 0]);
    expect(await spots('centerB', '2027-03-01', '2027-03-01')).toEqual([0, 0, 0]);
    for (const who of ['centerA', 'admin'] as Who[]) expect(await spots(who, '2027-03-01', '2027-03-01')).toEqual([2, 2, 2]);
    expect(await spots('customerA', THU, THU, CENTERS.pending)).toEqual([]);
    expect(await spots('pendingCenter', THU, THU, CENTERS.pending)).toEqual([2, 2, 2]);
    await refused(spots('signedOut', THU, THU), 'permission denied for function free_spots');
  }));
  it('free spots: a booking being moved does not count itself, and nobody learns about the booking of someone else', test(async (b) => {
    const booking = await create(b, 'customerA');
    const seen = async (who: Who, center = CENTERS.a) => (await b.as(who, `select used from free_spots($1::uuid, $2::date, $2::date, $3::uuid) where win = 'morning'`, [center, WED, booking]))[0].used;
    expect([await seen('customerA'), await seen('centerA'), await seen('customerB'), await seen('centerB')]).toEqual([0, 0, 1, 1]);
  }));
  it('nobody reaches the clock, the locks or the helpers through the API', test(async (b) => {
    for (const who of ['signedOut', 'service', ...Object.keys(USERS)] as Who[]) {
      await refused(b.as(who, 'select private.clock()'), /^permission denied for (schema private|function clock)$/);
      await refused(b.as(who, `select private.lock_slot($1::uuid, $2::date, 'morning')`, [CENTERS.a, WED]), /^permission denied for (schema private|function lock_slot)$/);
      await refused(b.as(who, `create or replace function private.clock() returns timestamptz language sql as $$ select now() $$`), 'permission denied for schema private');
    }
    const args = (await b.sql(`select proname, pg_get_function_arguments(oid) a from pg_proc where pronamespace = 'public'::regnamespace`)).filter((f) => /timestamp|p_now|p_at/.test(f.a));
    expect(args).toEqual([]);
  }));
  it('the unique index is the last guard, and it speaks our language too', test(async (b) => {
    await b.sql(`create or replace function private.has_open_booking(p_car uuid, p_now timestamptz, p_day date default null, p_win public.time_window default null, p_except uuid default null) returns boolean language sql stable set search_path = '' as $$ select false $$`);
    await create(b, 'customerA'); await refused(create(b, 'customerA'), DUPLICATE);
    const moved = await create(b, 'customerA', { p_win: 'afternoon' });
    await b.respond(moved, 'propose', WED, 'morning'); await refused(accept(b, moved), DUPLICATE);
  }));
  it('a whole month of one busy car leaves nothing behind that blocks it', test(async (b) => {
    const second = await car(b, 77);
    for (const d of [14, 15, 16]) { const x = await create(b, 'customerA', { p_car: second, p_day: `2027-01-${d}` }); await b.respond(x, 'propose', WED, 'dropoff'); await cancel(b, x); }
    expect(await used(b, WED, 'dropoff')).toBe(0);
    await b.as('customerA', 'select archive_car($1::uuid)', [second]);
  }));
});

// ---------- Rows from before 07 ----------
it('open requests from before 07 get an end, finished visits get their time, and nothing else changes', async () => {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  const id = (n: number) => `00000000-0000-4000-8000-0000000007${String(n).padStart(2, '0')}`;
  const row = (n: number, status: string, day: string, more: string, values: string) => `insert into bookings (id, customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, updated_at${more}) values
    ('${id(n)}', '${USERS.customerA}', '${CARS.a}', '${CENTERS.a}', '${SERVICES.a}', '${day}', 'morning', '${status}', 100, '2027-01-13T08:00:00Z'${values});`;
  try {
    await prepare(db, 'old', 6);
    await db.exec(`set session_replication_role = replica;
      ${row(1, 'requested', '2027-01-20', ', expires_at', `, '2027-01-13T10:00:00Z'`)}
      ${row(2, 'requested', '2027-01-21', ', expires_at', `, '2027-01-22T10:00:00Z'`)}
      ${row(3, 'requested', '2027-01-22', ', proposed_day, proposed_win', `, '2027-01-25', 'morning'`)}
      ${row(4, 'requested', '2027-01-23', ', proposed_day, proposed_win', `, '2027-01-14', 'morning'`)}
      ${row(5, 'completed', '2027-01-05', '', '')} ${row(6, 'completed', '2027-01-06', '', '')} ${row(7, 'confirmed', '2027-01-24', '', '')}
      insert into booking_events (booking_id, status, actor, created_at) values ('${id(5)}', 'completed', 'center', '2027-01-07T09:00:00Z');
      set session_replication_role = origin;`);
    const rest = async () => (await db.query('select id, status, day::text, proposed_day::text, updated_at::text, quoted_price_egp from bookings order by id')).rows;
    const before = await rest();
    await runAsOwner(db, readMigration(migrationFiles()[6]));
    const { rows } = await db.query<{ e: Date | null; c: Date | null }>('select expires_at e, completed_at c from bookings order by id');
    expect(rows.map((r) => [r.e?.toISOString() ?? null, r.c?.toISOString() ?? null])).toEqual([
      ['2027-01-13T10:00:00.000Z', null], ['2027-01-21T11:00:00.000Z', null], // not past the end of its window
      ['2027-01-14T08:00:00.000Z', null], ['2027-01-14T07:00:00.000Z', null], // 24 hours, or until it starts
      [null, '2027-01-07T09:00:00.000Z'], [null, '2027-01-13T08:00:00.000Z'], [null, null]]);
    expect(await rest()).toEqual(before);
  } finally { await db.close(); }
}, 60_000);

// The hole found in the review of Batch 5A: a center changed its own settings, and an agreement that already existed changed with them. Closed by migration 09.
// tests/unit/hours.test.ts does the same in the demo, rules.test.ts has the borders to the second, and hours.race.ts does it at the same moment.
import { describe, expect, it } from 'vitest';
import { CENTERS, GRANTS, SERVICES, USERS, type Bench } from './bench';
import { usePglite } from './pglite';

const refused = (p: Promise<unknown>, why: string) => expect(p).rejects.toThrow(why);
const EARLY = 'You can mark a no-show after the visit time has ended';
const ENDED = 'The requested time has ended. Suggest a new time or decline';
const WAIT = 'The visit time has ended. If the center does not mark the visit, you can close it 3 days later';
const TOO_CLOSE = 'You accepted this booking less than 2 hours before the visit ended, so it cannot be marked as a no-show';
// Wednesday 13 January 2027 in Cairo (UTC+2). Center A is open from 9:00 to 19:00, so drop-off ends at 17:00Z.
const [DAY, THU] = ['2027-01-13', '2027-01-14'];
const at = (cairo: string, day = DAY) => `${day}T${cairo}:00+02:00`;

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const inTransaction = usePglite(grants);
  const test = (fn: (b: Bench) => Promise<void>) => inTransaction(async (b) => { await b.setClock(at('09:30')); await fn(b); });
  const missed = async (b: Bench) => (await b.one('select no_show_count n from profiles where id = $1', [USERS.customerA])).n;
  const status = async (b: Bench, id: string) => (await b.booking(id)).status;
  const cancel = (b: Bench, id: string) => b.as('customerA', 'select cancel_booking($1::uuid)', [id]);
  const accept = (b: Bench, id: string) => b.as('customerA', 'select accept_proposal($1::uuid)', [id]);
  const setHours = (b: Bench, opens: string, closes: string) => b.changeCenter({ opens_at: opens, closes_at: closes });
  /** A drop-off for today, confirmed at 9:30. */
  const visit = async (b: Bench, day = DAY, win = 'dropoff') => { const id = await b.book('customerA', { day, win }); await b.respond(id, 'accept'); return id; };

  it('the hole: shorter hours do not end a visit that was agreed until 19:00', test(async (b) => {
    const id = await visit(b);
    await b.setClock(at('10:00')); await setHours(b, '08:00', '08:30');
    await refused(b.advance(id, 'no_show'), EARLY);
    expect([await status(b, id), await missed(b)]).toEqual(['confirmed', 0]);
    await b.setClock(at('18:59')); await refused(b.advance(id, 'no_show'), EARLY);
    await cancel(b, id);
    expect(await status(b, id)).toBe('cancelled');
  }));
  it('from 19:00 it has ended, also when the center now closes later', test(async (b) => {
    const id = await visit(b);
    await setHours(b, '09:00', '23:00');
    await b.setClock(at('19:00'));
    await refused(cancel(b, id), WAIT);
    await b.advance(id, 'no_show');
    expect(await missed(b)).toBe(1);
  }));
  it('a request can be accepted until the end it was sent for', test(async (b) => {
    const id = await b.book('customerA', { day: DAY, win: 'dropoff' });
    await setHours(b, '08:00', '08:30');
    await b.respond(id, 'accept');
    const other = await b.book('customerB', { center: 'a', day: THU, win: 'dropoff' });
    await b.arrange(`update bookings set expires_at = '2027-01-20T10:00:00Z' where id = $1`, [other]);
    await setHours(b, '09:00', '23:00'); // sent when it closed at 8:30
    await b.setClock(at('08:30', THU)); await refused(b.respond(other, 'accept'), ENDED);
  }));
  it('a suggested time stays as it was suggested: other hours, closed days, no spots, a closed day', test(async (b) => {
    const changes: [string, (b: Bench) => Promise<unknown>][] = [
      ['hours', (x) => setHours(x, '08:00', '08:30')],
      ['closed days', (x) => x.changeCenter({ closed_days: [0, 1, 2, 3, 4, 5, 6] })],
      ['no spots', (x) => x.as('centerA', 'update capacity_windows set slots = 0 where center_id = $1', [CENTERS.a])],
      ['the whole day closed', (x) => x.as('centerA', `insert into capacity_blocks (center_id, day, win, slots) values ($1, $2, null, 0)`, [CENTERS.a, THU])],
      ['no brands', (x) => x.changeCenter({ brand_ids: [9] })],
      ['the service switched off', (x) => x.as('centerA', 'update service_packages set active = false where id = $1', [SERVICES.a])],
      ['another price', (x) => x.as('centerA', 'update package_prices set price_egp = 9999 where package_id = $1', [SERVICES.a])],
      ['the service archived', (x) => x.as('centerA', 'select archive_service($1::uuid)', [SERVICES.a])],
      ['24 hours to answer', (x) => x.changeCenter({ response_hours: 24 })],
    ];
    for (const [what, change] of changes) {
      await b.db.exec('savepoint each_change');
      await b.setClock(at('10:00'));
      const id = await b.book('customerA', { day: DAY, win: 'dropoff' });
      await b.respond(id, 'propose', THU, 'dropoff');
      const before = await b.booking(id);
      await change(b);
      expect((await b.booking(id)).expires_at, what).toEqual(before.expires_at);
      await b.setClock(at('09:55', THU));
      await accept(b, id);
      const now = await b.booking(id);
      expect([now.status, now.day, now.win, now.quoted_price_egp, now.service_name], what).toEqual(['confirmed', THU, 'dropoff', before.quoted_price_egp, before.service_name]);
      await refused(b.advance(id, 'no_show'), EARLY); // and it still ends at 19:00
      await b.setClock(at('19:00', THU)); await b.advance(id, 'no_show');
      await b.db.exec('rollback to savepoint each_change; release savepoint each_change');
    }
  }));
  it('a new booking and a new suggestion follow the new settings', test(async (b) => {
    const id = await b.book('customerA', { day: DAY, win: 'afternoon' });
    await setHours(b, '08:00', '08:30');
    await refused(b.book('customerB', { day: DAY, win: 'dropoff' }), 'That time has already started. Pick another time');
    await refused(b.respond(id, 'propose', DAY, 'dropoff'), 'That time has already started. Pick another time');
    await b.changeCenter({ closed_days: [4] });
    await refused(b.respond(id, 'propose', THU, 'dropoff'), 'That window is full. Pick another time');
  }));
  it('approving a suspended center again closes a visit only after its own end', test(async (b) => {
    const id = await visit(b);
    const set = (to: string) => b.as('admin', `select admin_set_center_status($1::uuid, $2::center_status, 'Test')`, [CENTERS.a, to]);
    await set('suspended'); await b.setClock(at('12:00'));
    await setHours(b, '08:00', '08:30'); // the owner may still save the profile
    await set('approved');
    expect(await status(b, id)).toBe('confirmed');
    await b.advance(id, 'arrived');
  }));

  // ---------- Accepted too late for a missed visit ----------
  it('accepted less than 2 hours before the end: no missed visit, and the customer can close it later', test(async (b) => {
    const id = await b.book('customerA', { day: DAY, win: 'dropoff' });
    await b.arrange('update bookings set expires_at = $2 where id = $1', [id, at('19:00')]);
    await b.setClock(at('17:01')); await b.respond(id, 'accept');
    await b.setClock(at('19:00')); await refused(b.advance(id, 'no_show'), TOO_CLOSE);
    expect(await missed(b)).toBe(0);
    await b.advance(id, 'arrived'); // the customer did come
  }));
  it('exactly 2 hours before the end it can still be marked, and so can a time that the customer accepted', test(async (b) => {
    const id = await b.book('customerA', { day: DAY, win: 'dropoff' }), moved = await b.book('customerB', { day: THU, win: 'morning' });
    await b.arrange('update bookings set expires_at = $2 where id = $1', [id, at('19:00')]);
    await b.respond(moved, 'propose', DAY, 'dropoff');
    await b.setClock(at('17:00')); await b.respond(id, 'accept');
    await b.setClock(at('18:30')); await b.as('customerB', 'select accept_proposal($1::uuid)', [moved]);
    await b.setClock(at('19:00')); await b.advance(id, 'no_show'); await b.advance(moved, 'no_show');
    expect([await status(b, id), await status(b, moved)]).toEqual(['no_show', 'no_show']);
  }));
});

// The two holes found in the review of Batch 4: an answer after the visit, and a missed visit marked weeks later. Closed by migration 08.
// tests/unit/late.test.ts does the same in the demo, and rules.test.ts has the borders to the second.
import { describe, expect, it } from 'vitest';
import { GRANTS, USERS, type Bench } from './bench';
import { usePglite } from './pglite';

const refused = (p: Promise<unknown>, why: string) => expect(p).rejects.toThrow(why);
const [ENDED, TOO_LATE] = ['The requested time has ended. Suggest a new time or decline', 'The time to mark this visit has ended. Only the customer can close it now'];
// Wednesday 13 January 2027, 10:00 in Cairo (UTC+2). The morning ends at 13:00, which is 11:00Z.
const NOW = '2027-01-13T08:00:00Z';
const DAY = '2027-01-13';

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const inTransaction = usePglite(grants);
  const test = (fn: (b: Bench) => Promise<void>) => inTransaction(async (b) => { await b.setClock(NOW); await fn(b); });
  const missed = async (b: Bench) => (await b.one('select no_show_count n from profiles where id = $1', [USERS.customerA])).n;
  const cancel = (b: Bench, booking: string) => b.as('customerA', 'select cancel_booking($1::uuid)', [booking]);
  /** Requested the day before for this morning. */
  const asked = async (b: Bench) => { await b.setClock('2027-01-12T08:00:00Z'); const id = await b.book('customerA', { day: DAY }); await b.setClock(NOW); await b.arrange(`update bookings set expires_at = '2027-01-13T11:00:00Z' where id = $1`, [id]); return id; };

  it('hole A1: a center that suggested another time cannot accept the original time after it ended', test(async (b) => {
    const booking = await asked(b);
    await b.respond(booking, 'propose', '2027-01-20', 'morning'); // the customer now has 24 hours, far past 13:00
    await b.setClock('2027-01-13T11:00:00Z');
    await refused(b.respond(booking, 'accept'), ENDED);
    expect((await b.booking(booking)).status).toBe('requested');
    await refused(b.advance(booking, 'no_show'), 'Cannot move a requested booking to no_show');
    expect(await missed(b)).toBe(0);
  }));
  it('hole A2: a no-show cannot be marked weeks after the visit', test(async (b) => {
    const booking = await asked(b);
    await b.respond(booking, 'accept');
    await b.setClock('2027-02-22T08:00:00Z'); // 40 days later
    await refused(b.advance(booking, 'no_show'), TOO_LATE);
    expect(await missed(b)).toBe(0);
    await cancel(b, booking);
    expect((await b.booking(booking)).status).toBe('cancelled');
  }));
});

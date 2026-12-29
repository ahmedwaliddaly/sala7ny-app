// The booking rules exist twice: in src/lib/logic.ts for the demo and the screens, and in SQL (migrations 06 to 10) for live mode.
// Every case below runs against both, so they cannot drift apart. Add a new rule here first.
import { describe, expect, it } from 'vitest';
import type { BookingStatus, CenterStatus, Win } from '../../src/lib/types';
import {
  acceptError, acceptedLate, answerBy, cairoMoment, canAdvance, canChangeCenter, cancelError, completionError, detailsShown, isBlocked, isOpen, isPaused, nameToSave, neverMarked, noShowError, noShowsNow, normalizeMobile, paidUntil, paymentError, phoneToSave, suggestionUntil, textError, timeError, today, visitEnded, windowEnd, windowStillOpen,
} from '../../src/lib/logic';
import type { Bench } from './bench';
import { usePglite } from './pglite';

const test = usePglite('new');
const iso = (d: Date | null) => d?.toISOString().replace('.000Z', 'Z') ?? null;
/** One value from SQL. Times as in the lists below. */
const sql = async (b: Bench, expression: string, params: unknown[]) => {
  const { v } = await b.one(`select ${expression} v`, params);
  return v instanceof Date ? iso(v) : v;
};
const hours = (opens: string, closes: string, response_hours = 2, closed_days: number[] = []) => ({ opens_at: opens, closes_at: closes, response_hours, closed_days, status: 'approved' as CenterStatus });
const DAY = hours('09:00', '19:00');

// 2027 in Cairo: winter is UTC+2, summer UTC+3. On Friday 30 April 00:00 becomes 01:00. At the end of Thursday 28 October 24:00 becomes 23:00 again.
describe('a time in Cairo is the same moment on both sides', () => {
  const MOMENTS: [day: string, time: string, moment: string][] = [
    ['2027-01-15', '00:00', '2027-01-14T22:00:00Z'], ['2027-01-15', '23:30', '2027-01-15T21:30:00Z'], ['2027-01-15', '24:00', '2027-01-15T22:00:00Z'],
    ['2027-07-15', '00:00', '2027-07-14T21:00:00Z'], ['2027-07-15', '03:00', '2027-07-15T00:00:00Z'], ['2027-07-15', '24:00', '2027-07-15T21:00:00Z'],
    ['2027-04-29', '23:30', '2027-04-29T21:30:00Z'], ['2027-04-29', '24:00', '2027-04-29T22:00:00Z'],
    ['2027-04-30', '00:00', '2027-04-29T22:00:00Z'], ['2027-04-30', '00:30', '2027-04-29T22:30:00Z'], // this half hour does not exist
    ['2027-04-30', '01:00', '2027-04-29T22:00:00Z'], ['2027-04-30', '09:00', '2027-04-30T06:00:00Z'],
    ['2027-10-28', '22:59', '2027-10-28T19:59:00Z'], ['2027-10-28', '23:30', '2027-10-28T21:30:00Z'], // this one comes twice: the second counts
    ['2027-10-28', '24:00', '2027-10-28T22:00:00Z'], ['2027-10-29', '00:00', '2027-10-28T22:00:00Z'], ['2027-10-29', '09:00', '2027-10-29T07:00:00Z'],
  ];
  it.each(MOMENTS)('%s %s', (day, time, moment) => test(async (b) => {
    const [h, m] = time.split(':').map(Number);
    expect(iso(cairoMoment(day, h * 60 + m))).toBe(moment);
    expect(await sql(b, 'private.cairo_moment($1::date, $2::interval)', [day, time])).toBe(moment);
  })());
  it.each([['2027-01-14T21:59:59Z', '2027-01-14'], ['2027-01-14T22:00:00Z', '2027-01-15'], ['2027-07-14T20:59:59Z', '2027-07-14'], ['2027-07-14T21:00:00Z', '2027-07-15'],
    ['2027-04-29T21:59:59Z', '2027-04-29'], ['2027-04-29T22:00:00Z', '2027-04-30'], ['2027-10-28T21:30:00Z', '2027-10-28'], ['2027-10-28T22:00:00Z', '2027-10-29']])('%s is %s', (at, day) => test(async (b) => {
    expect(today(new Date(at))).toBe(day);
    expect(await sql(b, 'private.cairo_day($1::timestamptz)::text', [at])).toBe(day);
  })());
});

// ---------- Which times can be picked ----------
const [PAST, FAR, STARTED] = ['Pick today or a later day', 'Pick a day within the next 30 days', 'That time has already started. Pick another time'];
describe('picking a time', () => {
  const NIGHT = hours('10:00', '00:00'); const LATE = hours('18:00', '02:00');
  const CASES: [at: string, day: string, win: Win, c: typeof DAY, error: string | null, ended: boolean][] = [
    ['2027-01-15T06:59:59Z', '2027-01-15', 'morning', DAY, null, false], ['2027-01-15T07:00:00Z', '2027-01-15', 'morning', DAY, STARTED, false],
    ['2027-01-15T10:59:59Z', '2027-01-15', 'morning', DAY, STARTED, false], ['2027-01-15T11:00:00Z', '2027-01-15', 'morning', DAY, STARTED, true],
    ['2027-07-15T09:59:59Z', '2027-07-15', 'afternoon', DAY, null, false], ['2027-07-15T10:00:00Z', '2027-07-15', 'afternoon', DAY, STARTED, false], ['2027-07-15T15:00:00Z', '2027-07-15', 'afternoon', DAY, STARTED, true],
    ['2027-07-15T15:59:59Z', '2027-07-15', 'dropoff', DAY, null, false], ['2027-07-15T16:00:00Z', '2027-07-15', 'dropoff', DAY, STARTED, true],
    // Closing at or after midnight: drop-off until the end of the day
    ['2027-01-15T21:59:59Z', '2027-01-15', 'dropoff', NIGHT, null, false], ['2027-01-15T22:00:00Z', '2027-01-15', 'dropoff', NIGHT, PAST, true], ['2027-07-15T20:30:00Z', '2027-07-15', 'dropoff', LATE, null, false],
    // 23:30 to 03:00
    ['2027-01-14T21:30:00Z', '2027-01-14', 'dropoff', DAY, STARTED, true], ['2027-01-14T21:30:00Z', '2027-01-15', 'morning', DAY, null, false], ['2027-01-15T01:00:00Z', '2027-01-14', 'dropoff', DAY, PAST, true],
    ['2027-07-14T20:30:00Z', '2027-07-15', 'dropoff', DAY, null, false], ['2027-07-14T21:30:00Z', '2027-07-14', 'morning', DAY, PAST, true], ['2027-07-15T00:00:00Z', '2027-07-15', 'morning', DAY, null, false],
    // The clock-change nights
    ['2027-04-29T21:59:59Z', '2027-04-29', 'dropoff', NIGHT, null, false], ['2027-04-29T22:00:00Z', '2027-04-29', 'dropoff', NIGHT, PAST, true], ['2027-04-30T05:59:59Z', '2027-04-30', 'morning', DAY, null, false], ['2027-04-30T06:00:00Z', '2027-04-30', 'morning', DAY, STARTED, false],
    ['2027-10-28T21:30:00Z', '2027-10-28', 'dropoff', NIGHT, null, false], ['2027-10-28T22:00:00Z', '2027-10-28', 'dropoff', NIGHT, PAST, true], ['2027-10-29T06:59:59Z', '2027-10-29', 'morning', DAY, null, false], ['2027-10-29T07:00:00Z', '2027-10-29', 'morning', DAY, STARTED, false],
    // 30 days
    ['2027-01-15T06:00:00Z', '2027-02-14', 'morning', DAY, null, false], ['2027-01-15T06:00:00Z', '2027-02-15', 'morning', DAY, FAR, false], ['2027-01-14T22:30:00Z', '2027-02-14', 'morning', DAY, null, false], ['2027-01-14T21:30:00Z', '2027-02-14', 'morning', DAY, FAR, false],
    ['2027-01-15T06:00:00Z', '2026-12-31', 'dropoff', DAY, PAST, true],
  ];
  it.each(CASES)('at %s: %s %s', (at, day, win, c, error, ended) => test(async (b) => {
    const now = new Date(at); const slot = { day, win }; const args = [at, day, win, c.opens_at, c.closes_at];
    expect([timeError(slot, c, now), now >= windowEnd(slot, c)]).toEqual([error, ended]);
    if (error !== FAR) expect(windowStillOpen(slot, c, now)).toBe(error === null);
    expect(await sql(b, 'private.time_error($1::timestamptz, $2::date, $3::time_window, $4::time, $5::time)', args)).toBe(error);
    expect(await sql(b, '$1::timestamptz >= private.window_end($2::date, $3::time_window, $4::time, $5::time)', args)).toBe(ended);
  })());
});

// ---------- Deadlines ----------
describe('the time to answer a request counts only the opening hours', () => {
  const FRIDAY_OFF = hours('09:00', '19:00', 2, [5]);
  const CASES: [what: string, at: string, c: typeof DAY, closures: string[], day: string, win: Win, until: string | null][] = [
    ['while open', '2027-01-13T10:00:00Z', DAY, [], '2027-01-20', 'morning', '2027-01-13T12:00:00Z'],
    ['at 22:00: 11:00 the next day', '2027-01-13T20:00:00Z', DAY, [], '2027-01-20', 'morning', '2027-01-14T09:00:00Z'],
    ['at 02:00: 11:00 the same day', '2027-07-14T23:00:00Z', DAY, [], '2027-07-20', 'morning', '2027-07-15T08:00:00Z'],
    ['an hour before closing: the rest the next day', '2027-01-13T16:00:00Z', DAY, [], '2027-01-20', 'morning', '2027-01-14T08:00:00Z'],
    ['exactly at closing', '2027-01-13T17:00:00Z', DAY, [], '2027-01-20', 'morning', '2027-01-14T09:00:00Z'],
    ['exactly enough before closing', '2027-01-13T15:00:00Z', DAY, [], '2027-01-20', 'morning', '2027-01-13T17:00:00Z'],
    ['Thursday night, closed on Friday: Saturday', '2027-01-14T20:00:00Z', FRIDAY_OFF, [], '2027-01-20', 'morning', '2027-01-16T09:00:00Z'],
    ['on the closed Friday itself', '2027-01-15T10:00:00Z', FRIDAY_OFF, [], '2027-01-20', 'morning', '2027-01-16T09:00:00Z'],
    ['Thursday 18:00, continues on Saturday', '2027-01-14T16:00:00Z', FRIDAY_OFF, [], '2027-01-20', 'morning', '2027-01-16T08:00:00Z'],
    ['a whole day that is closed is skipped too', '2027-01-14T20:00:00Z', FRIDAY_OFF, ['2027-01-16'], '2027-01-20', 'morning', '2027-01-17T09:00:00Z'],
    ['closed today, sent during the day', '2027-01-13T10:00:00Z', DAY, ['2027-01-13'], '2027-01-20', 'morning', '2027-01-14T09:00:00Z'],
    ['24 hours are more than two days of work', '2027-01-13T07:00:00Z', hours('09:00', '19:00', 24), [], '2027-01-20', 'morning', '2027-01-15T11:00:00Z'],
    // Never past the end of the requested window
    ['tonight for tomorrow morning, 4 hours: 13:00', '2027-01-13T20:00:00Z', hours('10:00', '19:00', 4), [], '2027-01-14', 'morning', '2027-01-14T11:00:00Z'],
    ['today, 30 minutes before closing', '2027-01-13T16:30:00Z', DAY, [], '2027-01-13', 'dropoff', '2027-01-13T17:00:00Z'],
    // No time to answer: refused
    ['tonight for tomorrow morning, but it opens at 14:00', '2027-01-13T20:00:00Z', hours('14:00', '22:00'), [], '2027-01-14', 'morning', null], // it closed the second this was sent
    ['before opening, for a morning that ends before it opens', '2027-01-14T06:00:00Z', hours('14:00', '22:00'), [], '2027-01-14', 'morning', null],
    ['every day until then is closed', '2027-01-14T20:00:00Z', FRIDAY_OFF, ['2027-01-16', '2027-01-17'], '2027-01-17', 'dropoff', null],
    // Closing at midnight, and after it
    ['closes at 00:00, sent at 23:00', '2027-01-13T21:00:00Z', hours('10:00', '00:00'), [], '2027-01-20', 'morning', '2027-01-14T09:00:00Z'],
    ['closes at 02:00, sent at 23:00', '2027-01-13T21:00:00Z', hours('18:00', '02:00'), [], '2027-01-20', 'morning', '2027-01-13T23:00:00Z'],
    ['closes at 02:00, sent at 01:00: from yesterday into tonight', '2027-01-13T23:00:00Z', hours('18:00', '02:00'), [], '2027-01-20', 'morning', '2027-01-14T17:00:00Z'],
    ['closes at 02:00, sent at 01:00 on the closed Friday: still Thursday night', '2027-01-14T23:00:00Z', hours('18:00', '02:00', 2, [5]), [], '2027-01-20', 'morning', '2027-01-16T17:00:00Z'],
    ['closes at 02:00, drop-off today ends at 24:00', '2027-01-13T21:00:00Z', hours('18:00', '02:00', 3), [], '2027-01-13', 'dropoff', '2027-01-13T22:00:00Z'],
    ['opens and closes at the same time: always open', '2027-01-13T21:00:00Z', hours('00:00', '00:00'), [], '2027-01-20', 'morning', '2027-01-13T23:00:00Z'],
    // The clock-change nights of 2027
    ['the night in April, sent at 22:00', '2027-04-29T20:00:00Z', DAY, [], '2027-05-05', 'morning', '2027-04-30T08:00:00Z'],
    ['the night in April, open through it: an hour is skipped', '2027-04-29T21:00:00Z', hours('18:00', '04:00'), [], '2027-05-05', 'morning', '2027-04-29T23:00:00Z'],
    ['the night in October, sent at 22:00', '2027-10-28T19:00:00Z', DAY, [], '2027-11-03', 'morning', '2027-10-29T09:00:00Z'],
    ['the night in October, open through it: an hour comes twice', '2027-10-28T19:00:00Z', hours('18:00', '04:00', 4), [], '2027-11-03', 'morning', '2027-10-28T23:00:00Z'],
  ];
  it.each(CASES)('%s', (_what, at, c, closures, day, win, until) => test(async (b) => {
    expect(iso(answerBy({ day, win }, c, closures, new Date(at)))).toBe(until);
    expect(await sql(b, 'private.answer_by($1::timestamptz, $2::time, $3::time, $4::smallint[], $5::date[], $6::int, $7::date, $8::time_window)',
      [at, c.opens_at, c.closes_at, c.closed_days, closures, c.response_hours, day, win])).toBe(until);
  })());
});
describe('a suggested time waits 24 hours, or until it can no longer be picked', () => {
  it.each([
    ['2027-01-13T10:00:00Z', '2027-01-20', 'morning', '2027-01-14T10:00:00Z'], ['2027-01-13T10:00:00Z', '2027-01-14', 'morning', '2027-01-14T07:00:00Z'], ['2027-01-13T10:00:00Z', '2027-01-14', 'afternoon', '2027-01-14T10:00:00Z'],
    ['2027-01-13T18:00:00Z', '2027-01-14', 'dropoff', '2027-01-14T17:00:00Z'], ['2027-04-29T10:00:00Z', '2027-04-30', 'afternoon', '2027-04-30T10:00:00Z'], ['2027-04-29T10:00:00Z', '2027-04-30', 'morning', '2027-04-30T06:00:00Z'],
    ['2027-10-28T10:00:00Z', '2027-10-29', 'morning', '2027-10-29T07:00:00Z'], ['2027-10-28T10:00:00Z', '2027-10-29', 'dropoff', '2027-10-29T10:00:00Z'],
  ] as [string, string, Win, string][])('suggested at %s: %s %s', (at, day, win, until) => test(async (b) => {
    expect(iso(suggestionUntil({ day, win }, DAY, new Date(at)))).toBe(until);
    expect(await sql(b, 'private.suggestion_until($1::timestamptz, $2::date, $3::time_window, $4::time, $5::time)', [at, day, win, DAY.opens_at, DAY.closes_at])).toBe(until);
  })());
});

// ---------- Status changes ----------
const ALL: BookingStatus[] = ['requested', 'confirmed', 'arrived', 'in_progress', 'completed', 'cancelled', 'rejected', 'expired', 'no_show'];
it('a booking moves only from confirmed to arrived or missed, and from arrived to in service', test(async (b) => {
  const allowed: string[] = [];
  for (const from of ALL) for (const to of ALL) {
    const both = [canAdvance(from, to), await sql(b, 'private.can_advance($1::booking_status, $2::booking_status)', [from, to])];
    expect(both[0], `${from} to ${to}`).toBe(both[1]);
    if (both[0]) allowed.push(`${from} to ${to}`);
  }
  expect(allowed).toEqual(['confirmed to arrived', 'confirmed to no_show', 'arrived to in_progress']);
}));
describe('cancelling', () => {
  const [NO, WAIT] = ['This booking can no longer be cancelled', 'The visit time has ended. If the center does not mark the visit, you can close it 3 days later'];
  const AT = '2027-01-13T10:00:00Z'; // 12:00, for the morning until 13:00
  const CASES: [status: BookingStatus, expires: string | null, at: string, error: string | null, closes: boolean][] = [
    ...ALL.filter((s) => !['requested', 'confirmed'].includes(s)).map((s): [BookingStatus, null, string, string, boolean] => [s, null, AT, NO, false]),
    ['requested', '2027-01-13T10:00:01Z', AT, null, false], ['requested', AT, AT, NO, false], ['requested', null, AT, null, false],
    ['confirmed', null, '2027-01-13T10:59:59Z', null, false], ['confirmed', null, '2027-01-13T11:00:00Z', WAIT, false],
    ['confirmed', null, '2027-01-16T21:59:59Z', WAIT, false], ['confirmed', null, '2027-01-16T22:00:00Z', null, true], // 3 full days after Wednesday: Sunday 00:00
  ];
  it.each(CASES)('%s until %s, at %s', (status, expires_at, at, error, closes) => test(async (b) => {
    const booking = { status, expires_at, day: '2027-01-13', ends_at: '2027-01-13T11:00:00Z' };
    expect([cancelError(booking, DAY, new Date(at)), neverMarked(booking, new Date(at))]).toEqual([error, closes]);
    expect(await sql(b, `private.cancel_error($1::booking_status, $2::timestamptz, $3::timestamptz, '2027-01-13', '2027-01-13T11:00:00Z', 'approved')`, [status, expires_at, at])).toBe(error);
    expect(await sql(b, `private.never_marked($1::booking_status, $2::timestamptz, '2027-01-13')`, [status, at])).toBe(closes);
  })());
});
// ---------- The status of a center (08) ----------
const CENTER: CenterStatus[] = ['pending', 'approved', 'rejected', 'suspended'];
it('a center changes its status only in these ways', test(async (b) => {
  const allowed: string[] = [];
  for (const from of CENTER) for (const to of CENTER) {
    const both = [canChangeCenter(from, to), await sql(b, 'private.can_change_center($1::center_status, $2::center_status)', [from, to])];
    expect(both[0], `${from} to ${to}`).toBe(both[1]);
    if (both[0]) allowed.push(`${from} to ${to}`);
  }
  expect(allowed).toEqual(['pending to approved', 'pending to rejected', 'approved to suspended', 'rejected to approved', 'suspended to approved']);
}));
it('a confirmed visit at a center that is not approved cannot go ahead, and can be cancelled at any time', test(async (b) => {
  for (const status of ALL) for (const center of CENTER) for (const at of ['2027-01-13T10:00:00Z', '2027-01-13T11:00:00Z', '2027-01-14T10:00:00Z', '2027-02-22T10:00:00Z']) {
    const booking = { status, expires_at: null, day: '2027-01-13', ends_at: '2027-01-13T11:00:00Z' }, what = `${status} at a ${center} center, ${at}`;
    const blocked = status === 'confirmed' && center !== 'approved';
    expect([isBlocked(booking, { status: center }), await sql(b, 'private.is_blocked($1::booking_status, $2::center_status)', [status, center])], what).toEqual([blocked, blocked]);
    const error = cancelError(booking, { status: center }, new Date(at));
    expect(await sql(b, `private.cancel_error($1::booking_status, null, $2::timestamptz, '2027-01-13', '2027-01-13T11:00:00Z', $3::center_status)`, [status, at, center]), what).toBe(error);
    if (blocked) expect(error, what).toBeNull();
  }
}));
it('a center sees the customer and the car only of open bookings, completed and missed visits', test(async (b) => {
  const seen: string[] = [];
  for (const status of ALL) for (const expires_at of [null, '2027-01-13T10:00:00Z', '2027-01-13T10:00:01Z']) {
    const shown = detailsShown({ status, expires_at }, new Date('2027-01-13T10:00:00Z'));
    expect(await sql(b, `private.details_shown($1::booking_status, $2::timestamptz, '2027-01-13T10:00:00Z')`, [status, expires_at]), `${status} ${expires_at}`).toBe(shown);
    if (shown && expires_at !== '2027-01-13T10:00:01Z') seen.push(`${status} ${expires_at ? 'overdue' : ''}`.trim());
  }
  expect(seen).toEqual(['requested', 'confirmed', 'confirmed overdue', 'arrived', 'arrived overdue', 'in_progress', 'in_progress overdue', 'completed', 'completed overdue', 'no_show', 'no_show overdue']);
}));

// ---------- After the visit time (the two holes of the review) ----------
describe('accepting the original time, and marking a no-show', () => {
  const [ENDED, EARLY, LATE, TOO_CLOSE] = ['The requested time has ended. Suggest a new time or decline', 'You can mark a no-show after the visit time has ended', 'The time to mark this visit has ended. Only the customer can close it now',
    'You accepted this booking less than 2 hours before the visit ended, so it cannot be marked as a no-show'];
  const NIGHT = hours('10:00', '00:00');
  it.each([
    ['2027-01-13T10:59:59Z', '2027-01-13', 'morning', DAY, null, EARLY], ['2027-01-13T11:00:00Z', '2027-01-13', 'morning', DAY, ENDED, null],
    ['2027-01-13T15:59:59Z', '2027-01-13', 'afternoon', DAY, null, EARLY], ['2027-01-13T16:00:00Z', '2027-01-13', 'afternoon', DAY, ENDED, null],
    ['2027-01-13T16:59:59Z', '2027-01-13', 'dropoff', DAY, null, EARLY], ['2027-01-13T17:00:00Z', '2027-01-13', 'dropoff', DAY, ENDED, null],
    ['2027-01-13T21:59:59Z', '2027-01-13', 'dropoff', NIGHT, null, EARLY], ['2027-01-13T22:00:00Z', '2027-01-13', 'dropoff', NIGHT, ENDED, null],
    // Until the end of the third full day: Saturday 24:00 for a Wednesday
    ['2027-01-16T21:59:59Z', '2027-01-13', 'morning', DAY, ENDED, null], ['2027-01-16T22:00:00Z', '2027-01-13', 'morning', DAY, ENDED, LATE], ['2027-02-22T08:00:00Z', '2027-01-13', 'morning', DAY, ENDED, LATE],
    // The clock changes on the way
    ['2027-04-30T20:59:59Z', '2027-04-27', 'morning', DAY, ENDED, null], ['2027-04-30T21:00:00Z', '2027-04-27', 'morning', DAY, ENDED, LATE],
    ['2027-10-28T21:59:59Z', '2027-10-25', 'morning', DAY, ENDED, null], ['2027-10-28T22:00:00Z', '2027-10-25', 'morning', DAY, ENDED, LATE],
  ] as [string, string, Win, typeof DAY, string | null, string | null][])('at %s: %s %s', (at, day, win, c, accept, noShow) => test(async (b) => {
    const ends_at = iso(windowEnd({ day, win }, c))!, booking = { day, ends_at, confirmed_at: '2027-01-01T08:00:00Z', confirmed_by: 'center' as const };
    expect(await sql(b, 'private.window_end($1::date, $2::time_window, $3::time, $4::time)', [day, win, c.opens_at, c.closes_at])).toBe(ends_at);
    expect([acceptError(booking, new Date(at)), noShowError(booking, new Date(at))]).toEqual([accept, noShow]);
    expect(await sql(b, 'private.accept_error($1::timestamptz, $2::timestamptz)', [at, ends_at])).toBe(accept);
    expect(await sql(b, 'private.no_show_error($1::timestamptz, $2::date, $3::timestamptz, $4::timestamptz, $5::user_role)', [at, day, ends_at, booking.confirmed_at, 'center'])).toBe(noShow);
  })());
  // Accepted by the center less than 2 hours before the end (09). The visit ends on 13 January at 19:00, which is 17:00Z.
  it.each([
    ['2027-01-13T15:00:00Z', 'center', '2027-01-13T17:00:00Z', null], ['2027-01-13T15:00:01Z', 'center', '2027-01-13T17:00:00Z', TOO_CLOSE],
    ['2027-01-13T15:00:01Z', 'center', '2027-01-13T16:00:00Z', TOO_CLOSE], ['2027-01-13T15:00:01Z', 'center', '2027-01-20T08:00:00Z', TOO_CLOSE], // it never becomes possible
    ['2027-01-13T14:59:59Z', 'center', '2027-01-13T16:59:59Z', EARLY], ['2027-01-13T16:59:59Z', 'center', '2027-01-13T17:00:00Z', TOO_CLOSE],
    ['2027-01-13T15:00:01Z', 'customer', '2027-01-13T17:00:00Z', null], ['2027-01-13T16:59:59Z', 'customer', '2027-01-13T17:00:00Z', null],
    [null, null, '2027-01-13T17:00:00Z', null], // confirmed before anybody wrote it down
  ] as [string | null, 'center' | 'customer' | null, string, string | null][])('confirmed at %s by the %s, marked at %s', (confirmed_at, confirmed_by, at, error) => test(async (b) => {
    const booking = { day: '2027-01-13', ends_at: '2027-01-13T17:00:00Z', confirmed_at, confirmed_by };
    expect([noShowError(booking, new Date(at)), acceptedLate(booking)]).toEqual([error, error === TOO_CLOSE]);
    expect(await sql(b, `private.no_show_error($1::timestamptz, '2027-01-13', '2027-01-13T17:00:00Z', $2::timestamptz, $3::user_role)`, [at, confirmed_at, confirmed_by])).toBe(error);
    expect(await sql(b, `private.accepted_late('2027-01-13T17:00:00Z', $1::timestamptz, $2::user_role)`, [confirmed_at, confirmed_by])).toBe(error === TOO_CLOSE);
  })());
  it('the center and the customer are never both allowed to end a visit whose time is over, and one of them always is', test(async (b) => {
    // Every half hour for 6 days, also over the nights when the clock changes
    for (const day of ['2027-01-13', '2027-04-28', '2027-10-26']) for (const win of ['morning', 'afternoon', 'dropoff'] as Win[]) for (const c of [DAY, NIGHT]) {
      const start = cairoMoment(day, 0).getTime(), ends_at = windowEnd({ day, win }, c).toISOString(), booking = { status: 'confirmed' as const, expires_at: null, day, ends_at, confirmed_at: null, confirmed_by: null };
      const js = Array.from({ length: 288 }, (_, i) => new Date(start + i * 1800000)).map((at) => [noShowError(booking, at) === null, cancelError(booking, c, at) === null, visitEnded(booking, at)]);
      for (const [center, customer, ended] of js) { expect(center && customer).toBe(false); expect(customer).toBe(!center); if (!ended) expect(center).toBe(false); }
      const { rows } = await b.db.query(`select private.no_show_error(at, $2::date, $3::timestamptz, null, null) is null c, private.cancel_error('confirmed', null, at, $2::date, $3::timestamptz, 'approved') is null k, at >= $3::timestamptz e from (select $1::timestamptz + i * interval '1800 seconds' as at from generate_series(0, 287) i) x order by at`, [new Date(start).toISOString(), day, ends_at]);
      expect(rows.map((r) => [r.c, r.k, r.e])).toEqual(js);
    }
  }));
});
it.each([[3, '2027-01-13T10:00:00Z', 3], [1, '2026-10-15T10:00:01Z', 1], [5, '2026-10-15T10:00:00Z', 0], [5, '2026-01-01T10:00:00Z', 0], [4, null, 0], [0, null, 0]] as const)('%i missed visits, the last at %s, count as %i', (count, last, now) => test(async (b) => {
  expect(noShowsNow(count, last, new Date('2027-01-13T10:00:00Z'))).toBe(now);
  expect(await sql(b, `private.no_shows($1::int, $2::timestamptz, '2027-01-13T10:00:00Z')`, [count, last])).toBe(now);
})());
it('a request holds its spot until the second its time runs out', test(async (b) => {
  for (const status of ALL) for (const expires_at of [null, '2027-01-13T10:00:00Z', '2027-01-13T10:00:01Z']) {
    const open = ['confirmed', 'arrived', 'in_progress'].includes(status) || (status === 'requested' && expires_at !== '2027-01-13T10:00:00Z');
    expect(isOpen({ status, expires_at }, new Date('2027-01-13T10:00:00Z')), `${status} ${expires_at}`).toBe(open);
    expect(await sql(b, `private.is_open($1::booking_status, $2::timestamptz, '2027-01-13T10:00:00Z')`, [status, expires_at]), `${status} ${expires_at}`).toBe(open);
  }
}));
it.each([[2, '2027-01-13T10:00:00Z', false], [3, '2027-01-13T10:00:00Z', true], [4, '2026-10-15T10:00:01Z', true], [4, '2026-10-15T10:00:00Z', false], [3, null, false]] as const)('%i missed visits, the last at %s', (count, last, paused) => test(async (b) => {
  expect(isPaused(count, last, new Date('2027-01-13T10:00:00Z'))).toBe(paused);
  expect(await sql(b, `private.is_paused($1::int, $2::timestamptz, '2027-01-13T10:00:00Z')`, [count, last])).toBe(paused);
})());

// ---------- Price and mileage ----------
const [PRICE, HIGH, MILEAGE, MAX, LOWER] = ['Enter a price above 0', 'The final price is above the agreed total. Ask the customer to approve extra work first', 'Enter the mileage', 'Enter a mileage up to 2,000,000', 'This mileage is lower than the last reading. Confirm it is correct'];
it.each([
  [4200, 60_001, false, null], [1, 60_000, false, null], [0, 61_000, false, PRICE], [-500, 61_000, false, PRICE], [4201, 61_000, false, HIGH], [99_999, 61_000, true, HIGH],
  [4200, 0, false, MILEAGE], [4200, -5, true, MILEAGE], [4200, 59_999, false, LOWER], [4200, 59_999, true, null], [4200, 2_000_000, false, null], [4200, 2_000_001, true, MAX], [0, 0, false, PRICE],
])('completing at %i with %i km, confirmed: %s', (final_price, mileage, mileage_confirmed, error) => test(async (b) => {
  expect(completionError({ final_price, mileage, mileage_confirmed }, 4200, 60_000)).toBe(error);
  expect(await sql(b, 'private.completion_error($1::int, $2::int, $3::boolean, 4200, 60000)', [final_price, mileage, mileage_confirmed])).toBe(error);
})());

// ---------- What a center pays us ----------
const [AMOUNT, AMOUNT_MAX, PAID, FUTURE, DAYS, ORDER, YEAR, METHOD, LONG] = ['Enter an amount above 0', 'Enter an amount up to 1,000,000', 'Pick the payment date', 'The payment date cannot be in the future', 'Pick the first and the last day it covers',
  'The last day cannot be before the first day', 'One payment covers a year at most', 'Pick how it was paid', 'This text is too long. Shorten it'];
it.each([
  ['a month', {}, null], ['one day', { covers_to: '2027-01-15' }, null], ['days that are over', { covers_from: '2026-11-01', covers_to: '2026-11-30' }, null], ['paid long ago', { paid_on: '2026-01-01' }, null],
  ['nothing', { amount_egp: 0 }, AMOUNT], ['less than nothing', { amount_egp: -800 }, AMOUNT], ['1', { amount_egp: 1 }, null], ['the most', { amount_egp: 1_000_000 }, null], ['too much', { amount_egp: 1_000_001 }, AMOUNT_MAX],
  ['no date', { paid_on: '' }, PAID], ['tomorrow', { paid_on: '2027-01-16' }, FUTURE], ['no first day', { covers_from: '' }, DAYS], ['no last day', { covers_to: '' }, DAYS], ['the wrong way round', { covers_to: '2027-01-14' }, ORDER],
  ['a year', { covers_to: '2028-01-16' }, null], ['more than a year', { covers_to: '2028-01-17' }, YEAR], ['a card', { method: 'card' as 'cash' }, METHOD], ['no method', { method: '' as 'cash' }, METHOD], ['another method', { method: 'other' as const }, null],
  ['a long reference', { reference: 'x'.repeat(100) }, null], ['a too long reference', { reference: 'x'.repeat(101) }, LONG], ['a too long note', { note: 'x'.repeat(1001) }, LONG],
] as [string, Partial<Parameters<typeof paymentError>[0]>, string | null][])('a payment: %s', (_what, change, error) => test(async (b) => {
  const p = { amount_egp: 800, paid_on: '2027-01-15', covers_from: '2027-01-15', covers_to: '2027-02-14', method: 'cash' as const, reference: null, note: null, ...change };
  expect(paymentError(p, '2027-01-15')).toBe(error);
  expect(await sql(b, `private.payment_error($1::int, nullif($2, '')::date, nullif($3, '')::date, nullif($4, '')::date, $5::text, $6::text, $7::text, '2027-01-15')`, [p.amount_egp, p.paid_on, p.covers_from, p.covers_to, p.method, p.reference, p.note])).toBe(error);
})());
it.each([
  ['nothing', '2027-01-31', [], null], ['nothing, and no trial yet', null, [], null], ['today only', null, [['2027-01-15', '2027-01-15']], '2027-01-15'],
  ['the month after the trial', '2027-01-31', [['2027-02-01', '2027-02-28']], '2027-02-28'], ['a day missing after the trial', '2027-01-31', [['2027-02-02', '2027-02-28']], null],
  ['a period inside the trial', '2027-01-31', [['2027-01-10', '2027-01-20']], null], ['a period that goes on after the trial', '2027-01-31', [['2027-01-10', '2027-02-09']], '2027-02-09'],
  ['three months in any order', '2026-12-31', [['2027-03-01', '2027-03-31'], ['2027-01-01', '2027-01-31'], ['2027-02-01', '2027-02-28']], '2027-03-31'],
  ['a gap', '2026-12-31', [['2027-01-01', '2027-01-31'], ['2027-03-01', '2027-03-31']], '2027-01-31'], ['only later', '2026-12-31', [['2027-03-01', '2027-03-31']], null],
  ['until yesterday', '2026-11-30', [['2026-12-01', '2027-01-14']], '2027-01-14'], ['over, and again later', '2026-10-31', [['2026-11-01', '2026-11-30'], ['2027-02-01', '2027-02-28']], '2026-11-30'],
  ['over, and again from today', '2026-10-31', [['2026-11-01', '2026-11-30'], ['2027-01-15', '2027-02-14']], '2027-02-14'], ['the trial ends today', '2027-01-15', [['2027-01-16', '2027-02-15']], '2027-02-15'],
] as [string, string | null, [string, string][], string | null][])('paid until: %s', (_what, trial, periods, until) => test(async (b) => {
  expect(paidUntil(trial, periods.map(([covers_from, covers_to]) => ({ covers_from, covers_to })), '2027-01-15')).toBe(until);
  expect(await sql(b, `private.paid_until($1::date, $2::date[], $3::date[], '2027-01-15')::text`, [trial, periods.map((x) => x[0]), periods.map((x) => x[1])])).toBe(until);
})());

// ---------- What people type ----------
const orNull = (f: () => string) => { try { return f(); } catch { return null; } };
it.each([
  ['01001234567', '01001234567'], ['010 0123 4567', '01001234567'], ['+20 100 123 4567', '01001234567'], ['+2001001234567', '01001234567'], ['٠١٠٠١٢٣٤٥٦٧', '01001234567'], ['۰۱۰۰۱۲۳۴۵۶۷', '01001234567'], ['\u200f010\u00a00123\u200e4567\ufeff', '01001234567'],
  ['01101234567', '01101234567'], ['01201234567', '01201234567'], ['01501234567', '01501234567'], ['01301234567', null], ['0100123456', null], ['010012345678', null], ['201001234567', null], ['02 1234 5678', null], ['abc', null], ['', null], ['010-0123-4567', null],
])('the mobile "%s"', (typed, saved) => test(async (b) => {
  expect(normalizeMobile(typed)).toBe(saved);
  expect(await sql(b, 'private.normalize_mobile($1::text)', [typed])).toBe(saved);
})());
it.each([['16000', '16000'], [' 02 0000 0001 ', '02 0000 0001'], ['+20 (2) 1234-5678', '+20 (2) 1234-5678'], ['١٦٠٠٠', '16000'], ['\u200e16000\u200f', '16000'], ['12', null], ['call me', null], ['', null], ['16000 ext 5', null]])('the center phone "%s"', (typed, saved) => test(async (b) => {
  expect(orNull(() => phoneToSave(typed))).toBe(saved);
  expect(await sql(b, 'private.clean_phone($1::text)', [typed])).toBe(saved);
})());
it.each([['Mona Adel', 'Mona Adel'], ['  Mona  Adel\n', 'Mona  Adel'], ['\u00a0أحمد\u00a0', 'أحمد'], ['   ', null], ['\u00a0', null], ['', null]])('the name "%s"', (typed, saved) => test(async (b) => {
  expect(orNull(() => nameToSave(typed))).toBe(saved);
  expect(await sql(b, `nullif(private.clean_name($1::text), '')`, [typed])).toBe(saved);
})());
it.each([[0, true], [1000, true], [1001, false]])('a note of %i letters', (n, ok) => test(async (b) => {
  const error = ok ? null : 'This text is too long. Shorten it';
  expect(textError('x'.repeat(n))).toBe(error);
  expect(await sql(b, 'private.text_error($1::text)', ['x'.repeat(n)])).toBe(error);
})());

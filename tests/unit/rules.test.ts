import { describe, expect, it } from 'vitest';
import {
  cairoNow, completionError, hasOpenBooking, mobileToSave, nameToSave, nextServiceKm, normalizeMobile, slotError, today, windowEnded, windowStillOpen, windowTimes,
} from '../../src/lib/logic';
import type { Booking } from '../../src/lib/types';

const hours = { opens_at: '09:00', closes_at: '19:00' };
/** Winter: Cairo is UTC+2. */
const at = (hhmm: string, day = '2026-12-23') => new Date(`${day}T${hhmm}:00+02:00`);
const D = '2026-12-23';

describe('Cairo time', () => {
  it('uses the Cairo day, not the device day', () => {
    expect(today(new Date('2026-12-22T22:30:00Z'))).toBe('2026-12-23');
    expect(today(new Date('2026-12-22T21:59:00Z'))).toBe('2026-12-22');
  });
  it('follows summer time (UTC+3)', () => expect(cairoNow(new Date('2026-07-01T06:00:00Z'))).toEqual({ day: '2026-07-01', minutes: 540 }));
  it('reads midnight as 0', () => expect(cairoNow(new Date('2026-12-22T22:00:00Z')).minutes).toBe(0));
});

describe('windows', () => {
  it('has the agreed times', () => {
    expect(windowTimes('morning', hours)).toEqual({ start: 540, end: 780 });
    expect(windowTimes('afternoon', hours)).toEqual({ start: 780, end: 1080 });
    expect(windowTimes('dropoff', hours).end).toBe(19 * 60);
    expect(windowTimes('dropoff', { opens_at: '10:00', closes_at: '00:00' }).end).toBe(24 * 60);
  });
  it.each([
    ['morning', '08:59', true], ['morning', '09:00', false],
    ['afternoon', '12:59', true], ['afternoon', '13:00', false],
    ['dropoff', '18:59', true], ['dropoff', '19:00', false],
  ] as const)('%s today at %s: open=%s', (win, time, open) => expect(windowStillOpen({ day: D, win }, hours, at(time))).toBe(open));
  it('is open on later days and never on past days', () => {
    expect(windowStillOpen({ day: '2026-12-24', win: 'morning' }, hours, at('23:00'))).toBe(true);
    expect(windowStillOpen({ day: '2026-12-22', win: 'dropoff' }, hours, at('00:01'))).toBe(false);
  });
  it.each([
    ['morning', '12:59', false], ['morning', '13:00', true],
    ['afternoon', '17:59', false], ['afternoon', '18:00', true],
    ['dropoff', '18:59', false], ['dropoff', '19:00', true],
  ] as const)('%s today at %s: ended=%s', (win, time, ended) => expect(windowEnded({ day: D, win }, hours, at(time))).toBe(ended));
  it('explains why a slot is refused', () => {
    expect(slotError({ day: '2026-12-22', win: 'morning' }, hours, 3, at('08:00'))).toMatch('today or a later day');
    expect(slotError({ day: D, win: 'morning' }, hours, 3, at('09:00'))).toMatch('already started');
    expect(slotError({ day: D, win: 'morning' }, hours, 0, at('08:00'))).toMatch('full');
    expect(slotError({ day: D, win: 'morning' }, hours, 1, at('08:00'))).toBeNull();
  });
});

describe('duplicates', () => {
  const b = { id: 'b1', car_id: 'car', day: D, win: 'morning', status: 'requested' } as Booking;
  it('finds an open booking for the same car, day and window', () => {
    expect(hasOpenBooking([b], 'car', { day: D, win: 'morning' })).toBe(true);
    expect(hasOpenBooking([b], 'car', { day: D, win: 'afternoon' })).toBe(false);
    expect(hasOpenBooking([b], 'other', { day: D, win: 'morning' })).toBe(false);
    expect(hasOpenBooking([{ ...b, status: 'cancelled' }], 'car', { day: D, win: 'morning' })).toBe(false);
    expect(hasOpenBooking([b], 'car', { day: D, win: 'morning' }, 'b1')).toBe(false);
  });
});

describe('completing', () => {
  const ok = { final_price: 1000, mileage: 50000 };
  it('limits the price', () => {
    expect(completionError(ok, 1000, 50000)).toBeNull();
    expect(completionError({ ...ok, final_price: 0 }, 1000, 0)).toMatch('above 0');
    expect(completionError({ ...ok, final_price: NaN }, 1000, 0)).toMatch('above 0');
    expect(completionError({ ...ok, final_price: 1001 }, 1000, 0)).toMatch('above the agreed total');
  });
  it('needs mileage, and a confirmation when it is lower', () => {
    expect(completionError({ ...ok, mileage: 0 }, 1000, 0)).toBe('Enter the mileage');
    expect(completionError(ok, 1000, 50001)).toMatch('lower than the last reading');
    expect(completionError({ ...ok, mileage_confirmed: true }, 1000, 50001)).toBeNull();
  });
  it('calculates the next service from the mileage entered', () => {
    expect(nextServiceKm(68500, 10000)).toBe(78500);
    expect(nextServiceKm(68500, null)).toBeNull();
  });
});

describe('phones and names', () => {
  it.each(['01012345678', '011 1234 5678', '+201212345678', '+20 15 1234 5678', '+20 010 1234 5678'])('accepts %s', (p) => expect(normalizeMobile(p)).toMatch(/^01[0125]\d{8}$/));
  it.each(['', '0131234567', '01312345678', '0101234567', '010123456789', '02 0000 1001', '+1 010 1234 5678'])('refuses "%s"', (p) => expect(normalizeMobile(p)).toBeNull());
  it('keeps an unchanged number and checks a changed one', () => {
    expect(mobileToSave('02 0000 1001', '02 0000 1001')).toBe('02 0000 1001');
    expect(() => mobileToSave('02 0000 1002', '02 0000 1001')).toThrow('Egyptian mobile');
  });
  it('refuses blank names', () => {
    expect(nameToSave('  Mona ')).toBe('Mona');
    expect(() => nameToSave('   ')).toThrow('Enter a name');
  });
});

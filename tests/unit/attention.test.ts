import { describe, expect, it } from 'vitest';
import { attention } from '../../src/lib/logic';
import type { BookingFull } from '../../src/lib/types';

const NOW = new Date('2026-06-10T09:00:00Z'); // noon in Cairo
const booking = (b: object) => ({
  id: 'b', car_id: 'car', car: { id: 'car' }, center: { opens_at: '09:00', closes_at: '19:00', status: 'approved' }, day: '2026-06-11', win: 'morning', status: 'requested',
  proposed_day: null, customer_confirmed: false, created_at: '2026-06-08T09:00:00Z', extras: [], events: [], reviewed: false, ends_at: `${(b as { day?: string }).day ?? '2026-06-11'}T10:00:00Z`, ...b, // 13:00
}) as unknown as BookingFull;
const kind = (b: object, others: object[] = []) => { const one = booking(b); return attention(one, [one, ...others.map(booking)], NOW); };

describe('what the garage asks the customer to do', () => {
  it('answer extra work or a suggested time', () => {
    expect(kind({ status: 'in_progress', extras: [{ status: 'pending' }] })).toBe('extra');
    expect(kind({ status: 'cancelled', extras: [{ status: 'pending' }] })).toBeNull();
    expect(kind({ proposed_day: '2026-06-12' })).toBe('newTime');
    expect(kind({})).toBeNull();
  });
  it('confirm from the day before until the visit time ends', () => {
    expect(kind({ status: 'confirmed' })).toBe('confirm');
    expect(kind({ status: 'confirmed', day: '2026-06-12' })).toBeNull();
    expect(kind({ status: 'confirmed', customer_confirmed: true })).toBeNull();
    expect(kind({ status: 'confirmed', day: '2026-06-10' })).toBe('confirm');
    expect(kind({ status: 'confirmed', day: '2026-06-09' })).toBeNull();
  });
  it('cancel a visit that cannot go ahead, and look further when our team closed the request', () => {
    const center = { opens_at: '09:00', closes_at: '19:00', status: 'suspended' };
    for (const day of ['2026-06-09', '2026-06-11', '2026-07-01']) expect(kind({ status: 'confirmed', center, day })).toBe('blocked');
    expect(kind({ status: 'in_progress', center })).toBeNull();
    expect(kind({ status: 'rejected', center, events: [{ status: 'rejected', actor: 'admin' }] })).toBe('closed');
    expect(kind({ status: 'rejected', center, events: [{ status: 'rejected', actor: 'center' }] })).toBe('declined');
  });
  it('find another center after a refusal, until the day passes or the car is booked again', () => {
    expect(kind({ status: 'rejected' })).toBe('declined');
    expect(kind({ status: 'expired', day: '2026-06-10' })).toBe('noReply');
    expect(kind({ status: 'rejected', day: '2026-06-09' })).toBeNull();
    expect(kind({ status: 'rejected', car: null })).toBeNull();
    const later = { id: 'b2', created_at: '2026-06-09T09:00:00Z' };
    expect(kind({ status: 'rejected' }, [later])).toBeNull();
    expect(kind({ status: 'rejected' }, [{ ...later, status: 'cancelled' }])).toBe('declined');
    expect(kind({ status: 'rejected' }, [{ ...later, car_id: 'other' }])).toBe('declined');
  });
  it('rate a finished visit for 7 days from the day it was finished', () => {
    const done = (day: string) => ({ status: 'completed', day: '2026-05-01', events: [{ status: 'completed', created_at: `${day}T12:00:00Z` }] });
    expect(kind(done('2026-06-10'))).toBe('rate');
    expect(kind(done('2026-06-04'))).toBe('rate'); // 7th day
    expect(kind(done('2026-06-03'))).toBeNull();
    expect(kind({ ...done('2026-06-10'), reviewed: true })).toBeNull();
  });
});

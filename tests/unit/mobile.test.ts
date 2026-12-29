// A center has to be able to call about an open booking, so its customer can change the number but not remove it. The same in the database: tests/db/jobs.test.ts.
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../../src/lib/store/local';
import { isOpen } from '../../src/lib/logic';

export const NEEDED = 'You have an open booking, so the center needs your number. You can change it, but not remove it';
const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } } });
});

describe('the number of a customer with an open booking', () => {
  it('cannot be removed, can be changed, and can be removed when nothing is open', async () => {
    const s = new LocalStore('customer');
    await s.signInAs('u-sara');
    expect((await s.myBookings()).some((b) => isOpen(b))).toBe(true);
    const before = (await s.currentUser())!.phone;
    for (const empty of [null, '', '  ']) await expect(s.updateProfile({ phone: empty as string })).rejects.toThrow(NEEDED);
    expect((await s.currentUser())!.phone).toBe(before);
    await s.updateProfile({ phone: '+20 100 123 4567' });
    expect((await s.currentUser())!.phone).toBe('01001234567');
    for (const b of (await s.myBookings()).filter((x) => isOpen(x) && ['requested', 'confirmed'].includes(x.status))) await s.cancelBooking(b.id);
    if ((await s.myBookings()).some((b) => isOpen(b))) return;
    await s.updateProfile({ phone: null });
    expect((await s.currentUser())!.phone).toBeNull();
  });
});

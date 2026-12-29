// The demo's half of tests/db/billing.test.ts: the free trial, payments, the plan and the support number.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { billing, monthFrom } from '../../src/lib/logic';
import { KEY, LocalStore } from '../../src/lib/store/local';
import type { DB } from '../../src/lib/store/seed';
import type { Center, NewPayment } from '../../src/lib/types';

let data: Map<string, string>;
const db = () => JSON.parse(data.get(KEY)!) as DB;
const edit = (fn: (d: DB) => void) => { const d = db(); fn(d); data.set(KEY, JSON.stringify(d)); };
const refused = (p: Promise<unknown>, why: string) => expect(p).rejects.toThrow(why);
const TODAY = '2027-01-15';

beforeEach(() => {
  data = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-15T00:30:00+02:00'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Each page keeps its own user: the admin page reads the address for each request. */
const at = (hash: string) => new Proxy(new LocalStore('website'), { get(s, key) {
  const v = Reflect.get(s, key, s);
  return typeof v !== 'function' ? v : (...args: unknown[]) => { vi.stubGlobal('location', { hash }); return v.apply(s, args); };
} });
async function people() {
  const admin = at('#/admin'), elite = at('#/center');
  await admin.signInAs('u-admin'); await elite.signInAs('u-elite');
  edit((d) => { d.payments = []; d.centers.find((c) => c.id === 'c-elite')!.trial_ends_on = '2026-12-31'; });
  const pay = (id: string, change: Partial<NewPayment> = {}) => admin.recordPayment({ id, center_id: 'c-elite', amount_egp: 800, paid_on: TODAY, covers_from: '2027-01-01', covers_to: '2027-01-31', method: 'cash', reference: null, note: null, ...change });
  const center = async (id = 'c-elite') => (await admin.allCenters()).find((c) => c.id === id)!;
  return { admin, elite, pay, center };
}

it('the trial starts with the first approval and never again', async () => {
  const { admin, center } = await people();
  expect((await center('c-seven')).trial_ends_on).toBeNull();
  await admin.setCenterStatus('c-seven', 'approved');
  expect((await center('c-seven')).trial_ends_on).toBe('2027-04-15');
  vi.setSystemTime(new Date('2027-03-01T10:00:00+02:00'));
  await admin.setCenterStatus('c-seven', 'suspended', 'Test'); await admin.setCenterStatus('c-seven', 'approved');
  expect((await center('c-seven')).trial_ends_on).toBe('2027-04-15');
});
it('a payment is saved once, cannot overlap another, and follows the same rules', async () => {
  const { pay, center, admin } = await people();
  await pay('p1', { reference: ' R 1 ', note: ' ' }); await pay('p1');
  expect(await admin.payments('c-elite')).toMatchObject([{ id: 'p1', reference: 'R 1', note: null, voided_at: null }]);
  await refused(pay('p1', { amount_egp: 801 }), 'This payment was already recorded');
  await refused(pay('p2', { covers_from: '2027-01-31', covers_to: '2027-02-28' }), 'Some of these days are already paid for');
  await refused(pay('p2', { paid_on: '2027-01-16' }), 'The payment date cannot be in the future'); await refused(pay('p2', { amount_egp: 0 }), 'Enter an amount above 0');
  await refused(pay('p2', { center_id: 'c-seven' }), 'Approve the center before you record a payment'); await refused(pay('p2', { center_id: 'nope' }), 'Center not found');
  await pay('p2', { covers_from: '2027-02-01', covers_to: '2027-02-28' });
  expect((await center()).paid_until).toBe('2027-02-28');
  expect(db().actions!.map((a) => [a.action, a.target_id, a.note])).toEqual([['payment_recorded', 'p1', 'EGP 800 for 2027-01-01 to 2027-01-31'], ['payment_recorded', 'p2', 'EGP 800 for 2027-02-01 to 2027-02-28']]);
});
it('voiding needs a reason, keeps the row, happens once, and frees the days', async () => {
  const { admin, elite, pay, center } = await people();
  await pay('p1', { note: 'Called twice' }); await refused(admin.voidPayment('p1', ' '), 'Write a reason');
  await admin.voidPayment('p1', 'Secret reason'); await refused(admin.voidPayment('p1', 'x'), 'This payment was already voided'); await refused(admin.voidPayment('p9', 'x'), 'Payment not found');
  expect([(await center()).paid_until, (await admin.payments('c-elite'))[0].void_reason]).toEqual([null, 'Secret reason']);
  const [own] = await elite.payments('c-elite');
  expect([own.note, own.void_reason, !!own.voided_at]).toEqual([null, null, true]);
  expect(JSON.stringify([own, await elite.myCenter()])).not.toMatch(/Secret|Called|recorded_by|voided_by/);
  await pay('p2');
});
it('a new plan or fee needs a reason and does not touch the payments', async () => {
  const { admin, pay, center } = await people(); await pay('p1'); const before = db().payments;
  await refused(admin.setPlan('c-elite', 'pro', 900, ''), 'Write a reason'); await refused(admin.setPlan('c-elite', 'trial', 800, 'x'), 'Pick another plan or fee'); await refused(admin.setPlan('c-elite', 'pro', -1, 'x'), 'Enter a fee from 0 to 1,000,000');
  await admin.setPlan('c-elite', 'pro', 900, 'Agreed');
  expect(await center()).toMatchObject({ plan: 'pro', monthly_fee_egp: 900, paid_until: '2027-01-31' }); expect(db().payments).toEqual(before);
  expect(db().actions!.pop()).toMatchObject({ action: 'plan_changed', note: 'trial 800 to pro 900: Agreed' });
});
it('the support numbers are checked, readable by everyone, and gone when they are empty', async () => {
  const { admin } = await people(); const app = new LocalStore('customer');
  const same = { whatsapp: '02 0000 9000', phone: '02 0000 9000' }, before = (db().actions ?? []).length;
  expect(await app.support()).toEqual(same); // made up, as every number of the demo
  await admin.setSupport(same); expect((db().actions ?? []).length).toBe(before);
  await refused(admin.setSupport({ ...same, whatsapp: '02 1234 5678' }), 'Enter an Egyptian mobile number');
  await refused(admin.setSupport({ ...same, phone: '12345678' }), 'Enter a mobile, a landline'); expect(await app.support()).toEqual(same);
  await admin.setSupport({ whatsapp: '+20 100 123 4567', phone: '19555' }); expect(await app.support()).toEqual({ whatsapp: '01001234567', phone: '19555' });
  expect(db().actions!.at(-1)!.note).toBe('WhatsApp 02 0000 9000 to 01001234567, calls 02 0000 9000 to 19555');
  await admin.setSupport({ whatsapp: ' ', phone: '01001234567' }); expect(await app.support()).toEqual({ whatsapp: null, phone: '01001234567' });
  await admin.setSupport({ whatsapp: '', phone: '' }); expect(await app.support()).toEqual({ whatsapp: null, phone: null });
});
it('only an admin changes anything, and nobody reads the payments of another center', async () => {
  const { elite, pay } = await people(); await pay('p1'); const before = data.get(KEY);
  const app = new LocalStore('customer'); await app.signInAs('u-ahmed'); const franco = at('#/center'); 
  for (const s of [app, elite]) for (const go of [() => s.recordPayment({ id: 'x', center_id: 'c-elite', amount_egp: 1, paid_on: TODAY, covers_from: '2027-05-01', covers_to: '2027-05-01', method: 'cash', reference: null, note: null }),
    () => s.voidPayment('p1', 'x'), () => s.setPlan('c-elite', 'free', 0, 'x'), () => s.setSupport({ whatsapp: '', phone: '' }), () => s.closeCenter('c-seven', 'x', 'demo')]) await refused(go(), 'Not allowed');
  expect(data.get(KEY)).toBe(before);
  expect(await app.payments('c-elite')).toEqual([]); await franco.signInAs('u-franco'); expect(await franco.payments('c-elite')).toEqual([]);
  expect(JSON.stringify([await app.listCenters(), await app.getCenter('c-elite')])).not.toMatch(/trial_ends|monthly_fee|paid_until|"plan"/);
});

describe('what the admin and the center see', () => {
  const c = (change: Partial<Center>) => ({ plan: 'trial' as const, trial_ends_on: null, monthly_fee_egp: 800, paid_until: null, ...change });
  it.each([
    ['never approved', {}, 'new', null], ['free', { plan: 'free', trial_ends_on: '2026-01-01' }, 'free', null], ['in its trial', { trial_ends_on: '2027-01-23' }, 'trial', '2027-01-23'],
    ['7 days left', { trial_ends_on: '2027-01-22' }, 'due_soon', '2027-01-22'], ['the last day', { trial_ends_on: TODAY }, 'due_soon', TODAY], ['over since yesterday', { trial_ends_on: '2027-01-14' }, 'overdue', '2027-01-14'],
    ['paid', { trial_ends_on: '2026-12-31', paid_until: '2027-02-14' }, 'paid', '2027-02-14'], ['paid, 7 days left', { trial_ends_on: '2026-12-31', paid_until: '2027-01-22' }, 'due_soon', '2027-01-22'],
    ['paid until yesterday', { trial_ends_on: '2026-12-31', paid_until: '2027-01-14' }, 'overdue', '2027-01-14'], ['paid for days of the trial only', { trial_ends_on: '2027-03-31', paid_until: '2027-01-10' }, 'trial', '2027-03-31'],
  ] as [string, Partial<Center>, string, string | null][])('%s', (_what, change, state, until) => { expect(billing(c(change), TODAY)).toMatchObject({ state, until }); });
  it.each([['2027-01-01', '2027-01-31'], ['2027-01-15', '2027-02-14'], ['2027-01-31', '2027-02-28'], ['2027-12-20', '2028-01-19'], ['2028-01-30', '2028-02-29'], ['2027-01-28', '2027-02-27']])('a month from %s ends on %s', (from, to) => { expect(monthFrom(from)).toBe(to); });
});

it('data saved before this change opens without a reset: plans, dates and the support number are filled in', async () => {
  const { admin, center } = await people(); const demo = admin.demoId();
  edit((d) => {
    delete d.payments; delete d.settings;
    for (const x of d.centers as (Partial<Center> & { trial_ends_at?: string })[]) { x.trial_ends_at = x.trial_ends_on ?? '2027-04-14'; delete x.trial_ends_on; }
    for (const b of d.bookings as unknown as Record<string, unknown>[]) for (const k of ['ends_at', 'proposed_ends_at', 'confirmed_at', 'confirmed_by']) delete b[k];
  });
  expect(admin.demoId()).toBe(demo);
  expect([(await center()).trial_ends_on, (await center('c-seven')).trial_ends_on, await admin.payments('c-franco'), await admin.support()]).toEqual(['2026-12-31', null, [], { whatsapp: '02 0000 9000', phone: '02 0000 9000' }]);
  expect(billing(await center('c-franco'), TODAY).state).toBe('overdue');
  const app = new LocalStore('customer'); await app.signInAs('u-ahmed');
  for (const b of await app.myBookings()) expect(b.ends_at, b.id).toMatch(/^\d{4}-/);
  await admin.setSupport({ whatsapp: '', phone: '' }); await admin.setCenterStatus('c-seven', 'approved');
  expect([(await admin.support()).phone, (await center('c-seven')).trial_ends_on, JSON.stringify(db().centers).includes('trial_ends_at')]).toEqual([null, '2027-04-15', false]); // an empty number stays empty
});

// Batch 5B, migration 10: the free trial, payments, the plan and the support number. The demo's half is in tests/unit/billing.test.ts.
// The rules for one payment and for "paid until" are in rules.test.ts, which runs one list against both.
import { describe, expect, it } from 'vitest';
import { CENTERS, GRANTS, USERS, type Bench, type Who } from './bench';
import { usePglite } from './pglite';

const refused = (p: Promise<unknown>, why: string | RegExp) => expect(p).rejects.toThrow(why);
const id = (n: number) => `00000000-0000-4000-8000-0000000009${String(n).padStart(2, '0')}`;
// Friday 15 January 2027, 00:30 in Cairo. In UTC it is still the 14th.
const NOW = '2027-01-14T22:30:00Z';
const TODAY = '2027-01-15';
const EVERYONE: Who[] = ['customerA', 'customerB', 'centerA', 'centerB', 'pendingCenter', 'admin', 'signedOut', 'service'];

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const inTransaction = usePglite(grants);
  /** Center A: its trial ended on 31 December. */
  const test = (fn: (b: Bench) => Promise<void>) => inTransaction(async (b) => { await b.setClock(NOW); await b.sql(`update center_billing set trial_ends_on = '2026-12-31' where center_id = $1`, [CENTERS.a]); await fn(b); });
  const pay = (b: Bench, n: number, { amount = 800, paid = TODAY as string | null, from = '2027-01-01', to = '2027-01-31', method = 'cash', reference = null as string | null, note = null as string | null, center = CENTERS.a, who = 'admin' as Who } = {}) =>
    b.as(who, 'select admin_record_payment($1::uuid, $2::uuid, $3::int, $4::date, $5::date, $6::date, $7, $8, $9)', [id(n), center, amount, paid, from, to, method, reference, note]);
  const cancel = (b: Bench, n: number, reason: string | null = 'Typed twice', who: Who = 'admin') => b.as(who, 'select admin_void_payment($1::uuid, $2)', [id(n), reason]);
  const setPlan = (b: Bench, plan: string, fee: number | null, reason: string | null = 'Agreed by phone', center = CENTERS.a) => b.as('admin', 'select admin_set_plan($1::uuid, $2::center_plan, $3::int, $4)', [center, plan, fee, reason]);
  const plan = async (b: Bench, center = CENTERS.a, who: Who = 'admin') => (await b.as(who, 'select plan, trial_ends_on::text, monthly_fee_egp, paid_until::text from center_plans() where center_id = $1', [center]))[0];
  const payments = (b: Bench, who: Who = 'admin', center = CENTERS.a) => b.as(who, 'select *, paid_on::text, covers_from::text, covers_to::text from billing_payments($1::uuid)', [center]);
  const actions = (b: Bench) => b.sql('select action, target_id, note from admin_actions order by id');
  const setStatus = (b: Bench, center: string, status: string) => b.as('admin', `select admin_set_center_status($1::uuid, $2::center_status, 'Test')`, [center, status]);
  const all = async (b: Bench) => JSON.stringify([await b.sql('select * from center_billing order by center_id'), await b.sql('select * from center_payments order by id'), await b.sql('select * from app_settings'), await actions(b)]);

  // ---------- The trial ----------
  it('the trial starts on the Cairo day of the first approval, and never again', test(async (b) => {
    expect((await plan(b, CENTERS.pending)).trial_ends_on).toBeNull();
    expect((await plan(b, CENTERS.pending, 'pendingCenter')).trial_ends_on).toBeNull();
    await setStatus(b, CENTERS.pending, 'rejected');
    expect((await plan(b, CENTERS.pending)).trial_ends_on).toBeNull();
    await setStatus(b, CENTERS.pending, 'approved');
    expect((await plan(b, CENTERS.pending)).trial_ends_on).toBe('2027-04-15'); // 90 days after the 15th, not after the 14th
    await b.setClock('2027-03-01T10:00:00Z');
    for (const s of ['suspended', 'approved']) { await setStatus(b, CENTERS.pending, s); expect((await plan(b, CENTERS.pending)).trial_ends_on).toBe('2027-04-15'); }
  }));
  it('a new center has a plan and no trial date', test(async (b) => {
    await b.sql('delete from centers where id = $1', [CENTERS.pending]);
    await b.sql(`insert into centers (id, owner_id, name, area, address, phone) values ($1, $2, 'New', 'Nozha', '1', '16000')`, [CENTERS.pending, USERS.pendingCenter]);
    expect(await plan(b, CENTERS.pending, 'pendingCenter')).toEqual({ plan: 'trial', trial_ends_on: null, monthly_fee_egp: 800, paid_until: null });
  }));

  // ---------- Recording ----------
  it('a payment is saved once, however often the form is sent, with one line in the record', test(async (b) => {
    for (let i = 0; i < 3; i++) await pay(b, 1, { reference: ' INSTA 5 ', note: '  ' });
    expect(await payments(b)).toMatchObject([{ id: id(1), center_id: CENTERS.a, amount_egp: 800, paid_on: TODAY, covers_from: '2027-01-01', covers_to: '2027-01-31', method: 'cash', reference: 'INSTA 5', note: null, voided_at: null }]);
    expect(await b.one('select recorded_by, created_at from center_payments')).toEqual({ recorded_by: USERS.admin, created_at: new Date(NOW) });
    expect(await actions(b)).toEqual([{ action: 'payment_recorded', target_id: id(1), note: 'EGP 800 for 2027-01-01 to 2027-01-31' }]);
    expect((await plan(b)).paid_until).toBe('2027-01-31');
    for (const other of [{ amount: 801 }, { to: '2027-01-30' }, { method: 'wallet' }, { center: CENTERS.b }]) await refused(pay(b, 1, other), 'This payment was already recorded');
  }));
  it('two admins with a form each cannot be paid twice for the same day, and the next period is fine', test(async (b) => {
    await pay(b, 1);
    for (const days of [{}, { from: '2027-01-31', to: '2027-02-28' }, { from: '2026-12-01', to: '2027-01-01' }, { from: '2027-01-10', to: '2027-01-10' }, { from: '2026-12-01', to: '2027-03-01' }]) await refused(pay(b, 2, days), 'Some of these days are already paid for');
    await pay(b, 2, { from: '2027-02-01', to: '2027-02-28' });
    await pay(b, 3, { center: CENTERS.b }); // another center
    expect([(await plan(b)).paid_until, (await payments(b)).length]).toEqual(['2027-02-28', 2]);
  }));
  it('refuses bad amounts, future dates and wrong periods, by the day in Cairo', test(async (b) => {
    const before = await all(b);
    await refused(pay(b, 1, { amount: 0 }), 'Enter an amount above 0'); await refused(pay(b, 1, { amount: -800 }), 'Enter an amount above 0'); await refused(pay(b, 1, { amount: 1_000_001 }), 'Enter an amount up to 1,000,000');
    await refused(pay(b, 1, { paid: '2027-01-16' }), 'The payment date cannot be in the future'); await refused(pay(b, 1, { paid: null }), 'Pick the payment date');
    await refused(pay(b, 1, { to: '2026-12-31' }), 'The last day cannot be before the first day'); await refused(pay(b, 1, { method: 'card' }), 'Pick how it was paid');
    await refused(pay(b, 1, { center: id(50) }), 'Center not found'); await refused(pay(b, 1, { center: CENTERS.pending }), 'Approve the center before you record a payment');
    expect(await all(b)).toBe(before);
    await pay(b, 1); // paid on the 15th, which is still tomorrow in UTC
  }));

  // ---------- Voiding ----------
  it('voiding needs a reason, keeps the row, happens once, and frees the days', test(async (b) => {
    await pay(b, 1); await pay(b, 2, { from: '2027-02-01', to: '2027-02-28' });
    for (const none of [null, '', ' \n']) await refused(cancel(b, 1, none), 'Write a reason');
    await cancel(b, 1, ' Wrong center ');
    expect((await plan(b)).paid_until).toBeNull(); // January is missing now, so February does not count yet
    expect(await b.one('select amount_egp, voided_at, voided_by, void_reason from center_payments where id = $1', [id(1)])).toEqual({ amount_egp: 800, voided_at: new Date(NOW), voided_by: USERS.admin, void_reason: 'Wrong center' });
    await refused(cancel(b, 1), 'This payment was already voided'); await refused(cancel(b, 9), 'Payment not found');
    await refused(pay(b, 1), 'This payment was already recorded'); // a late copy of the old form
    await pay(b, 3);
    expect([(await plan(b)).paid_until, (await payments(b)).length, (await actions(b)).map((a) => a.action)]).toEqual(['2027-02-28', 3, ['payment_recorded', 'payment_recorded', 'payment_voided', 'payment_recorded']]);
  }));
  it('nobody can edit, delete or bring back a payment, not even in the SQL editor', test(async (b) => {
    await pay(b, 1); await pay(b, 2, { from: '2027-02-01', to: '2027-02-28' }); await cancel(b, 2);
    const FIXED = 'A payment is never changed or deleted. Void it instead';
    for (const sql of ['delete from center_payments', 'update center_payments set amount_egp = 1', `update center_payments set covers_to = '2027-03-31' where voided_at is null`, 'update center_payments set voided_at = null, voided_by = null, void_reason = null',
      `update center_payments set void_reason = 'Other' where voided_at is not null`, `update center_payments set voided_at = now(), voided_by = recorded_by, void_reason = 'x', amount_egp = 1 where voided_at is null`]) await refused(b.sql(sql), FIXED);
    await refused(b.sql('delete from centers where id = $1', [CENTERS.a]), 'violates foreign key constraint');
  }));

  // ---------- The plan ----------
  it('a new plan or fee needs a reason and leaves the payments as they are', test(async (b) => {
    await pay(b, 1); const before = JSON.stringify(await payments(b));
    await refused(setPlan(b, 'pro', 900, ''), 'Write a reason'); await refused(setPlan(b, 'trial', 800), 'Pick another plan or fee');
    for (const fee of [-1, 1_000_001, null]) await refused(setPlan(b, 'pro', fee), 'Enter a fee from 0 to 1,000,000');
    await refused(setPlan(b, 'pro', 900, 'x', id(50)), 'Center not found');
    await setPlan(b, 'pro', 900);
    expect(await plan(b)).toEqual({ plan: 'pro', trial_ends_on: '2026-12-31', monthly_fee_egp: 900, paid_until: '2027-01-31' });
    expect(JSON.stringify(await payments(b))).toBe(before);
    expect((await actions(b)).pop()).toEqual({ action: 'plan_changed', target_id: CENTERS.a, note: 'trial 800 to pro 900: Agreed by phone' });
  }));
  it('nothing happens by itself to an overdue center: it stays live and gets bookings', test(async (b) => {
    await b.sql(`update center_billing set trial_ends_on = '2026-01-01'`);
    await b.setClock('2027-01-14T08:00:00Z');
    await b.sql('select private.expire_requests()');
    await b.book('customerA', { day: '2027-01-20' });
    expect((await b.one('select status from centers where id = $1', [CENTERS.a])).status).toBe('approved');
  }));

  // ---------- Support ----------
  it('the support number: cleaned, checked, readable by everyone, and gone when it is empty', test(async (b) => {
    const save = (whatsapp: string | null, phone: string | null) => b.as('admin', 'select admin_set_support($1, $2)', [whatsapp, phone]);
    const read = async (who: Who) => { const r = (await b.as(who, 'select support_whatsapp w, support_phone p from app_settings'))[0]; return [r.w, r.p]; };
    expect(await read('signedOut')).toEqual([null, null]);
    await save('+20 100 123 4567', null); await save('010 0123 4567', '');
    for (const who of ['signedOut', 'customerA', 'centerB', 'admin'] as Who[]) expect(await read(who)).toEqual(['01001234567', null]);
    await save('01001234567', '01001234567'); expect(await read('signedOut')).toEqual(['01001234567', '01001234567']); // the same number twice
    await save(null, '١٩٩٩٩'); expect(await read('customerA')).toEqual([null, '19999']);
    await save(null, '+20 2 2345-6789'); expect(await read('customerA')).toEqual([null, '0223456789']);
    for (const bad of ['02 1234 5678', '19999', 'abc', '123']) await refused(save(bad, null), 'Enter an Egyptian mobile number');
    for (const bad of ['123', '12999', '2345 6789', '0100', '02 123', 'call us', '+1 212 555 0100']) await refused(save(null, bad), 'Enter a mobile, a landline');
    await save(' ', ' ');
    expect(await read('customerA')).toEqual([null, null]);
    // Only what changed. Saving the same numbers again is no change
    expect((await actions(b)).map((a) => a.note)).toEqual(['WhatsApp none to 01001234567', 'calls none to 01001234567', 'WhatsApp 01001234567 to none, calls 01001234567 to 19999', 'calls 19999 to 0223456789', 'calls 0223456789 to none']);
    for (const hidden of ['updated_by', 'updated_at', '*']) await refused(b.as('customerA', `select ${hidden} from app_settings`), 'permission denied');
    await refused(b.sql('insert into app_settings default values'), 'app_settings_pkey');
  }));

  // ---------- Who sees what ----------
  it('the owner sees their own plan and payments, without our note and the reason. Nobody else sees anything', test(async (b) => {
    await pay(b, 1, { reference: 'R 1', note: 'Called twice' }); await pay(b, 2, { center: CENTERS.b, reference: 'Of center B' }); await cancel(b, 1, 'Secret reason');
    const [own] = await payments(b, 'centerA');
    expect(own).toMatchObject({ amount_egp: 800, reference: 'R 1', note: null, void_reason: null }); expect(own.voided_at).not.toBeNull();
    expect(Object.keys(own).some((k) => /recorded_by|voided_by/.test(k))).toBe(false);
    expect((await payments(b))[0]).toMatchObject({ note: 'Called twice', void_reason: 'Secret reason' });
    expect((await b.as('centerA', 'select center_id from center_plans()')).map((r) => r.center_id)).toEqual([CENTERS.a]);
    for (const who of ['customerA', 'customerB', 'centerB', 'pendingCenter'] as Who[]) expect(await payments(b, who), who).toEqual([]);
    for (const who of ['customerA', 'customerB'] as Who[]) expect(await b.as(who, 'select * from center_plans()')).toEqual([]);
    for (const who of ['signedOut', 'service'] as Who[]) { await refused(payments(b, who), 'permission denied'); await refused(b.as(who, 'select * from center_plans()'), 'permission denied'); }
  }));
  it('nobody touches the tables directly, and only an admin gets anything from the functions', test(async (b) => {
    await pay(b, 1); const before = await all(b);
    const WRITES = ['update center_billing set monthly_fee_egp = 0', 'delete from center_billing', `insert into center_billing (center_id) values ('${CENTERS.a}')`, 'update center_payments set amount_egp = 1', 'delete from center_payments', 'truncate center_payments',
      `insert into center_payments (id, center_id, amount_egp, paid_on, covers_from, covers_to, method, recorded_by, created_at) values ('${id(7)}', '${CENTERS.a}', 1, '2027-01-01', '2027-06-01', '2027-07-01', 'cash', '${USERS.centerA}', now())`,
      `update app_settings set support_whatsapp = '01001234567'`, `update app_settings set support_phone = '19999'`, 'delete from app_settings', 'insert into app_settings (id) values (true)'];
    for (const who of EVERYONE) {
      for (const sql of [...WRITES, 'select * from center_billing', 'select * from center_payments', 'select amount_egp from center_payments']) await refused(b.as(who, sql), /^permission denied for/);
      if (who === 'admin') continue;
      const no = /^(Not allowed|permission denied for function)/;
      await refused(pay(b, 2, { who, from: '2027-05-01', to: '2027-05-31' }), no); await refused(cancel(b, 1, 'x', who), no);
      await refused(b.as(who, `select admin_set_plan($1::uuid, 'free', 0, 'x')`, [CENTERS.a]), no); await refused(b.as(who, `select admin_set_support('01001234567', '19999')`), no);
    }
    expect(await all(b)).toBe(before);
  }));
  it('the internal functions cannot be called, so nobody skips a check', test(async (b) => {
    for (const who of ['admin', 'centerA', 'signedOut'] as Who[]) for (const call of [`private.lock_billing('${CENTERS.a}')`, `private.paid_until(null, '{}', '{}', now()::date)`, `private.save_brands('${CENTERS.b}', '{1}')`]) await refused(b.as(who, `select ${call}`), 'permission denied');
  }));
});

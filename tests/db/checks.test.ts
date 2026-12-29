// Batch 4, migration 06: what may be in a row, whoever writes it. Closes N8, N11, N12, and parts of 7 and 8.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describe, expect, it } from 'vitest';
import { CARS, CENTERS, GRANTS, MODELS, SERVICES, USERS, migrationFiles, permissions, prepare, readMigration, runAsOwner, saveCenter, structure, type Bench } from './bench';
import { usePglite } from './pglite';

const refused = (p: Promise<unknown>, why: string | RegExp) => expect(p).rejects.toThrow(why);
const FILE = migrationFiles()[5];
const id = (n: number) => `00000000-0000-4000-8000-0000000008${String(n).padStart(2, '0')}`;
const long = (n: number) => `repeat('x', ${n})`;
const booking = (n: number, more = '', values = '', day = '2030-01-01', status = 'confirmed') => `insert into bookings (id, customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, ends_at${more})
  values ('${id(n)}', '${USERS.customerA}', '${CARS.a}', '${CENTERS.a}', '${SERVICES.a}', '${day}', 'morning', '${status}', 100, '${day}'${values})`;
/** The same before 09, which saves the end. */
const old = (n: number, status: string) => booking(n, '', '', '2030-01-01', status).replace(', ends_at)', ')').replace(`100, '2030-01-01')`, '100)');
const set = (table: string, key: string, change: string) => `update ${table} set ${change} where id = '${key}'`;
const record = (columns: string, values: string) => `insert into service_records (car_id, title, service_date${columns}) values ('${CARS.a}', 'Old', '2026-01-01'${values})`;
const block = (win: string, slots: number | string, reason = 'null') => `insert into capacity_blocks (center_id, day, win, slots, reason) values ('${CENTERS.a}', '2030-01-01', ${win}, ${slots}, ${reason})`;
const price = (change: string) => `update package_prices set ${change} where package_id = '${SERVICES.a}'`;

const payment = ({ amount = 800, to = '2026-01-31', method = 'cash', more = '', values = '' }) => `insert into center_payments (id, center_id, amount_egp, paid_on, covers_from, covers_to, method, recorded_by, created_at${more})
  values ('${id(9)}', '${CENTERS.a}', ${amount}, '2026-01-01', '2026-01-01', '${to}', '${method}', '${USERS.admin}', now()${values})`;

/** Each rule: what it must refuse, and the last values it must allow. */
const RULES: Record<string, { no: string[]; yes: string[] }> = {
  profiles_deleted: { no: [set('profiles', USERS.customerA, 'deleted_at = now()')], yes: [set('profiles', USERS.customerA, 'deleted_at = now(), phone = null')] },
  profiles_name: { no: [`'  '`, `E'\\u00A0'`, long(81)].map((v) => set('profiles', USERS.customerA, `full_name = ${v}`)), yes: [`''`, long(80), `'أحمد'`].map((v) => set('profiles', USERS.customerA, `full_name = ${v}`)) },
  centers_name: { no: [`''`, `'  '`, long(121)].map((v) => set('centers', CENTERS.a, `name = ${v}`)), yes: [set('centers', CENTERS.a, `name = ${long(120)}`)] },
  centers_text: { no: ['name_ar', 'area', 'address', 'address_ar', 'phone', 'whatsapp'].map((c) => set('centers', CENTERS.a, `${c} = ${long(301)}`)), yes: [set('centers', CENTERS.a, `address = ${long(300)}, address_ar = null, whatsapp = null`)] },
  centers_response_hours: { no: [0, -1, 25, 30_000].map((h) => set('centers', CENTERS.a, `response_hours = ${h}`)), yes: [1, 24].map((h) => set('centers', CENTERS.a, `response_hours = ${h}`)) },
  centers_closed_days: { no: ['{42}', '{7}', '{-1}', '{5,5,5,5,5,5,5,5}'].map((d) => set('centers', CENTERS.a, `closed_days = '${d}'`)), yes: ['{}', '{0,1,2,3,4,5,6}'].map((d) => set('centers', CENTERS.a, `closed_days = '${d}'`)) },
  centers_place: { no: ['lat = 91', 'lng = -181'].map((c) => set('centers', CENTERS.a, c)), yes: ['lat = 30, lng = 31', 'lat = null, lng = null'].map((c) => set('centers', CENTERS.a, c)) },
  service_packages_name: { no: [`' '`, long(121)].map((v) => set('service_packages', SERVICES.a, `name = ${v}`)), yes: [set('service_packages', SERVICES.a, `name = ${long(120)}`)] },
  service_packages_text: { no: ['name_ar', 'description', 'description_ar'].map((c) => set('service_packages', SERVICES.a, `${c} = ${long(1001)}`)), yes: [set('service_packages', SERVICES.a, `description = ${long(1000)}`)] },
  service_packages_duration: { no: [0, -30].map((d) => set('service_packages', SERVICES.a, `duration_min = ${d}`)), yes: [set('service_packages', SERVICES.a, 'duration_min = 1')] },
  package_prices_price_max: { no: [price('price_egp = 1000001')], yes: [price('price_egp = 1000000')] },
  package_prices_intervals: { no: [price('interval_km = 0'), price('interval_days = -1')], yes: [price('interval_km = null, interval_days = 1')] },
  package_prices_text: { no: [price(`includes = ${long(1001)}`), price(`includes_ar = ${long(1001)}`)], yes: [price(`includes = ${long(1000)}`)] },
  capacity_windows_slots_max: { no: ['update capacity_windows set slots = 101'], yes: ['update capacity_windows set slots = 100', 'update capacity_windows set slots = 0'] },
  capacity_blocks_spots: { no: [block(`'morning'`, -5), block(`'morning'`, 0), block(`'morning'`, 101), block('null', 1)], yes: [block(`'morning'`, 1), block(`'morning'`, 100), block('null', 0)] },
  capacity_blocks_text: { no: [block('null', 0, long(201))], yes: [block('null', 0, long(200))] },
  cars_mileage: { no: [-1, 2_000_001].map((m) => set('cars', CARS.a, `current_mileage = ${m}`)), yes: [0, 2_000_000].map((m) => set('cars', CARS.a, `current_mileage = ${m}`)) },
  cars_text: { no: [set('cars', CARS.a, `plate = ${long(31)}`), set('cars', CARS.a, `nickname = ${long(61)}`)], yes: [set('cars', CARS.a, `plate = ${long(30)}, nickname = null`)] },
  bookings_quote: { no: [0, -1].map((q) => booking(1).replace("'confirmed', 100", `'confirmed', ${q}`)), yes: [booking(1)] },
  bookings_final_price: { no: [0, -500].map((p) => booking(1, ', final_price_egp', `, ${p}`)), yes: [booking(1, ', final_price_egp', ', 1')] },
  bookings_suggestion: { no: [booking(1, ', proposed_day, proposed_ends_at', `, '2030-01-02', '2030-01-02'`), booking(1, ', proposed_win', `, 'morning'`)], yes: [booking(1, ', proposed_day, proposed_win, proposed_ends_at', `, '2030-01-02', 'morning', '2030-01-02'`)] },
  // From 09: what was agreed is saved as a whole, or not at all
  bookings_suggested_end: { no: [booking(1, ', proposed_day, proposed_win', `, '2030-01-02', 'morning'`), booking(1, ', proposed_ends_at', `, '2030-01-02'`)], yes: [booking(1)] },
  bookings_confirmed: { no: [booking(1, ', confirmed_at', `, '2030-01-01'`), booking(1, ', confirmed_by', `, 'center'`)], yes: [booking(1, ', confirmed_at, confirmed_by', `, '2030-01-01', 'center'`)] },
  bookings_text: { no: ['customer_notes', 'center_note'].map((c) => booking(1, `, ${c}`, `, ${long(1001)}`)), yes: [booking(1, ', customer_notes', `, ${long(1000)}`)] },
  booking_events_text: { no: [`${booking(1)}; insert into booking_events (booking_id, status, note, actor) values ('${id(1)}', 'confirmed', ${long(1001)}, 'center')`], yes: [`${booking(1)}; insert into booking_events (booking_id, status, note, actor) values ('${id(1)}', 'confirmed', ${long(1000)}, 'center')`] },
  extra_work_description: { no: [`' '`, long(1001)].map((d) => `${booking(1)}; insert into extra_work (booking_id, description, price_egp) values ('${id(1)}', ${d}, 5)`), yes: [`${booking(1)}; insert into extra_work (booking_id, description, price_egp) values ('${id(1)}', 'Brakes', 5)`] },
  extra_work_price_max: { no: [`${booking(1)}; insert into extra_work (booking_id, description, price_egp) values ('${id(1)}', 'x', 1000001)`], yes: [`${booking(1)}; insert into extra_work (booking_id, description, price_egp) values ('${id(1)}', 'x', 1000000)`] },
  service_records_stamp: { no: [record(', center_id', `, '${CENTERS.a}'`), `${booking(1)}; ${record(', booking_id', `, '${id(1)}'`)}`], yes: [record('', ''), record(', verified', ', true'), `${booking(1)}; ${record(', booking_id, center_id, verified', `, '${id(1)}', '${CENTERS.a}', true`)}`] },
  service_records_text: { no: [record(', notes', `, ${long(1001)}`), record(', title_ar', `, ${long(201)}`), record('', '').replace(`'Old'`, `' '`)], yes: [record(', notes', `, ${long(1000)}`)] },
  service_records_numbers: { no: [record(', mileage', ', -5'), record(', mileage', ', 2000001'), record(', price_egp', ', -1'), record(', next_service_km', ', 0')], yes: [record(', mileage, price_egp, next_service_km', ', 0, 0, null')] },
  // From 10
  center_billing_fee: { no: [-1, 1_000_001].map((f) => `update center_billing set monthly_fee_egp = ${f}`), yes: [0, 1_000_000].map((f) => `update center_billing set monthly_fee_egp = ${f}`) },
  center_payments_amount: { no: [0, -5, 1_000_001].map((a) => payment({ amount: a })), yes: [1, 1_000_000].map((a) => payment({ amount: a })) },
  center_payments_period: { no: [payment({ to: '2025-12-31' }), payment({ to: '2027-01-03' })], yes: [payment({ to: '2026-01-01' }), payment({ to: '2027-01-02' })] },
  center_payments_method: { no: [payment({ method: 'card' })], yes: ['cash', 'instapay', 'bank_transfer', 'wallet', 'other'].map((method) => payment({ method })) },
  center_payments_text: { no: [payment({ more: ', reference', values: `, ${long(101)}` }), payment({ more: ', note', values: `, ${long(1001)}` })], yes: [payment({ more: ', reference, note', values: `, ${long(100)}, ${long(1000)}` })] },
  center_payments_void: { no: [payment({ more: ', voided_at', values: ', now()' }), payment({ more: ', void_reason', values: `, 'x'` }), payment({ more: ', voided_at, void_reason', values: `, now(), 'x'` })],
    yes: [payment({ more: ', voided_at, void_reason, voided_by', values: `, now(), 'x', '${USERS.admin}'` })] },
  app_settings_one_row: { no: ['insert into app_settings (id) values (false)'], yes: [] },
  app_settings_mobile: { no: ['16000', '+201000000001', '', '02 0000 9000'].map((m) => `update app_settings set support_whatsapp = '${m}'`), yes: [`update app_settings set support_whatsapp = '01000000001'`, 'update app_settings set support_whatsapp = null'] },
  // From 16
  profiles_lang: { no: [`''`, `'fr'`, `'AR'`].map((l) => set('profiles', USERS.customerA, `lang = ${l}`)), yes: [`'ar'`, `'en'`].map((l) => set('profiles', USERS.customerA, `lang = ${l}`)) },
  // From 14
  app_settings_phone: { no: ['123', '+20223456789', '', '02 0000 9000', '12999', '010012345678'].map((m) => `update app_settings set support_phone = '${m}'`), yes: ['01000000001', '0223456789', '034567890', '0501234567', '19999'].map((m) => `update app_settings set support_phone = '${m}'`) },
  centers_closed: { no: [`update centers set closed_at = now() where id = '${CENTERS.a}'`], yes: [`update centers set closed_at = now() where id = '${CENTERS.pending}'`] },
  reviews_text: { no: [`${booking(1)}; insert into reviews (booking_id, center_id, customer_id, rating, comment) values ('${id(1)}', '${CENTERS.a}', '${USERS.customerA}', 5, ${long(1001)})`], yes: [`${booking(1)}; insert into reviews (booking_id, center_id, customer_id, rating, comment) values ('${id(1)}', '${CENTERS.a}', '${USERS.customerA}', 5, ${long(1000)})`] },
};

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const test = usePglite(grants);
  /** Straight into the table, without triggers, and undone again. Null when it was saved. */
  const stoppedBy = async (b: Bench, sql: string) => {
    await b.db.exec('savepoint rule; set local session_replication_role = replica');
    try { await b.db.exec(sql); return null; } catch (e) { return (e as { constraint?: string }).constraint ?? (e as Error).message; } finally { await b.db.exec('rollback to savepoint rule; release savepoint rule'); }
  };

  it('every rule is in the list above, and all of them were checked against the rows that exist', test(async (b) => {
    const rows = await b.sql(`select conname as name, convalidated as checked from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace and conname !~ '(_check|_not_null)$' order by 1`);
    expect(rows.map((r) => r.name)).toEqual(Object.keys(RULES).sort());
    expect(rows.filter((r) => !r.checked)).toEqual([]);
  }));
  it.each(Object.entries(RULES))('%s', (name, { no, yes }) => test(async (b) => {
    for (const sql of no) expect(await stoppedBy(b, sql), sql.slice(0, 200)).toBe(name);
    for (const sql of yes) expect(await stoppedBy(b, sql), sql.slice(0, 200)).toBeNull();
  })());

  it('N8: a center cannot save impossible settings or a block that adds spots, and can save possible ones', test(async (b) => {
    await refused(b.changeCenter({ response_hours: 0 }), 'centers_response_hours'); await refused(b.changeCenter({ response_hours: 30000 }), 'centers_response_hours');
    await refused(b.changeCenter({ closed_days: [42] }), 'centers_closed_days');
    await refused(b.as('centerA', block(`'morning'`, -5)), 'Enter how many spots, 1 or more');
    await b.changeCenter({ response_hours: 24, closed_days: [5] });
    await b.as('centerA', block(`'morning'`, 1));
  }));
  it('N11: one owner has one center', test(async (b) => {
    await refused(b.changeCenter({ id: null, name: 'Second' }), 'This account already has a center');
    await refused(b.sql(`insert into centers (owner_id, name, area, address, phone) values ($1, 'Second', 'Nozha', '9 Test St', '01000000009')`, [USERS.centerA]), 'centers_one_per_owner');
    expect(await b.count('centers', `owner_id = '${USERS.centerA}'`)).toBe(1);
  }));
  it('8: one car is open once for a day and time, also at two centers, and a closed booking does not count', test(async (b) => {
    for (const status of ['requested', 'confirmed', 'arrived', 'in_progress']) {
      await b.arrange(booking(1, '', '', '2030-01-01', status));
      expect(await stoppedBy(b, booking(2).replace(CENTERS.a, CENTERS.b)), status).toBe('bookings_one_open');
      await b.arrange('delete from bookings');
    }
    for (const [i, status] of ['cancelled', 'rejected', 'expired', 'no_show', 'completed'].entries()) await b.arrange(booking(i + 1, '', '', '2030-01-01', status));
    await b.arrange(booking(9)); await b.arrange(booking(10, '', '', '2030-01-02'));
    expect(await b.count('bookings')).toBe(7);
  }));

  it('8: a changed name or phone is cleaned and checked, and an unchanged one never stops another change', test(async (b) => {
    const save = (change: string) => b.as('customerA', `update profiles set ${change} where id = $1 returning full_name, phone`, [USERS.customerA]);
    for (const blank of [`''`, `'  '`, `E'\\u00A0'`]) await refused(save(`full_name = ${blank}`), 'Enter a name');
    for (const bad of ['abc', '123', '0212345678', '']) await refused(save(`phone = '${bad}'`), 'Enter an Egyptian mobile number');
    expect(await save(`full_name = '  Mona Adel ', phone = '+20 100 123 4567'`)).toEqual([{ full_name: 'Mona Adel', phone: '01001234567' }]);
    expect(await save(`phone = '٠١٠٠ ١٢٣ ٤٥٦٨'`)).toEqual([{ full_name: 'Mona Adel', phone: '01001234568' }]);
    expect(await save('phone = null')).toEqual([{ full_name: 'Mona Adel', phone: null }]);
    await b.arrange(`update profiles set full_name = '', phone = '123' where id = $1`, [USERS.customerA]); // an older account
    expect(await save(`full_name = 'Mona', phone = '123'`)).toEqual([{ full_name: 'Mona', phone: '123' }]);
    await b.sql('update profiles set no_show_count = 1 where id = $1', [USERS.customerA]);
  }));
  it('8: a center phone may be a landline or short, WhatsApp has to be a mobile', test(async (b) => {
    const save = async (change: Record<string, unknown>) => { await b.changeCenter(change); return b.sql('select phone, whatsapp from centers where id = $1', [CENTERS.a]); };
    for (const bad of ['1', 'call me', '']) await refused(save({ phone: bad }), 'Enter the phone number using digits');
    await refused(save({ whatsapp: '02 1234 5678' }), 'Enter an Egyptian mobile number');
    expect(await save({ phone: ' ١٦٠٠٠ ', whatsapp: '010 0123 4567' })).toEqual([{ phone: '16000', whatsapp: '01001234567' }]);
    await b.arrange(`update centers set phone = 'old', whatsapp = '1' where id = $1`, [CENTERS.a]);
    expect(await save({ name: 'New name', phone: 'old', whatsapp: '1' })).toEqual([{ phone: 'old', whatsapp: '1' }]);
    await b.sql('delete from centers where id = $1', [CENTERS.pending]);
    const add = async (phone: string, whatsapp: string) => {
      await saveCenter((sql, params) => b.as('pendingCenter', sql, params), { name: 'New', area: 'Nozha', address: '9 Test St', phone, whatsapp, opens_at: '09:00', closes_at: '18:00', closed_days: [], response_hours: 3, brand_ids: [1] });
      return b.sql('select phone, whatsapp from centers where owner_id = $1', [USERS.pendingCenter]);
    };
    await refused(add('x', '01001234567'), 'Enter the phone number using digits'); await refused(add('16000', '5'), 'Enter an Egyptian mobile number');
    expect(await add('02 0000 0001', '+201001234567')).toEqual([{ phone: '02 0000 0001', whatsapp: '01001234567' }]);
  }));
  it('a car is from 1980 to next year, and an older odd one can still be edited', test(async (b) => {
    const year = Number((await b.day(0)).slice(0, 4));
    const add = (y: number) => b.as('customerA', 'insert into cars (owner_id, car_model_id, year) values ($1, $2, $3)', [USERS.customerA, MODELS.a, y]);
    for (const y of [1979, year + 2]) await refused(add(y), 'Pick the model and year');
    for (const y of [1980, year + 1]) await add(y);
    await b.arrange('update cars set year = 1960 where id = $1', [CARS.a]);
    await b.as('customerA', `update cars set plate = 'N 1', year = 1960 where id = $1`, [CARS.a]);
    await refused(b.as('customerA', 'update cars set year = 1961 where id = $1', [CARS.a]), 'Pick the model and year');
  }));

  // ---------- Sign-up never fails because of what someone typed ----------
  const TYPED: [what: string, data: unknown, saved: { full_name: string; phone: string | null; role: string }][] = [
    ['everything right', { full_name: ' Mona Adel ', phone: '+20 100 123 4567', role: 'center' }, { full_name: 'Mona Adel', phone: '01001234567', role: 'center' }],
    ['a bad phone', { full_name: 'Mona', phone: 'abc', role: 'customer' }, { full_name: 'Mona', phone: null, role: 'customer' }],
    ['a landline', { full_name: 'Mona', phone: '02 1234 5678' }, { full_name: 'Mona', phone: null, role: 'customer' }],
    ['a very long name', { full_name: 'x'.repeat(100_000), phone: '01001234567' }, { full_name: 'x'.repeat(80), phone: '01001234567', role: 'customer' }],
    ['a long name with a space where it is cut', { full_name: 'x'.repeat(79) + ' y' }, { full_name: 'x'.repeat(79), phone: null, role: 'customer' }],
    ['a blank name', { full_name: ' \u00a0 ', phone: '' }, { full_name: '', phone: null, role: 'customer' }],
    ['no metadata', {}, { full_name: '', phone: null, role: 'customer' }],
    ['metadata that is not an object', [1, 'x'], { full_name: '', phone: null, role: 'customer' }],
    ['metadata that is only text', 'center', { full_name: '', phone: null, role: 'customer' }],
    ['metadata that is null', null, { full_name: '', phone: null, role: 'customer' }],
    ['wrong types', { full_name: { a: 1 }, phone: 1001234567, role: ['center'] }, { full_name: '', phone: null, role: 'customer' }],
    ['null values', { full_name: null, phone: null, role: null }, { full_name: '', phone: null, role: 'customer' }],
    ['a made-up role', { full_name: 'Evil', role: 'admin' }, { full_name: 'Evil', phone: null, role: 'customer' }],
    ['another made-up role', { full_name: 'Evil', role: 'CENTER ' }, { full_name: 'Evil', phone: null, role: 'customer' }],
  ];
  it.each(TYPED)('sign-up with %s works', (_what, data, saved) => test(async (b) => {
    await b.signUp(id(50), 'new@test.local', data as object);
    expect(await b.one('select full_name, phone, role from profiles where id = $1', [id(50)])).toEqual(saved);
  })());
});

// ---------- Rows from before 06 ----------
it('06 stops at old rows that break a rule, lists every one, changes nothing, and runs after they are corrected', async () => {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  try {
    await prepare(db, 'old', 5);
    await db.exec(`set session_replication_role = replica;
      update profiles set full_name = '  ' where id = '${USERS.customerA}';
      update profiles set phone = '123' where id = '${USERS.customerB}'; -- an old phone is no reason to stop
      update centers set response_hours = 0, closed_days = '{42}' where id = '${CENTERS.a}';
      insert into centers (id, owner_id, name, area, address, phone) values ('${id(1)}', '${USERS.centerB}', 'Second', 'Nozha', '1', '16000');
      update package_prices set price_egp = 2000000 where package_id = '${SERVICES.a}' and car_model_id = ${MODELS.a};
      ${old(2, 'confirmed')}; ${old(3, 'requested')}; ${old(4, 'cancelled')};
      insert into service_records (id, car_id, center_id, title, service_date) values ('${id(5)}', '${CARS.a}', '${CENTERS.b}', 'Forged before 04', '2026-01-01');
      insert into service_records (id, car_id, title, service_date, verified) values ('${id(6)}', '${CARS.a}', 'Its center was deleted before 05', '2026-01-01', true);
      set session_replication_role = origin;`);
    const everything = async () => {
      const rows = [];
      for (const t of ['profiles', 'centers', 'package_prices', 'bookings', 'service_records']) rows.push((await db.query(`select * from ${t} t order by t::text`)).rows);
      return JSON.stringify([rows, await structure(db), await permissions(db)]);
    };
    const before = await everything();
    const message = await runAsOwner(db, readMigration(FILE)).then(() => 'it ran', (e: Error) => e.message);
    expect(message.split('\n')).toEqual([
      'Migration 06 stopped and changed nothing. 7 rows or groups of rows break a new rule:',
      `centers (id=${CENTERS.a}): centers_closed_days`,
      `centers (id=${CENTERS.a}): centers_response_hours`,
      `package_prices (package_id=${SERVICES.a}, car_model_id=${MODELS.a}): package_prices_price_max`,
      `profiles (id=${USERS.customerA}): profiles_name`,
      `service_records (id=${id(5)}): service_records_stamp`,
      `centers (${CENTERS.b}, ${id(1)}): one owner has several centers`,
      `bookings (${id(2)}, ${id(3)}): the same car, day and time is open more than once`,
    ]);
    expect(await everything()).toBe(before);
    await db.exec(`set session_replication_role = replica;
      update profiles set full_name = '' where id = '${USERS.customerA}'; update centers set response_hours = 2, closed_days = '{5}' where id = '${CENTERS.a}';
      delete from centers where id = '${id(1)}'; update package_prices set price_egp = 5; update bookings set status = 'cancelled' where id = '${id(3)}'; delete from service_records where id = '${id(5)}';
      set session_replication_role = origin;`);
    await runAsOwner(db, readMigration(FILE));
  } finally { await db.close(); }
}, 60_000);

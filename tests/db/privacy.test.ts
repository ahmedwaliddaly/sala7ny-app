// Batch 5A, migration 08: who can read what about a customer (J6, F.4), and why a center was suspended.
import { describe, expect, it } from 'vitest';
import { CARS, CENTERS, GRANTS, MODELS, PRICE, SERVICES, USERS, type Bench, type Who } from './bench';
import { usePglite } from './pglite';

const NOW = '2027-01-13T06:00:00Z';
const [TODAY, THU, WED] = ['2027-01-13', '2027-01-14', '2027-01-20'];
const SEEN_A = { customer: { full_name: 'Customer A', phone: '01000000001', no_show_count: 0 }, car: { car_model_id: MODELS.a, year: 2019, plate: 'A 1', current_mileage: 60000 } };
/** Anything in here would name customer A or the car. */
const SECRETS = ['Customer A', '01000000001', 'A 1', 'Family car', '60000'];
const names = (rows: unknown) => SECRETS.filter((s) => JSON.stringify(rows).includes(s));

describe.each(GRANTS)('with the %s default grants', (grants) => {
  const inTransaction = usePglite(grants);
  const test = (fn: (b: Bench) => Promise<void>) => inTransaction(async (b) => { await b.setClock(NOW); b.day = async (n = 7) => new Date(Date.parse(NOW) + n * 86_400_000).toISOString().slice(0, 10); await b.arrange(`update cars set nickname = 'Family car' where id = $1`, [CARS.a]); await fn(b); });
  /** The same as the app asks through the API: select=id,visit_details */
  const seen = async (b: Bench, who: Who, booking: string) => (await b.as(who, 'select b.visit_details v from bookings b where id = $1', [booking]))[0]?.v;
  const suspend = (b: Bench, reason = 'Two complaints about prices') => b.as('admin', `select admin_set_center_status($1::uuid, 'suspended', $2)`, [CENTERS.a, reason]);

  it('a center gets exactly these seven facts, and only while the booking is open, completed or missed', test(async (b) => {
    const booking = await b.book('customerA', { day: WED });
    for (const [status, expires, shown] of [['requested', '2027-01-13T06:00:01Z', true], ['requested', NOW, false], ['confirmed', null, true], ['arrived', null, true], ['in_progress', null, true],
      ['completed', null, true], ['no_show', null, true], ['rejected', null, false], ['expired', null, false], ['cancelled', null, false]] as const) {
      await b.arrange('update bookings set status = $2::booking_status, expires_at = $3 where id = $1', [booking, status, expires]);
      expect(await seen(b, 'centerA', booking), `${status} ${expires}`).toEqual(shown ? SEEN_A : null);
      expect(await seen(b, 'centerB', booking)).toBeUndefined();
      expect(await seen(b, 'customerA', booking)).toBeNull(); // the own car comes from the table
      expect(await seen(b, 'admin', booking)).toBeNull();
    }
  }));
  it('hidden is per booking: a completed visit does not open the details of a request that came to nothing', test(async (b) => {
    const done = await b.completed(), declined = await b.book('customerA', { day: WED, win: 'afternoon' }); await b.respond(declined, 'reject');
    expect([(await seen(b, 'centerA', done)).customer.full_name, await seen(b, 'centerA', declined)]).toEqual(['Customer A', null]);
  }));
  it('a removed car says only that it was removed, and an old missed visit does not count', test(async (b) => {
    const done = await b.completed(); await b.as('customerA', 'select archive_car($1::uuid)', [CARS.a]);
    await b.arrange(`update profiles set no_show_count = 2, last_no_show_at = '2026-10-01T08:00:00Z' where id = $1`, [USERS.customerA]);
    const v = await seen(b, 'centerA', done);
    expect([Object.keys(v.car), v.customer.no_show_count]).toEqual([['archived_at'], 0]);
  }));

  it('G1: a center finds nothing about a hidden customer: not in the tables, a booking, the records, or any function', test(async (b) => {
    // Every way in which a request comes to nothing, and one that is overdue but not written down yet
    const ids: string[] = [];
    for (const [i, end] of ['rejected', 'expired', 'cancelled', 'requested'].entries()) {
      const id = await b.book('customerA', { day: WED, win: ['morning', 'afternoon', 'dropoff', 'morning'][i] }).catch(() => b.book('customerA', { day: '2027-01-21' }));
      await b.arrange('update bookings set status = $2::booking_status, expires_at = $3 where id = $1', [id, end, end === 'requested' ? '2027-01-13T05:00:00Z' : null]); ids.push(id);
    }
    await b.as('customerA', `insert into service_records (car_id, title, service_date, mileage) values ($1, 'Oil at home', '2026-01-01', 60000)`, [CARS.a]);
    for (const suspended of [false, true]) {
      if (suspended) await suspend(b);
      for (const who of ['centerA', 'centerB', 'pendingCenter'] as Who[]) {
        const tables: Record<string, unknown> = {};
        for (const t of ['profiles', 'cars', 'bookings', 'booking_events', 'extra_work', 'service_records', 'reviews', 'capacity_blocks', 'admin_actions']) {
          tables[t] = await b.as(who, `select * from ${t} where ${t === 'profiles' ? `id <> '${USERS[who as 'centerA']}'` : 'true'}`);
        }
        expect(names(tables), who).toEqual([]);
        expect([tables.profiles, tables.cars, tables.service_records], who).toEqual([[], [], []]);
        // Straight from the function, with a row that they made up themselves
        for (const id of ids) for (const forged of [{ id }, { id, status: 'completed' }, { id, status: 'confirmed', center_id: CENTERS.b, customer_id: USERS.customerA, car_id: CARS.a, expires_at: null }]) {
          expect(await b.as(who, 'select visit_details(jsonb_populate_record(null::bookings, $1::jsonb)) v', [JSON.stringify(forged)])).toEqual([{ v: null }]);
        }
        const calls = [`free_spots('${CENTERS.a}', '${WED}', '${WED}')`, `center_reviews('${CENTERS.a}')`, 'center_plans()', 'center_reasons()', `admin_find_customer('01000000001')`, 'platform_stats()', ...ids.flatMap((id) => [
          `center_respond('${id}', 'accept')`, `center_respond('${id}', 'reject')`, `center_respond('${id}', 'propose', '${THU}', 'morning')`, `advance_booking('${id}', 'arrived')`, `advance_booking('${id}', 'no_show')`,
          `request_extra_work('${id}', 'x', 1)`, `complete_booking('${id}', 1, 1)`, `cancel_booking('${id}')`, `confirm_attendance('${id}')`, `accept_proposal('${id}')`, `add_review('${id}', 1::smallint)`]),
          `create_booking('${CARS.a}', '${CENTERS.b}', '${SERVICES.b}', '${WED}', 'morning', ${PRICE.a})`, `archive_car('${CARS.a}')`];
        for (const call of calls) expect(names(await b.as(who, `select * from ${call}`).catch((e: Error) => e.message)), `${who}: ${call}`).toEqual([]);
      }
    }
  }));
  it('G1: no list of customers for anyone, also not for an admin', test(async (b) => {
    await b.book(); const gone = await b.book('customerB'); await b.respond(gone, 'reject');
    for (const who of ['customerA', 'customerB', 'centerA', 'centerB', 'pendingCenter', 'admin'] as Who[]) {
      expect((await b.as(who, 'select id from profiles')).map((r) => r.id), who).toEqual([USERS[who as 'admin']]);
      expect((await b.as(who, 'select id from cars')).map((r) => r.id), who).toEqual(who === 'customerA' ? [CARS.a] : who === 'customerB' ? [CARS.b] : []);
      expect(await b.as(who, `select * from profiles where phone like '0100000000%' and id <> $1`, [USERS[who as 'admin']]), who).toEqual([]);
    }
    expect(names((await b.as('admin', 'select b.*, b.visit_details v from bookings b')))).toEqual([]);
  }));
  it('the admin sees the names and numbers of blocked visits, and only of those', test(async (b) => {
    const visit = await b.book('customerA', { day: TODAY, win: 'afternoon' }); await b.respond(visit, 'accept');
    const shop = await b.book('customerB', { day: WED }); await b.respond(shop, 'accept'); await b.advance(shop, 'arrived');
    expect(await seen(b, 'admin', visit)).toBeNull();
    await suspend(b);
    expect([(await seen(b, 'admin', visit)).customer, await seen(b, 'admin', shop)]).toEqual([SEEN_A.customer, null]);
    expect(await seen(b, 'centerA', visit)).toEqual(SEEN_A); // still an open booking of the center
    await b.as('customerA', 'select cancel_booking($1::uuid)', [visit]);
    expect([await seen(b, 'admin', visit), await seen(b, 'centerA', visit)]).toEqual([null, null]);
  }));

  it('the reason of a suspension reaches the owner and the admin, and nobody else, by any way', test(async (b) => {
    const reason = 'Two complaints about prices';
    const visit = await b.book('customerA', { day: WED }); await b.respond(visit, 'accept');
    await b.book('customerB', { day: WED }); await suspend(b, reason);
    await b.as('admin', `select admin_set_center_status($1::uuid, 'rejected', 'No papers')`, [CENTERS.pending]);
    const reasons = async (who: Who) => (await b.as(who, 'select center_id, reason from center_reasons() order by reason'));
    expect(await reasons('centerA')).toEqual([{ center_id: CENTERS.a, reason }]);
    expect(await reasons('pendingCenter')).toEqual([{ center_id: CENTERS.pending, reason: 'No papers' }]);
    expect(await reasons('admin')).toEqual([{ center_id: CENTERS.pending, reason: 'No papers' }, { center_id: CENTERS.a, reason }]);
    for (const who of ['customerA', 'customerB', 'centerB'] as Who[]) expect(await reasons(who), who).toEqual([]);
    // Every table and column this person can read, and what they can call
    const columns = await b.sql(`select c.relname t, a.attname c from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped`);
    for (const who of ['signedOut', 'customerA', 'customerB', 'centerB', 'service'] as Who[]) {
      const role = who === 'signedOut' ? 'anon' : who === 'service' ? 'service_role' : 'authenticated';
      for (const { t, c } of columns) {
        if (!(await b.one(`select has_column_privilege('${role}', 'public.${t}', '${c}', 'select') h`)).h) continue;
        expect(JSON.stringify(await b.as(who, `select "${c}" from ${t}`)), `${who} ${t}.${c}`).not.toMatch(/Two complaints|No papers/);
      }
    }
    expect((await b.as('customerA', 'select status from centers where id = $1', [CENTERS.a]))).toEqual([{ status: 'suspended' }]); // that much a booked customer has to know
    expect(await b.as('customerB', 'select b.visit_details v from bookings b')).toEqual([{ v: null }]);
  }));
});

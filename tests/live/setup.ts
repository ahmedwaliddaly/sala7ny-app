// Starts everything for npm run test:live, and stops it afterwards: Postgres, PostgREST, a stand-in sign-in service, and the app itself.
// No Supabase project is involved. The address and a made-up key exist only in this process: no .env file is read or written.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { CARS, CENTERS, MODELS, PRICE, SERVICES, USERS, saveCenter, type Who } from '../db/bench';
import { CHECKED_KEY, PUBLIC_KEY, startApi } from '../db/api';
import { freePort } from '../db/server';
import { PHONE, BILL_CENTER, BILL_OWNER, CAR2, CAR3, CLOSE_CENTER, CLOSE_OWNER, LAILA, LAILA_CAR, FLOW_CENTER, FLOW_OWNER, KEYS_ADMIN, KEYS_CENTER, KEYS_OWNER, NADA, NADA_CAR, PAUSE_CENTER, PAUSE_OWNER, PAUSE_SERVICE, RULES_CENTER, RULES_OWNER, RULES_SERVICE, SALMA, SALMA_CAR, STAMP_CENTER, STAMP_OWNER, TAREK, TAREK_CAR, HANA, HANA_CAR, WAIT_CENTER, WAIT_OWNER, WAIT_SERVICE, ZIAD, ZIAD_CAR } from './people';

type Api = Awaited<ReturnType<typeof startApi>>;

/** A few weeks of use, made with the app's own functions. Only the days of finished visits are moved to the past. */
async function story({ owner }: Api) {
  const as = async (who: Who, sql: string, params: unknown[] = []) => {
    await owner.become(who);
    try { return (await owner.query(sql, params)).rows; } finally { await owner.become('owner'); }
  };
  const service2 = '00000000-0000-4000-8000-000000000211', service3 = '00000000-0000-4000-8000-000000000212', service4 = '00000000-0000-4000-8000-000000000213';
  await owner.exec(`
    update profiles set full_name = 'Ahmed Fathy' where id = '${USERS.customerA}';
    update profiles set full_name = 'Mona Adel' where id = '${USERS.customerB}';
    update centers set name_ar = 'مركز أ', address_ar = 'شارع التجربة' where id = '${CENTERS.a}';
    update service_packages set description = 'Oil and filter', description_ar = 'زيت وفلتر' where id = '${SERVICES.a}';
    update package_prices set includes = 'Oil filter', includes_ar = 'فلتر زيت', interval_days = 180 where package_id = '${SERVICES.a}';
    insert into cars (id, owner_id, car_model_id, year) values ('${CAR2}', '${USERS.customerA}', ${MODELS.unused}, 2020), ('${CAR3}', '${USERS.customerA}', ${MODELS.b}, 2016);
    insert into auth.users (id, email, raw_user_meta_data) values ('${STAMP_OWNER}', 'stamp@test.local', '{"full_name":"Owner S","phone":"01000000007","role":"center"}'),
      ('${FLOW_OWNER}', 'flow@test.local', '{"full_name":"Owner F","phone":"01000000008","role":"center"}'), ('${RULES_OWNER}', 'rules@test.local', '{"full_name":"Owner R","phone":"01000000009","role":"center"}'),
      ('${NADA}', 'nada@test.local', '{"full_name":"Nada Ali","phone":"01000000010","role":"customer"}'), ('${TAREK}', 'tarek@test.local', '{"full_name":"Tarek Aziz","phone":"01000000011","role":"customer"}');
    insert into cars (id, owner_id, car_model_id, year) values ('${NADA_CAR}', '${NADA}', ${MODELS.a}, 2019), ('${TAREK_CAR}', '${TAREK}', ${MODELS.a}, 2020);
    insert into centers (id, owner_id, name, name_ar, area, address, phone, closed_days) values ('${STAMP_CENTER}', '${STAMP_OWNER}', 'Stamp Garage', 'جراج الختم', 'Maadi', '4 Test St', '01000000007', '{}'),
      ('${FLOW_CENTER}', '${FLOW_OWNER}', 'Flow Garage', null, 'Heliopolis', '5 Test St', '01000000008', '{}'), ('${RULES_CENTER}', '${RULES_OWNER}', 'Rules Garage', null, 'Nozha', '6 Test St', '01000000009', '{}');
    insert into center_brands (center_id, brand_id) select c::uuid, b from unnest(array['${STAMP_CENTER}', '${FLOW_CENTER}', '${RULES_CENTER}']) c, unnest(array[1, 2, 3]) b;
    insert into service_packages (id, center_id, name, name_ar) values ('${service2}', '${CENTERS.a}', 'Brake check', 'كشف فرامل'), ('${service3}', '${STAMP_CENTER}', 'Full service', 'صيانة كاملة'), ('${service4}', '${FLOW_CENTER}', 'Yearly check', null), ('${RULES_SERVICE}', '${RULES_CENTER}', 'Clutch check', null);
    insert into package_prices (package_id, car_model_id, price_egp) select s::uuid, m, 1000 from unnest(array['${service2}', '${service3}', '${service4}', '${RULES_SERVICE}']) s, unnest(array[${MODELS.a}, ${MODELS.b}, ${MODELS.unused}]) m;
    insert into capacity_windows (center_id, weekday, win, slots) select c::uuid, d, w, case when c = '${RULES_CENTER}' then 1 else 2 end from unnest(array['${STAMP_CENTER}', '${FLOW_CENTER}', '${RULES_CENTER}']) c, generate_series(0, 6) d, unnest(enum_range(null::time_window)) w;`);
  await owner.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values ('${PAUSE_OWNER}', 'pause@test.local', '{"full_name":"Owner H","phone":"01000000012","role":"center"}'),
      ('${SALMA}', 'salma@test.local', '{"full_name":"Salma Hosny","phone":"01000000013","role":"customer"}'), ('${ZIAD}', 'ziad@test.local', '{"full_name":"Ziad Nabil","phone":"01000000014","role":"customer"}');
    insert into cars (id, owner_id, car_model_id, year) values ('${SALMA_CAR}', '${SALMA}', ${MODELS.a}, 2019), ('${ZIAD_CAR}', '${ZIAD}', ${MODELS.a}, 2020);
    insert into centers (id, owner_id, name, area, address, phone, closed_days) values ('${PAUSE_CENTER}', '${PAUSE_OWNER}', 'Pause Garage', 'Nozha', '7 Test St', '01000000012', '{}');
    insert into auth.users (id, email, raw_user_meta_data) values ('${BILL_OWNER}', 'bill@test.local', '{"full_name":"Owner L","phone":"01000000015","role":"center"}');
    insert into centers (id, owner_id, name, area, address, phone, closed_days) values ('${BILL_CENTER}', '${BILL_OWNER}', 'Bill Garage', 'Nozha', '8 Test St', '01000000015', '{}');
    insert into center_brands (center_id, brand_id) select '${PAUSE_CENTER}', b from unnest(array[1, 2, 3]) b;
    insert into service_packages (id, center_id, name) values ('${PAUSE_SERVICE}', '${PAUSE_CENTER}', 'Belt check');
    insert into package_prices (package_id, car_model_id, price_egp) values ('${PAUSE_SERVICE}', ${MODELS.a}, 1000);
    insert into capacity_windows (center_id, weekday, win, slots) select '${PAUSE_CENTER}', d, w, 2 from generate_series(0, 6) d, unnest(enum_range(null::time_window)) w;`);
  await owner.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values ('${KEYS_OWNER}', 'keys@test.local', '{"full_name":"Owner K","phone":"01000000016","role":"center"}'), ('${KEYS_ADMIN}', 'admin2@test.local', '{"full_name":"Second admin","phone":"01000000017","role":"customer"}');
    insert into centers (id, owner_id, name, area, address, phone, closed_days) values ('${KEYS_CENTER}', '${KEYS_OWNER}', 'Keys Garage', 'Nozha', '9 Test St', '01000000016', '{}');
    insert into auth.users (email, raw_user_meta_data) values ('admin3@test.local', '{"full_name":"Third admin","phone":"01000000022","role":"customer"}');
    select private.make_admin('admin2@test.local'), private.make_admin('admin3@test.local');`);
  const closing = '00000000-0000-4000-8000-000000000216';
  await owner.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values ('${CLOSE_OWNER}', 'closing@test.local', '{"full_name":"Mounir Said","phone":"01000000018","role":"center"}'), ('${LAILA}', 'laila-omar@test.local', '{"full_name":"Laila Omar","phone":"01000000019","role":"customer"}');
    insert into cars (id, owner_id, car_model_id, year) values ('${LAILA_CAR}', '${LAILA}', ${MODELS.a}, 2021);
    insert into centers (id, owner_id, name, name_ar, area, address, phone, whatsapp, closed_days) values ('${CLOSE_CENTER}', '${CLOSE_OWNER}', 'Closing Garage', 'جراج بيقفل', 'Nozha', '10 Hidden St', '02 2345 6780', '01000000018', '{}');
    insert into center_brands (center_id, brand_id) select '${CLOSE_CENTER}', b from unnest(array[1, 2, 3]) b;
    insert into service_packages (id, center_id, name) values ('${closing}', '${CLOSE_CENTER}', 'Filter change');
    insert into package_prices (package_id, car_model_id, price_egp) values ('${closing}', ${MODELS.a}, 1000);
    insert into capacity_windows (center_id, weekday, win, slots) select '${CLOSE_CENTER}', d, w, 2 from generate_series(0, 6) d, unnest(enum_range(null::time_window)) w;`);
  await owner.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values ('${WAIT_OWNER}', 'waiting@test.local', '{"full_name":"Owner W","phone":"01000000020","role":"center"}'), ('${HANA}', 'hana@test.local', '{"full_name":"Hana Emad","phone":"01000000021","role":"customer"}');
    insert into cars (id, owner_id, car_model_id, year) values ('${HANA_CAR}', '${HANA}', ${MODELS.a}, 2022);
    insert into centers (id, owner_id, name, area, address, phone, closed_days) values ('${WAIT_CENTER}', '${WAIT_OWNER}', 'Waiting Garage', 'Maadi', '11 Test St', '01000000020', '{}');
    insert into center_brands (center_id, brand_id) select '${WAIT_CENTER}', b from unnest(array[1, 2, 3]) b;
    insert into service_packages (id, center_id, name) values ('${WAIT_SERVICE}', '${WAIT_CENTER}', 'Tire check');
    insert into package_prices (package_id, car_model_id, price_egp) values ('${WAIT_SERVICE}', ${MODELS.a}, 1000);
    insert into capacity_windows (center_id, weekday, win, slots) select '${WAIT_CENTER}', d, w, 9 from generate_series(0, 6) d, unnest(enum_range(null::time_window)) w;`);
  for (const c of [STAMP_CENTER, FLOW_CENTER, RULES_CENTER, CLOSE_CENTER, WAIT_CENTER]) await as('admin', `select admin_set_center_status($1::uuid, 'approved')`, [c]);

  const today = (await owner.query(`select (now() at time zone 'Africa/Cairo')::date::text d`)).rows[0].d;
  const book = async (who: 'customerA' | 'customerB', car: string, center: string, service: string, inDays: number, win: string) =>
    (await as(who, `select create_booking($1::uuid, $2::uuid, $3::uuid, $4::date + $5::int, $6::time_window,
      (select p.price_egp from package_prices p join cars c on c.car_model_id = p.car_model_id where c.id = $1 and p.package_id = $3)) id`, [car, center, service, today, inDays, win]))[0].id as string;
  // The third center has no name in the list of test people, so it answers by its account.
  const center = async (id: string, sql: string, params: unknown[]) => {
    await owner.exec(`select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', false); set role authenticated`);
    try { return (await owner.query(sql, params)).rows; } finally { await owner.become('owner'); }
  };
  /** The end and the confirmation of a visit move with its day. */
  const moved = (to: string) => ['ends_at', 'confirmed_at'].map((c) => `${c} = ${c} + make_interval(days => ${to} - day)`).join(', ');
  const start = async (by: string, booking: string) => {
    await center(by, `select center_respond($1::uuid, 'accept')`, [booking]);
    await center(by, `select advance_booking($1::uuid, 'arrived')`, [booking]);
  };
  const finish = async (by: string, booking: string, price: number, daysAgo: number, mileage: number) => {
    await center(by, 'select complete_booking($1::uuid, $2::int, $3::int)', [booking, price, mileage]);
    await owner.query(`update bookings set day = $2::date - $3::int, ${moved('$2::date - $3::int')} where id = $1`, [booking, today, daysAgo]);
    await owner.query('update service_records set service_date = $2::date - $3::int where booking_id = $1', [booking, today, daysAgo]);
  };

  const [{ id: last }] = await center(LAILA, `select create_booking($1::uuid, $2::uuid, $3::uuid, $4::date + 4, 'afternoon', 1000) id`, [LAILA_CAR, CLOSE_CENTER, closing, today]);
  await center(CLOSE_OWNER, `select center_respond($1::uuid, 'accept')`, [last]);

  // Ahmed: a finished visit with extra work and a review, one with a service that was deleted later, one waiting, one tomorrow
  const done = await book('customerA', CARS.a, CENTERS.a, SERVICES.a, 5, 'morning'); await start(USERS.centerA, done);
  const [{ x }] = await center(USERS.centerA, `select request_extra_work($1::uuid, 'Brake pads', 500) x`, [done]);
  await as('customerA', 'select decide_extra_work($1::uuid, true)', [x]);
  await finish(USERS.centerA, done, PRICE.a + 500, 20, 61000);
  await as('customerA', `select add_review($1::uuid, 4::smallint, 'Clear price')`, [done]);
  const brakes = await book('customerA', CARS.a, CENTERS.a, service2, 5, 'morning'); await start(USERS.centerA, brakes); await finish(USERS.centerA, brakes, 1000, 10, 61500);
  await as('centerA', 'select archive_service($1::uuid)', [service2]);
  await book('customerA', CARS.a, CENTERS.a, SERVICES.a, 2, 'afternoon');
  const soon = await book('customerA', CARS.a, CENTERS.a, SERVICES.a, 1, 'morning'); await center(USERS.centerA, `select center_respond($1::uuid, 'accept')`, [soon]);
  // His Skoda has the stamp of a center that was then renamed and suspended. His Golf had a visit and was removed.
  const stamped = await book('customerA', CAR2, STAMP_CENTER, service3, 5, 'morning'); await start(STAMP_OWNER, stamped); await finish(STAMP_OWNER, stamped, 1000, 30, 40000);
  await saveCenter((sql, params) => center(STAMP_OWNER, sql, params), { id: STAMP_CENTER, name: 'Other Name', name_ar: 'اسم تاني', area: 'Maadi', address: '4 Test St', phone: '01000000007', opens_at: '09:00', closes_at: '19:00', closed_days: [], response_hours: 2, brand_ids: [1, 2, 3] });
  await center(STAMP_OWNER, `update service_packages set name = 'Other service', name_ar = 'خدمة تانية' where id = $1`, [service3]);
  await as('admin', `select admin_set_center_status($1::uuid, 'suspended', 'Kept secret')`, [STAMP_CENTER]);
  const old = await book('customerA', CAR3, CENTERS.b, SERVICES.b, 5, 'morning'); await start(USERS.centerB, old); await finish(USERS.centerB, old, PRICE.b, 40, 120000);
  await as('customerA', 'select archive_car($1::uuid)', [CAR3]);
  // Mona: her car is in the workshop now, with a question about extra work, and she missed a visit
  const inShop = await book('customerB', CARS.b, CENTERS.a, SERVICES.a, 4, 'morning'); await start(USERS.centerA, inShop);
  await owner.query(`update bookings set day = $2::date, ${moved('$2::date')} where id = $1`, [inShop, today]); // by now, this morning can no longer be booked
  await center(USERS.centerA, `select request_extra_work($1::uuid, 'Worn brake discs', 900)`, [inShop]);
  const missed = await book('customerB', CARS.b, CENTERS.a, SERVICES.a, 3, 'morning');
  await center(USERS.centerA, `select center_respond($1::uuid, 'accept')`, [missed]);
  await owner.query(`update bookings set day = $2::date - 2, ${moved('$2::date - 2')} where id = $1`, [missed, today]);
  await center(USERS.centerA, `select advance_booking($1::uuid, 'no_show')`, [missed]);
}

export default async function setup() {
  const api = await startApi('new'); // the default grants of new Supabase projects
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'sala7ny-live-'));
  const sites: Awaited<ReturnType<typeof createServer>>[] = [];
  const stop = async () => { for (const s of sites) await s.close(); await api.stop(); fs.rmSync(empty, { recursive: true, force: true }); };
  try {
    await story(api);
    // The admins of the other tests have their phone already. Only twostep.spec.ts sets one up.
    for (const email of ['admin@test.local', 'admin2@test.local']) await fetch(`${api.url}/auth/v1/_phone`, { method: 'POST', body: JSON.stringify({ email, secret: PHONE, together: true }) });
    /** checked: the same app with the security check switched on, in the app and in the sign-in service. */
    const serve = async (checked: boolean) => {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    // The browser sees one address, so the stand-in needs no cross-site rules. Real Supabase has its own address and rules.
    process.env.VITE_SUPABASE_URL = url; process.env.VITE_SUPABASE_ANON_KEY = checked ? CHECKED_KEY : PUBLIC_KEY; process.env.VITE_TURNSTILE_SITE_KEY = checked ? 'made-up-site-key' : ''; process.env.VITE_GOOGLE_SIGNIN = 'on';
    const site = await createServer({
      mode: 'live', envDir: empty, // an empty folder: a real .env.local is never read
      cacheDir: checked ? 'node_modules/.vite-live-check' : 'node_modules/.vite-live', logLevel: 'error',
      server: { host: '127.0.0.1', port, strictPort: true, hmr: false, proxy: { '/rest/v1': api.url, '/auth/v1': api.url } },
    });
    sites.push(site); await site.listen(); return url;
    };
    process.env.LIVE_URL = await serve(false); process.env.LIVE_CHECK_URL = await serve(true);
    return stop;
  } catch (e) { await stop(); throw e; }
}

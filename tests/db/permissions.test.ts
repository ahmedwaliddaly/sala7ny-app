// The exact permissions after the last migration, and what 04 and later do as files: all or nothing, and they can be undone.
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CARS, CENTERS, GRANTS, SERVICES, become, migrationFiles, permissions, prepare, readMigration, runAsOwner, structure, type Grants } from './bench';

/** before: how many migrations came earlier. keeps: columns the undo leaves. opens: it always restores the older, open grants, which the older app needs. */
const CHANGES = [
  { file: '20261227000004_access.sql', undo: 'supabase/undo/20261227000004_access_undo.sql', before: 3, keeps: [] as string[], opens: true },
  { file: '20261227000005_keep_history.sql', undo: 'supabase/undo/20261227000005_keep_history_undo.sql', before: 4, opens: false,
    keeps: ['centers.address_ar', 'service_packages.description_ar', 'service_packages.archived_at', 'package_prices.includes_ar', 'cars.archived_at', 'bookings.service_name', 'bookings.service_name_ar',
      'service_records.title_ar', 'service_records.center_name', 'service_records.center_name_ar', 'reviews.reviewer_name'] },
  { file: '20261227000006_checks.sql', undo: 'supabase/undo/20261227000006_checks_undo.sql', before: 5, keeps: [], opens: false },
  { file: '20261227000007_booking_rules.sql', undo: 'supabase/undo/20261227000007_booking_rules_undo.sql', before: 6, keeps: ['bookings.completed_at'], opens: false },
  // What admins did is never thrown away, so the undo leaves that table as well, closed to the API.
  { file: '20261227000008_center_status.sql', undo: 'supabase/undo/20261227000008_center_status_undo.sql', before: 7, opens: false,
    keeps: ['reviews.hidden_at', ...'id admin_id action target_id note created_at'.split(' ').map((c) => `admin_actions.${c}`), 'admin_actions admin_actions_pkey', 'admin_actions admin_actions_admin_id_fkey',
      'CREATE UNIQUE INDEX admin_actions_pkey', 'CREATE INDEX admin_actions_target'] },
  { file: '20261227000009_agreed_times.sql', undo: 'supabase/undo/20261227000009_agreed_times_undo.sql', before: 8, keeps: [], opens: false },
  { file: '20261227000010_billing_and_settings.sql', undo: 'supabase/undo/20261227000010_billing_and_settings_undo.sql', before: 9, keeps: [], opens: false },
  { file: '20261227000011_reports.sql', undo: 'supabase/undo/20261227000011_reports_undo.sql', before: 10, keeps: [], opens: false },
  { file: '20261227000012_cleanup.sql', undo: 'supabase/undo/20261227000012_cleanup_undo.sql', before: 11, keeps: [], opens: false },
  { file: '20261227000013_accounts.sql', undo: 'supabase/undo/20261227000013_accounts_undo.sql', before: 12, keeps: [], opens: false },
  { file: '20261227000014_google_support_closing.sql', undo: 'supabase/undo/20261227000014_google_support_closing_undo.sql', before: 13, keeps: [], opens: false },
  { file: '20261229000015_jobs.sql', undo: 'supabase/undo/20261229000015_jobs_undo.sql', before: 14, keeps: [], opens: false },
  { file: '20261229000016_messages.sql', undo: 'supabase/undo/20261229000016_messages_undo.sql', before: 15, keeps: [], opens: false },
  { file: '20261230000017_two_step.sql', undo: 'supabase/undo/20261230000017_two_step_undo.sql', before: 16, keeps: [], opens: false },
];
const fresh = async (grants: Grants, upTo?: number) => {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  await prepare(db, grants, upTo);
  return db;
};
const state = async (db: PGlite) => ({ permissions: await permissions(db), structure: await structure(db) });

/** Written by hand from section D of the plan. A new table, column or function has to be added here on purpose. */
const both = (list: string) => list.split(' ').flatMap((t) => [`${t} anon select`, `${t} authenticated select`]);
const forUsers = (table: string, privilege: string, columns: string) => columns.split(' ').map((c) => `${table}.${c} authenticated ${privilege}`);
const CENTER_FIELDS = 'name name_ar area address address_ar lat lng phone whatsapp opens_at closes_at closed_days response_hours';
const SERVICE_FIELDS = 'name name_ar kind description description_ar duration_min active';
const CAR_FIELDS = 'car_model_id year plate current_mileage nickname';
const CALLABLE = ['free_spots', 'create_booking', 'cancel_booking', 'confirm_attendance', 'accept_proposal', 'decide_extra_work', 'add_review',
  'center_respond', 'advance_booking', 'request_extra_work', 'complete_booking', 'center_reviews', 'center_plans', 'admin_set_center_status', 'archive_car', 'archive_service',
  'center_reasons', 'visit_details', 'admin_find_customer', 'admin_clear_no_shows', 'admin_hide_review', 'platform_stats',
  'billing_payments', 'admin_record_payment', 'admin_void_payment', 'admin_set_plan', 'admin_set_support', 'create_center', 'save_center', 'center_customers', 'center_numbers', 'delete_my_account', 'admin_close_center', 'admin_messages'];
/** Only for the secret key, which only the function send-messages has. */
const SENDING = ['take_messages', 'message_to_send', 'message_done'];
const POLICY_HELPERS = ['is_admin', 'owns_center', 'was_customer_of', 'has_account'];
const INTERNAL = ['can_see_center', 'log_event', 'expire_requests', 'handle_new_user', 'refresh_center_rating', 'touch_updated_at', 'guard_profile', 'guard_center', 'make_admin', 'first_name', 'drop_old_translation',
  'clean_name', 'clean_phone', 'normalize_mobile', 'check_profile', 'check_center', 'check_car',
  'clock', 'cairo_day', 'cairo_moment', 'window_end', 'pick_until', 'answer_by', 'suggestion_until', 'refuse', 'text_error', 'is_overdue', 'is_open', 'time_error', 'is_paused',
  'can_advance', 'never_marked', 'cancel_error', 'completion_error', 'lock_customer', 'lock_center', 'lock_car', 'lock_service', 'lock_booking', 'lock_slot',
  'slot_total', 'slot_used', 'slot_error', 'has_open_booking', 'check_block',
  'can_change_center', 'is_blocked', 'accept_error', 'no_show_error', 'no_shows', 'details_shown', 'log_admin', 'reason', 'close_requests', 'close_blocked_visits',
  'accepted_late', 'payment_error', 'paid_until', 'lock_billing', 'add_billing', 'guard_payment', 'save_brands', 'is_center_account',
  'lock_me', 'check_own_record', 'keep_an_admin', 'signed_in_now', 'without_person',
  'name_in', 'forget_stranger', 'normalize_call', 'guard_closed', 'ended_by_closing', 'check_own_car',
  'first_today', 'close_past_blocked', 'clean_job_log', 'run_daily', 'schedule_jobs',
  'forget_messages', 'queue', 'event_message', 'extra_message', 'center_message', 'period_end', 'overdue_centers', 'not_sent', 'last_summary', 'queue_timed', 'message_content', 'set_sender', 'mark_late', 'start_sending'];
const EXPECTED = [
  'schema public public usage', 'schema public anon usage', 'schema public authenticated usage', 'schema public service_role usage', 'schema private authenticated usage',
  'schema public owner create', // the stand-in for the role that runs migrations
  ...both('brands car_models center_brands service_packages package_prices capacity_windows'),
  ...`id owner_id ${CENTER_FIELDS} status rating_avg rating_count created_at closed_at`.split(' ').flatMap((c) => both(`centers.${c}`)),
  ...'profiles capacity_blocks cars bookings booking_events extra_work service_records reviews admin_actions closed_centers'.split(' ').map((t) => `${t} authenticated select`),
  ...forUsers('profiles', 'update', 'full_name phone lang'),
  ...both('app_settings.support_whatsapp'), ...both('app_settings.support_phone'),
  ...forUsers('service_packages', 'insert', `center_id ${SERVICE_FIELDS}`), ...forUsers('service_packages', 'update', SERVICE_FIELDS),
  'package_prices authenticated insert', 'package_prices authenticated update', 'package_prices authenticated delete',
  'capacity_windows authenticated insert', 'capacity_windows authenticated update',
  ...forUsers('capacity_blocks', 'insert', 'center_id day win slots reason'), 'capacity_blocks authenticated delete',
  ...forUsers('cars', 'insert', `owner_id ${CAR_FIELDS}`), ...forUsers('cars', 'update', CAR_FIELDS),
  ...forUsers('service_records', 'insert', 'car_id title title_ar service_date mileage price_egp next_service_date next_service_km notes'),
  ...CALLABLE.map((f) => `function public.${f} authenticated execute`), 'function public.center_reviews anon execute',
  ...SENDING.map((f) => `function public.${f} service_role execute`),
  ...POLICY_HELPERS.map((f) => `function private.${f} authenticated execute`),
];

describe.each(GRANTS)('with the %s default grants', (grants) => {
  let db: PGlite;
  beforeAll(async () => { db = await fresh(grants); }, 60_000);
  afterAll(async () => { await db.close(); });

  it('the permissions are exactly the intended ones, also for a table and a function created later', async () => {
    expect((await permissions(db)).sort()).toEqual([...EXPECTED].sort());
  });

  it('every function exists once, in the right schema, with a fixed search path', async () => {
    const { rows } = await db.query<{ n: string; path: string }>(`select pronamespace::regnamespace || '.' || proname n, proconfig::text path from pg_proc p
      where pronamespace::regnamespace::text in ('public', 'private') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 1`);
    expect(rows.map((r) => r.n)).toEqual([...[...CALLABLE, ...SENDING].map((f) => `public.${f}`), ...[...POLICY_HELPERS, ...INTERNAL].map((f) => `private.${f}`)].sort());
    expect(rows.filter((r) => r.path !== '{"search_path=\\"\\""}')).toEqual([]);
  });

  it('a function created later cannot be called by anyone until it is granted', async () => {
    await db.exec('begin; set local role owner; create function public.made_later() returns int language sql as $$ select 1 $$');
    try {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        await db.exec(`savepoint s; set local role ${role}`);
        await expect(db.query('select made_later()')).rejects.toThrow('permission denied for function made_later');
        await db.exec('rollback to savepoint s');
      }
    } finally { await db.exec('rollback'); }
  });

  it.each(CHANGES)('$file leaves nothing behind when it fails at the very end', async ({ file, before: n }) => {
    const old = await fresh(grants, n); const done = await fresh(grants, n + 1);
    try {
      const before = await state(old);
      const text = readMigration(file).replace(/\r\n/g, '\n');
      expect(text.trimEnd().endsWith('commit;')).toBe(true);
      await expect(runAsOwner(old, text.replace(/commit;\s*$/, 'select 1 / 0;\ncommit;'))).rejects.toThrow('division by zero');
      expect(await state(old)).toEqual(before);
      await runAsOwner(old, text); // and then it can still run
      expect(await permissions(old)).toEqual(await permissions(done));
    } finally { await old.close(); await done.close(); }
  }, 60_000);

  it.each(CHANGES)('the undo of $file brings back the database from before it, without losing a row, and it can run again', async ({ file, undo, before: n, keeps, opens }) => {
    expect(fs.existsSync(`supabase/migrations/${undo.split('/').pop()}`)).toBe(false);
    const old = await fresh(opens ? 'old' : grants, n); const undone = await fresh(grants, n + 1);
    try {
      const after = await state(undone);
      const rows = async () => (await undone.query(`select (select count(*) from centers) c, (select count(*) from package_prices) p, (select count(*) from profiles) u, (select count(*) from cars) k`)).rows;
      const kept = await rows();
      await runAsOwner(undone, fs.readFileSync(undo, 'utf8'));
      const back = await state(undone);
      expect(back.structure.filter((l) => keeps.some((c) => l.startsWith(`${c} `)))).toHaveLength(keeps.length);
      expect({ ...back, structure: back.structure.filter((l) => !keeps.some((c) => l.startsWith(`${c} `))) }).toEqual(await state(old));
      await runAsOwner(undone, readMigration(file));
      expect(await state(undone)).toEqual(after);
      expect(await rows()).toEqual(kept);
    } finally { await old.close(); await undone.close(); }
  }, 60_000);
});

it('the undo of 05 keeps what was archived and saved, and says what comes back', async () => {
  const db = await fresh('new', 5);
  try {
    const keep = async () => (await db.query('select (select archived_at from cars where id = $1) car, (select archived_at from service_packages where id = $2) service, (select address_ar from centers where id = $3) address', [CARS.b, SERVICES.b, CENTERS.b])).rows[0];
    await db.exec(`update cars set archived_at = '2026-01-01' where id = '${CARS.b}'; update service_packages set archived_at = '2026-01-01' where id = '${SERVICES.b}'; update centers set address_ar = 'ع' where id = '${CENTERS.b}'`);
    const before = await keep();
    await runAsOwner(db, fs.readFileSync(CHANGES[1].undo, 'utf8'));
    expect(await keep()).toEqual(before);
    // The older rules again: an archived service can be booked, and deleting a car takes its bookings with it.
    const as = async (sql: string, params: unknown[] = []) => { await db.exec(`begin; ${become('customerB')}`); try { const r = await db.query(sql, params); await db.exec('commit'); return r.rows; } catch (e) { await db.exec('rollback'); throw e; } };
    await as(`select create_booking($1::uuid, $2::uuid, $3::uuid, current_date + 7, 'morning')`, [CARS.b, CENTERS.b, SERVICES.b]);
    await as('delete from cars where id = $1', [CARS.b]);
    expect((await db.query('select count(*)::int n from bookings')).rows).toEqual([{ n: 0 }]);
  } finally { await db.close(); }
}, 60_000);

it('all undo files, one after the other, still bring back the database from before 04', async () => {
  const old = await fresh('old', 3); const db = await fresh('old', CHANGES[CHANGES.length - 1].before + 1);
  try {
    for (const c of [...CHANGES].reverse()) await runAsOwner(db, fs.readFileSync(c.undo, 'utf8'));
    expect((await state(db)).structure.filter((l) => !CHANGES.flatMap((c) => c.keeps).some((c) => l.startsWith(`${c} `)))).toEqual((await state(old)).structure);
    // The older, open grants also reach the table that 08 leaves behind. It has row level security and no policy, so nobody gets a row of it.
    const all = await permissions(db);
    expect(all.filter((p) => !p.startsWith('admin_actions'))).toEqual(await permissions(old));
    expect((await db.query(`select relrowsecurity s, (select count(*)::int from pg_policies where tablename = 'admin_actions') n from pg_class where relname = 'admin_actions'`)).rows).toEqual([{ s: true, n: 0 }]);
  } finally { await old.close(); await db.close(); }
}, 60_000);

it('only the known migrations exist, so the lists above are complete', () => { expect(migrationFiles()).toHaveLength(17); });

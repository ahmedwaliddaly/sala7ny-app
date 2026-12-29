-- Sala7ny: is this database closed the way it should be? Paste all of it into the SQL Editor after migration 17 and press Run.
-- It only reads. It changes nothing, shows no name, number, email or booking, and can run as often as you like.
-- Each line answers OK or PROBLEM. What to do with a PROBLEM is in docs/REHEARSAL.md.
-- For the developer: the lists below are the same as in tests/db/permissions.test.ts. tests/db/selfcheck.test.ts runs this file after every migration change.
with roles(r) as (values ('anon'), ('authenticated'), ('service_role')),
words as (select * from (values
  -- who, right, on what
  ('anon authenticated', 'select', 'brands car_models center_brands service_packages package_prices capacity_windows app_settings.support_whatsapp app_settings.support_phone centers.id centers.owner_id centers.name centers.name_ar centers.area centers.address centers.address_ar centers.lat centers.lng centers.phone centers.whatsapp centers.opens_at centers.closes_at centers.closed_days centers.response_hours centers.status centers.rating_avg centers.rating_count centers.created_at centers.closed_at'),
  ('authenticated', 'select', 'profiles capacity_blocks cars bookings booking_events extra_work service_records reviews admin_actions closed_centers'),
  ('authenticated', 'update', 'profiles.full_name profiles.phone profiles.lang package_prices capacity_windows cars.car_model_id cars.year cars.plate cars.current_mileage cars.nickname'),
  ('authenticated', 'insert update', 'service_packages.name service_packages.name_ar service_packages.kind service_packages.description service_packages.description_ar service_packages.duration_min service_packages.active'),
  ('authenticated', 'insert', 'service_packages.center_id package_prices capacity_windows capacity_blocks.center_id capacity_blocks.day capacity_blocks.win capacity_blocks.slots capacity_blocks.reason cars.owner_id cars.car_model_id cars.year cars.plate cars.current_mileage cars.nickname service_records.car_id service_records.title service_records.title_ar service_records.service_date service_records.mileage service_records.price_egp service_records.next_service_date service_records.next_service_km service_records.notes'),
  ('authenticated', 'delete', 'package_prices capacity_blocks'),
  ('anon authenticated', 'execute', 'public.center_reviews'),
  ('authenticated', 'execute', 'public.free_spots public.create_booking public.cancel_booking public.confirm_attendance public.accept_proposal public.decide_extra_work public.add_review public.center_respond public.advance_booking public.request_extra_work public.complete_booking public.center_plans public.admin_set_center_status public.archive_car public.archive_service public.center_reasons public.visit_details public.admin_find_customer public.admin_clear_no_shows public.admin_hide_review public.platform_stats public.billing_payments public.admin_record_payment public.admin_void_payment public.admin_set_plan public.admin_set_support public.create_center public.save_center public.center_customers public.center_numbers public.delete_my_account public.admin_close_center public.admin_messages'),
  -- The reading rules of the tables ask these four, so whoever reads a table needs them. The API does not offer the schema private, so nobody can call them from outside.
  ('authenticated', 'execute', 'private.is_admin private.owns_center private.was_customer_of private.has_account'),
  ('service_role', 'execute', 'public.take_messages public.message_to_send public.message_done'),
  ('anon authenticated service_role', 'usage', 'schema:public'), ('authenticated', 'usage', 'schema:private')
) w(who, what, things)),
expected as (select r, p || ' ' || thing as x from words, unnest(string_to_array(who, ' ')) r, unnest(string_to_array(what, ' ')) p, unnest(string_to_array(things, ' ')) thing),
tables as (select c.oid, relname::text as t, nspname::text as s, relkind, relrowsecurity from pg_class c join pg_namespace n on n.oid = relnamespace where nspname in ('public', 'private') and relkind in ('r', 'p', 'v', 'm', 'f')
  and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')),
functions as (select p.oid, proname::text as f, nspname::text as s, prosrc, prosecdef, proconfig from pg_proc p join pg_namespace n on n.oid = pronamespace where nspname in ('public', 'private')
  and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
-- What each role can really do, also through a right that everybody has
actual as (
  select r, p || ' ' || case s when 'public' then '' else s || '.' end || t as x from roles, tables, unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p where has_table_privilege(r, oid, p)
  union all select r, p || ' ' || case s when 'public' then '' else s || '.' end || t || '.' || attname from roles, tables, pg_attribute, unnest(array['select', 'insert', 'update', 'references']) p
    where attrelid = oid and attnum > 0 and not attisdropped and has_column_privilege(r, oid, attnum, p) and not has_table_privilege(r, oid, p)
  union all select r, 'execute ' || s || '.' || f from roles, functions where has_function_privilege(r, oid, 'execute')
  union all select r, p || ' sequence ' || relname from roles, pg_class c, unnest(array['usage', 'update']) p where relkind = 'S' and relnamespace::regnamespace::text in ('public', 'private') and has_sequence_privilege(r, c.oid, p)
  union all select r, p || ' schema:' || nspname from roles, pg_namespace n, unnest(array['usage', 'create']) p where nspname in ('public', 'private') and has_schema_privilege(r, n.oid, p)
),
differs as (
  select r, 'too much: ' || x as d from (select r, x from actual except select r, x from expected) a
  union all select r, 'missing: ' || x from (select r, x from expected except select r, x from actual) b
),
-- The jobs. Their table is only there when Cron is on, so it is read in this roundabout way.
jobs as (select case when to_regclass('cron.job') is not null then query_to_xml($q$select coalesce(string_agg(jobname || ' ' || schedule, ', ' order by jobname), '') as x from cron.job j where jobname like 'sala7ny-%' and coalesce(to_jsonb(j) ->> 'active', 'true') = 'true'$q$, false, true, '')::text end as x),
answers(n, question, trouble, help) as (
  select 1, 'Every table is there', (select string_agg(t, ', ') from unnest(string_to_array('public.admin_actions public.app_settings public.booking_events public.bookings public.brands public.capacity_blocks public.capacity_windows public.car_models public.cars public.center_billing public.center_brands public.center_payments public.centers public.closed_centers public.extra_work public.package_prices public.profiles public.reviews public.service_packages public.service_records private.messages', ' ')) t where to_regclass(t) is null), 'A migration is missing. Run the files in order'
  union all select 2, 'Row level security is on for every table', (select string_agg(t, ', ') from tables where s = 'public' and relkind in ('r', 'p') and not relrowsecurity), 'Tables without it'
  union all select 3, 'Signed-out visitors (anon) have only the rights we expect', (select string_agg(d, ', ' order by d) from differs where r = 'anon'), 'Different'
  union all select 4, 'Signed-in people (authenticated) have only the rights we expect', (select string_agg(d, ', ' order by d) from differs where r = 'authenticated'), 'Different'
  union all select 5, 'The secret key (service_role) can only send messages', (select string_agg(d, ', ' order by d) from differs where r = 'service_role'), 'Different'
  union all select 6, 'No private function can be run by them, except the four that the reading rules need', (select string_agg(distinct x, ', ') from actual where r in ('anon', 'authenticated') and x like 'execute private.%'
      and not (r = 'authenticated' and x in ('execute private.is_admin', 'execute private.owns_center', 'execute private.was_customer_of', 'execute private.has_account'))), 'Open'
  union all select 7, 'A table or function made later starts closed', (select string_agg(distinct defaclobjtype::text || ' ' || coalesce(nullif(a.grantee, 0)::regrole::text, 'everybody'), ', ') from pg_default_acl, aclexplode(defaclacl) a
      where defaclrole = current_user::regrole and defaclnamespace in (0, 'public'::regnamespace, 'private'::regnamespace) and (a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated', 'service_role'))), 'Open'
  union all select 8, 'Every function has a fixed search path', (select string_agg(f, ', ') from functions where not coalesce(proconfig::text like '%search_path=%', false)), 'Without it'
  union all select 9, 'An admin needs the second step (aal2)', (select case when count(*) <> 1 or not bool_and(regexp_replace(prosrc, '\s', '', 'g') like 'selectcoalesce(auth.jwt()->>''aal''=''aal2'',false)andexists(%') then 'private.is_admin' end from functions where f = 'is_admin'), 'Migration 17 is missing or was changed'
  union all select 10, 'Every admin function asks whether it is an admin', (select string_agg(f, ', ') from functions where s = 'public' and (f like 'admin\_%' or f = 'platform_stats') and prosrc !~ 'private\.is_admin\(\)'), 'It does not ask'
  union all select 11, 'A new sign-up gets a profile', (select 'trigger on auth.users' where not exists (select 1 from pg_trigger where tgrelid = to_regclass('auth.users') and tgfoid = to_regproc('private.handle_new_user') and tgenabled <> 'D')), 'Missing'
  union all select 12, 'The brands and car models are there', (select case when b < 13 or m < 44 then b || ' brands, ' || m || ' models' end from (select (select count(*) from public.brands) b, (select count(*) from public.car_models) m) c), 'Run migration 03 again only if both are 0'
  union all select 13, 'The four jobs are scheduled', (select case when x is null then 'Cron is off' when x not like '%sala7ny-daily */15 * * * *, sala7ny-expire */5 * * * *, sala7ny-send * * * * *, sala7ny-timed */5 * * * *%' then 'not all four' end from jobs), 'Turn on Cron, then run: select private.schedule_jobs();'
  union all select 14, 'The database can call the function that sends emails (pg_net)', (select 'pg_net is off' where not exists (select 1 from pg_extension where extname = 'pg_net')), 'Turn it on under Database > Extensions'
)
select n as "#", question as "Question", case when trouble is null then 'OK' else 'PROBLEM' end as "Answer", case when trouble is not null then help || ': ' || left(trouble, 600) else '' end as "What" from answers order by n;

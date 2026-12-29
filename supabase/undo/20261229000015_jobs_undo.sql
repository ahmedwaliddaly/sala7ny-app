-- Undoes supabase/migrations/20261229000015_jobs.sql: nothing runs by itself, and the number of a customer can be emptied again.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Then remove 15 from supabase_migrations.schema_migrations if the CLI ran it. Undo 16 first.
--
-- WHAT IT CANNOT UNDO
-- Requests that expired and visits that were closed stay so. Overdue requests go on counting as expired in the app, as before 15.
begin;

do $$
begin
  if to_regclass('cron.job') is not null then execute $q$select cron.unschedule(jobname) from cron.job where jobname in ('sala7ny-expire', 'sala7ny-daily')$q$; end if;
end $$;
drop function private.schedule_jobs();
drop function private.run_daily();
drop function private.clean_job_log();
drop function private.close_past_blocked();
drop function private.first_today(text, time);
drop table private.job_days;

create or replace function private.check_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.full_name is distinct from old.full_name then
    new.full_name := private.clean_name(new.full_name);
    if coalesce(new.full_name, '') = '' then raise exception 'Enter a name'; end if;
  end if;
  if new.phone is distinct from old.phone and new.phone is not null then
    new.phone := private.normalize_mobile(new.phone);
    if new.phone is null then raise exception 'Enter an Egyptian mobile number, like 010 1234 5678'; end if;
  end if;
  return new;
end $$;

commit;

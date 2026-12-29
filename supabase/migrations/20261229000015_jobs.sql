-- Sala7ny 15: the number of a customer with an open booking, and the jobs that run by themselves (docs/DATABASE-PLAN.md, batch 8).
-- The jobs need pg_cron: Integrations > Cron in Supabase. WITHOUT IT THIS FILE STILL RUNS, AND NOTHING IS SCHEDULED. It says so in a warning.
-- After turning it on, or to see how it stands, run: select private.schedule_jobs();
-- pg_cron counts in UTC and Cairo has summer time. So a job runs often, and the function decides by the clock in Cairo.
-- One transaction: if anything fails, nothing of it stays. The app from before keeps working with it.
-- To undo it, run supabase/undo/20261229000015_jobs_undo.sql.
begin;

-- ---------- 1. The number stays while a booking is open ----------
-- As in 06. create_booking asks for a number, and until now it could be emptied a minute later.
-- Both take the row of the profile first, so one waits for the other and then sees what it did.
create or replace function private.check_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.full_name is distinct from old.full_name then
    new.full_name := private.clean_name(new.full_name);
    if coalesce(new.full_name, '') = '' then raise exception 'Enter a name'; end if;
  end if;
  if new.phone is distinct from old.phone then
    if coalesce(private.clean_name(new.phone), '') = ''
       and exists (select 1 from public.bookings where customer_id = old.id and private.is_open(status, expires_at, private.clock())) then
      raise exception 'You have an open booking, so the center needs your number. You can change it, but not remove it';
    end if;
    if new.phone is not null then
      new.phone := private.normalize_mobile(new.phone);
      if new.phone is null then raise exception 'Enter an Egyptian mobile number, like 010 1234 5678'; end if;
    end if;
  end if;
  return new;
end $$;

-- ---------- 2. Once a day ----------
-- The last day in Cairo on which a job did its work. The row is locked until the work is saved, so two runs at once are one run, and work that failed is tried again.
create table private.job_days (
  job text primary key,
  day date not null
);
alter table private.job_days enable row level security;
revoke all on private.job_days from public, anon, authenticated, service_role;

-- True for the first run of a day in Cairo, from that time on. A job that was off for some days does today's work once, not one run for each day.
create function private.first_today(p_job text, p_from time) returns boolean
language plpgsql set search_path = '' as $$
declare v_now timestamp := private.clock() at time zone 'Africa/Cairo';
begin
  if v_now::time < p_from then return false; end if;
  insert into private.job_days as d (job, day) values (p_job, v_now::date) on conflict (job) do update set day = excluded.day where d.day < excluded.day;
  return found;
end $$;

-- Confirmed visits at a center that is not approved, once their time has passed. Nobody gets a missed visit for them.
-- It never waits for anybody: what somebody else holds is left for tomorrow. So it cannot stand in the way of a person, and two jobs cannot wait for each other.
create function private.close_past_blocked() returns int
language plpgsql set search_path = '' as $$
declare v_center uuid; v_ids uuid[]; v_now timestamptz; n int; v_all int := 0;
begin
  for v_center in select distinct c.id from public.centers c join public.bookings b on b.center_id = c.id where c.status <> 'approved' and b.status = 'confirmed' order by c.id loop
    perform 1 from public.centers where id = v_center and status <> 'approved' for share skip locked;
    continue when not found;
    select array_agg(x.id) into v_ids from (select id from public.bookings where center_id = v_center and status = 'confirmed' order by id for no key update skip locked) x;
    v_now := private.clock();
    with x as (update public.bookings set status = 'cancelled' where id = any (v_ids) and v_now >= ends_at returning id)
    , e as (insert into public.booking_events (booking_id, status, note, actor, created_at) select id, 'cancelled', 'Closed: the center was not available', 'admin', v_now from x)
    select count(*) into n from x;
    v_all := v_all + n;
  end loop;
  return v_all;
end $$;

-- pg_cron writes one line for every run and never removes one.
create function private.clean_job_log() returns void
language plpgsql set search_path = '' as $$
begin
  if to_regclass('cron.job_run_details') is not null then execute $q$delete from cron.job_run_details where end_time < now() - interval '7 days'$q$; end if;
exception when others then raise warning 'Sala7ny: the log of pg_cron was not cleaned (%)', sqlstate;
end $$;

-- From 3:30 in the night: that time exists once on every day, also when the clock changes.
create function private.run_daily() returns text
language plpgsql set search_path = '' as $$
declare n int;
begin
  if not private.first_today('daily', '03:30') then return 'nothing to do'; end if;
  n := private.close_past_blocked();
  perform private.clean_job_log();
  return n || ' past visits closed';
end $$;

-- ---------- 3. The schedule ----------
-- Again and again is fine: a job with the same name is replaced.
create function private.schedule_jobs() returns text
language plpgsql set search_path = '' as $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is null then
    return 'NOTHING IS SCHEDULED, because pg_cron is off. Turn on Integrations > Cron, then run: select private.schedule_jobs();';
  end if;
  perform cron.schedule('sala7ny-expire', '*/5 * * * *', 'select private.expire_requests()');
  perform cron.schedule('sala7ny-daily', '*/15 * * * *', 'select private.run_daily()');
  return 'Scheduled: sala7ny-expire every 5 minutes, sala7ny-daily every 15 minutes';
end $$;

revoke all on function private.first_today(text, time), private.close_past_blocked(), private.clean_job_log(), private.run_daily(), private.schedule_jobs() from public, anon, authenticated, service_role;

do $$ begin raise warning 'Sala7ny: %', private.schedule_jobs(); end $$;

commit;

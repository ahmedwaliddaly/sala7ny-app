-- Undoes supabase/migrations/20261229000016_messages.sql: no message is written or sent any more.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Then remove 16 from supabase_migrations.schema_migrations if the CLI ran it. Use it together with the app from before it: the new one saves the language and shows the messages on the admin page.
-- Delete the function send-messages in Supabase too. Without the database it can do nothing.
--
-- WHAT IT CANNOT UNDO
-- Emails that were sent. Messages that still waited are lost: nobody gets them. The language of each person is lost, and everybody starts again with Arabic.
begin;

do $$
begin
  if to_regclass('cron.job') is not null then execute $q$select cron.unschedule(jobname) from cron.job where jobname in ('sala7ny-timed', 'sala7ny-send')$q$; end if;
end $$;
drop trigger profiles_messages on public.profiles;
drop trigger booking_events_message on public.booking_events;
drop trigger extra_work_message on public.extra_work;
drop trigger centers_message on public.centers;
drop function public.take_messages(text), public.message_to_send(bigint, uuid), public.message_done(bigint, uuid, text, text, int), public.admin_messages(),
  private.forget_messages(), private.event_message(), private.extra_message(), private.center_message(), private.queue_timed(), private.queue(text, uuid, timestamptz, uuid, uuid, uuid, date, boolean, text),
  private.message_content(private.messages), private.last_summary(uuid), private.not_sent(timestamptz), private.overdue_centers(), private.period_end(uuid), private.set_sender(text), private.start_sending(), private.mark_late();
drop table private.messages, private.sender;

create or replace function private.run_daily() returns text
language plpgsql set search_path = '' as $$
declare n int;
begin
  if not private.first_today('daily', '03:30') then return 'nothing to do'; end if;
  n := private.close_past_blocked();
  perform private.clean_job_log();
  return n || ' past visits closed';
end $$;
create or replace function private.schedule_jobs() returns text
language plpgsql set search_path = '' as $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is null then
    return 'NOTHING IS SCHEDULED, because pg_cron is off. Turn on Integrations > Cron, then run: select private.schedule_jobs();';
  end if;
  perform cron.schedule('sala7ny-expire', '*/5 * * * *', 'select private.expire_requests()');
  perform cron.schedule('sala7ny-daily', '*/15 * * * *', 'select private.run_daily()');
  return 'Scheduled: sala7ny-expire every 5 minutes, sala7ny-daily every 15 minutes';
end $$;

grant select on public.bookings, public.profiles, public.centers, public.service_packages, public.cars, public.car_models, public.brands to service_role;
alter table public.profiles drop column lang;

commit;

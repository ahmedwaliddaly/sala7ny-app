-- Sala7ny 16: messages (docs/DATABASE-PLAN.md, batch 8). An outbox that the database fills, and what the function send-messages may do with it.
-- Whatever happens to a booking writes its message in the same transaction. A mistake while writing one is caught: the booking goes on, and the database log says so.
-- Nothing here holds a name, a number, an email or a text of a person: only ids. The address and the words are read in the moment of sending.
-- Nothing is sent before the function has an address (private.set_sender) and an email provider. Until then messages wait, and become "late".
-- One transaction: if anything fails, nothing of it stays. The app from before keeps working with it. The new app needs it, because it saves the language.
-- To undo it, run supabase/undo/20261229000016_messages_undo.sql.
--
-- LOCK ORDER, after the six steps at the top of 08: a message comes last. Whoever sends takes the profile first ("for key share") and then the message, and nothing after that.
-- So a deletion that has started is waited for, and one that starts later waits for that moment only.
begin;

-- ---------- 1. The language of a person ----------
alter table public.profiles add column lang text not null default 'ar' constraint profiles_lang check (lang in ('ar', 'en'));
grant update (lang) on public.profiles to authenticated;

-- ---------- 2. The outbox ----------
-- In "private": the API does not show this schema.
create table private.messages (
  id           bigint generated always as identity primary key,
  kind         text not null constraint messages_kind check (kind in (
    'new_request', 'customer_cancelled', 'new_time_accepted', 'extra_answered', 'center_approved', 'center_rejected', 'center_suspended', 'period_ends',
    'accepted', 'declined', 'new_time', 'request_expired', 'extra_waiting', 'visit_tomorrow', 'center_gone', 'center_waiting', 'admin_summary')),
  channel      text not null default 'email' constraint messages_channel check (channel in ('email', 'push')), -- push: later, from the same outbox
  account_id   uuid not null,      -- no foreign key: it would wait for a deletion while a booking is held, and the deletion waits for that booking. forget_messages takes its place
  booking_id   uuid references public.bookings(id) on delete cascade,
  extra_id     uuid references public.extra_work(id) on delete cascade,
  center_id    uuid references public.centers(id) on delete cascade,
  about_day    date,               -- the day the message is about, when that can change
  once         text unique,        -- made of ids: a message that must never be written twice
  urgent       boolean not null default false,
  created_at   timestamptz not null,
  useful_until timestamptz not null,
  next_try_at  timestamptz not null,
  -- waiting, sending (somebody has it until lease_until), sent, dropped (no longer true), late (no longer useful), failed
  status       text not null default 'waiting' constraint messages_status check (status in ('waiting', 'sending', 'sent', 'dropped', 'late', 'failed')),
  attempts     smallint not null default 0,
  lease        uuid,
  lease_until  timestamptz,
  problem      text constraint messages_problem check (problem ~ '^[a-z0-9_]{1,40}$'), -- a code, so an address can never end up here
  done_at      timestamptz,
  constraint messages_done check ((done_at is null) = (status in ('waiting', 'sending')))
);
create index messages_open on private.messages (urgent desc, id) where status in ('waiting', 'sending');
create index messages_account on private.messages (account_id);
create index messages_booking on private.messages (booking_id);
create index messages_done on private.messages (done_at) where done_at is not null;
-- Where the function is, and the ticket of the last start. Only a fingerprint of the ticket is kept.
create table private.sender (
  id           boolean primary key default true constraint sender_one_row check (id),
  url          text constraint sender_url check (url ~ '^https://[a-z0-9.-]+/functions/v1/send-messages$'),
  ticket       bytea,
  ticket_until timestamptz,
  started_at   timestamptz,
  answered_at  timestamptz
);
insert into private.sender default values;
alter table private.messages enable row level security;
alter table private.sender enable row level security;
revoke all on private.messages, private.sender from public, anon, authenticated, service_role;
-- 04 let the secret key read these tables for the job that sends messages. It needs three functions instead, and no table.
revoke select on public.bookings, public.profiles, public.centers, public.service_packages, public.cars, public.car_models, public.brands from service_role;

-- A person who is gone leaves no message behind, sent or not. Also for admin_close_center and forget_stranger.
create function private.forget_messages() returns trigger
language plpgsql security definer set search_path = '' as $$
begin delete from private.messages where account_id = old.id; return null; end $$;
create trigger profiles_messages after delete on public.profiles for each row execute function private.forget_messages();

-- ---------- 3. Writing ----------
-- What is no longer useful is not written at all, so a job that was off for days does not send old news.
-- An older one of the same kind that still waits is replaced: the newest says everything.
create function private.queue(p_kind text, p_account uuid, p_until timestamptz, p_booking uuid default null, p_extra uuid default null, p_center uuid default null, p_day date default null, p_urgent boolean default false, p_once text default null) returns void
language plpgsql set search_path = '' as $$
declare v_now timestamptz := private.clock();
begin
  if p_account is null or p_until is null or p_until <= v_now then return; end if;
  if p_once is null then
    update private.messages set status = 'dropped', problem = 'replaced', done_at = v_now
     where account_id = p_account and kind = p_kind and status = 'waiting' and (booking_id, extra_id, center_id) is not distinct from (p_booking, p_extra, p_center);
  end if;
  insert into private.messages (kind, account_id, booking_id, extra_id, center_id, about_day, once, urgent, created_at, useful_until, next_try_at)
    values (p_kind, p_account, p_booking, p_extra, p_center, p_day, p_once, p_urgent, v_now, p_until, v_now) on conflict (once) do nothing;
end $$;

-- Every step of a booking is one line in its timeline, so this one place sees them all. The rows are read as they are now: only what the event says decides.
create function private.event_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; c public.centers;
begin
  select * into b from public.bookings where id = new.booking_id;
  select * into c from public.centers where id = b.center_id;
  if new.status = 'requested' and new.actor = 'customer' then perform private.queue('new_request', c.owner_id, b.expires_at, b.id, p_urgent => true);
  elsif new.status = 'requested' and new.actor = 'center' then perform private.queue('new_time', b.customer_id, b.expires_at, b.id, p_day => b.proposed_day);
  elsif new.status = 'confirmed' and new.actor = 'center' then perform private.queue('accepted', b.customer_id, b.ends_at, b.id);
  elsif new.status = 'confirmed' and new.actor = 'customer' then perform private.queue('new_time_accepted', c.owner_id, b.ends_at, b.id);
  elsif new.status = 'rejected' and new.actor = 'center' then perform private.queue('declined', b.customer_id, new.created_at + interval '24 hours', b.id);
  elsif new.status = 'expired' then perform private.queue('request_expired', b.customer_id, new.created_at + interval '24 hours', b.id);
  elsif new.status = 'cancelled' and new.actor = 'customer' then perform private.queue('customer_cancelled', c.owner_id, b.ends_at, b.id); -- closing a visit of days ago is no news
  elsif new.status in ('rejected', 'cancelled') and new.actor = 'admin' then perform private.queue('center_gone', b.customer_id, b.ends_at, b.id); -- the daily job closes only what is over
  end if;
  return null;
exception when others then
  raise warning 'Sala7ny: a message was not written (event %, %)', new.id, sqlstate;
  return null;
end $$;
create trigger booking_events_message after insert on public.booking_events for each row execute function private.event_message();

create function private.extra_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_until timestamptz := private.clock() + interval '24 hours';
begin
  select * into b from public.bookings where id = new.booking_id;
  if tg_op = 'INSERT' then perform private.queue('extra_waiting', b.customer_id, v_until, b.id, new.id, p_urgent => true);
  elsif old.status = 'pending' and new.status <> 'pending' then perform private.queue('extra_answered', (select owner_id from public.centers where id = b.center_id), v_until, b.id, new.id);
  end if;
  return null;
exception when others then
  raise warning 'Sala7ny: a message was not written (extra work, %)', sqlstate;
  return null;
end $$;
create trigger extra_work_message after insert or update of status on public.extra_work for each row execute function private.extra_message();

create function private.center_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then perform private.queue('center_waiting', id, private.clock() + interval '7 days', p_center => new.id) from public.profiles where role = 'admin'; end if;
  elsif new.status <> old.status then
    perform private.queue('center_' || new.status, new.owner_id, private.clock() + interval '3 days', p_center => new.id);
    -- A confirmed visit stays in the list of the customer, who decides. But it cannot go ahead, so they hear it now.
    if new.status = 'suspended' then perform private.queue('center_gone', customer_id, ends_at, id) from public.bookings where center_id = new.id and status = 'confirmed' order by id; end if;
  end if;
  return null;
exception when others then
  raise warning 'Sala7ny: a message was not written (center, %)', sqlstate;
  return null;
end $$;
create trigger centers_message after insert or update of status on public.centers for each row execute function private.center_message();

-- ---------- 4. Messages of the clock ----------
-- The last day that is free or paid for. The same as billing() in src/lib/logic.ts. Null: the free plan, or the trial has not started.
create function private.period_end(p_center uuid) returns date
language sql stable set search_path = '' as $$
  select case when b.plan <> 'free' then greatest(b.trial_ends_on, case when b.trial_ends_on is not null then private.paid_until(b.trial_ends_on, p.f, p.t, private.cairo_day(private.clock())) end) end
    from public.center_billing b cross join lateral (select coalesce(array_agg(covers_from), '{}') f, coalesce(array_agg(covers_to), '{}') t from public.center_payments where center_id = b.center_id and voided_at is null) p
   where b.center_id = p_center;
$$;
create function private.overdue_centers() returns int
language sql stable set search_path = '' as $$
  select count(*)::int from public.centers where status = 'approved' and private.period_end(id) < private.cairo_day(private.clock());
$$;
-- What never reached anybody, since that moment. A message that was no longer true is not one of them.
create function private.not_sent(p_since timestamptz) returns int
language sql stable set search_path = '' as $$ select count(*)::int from private.messages where status in ('failed', 'late') and done_at > p_since and kind <> 'admin_summary' $$;
create function private.last_summary(p_admin uuid) returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce((select max(done_at) from private.messages where account_id = p_admin and kind = 'admin_summary' and status = 'sent'), private.clock() - interval '30 days');
$$;

-- Runs every 5 minutes. "once" makes sure that nobody hears the same thing twice, however often it runs and whatever the clock does.
create function private.queue_timed() returns void
language plpgsql set search_path = '' as $$
declare v_now timestamptz := private.clock(); v_local timestamp := v_now at time zone 'Africa/Cairo'; v_day date := v_local::date; v_midnight timestamptz := private.cairo_moment(v_day + 1, interval '0'); v_six timestamptz := private.cairo_moment(v_day, interval '18 hours');
begin
  -- 6 PM: the visits of tomorrow. Not the ones that were accepted after 6: that message has just said it.
  if v_now >= v_six then
    perform private.queue('visit_tomorrow', b.customer_id, v_midnight, b.id, p_day => b.day, p_once => 'visit_tomorrow:' || b.id || ':' || b.day)
      from public.bookings b join public.centers c on c.id = b.center_id
     where b.day = v_day + 1 and b.status = 'confirmed' and c.status = 'approved' and b.confirmed_at < v_six
       and not exists (select 1 from private.messages m where m.once = 'visit_tomorrow:' || b.id || ':' || b.day);
  end if;
  -- From 10 in the morning. After a pause it says the true number of days that are left, and never two for the same date.
  if v_local::time >= '10:00' then
    perform private.queue('period_ends', x.owner_id, private.cairo_moment(x.ends + 1, interval '0'), p_center => x.id, p_day => x.ends, p_once => 'period_ends:' || x.id || ':' || x.ends)
      from (select id, owner_id, private.period_end(id) ends from public.centers where status = 'approved') x
     where x.ends between v_day and v_day + 7 and not exists (select 1 from private.messages m where m.once = 'period_ends:' || x.id || ':' || x.ends);
    perform private.queue('admin_summary', p.id, v_midnight, p_day => v_day, p_once => 'admin_summary:' || p.id || ':' || v_day)
      from public.profiles p where p.role = 'admin' and (private.overdue_centers() > 0 or private.not_sent(private.last_summary(p.id)) > 0)
       and not exists (select 1 from private.messages m where m.once = 'admin_summary:' || p.id || ':' || v_day);
  end if;
end $$;

-- As in 15. New: finished messages are deleted after 30 days.
create or replace function private.run_daily() returns text
language plpgsql set search_path = '' as $$
declare n int;
begin
  if not private.first_today('daily', '03:30') then return 'nothing to do'; end if;
  n := private.close_past_blocked();
  delete from private.messages where done_at < private.clock() - interval '30 days';
  perform private.clean_job_log();
  return n || ' past visits closed';
end $$;

-- ---------- 5. Is it still true, and what does it say ----------
-- Null: send nothing. Otherwise what the email needs, and no more. No customer's name, number, plate or note, for nobody.
create function private.message_content(m private.messages) returns jsonb
language plpgsql stable set search_path = '' as $$
declare b public.bookings; c public.centers; x public.extra_work; v_role public.user_role; v_now timestamptz := private.clock(); v_ok boolean := false; v_more jsonb := '{}';
begin
  select role into v_role from public.profiles where id = m.account_id;
  if m.booking_id is not null then
    select * into b from public.bookings where id = m.booking_id;
    select * into c from public.centers where id = b.center_id;
    if m.extra_id is not null then select * into x from public.extra_work where id = m.extra_id; end if;
  elsif m.center_id is not null then select * into c from public.centers where id = m.center_id;
  end if;
  -- Still the person that it is for
  if m.kind in ('center_waiting', 'admin_summary') then if v_role is distinct from 'admin' then return null; end if;
  elsif m.kind in ('accepted', 'declined', 'new_time', 'request_expired', 'extra_waiting', 'visit_tomorrow', 'center_gone') then if b.customer_id is distinct from m.account_id then return null; end if;
  elsif c.owner_id is distinct from m.account_id then return null;
  end if;

  v_ok := case m.kind
    when 'new_request' then b.status = 'requested' and b.proposed_day is null and not private.is_overdue(b.status, b.expires_at, v_now) and c.status = 'approved'
    -- Not when the center never heard of this request
    when 'customer_cancelled' then b.status = 'cancelled' and c.status = 'approved' and (exists (select 1 from public.booking_events where booking_id = b.id and actor = 'center')
      or exists (select 1 from private.messages where booking_id = b.id and kind = 'new_request' and attempts > 0)) -- also when its answer got lost
    when 'new_time_accepted' then b.status = 'confirmed' and b.confirmed_by = 'customer' and c.status = 'approved'
    when 'extra_answered' then x.status <> 'pending' and b.status in ('arrived', 'in_progress')
    when 'accepted' then b.status = 'confirmed' and b.confirmed_by = 'center' and c.status = 'approved'
    when 'declined' then b.status = 'rejected'
    when 'new_time' then b.status = 'requested' and b.proposed_day = m.about_day and not private.is_overdue(b.status, b.expires_at, v_now) and c.status = 'approved'
    when 'request_expired' then b.status = 'expired'
    when 'extra_waiting' then x.status = 'pending' and b.status in ('arrived', 'in_progress')
    when 'visit_tomorrow' then b.status = 'confirmed' and c.status = 'approved' and b.day = m.about_day and b.day = private.cairo_day(v_now) + 1
    when 'center_gone' then b.status in ('rejected', 'cancelled') and exists (select 1 from public.booking_events where booking_id = b.id and status = b.status and actor = 'admin')
      or private.is_blocked(b.status, c.status)
    when 'center_approved' then c.status = 'approved'
    when 'center_rejected' then c.status = 'rejected' and c.closed_at is null
    when 'center_suspended' then c.status = 'suspended' and c.closed_at is null
    when 'period_ends' then c.status = 'approved' and private.period_end(c.id) = m.about_day
    when 'center_waiting' then c.status = 'pending' and c.closed_at is null
    when 'admin_summary' then true
  end;
  if v_ok is not true then return null; end if;

  if m.kind = 'admin_summary' then
    v_more := jsonb_build_object('overdue', private.overdue_centers(), 'not_sent', private.not_sent(private.last_summary(m.account_id)));
    if (v_more ->> 'overdue')::int = 0 and (v_more ->> 'not_sent')::int = 0 then return null; end if;
  elsif m.kind = 'period_ends' then
    v_more := jsonb_build_object('day', m.about_day, 'trial', (select trial_ends_on = m.about_day from public.center_billing where center_id = c.id));
  elsif m.booking_id is not null then
    v_more := jsonb_build_object('booking', b.id, 'day', b.day, 'win', b.win, 'service', (select jsonb_build_object('name', coalesce(b.service_name, p.name), 'name_ar', case when b.service_name is null then p.name_ar else b.service_name_ar end) from public.service_packages p where p.id = b.package_id),
      'car', (select jsonb_build_object('brand', r.name, 'brand_ar', r.name_ar, 'model', o.name, 'year', k.year) from public.cars k join public.car_models o on o.id = k.car_model_id join public.brands r on r.id = o.brand_id where k.id = b.car_id and k.archived_at is null))
      || case when m.kind in ('new_request', 'new_time') then jsonb_build_object('deadline', b.expires_at) else '{}' end
      || case when m.kind = 'new_time' then jsonb_build_object('new_day', b.proposed_day, 'new_win', b.proposed_win) else '{}' end
      || case when m.kind = 'request_expired' then jsonb_build_object('customer_late', b.proposed_day is not null) else '{}' end
      || case when m.kind = 'center_gone' then jsonb_build_object('open', b.status = 'confirmed') else '{}' end
      || case when m.extra_id is not null then jsonb_build_object('work', x.description, 'price', x.price_egp, 'yes', x.status = 'approved') else '{}' end;
  end if;
  return v_more || case when c.id is not null then jsonb_build_object('center', jsonb_build_object('name', c.name, 'name_ar', c.name_ar)) else '{}' end;
end $$;

-- ---------- 6. Starting the function ----------
-- The address is not a secret. Run it in the SQL editor: select private.set_sender('https://YOUR-PROJECT.supabase.co/functions/v1/send-messages'); With null, sending stops.
create function private.set_sender(p_url text) returns text
language plpgsql set search_path = '' as $$
begin
  update private.sender set url = p_url, ticket = null, ticket_until = null;
  return coalesce('Messages go through ' || p_url, 'Nothing is sent. Messages wait');
end $$;

create function private.mark_late() returns void
language plpgsql set search_path = '' as $$
declare v_now timestamptz := private.clock();
begin
  update private.messages set status = 'late', done_at = v_now, lease = null
   where id in (select id from private.messages where useful_until <= v_now and (status = 'waiting' or (status = 'sending' and lease_until <= v_now)) order by id for update skip locked);
end $$;

-- Every minute. It proves to the function that the database started it with a ticket: made now, for one use, good for 2 minutes. Only its fingerprint is saved here.
-- pg_net keeps what it sends in a table until it is sent. A used or old ticket opens nothing, and a secret key would.
create function private.start_sending() returns text
language plpgsql set search_path = '' as $$
declare v_now timestamptz := private.clock(); v_ticket text; v_url text;
begin
  perform private.mark_late();
  select url into v_url from private.sender;
  if v_url is null then return 'no address yet: select private.set_sender(...)'; end if;
  if not exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where n.nspname = 'net' and p.proname = 'http_post') then return 'pg_net is off'; end if;
  if not exists (select 1 from private.messages where (status = 'waiting' and next_try_at <= v_now) or (status = 'sending' and lease_until <= v_now)) then return 'nothing to send'; end if;
  v_ticket := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  update private.sender set ticket = sha256(convert_to(v_ticket, 'UTF8')), ticket_until = v_now + interval '2 minutes', started_at = v_now;
  perform net.http_post(url => v_url, body => '{}'::jsonb, headers => jsonb_build_object('Content-Type', 'application/json', 'x-sala7ny-ticket', v_ticket), timeout_milliseconds => 60000);
  return 'started';
end $$;

-- ---------- 7. What the function may do ----------
-- Only these three, only with the secret key, and the first one only with a ticket.
-- Two runs at once never get the same message: what one of them holds, the other skips.
create function public.take_messages(p_ticket text) returns table (id bigint, lease uuid)
language plpgsql security definer set search_path = '' as $$
declare v_now timestamptz := private.clock(); v_ids bigint[];
begin
  update private.sender s set ticket = null, answered_at = v_now where s.ticket = sha256(convert_to(p_ticket, 'UTF8')) and s.ticket_until > v_now;
  if not found then raise exception 'Not allowed'; end if;
  perform private.mark_late();
  select array_agg(x.id) into v_ids from (select m.id from private.messages m where (m.status = 'waiting' and m.next_try_at <= v_now) or (m.status = 'sending' and m.lease_until <= v_now)
    order by m.urgent desc, m.id limit 20 for update skip locked) x;
  -- Somebody had it and never came back, for the fifth time
  update private.messages m set status = 'failed', problem = 'no_report', done_at = v_now, lease = null where m.id = any (v_ids) and m.attempts >= 5;
  return query with t as (update private.messages m set status = 'sending', lease = gen_random_uuid(), lease_until = v_now + interval '3 minutes' where m.id = any (v_ids) and m.attempts < 5 returning m.id, m.lease, m.urgent)
    select t.id, t.lease from t order by t.urgent desc, t.id;
end $$;

-- Right before sending: is this person still here, and is it still true? Null: send nothing.
create function public.message_to_send(p_id bigint, p_lease uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m private.messages; v_who uuid; v_lang text; v_email text; v_now timestamptz; v_content jsonb; v_end text; v_why text;
begin
  select account_id into v_who from private.messages where id = p_id and lease = p_lease and status = 'sending';
  if v_who is null then return null; end if;
  select lang into v_lang from public.profiles where id = v_who for key share; -- waits for a deletion that has started
  select * into m from private.messages where id = p_id and lease = p_lease and status = 'sending' for update;
  v_now := private.clock();
  if m.id is null or m.lease_until <= v_now then return null; end if;
  v_content := case when v_lang is not null then private.message_content(m) end;
  select email into v_email from auth.users where id = v_who;
  if m.useful_until <= v_now then v_end := 'late';
  elsif v_content is null then v_end := 'dropped'; v_why := 'not_true';
  elsif coalesce(v_email, '') = '' then v_end := 'failed'; v_why := 'no_address';
  end if;
  if v_end is not null then update private.messages set status = v_end, problem = v_why, done_at = v_now, lease = null where id = p_id; return null; end if;
  update private.messages set attempts = attempts + 1 where id = p_id;
  return jsonb_build_object('kind', m.kind, 'lang', v_lang, 'to', v_email, 'key', 'sala7ny-message-' || m.id, 'data', v_content);
end $$;

-- sent. refused: this address will never work. later: try again after 1, 5, 20 and 60 minutes, or later when the provider asks for it. back: nobody tried it.
create function public.message_done(p_id bigint, p_lease uuid, p_result text, p_problem text default null, p_wait int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare m private.messages; v_now timestamptz; v_why text := case when p_problem is not null then coalesce(substring(p_problem from '^[a-z0-9_]{1,40}$'), 'other') end;
begin
  if p_result is null or p_result not in ('sent', 'refused', 'later', 'back') then raise exception 'Unknown action'; end if;
  select * into m from private.messages where id = p_id and lease = p_lease and status = 'sending' for update;
  if m.id is null then return; end if; -- the person is gone, or it took too long and somebody else has it
  v_now := private.clock();
  update private.messages set lease = null, lease_until = null, problem = v_why,
      status = case when p_result = 'sent' then 'sent' when p_result = 'refused' or (p_result = 'later' and m.attempts >= 5) then 'failed' else 'waiting' end,
      done_at = case when p_result in ('sent', 'refused') or (p_result = 'later' and m.attempts >= 5) then v_now end,
      next_try_at = case p_result when 'later' then v_now + greatest(make_interval(mins => (array[1, 5, 20, 60, 60])[greatest(m.attempts, 1)]), make_interval(secs => least(greatest(coalesce(p_wait, 0), 0), 3600)))
        when 'back' then v_now + interval '1 minute' else next_try_at end
   where id = p_id;
end $$;

-- For the admin page: numbers only.
create function public.admin_messages() returns table (waiting int, oldest timestamptz, not_sent int, last_sent timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  return query select (count(*) filter (where m.done_at is null))::int, min(m.created_at) filter (where m.done_at is null), private.not_sent(private.clock() - interval '7 days'), max(m.done_at) filter (where m.status = 'sent') from private.messages m;
end $$;

-- ---------- 8. The schedule ----------
create or replace function private.schedule_jobs() returns text
language plpgsql set search_path = '' as $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is null then
    return 'NOTHING IS SCHEDULED, because pg_cron is off. Turn on Integrations > Cron, then run: select private.schedule_jobs();';
  end if;
  perform cron.schedule('sala7ny-expire', '*/5 * * * *', 'select private.expire_requests()');
  perform cron.schedule('sala7ny-daily', '*/15 * * * *', 'select private.run_daily()');
  perform cron.schedule('sala7ny-timed', '*/5 * * * *', 'select private.queue_timed()');
  perform cron.schedule('sala7ny-send', '* * * * *', 'select private.start_sending()');
  return 'Scheduled: sala7ny-expire and sala7ny-timed every 5 minutes, sala7ny-daily every 15 minutes, sala7ny-send every minute';
end $$;

revoke all on function private.forget_messages(), private.queue(text, uuid, timestamptz, uuid, uuid, uuid, date, boolean, text), private.event_message(), private.extra_message(), private.center_message(),
  private.period_end(uuid), private.overdue_centers(), private.not_sent(timestamptz), private.last_summary(uuid), private.queue_timed(), private.message_content(private.messages), private.set_sender(text), private.mark_late(), private.start_sending(),
  public.take_messages(text), public.message_to_send(bigint, uuid), public.message_done(bigint, uuid, text, text, int), public.admin_messages() from public, anon, authenticated, service_role;
grant execute on function public.take_messages(text), public.message_to_send(bigint, uuid), public.message_done(bigint, uuid, text, text, int) to service_role;
grant execute on function public.admin_messages() to authenticated;

do $$ begin raise warning 'Sala7ny: %', private.schedule_jobs(); end $$;

commit;

-- Sala7ny 08: what the status of a center means, missed visits, what a center sees of a customer, hidden reviews, and a record of what admins did
-- (docs/DATABASE-PLAN.md, sections F.3 and F.4). It also closes two holes of 07: see center_respond and no_show_error.
-- One transaction: if anything fails, nothing of it stays.
-- The app has to change in the same release: suspending and rejecting need a reason, and a center gets the customer and the car from visit_details.
-- It closes the open requests of centers that are not approved now. No row is deleted.
-- To undo it, run supabase/undo/20261227000008_center_status_undo.sql, together with the older version of the app.
--
-- LOCK ORDER. The same six steps as in 07. Every function takes what it needs in this order and never goes back, so two of them cannot wait for each other forever:
--   1. the customer's profile   lock_customer   create_booking (limits, pause), advance_booking (no-show), admin_clear_no_shows
--   2. the center               lock_center     create_booking, cancel_booking, accept_proposal, center_respond, advance_booking, complete_booking, a new block.
--                                               To change it (p_change): admin_set_center_status, add_review, admin_hide_review
--   3. the car                  lock_car        create_booking, accept_proposal, complete_booking, archive_car. Editing a car locks it too, before check_car
--   4. the service              lock_service    create_booking
--   5. the booking              lock_booking    every function on a booking. expire_requests(car) takes the overdue ones of a car whose lock is held.
--                                               admin_set_center_status takes many bookings of its center. More than one at a time: always in the order of their ids.
--                                               The scheduled job skips a booking that is locked, so it never waits. Extra work and a review come after their booking
--   6. the spots                lock_slot       create_booking, accept_proposal, center_respond (suggest), a new block. A whole day: morning, afternoon, drop-off
-- admin_set_center_status holds its center first, and nobody can send, answer, confirm or mark a booking there without that lock. So nothing new appears while it closes the rest.
-- Who owns a booking or a center never changes, so that is checked first. Everything else is read after the lock, and the clock after the last one.
-- "for no key update" and "for share", never "for update": a new booking points at the profile, center and car, and that must not wait here.
begin;

-- ---------- 1. The rules ----------
-- The same as in src/lib/logic.ts. tests/db/rules.test.ts runs one list of cases against both.
create function private.can_change_center(p_from public.center_status, p_to public.center_status) returns boolean
language sql immutable set search_path = '' as $$
  select (p_from = 'pending' and p_to in ('approved', 'rejected')) or (p_from in ('rejected', 'suspended') and p_to = 'approved') or (p_from = 'approved' and p_to = 'suspended');
$$;

-- A confirmed visit at a center that is not approved now. It cannot go ahead.
create function private.is_blocked(p_status public.booking_status, p_center public.center_status) returns boolean
language sql immutable set search_path = '' as $$ select p_status = 'confirmed' and p_center <> 'approved' $$;

-- Accepting means the time the customer asked for. A suggested time has a later deadline, so that alone does not say whether the original time is over.
create function private.accept_error(p_now timestamptz, p_day date, p_win public.time_window, p_opens time, p_closes time) returns text
language sql immutable set search_path = '' as $$
  select case when p_now >= private.window_end(p_day, p_win, p_opens, p_closes) then 'The requested time has ended. Suggest a new time or decline' end;
$$;

-- From the end of the window until the end of the third full day after the visit. From then on only the customer can close it: never_marked is the same border.
create function private.no_show_error(p_now timestamptz, p_day date, p_win public.time_window, p_opens time, p_closes time) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_now < private.window_end(p_day, p_win, p_opens, p_closes) then 'You can mark a no-show after the visit time has ended'
    when private.never_marked('confirmed', p_now, p_day) then 'The time to mark this visit has ended. Only the customer can close it now'
  end;
$$;

-- Missed visits that still count. 90 days after the last one it is 0 again, without waiting for a job.
create function private.no_shows(p_count int, p_last timestamptz, p_now timestamptz) returns int
language sql immutable set search_path = '' as $$ select case when p_last > p_now - interval '2160 hours' then p_count else 0 end $$;

-- When a center may see the customer and the car of a booking (J6). An overdue request is closed, also before the job writes it down.
create function private.details_shown(p_status public.booking_status, p_expires timestamptz, p_now timestamptz) returns boolean
language sql immutable set search_path = '' as $$ select p_status in ('completed', 'no_show') or private.is_open(p_status, p_expires, p_now) $$;

-- p_center: a visit that cannot go ahead can be cancelled at any time.
drop function private.cancel_error(public.booking_status, timestamptz, timestamptz, date, public.time_window, time, time);
create function private.cancel_error(p_status public.booking_status, p_expires timestamptz, p_now timestamptz, p_day date, p_win public.time_window, p_opens time, p_closes time, p_center public.center_status) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_status not in ('requested', 'confirmed') or private.is_overdue(p_status, p_expires, p_now) then 'This booking can no longer be cancelled'
    when p_status = 'confirmed' and not private.is_blocked(p_status, p_center) and p_now >= private.window_end(p_day, p_win, p_opens, p_closes) and not private.never_marked(p_status, p_now, p_day)
      then 'The visit time has ended. If the center does not mark the visit, you can close it 3 days later'
  end;
$$;

-- ---------- 2. What admins did ----------
-- target_id is a center, a customer or a review: the action says which. Written only by the functions below, in the same transaction as the change.
create table if not exists public.admin_actions (
  id         bigint generated always as identity primary key,
  admin_id   uuid not null references public.profiles(id) on delete restrict,
  action     text not null,
  target_id  uuid not null,
  note       text,
  created_at timestamptz not null
);
create index if not exists admin_actions_target on public.admin_actions (target_id, id);
alter table public.admin_actions enable row level security;
revoke all on public.admin_actions from public, anon, authenticated, service_role;
revoke all on sequence public.admin_actions_id_seq from public, anon, authenticated, service_role;
grant select on public.admin_actions to authenticated;
create policy "admin reads" on public.admin_actions for select to authenticated using ((select private.is_admin()));

create function private.log_admin(p_action text, p_target uuid, p_note text, p_at timestamptz) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_actions (admin_id, action, target_id, note, created_at) values (auth.uid(), p_action, p_target, p_note, p_at);
$$;
-- The reason, without empty space around it.
create function private.reason(p_text text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := nullif(private.clean_name(p_text), '');
begin
  if v is null then raise exception 'Write a reason'; end if;
  perform private.refuse(private.text_error(v));
  return v;
end $$;

-- ---------- 3. The status of a center ----------
-- Closes every open request of a center whose lock is held. One that was already overdue becomes expired, as it would have without this.
create function private.close_requests(p_center uuid) returns void
language plpgsql set search_path = '' as $$
declare v_ids uuid[]; v_now timestamptz;
begin
  select array_agg(x.id) into v_ids from (select id from public.bookings where center_id = p_center and status = 'requested' order by id for no key update) x;
  v_now := private.clock();
  insert into public.booking_events (booking_id, status, note, actor, created_at)
    select id, 'expired'::public.booking_status, case when proposed_day is null then 'Center did not respond in time' else 'Customer did not answer in time' end, 'admin'::public.user_role, expires_at
      from public.bookings where id = any (v_ids) and private.is_overdue(status, expires_at, v_now)
    union all select id, 'rejected', 'The center is no longer available', 'admin', v_now
      from public.bookings where id = any (v_ids) and not private.is_overdue(status, expires_at, v_now);
  update public.bookings set status = case when private.is_overdue(status, expires_at, v_now) then 'expired'::public.booking_status else 'rejected'::public.booking_status end where id = any (v_ids);
end $$;

-- Closes confirmed visits whose time passed while the center could not mark them. Nobody gets a missed visit for them.
create function private.close_blocked_visits(p_center uuid, p_opens time, p_closes time) returns void
language plpgsql set search_path = '' as $$
declare v_ids uuid[]; v_now timestamptz;
begin
  select array_agg(x.id) into v_ids from (select id from public.bookings where center_id = p_center and status = 'confirmed' order by id for no key update) x;
  v_now := private.clock();
  with x as (
    update public.bookings set status = 'cancelled' where id = any (v_ids) and v_now >= private.window_end(day, win, p_opens, p_closes) returning id
  ) insert into public.booking_events (booking_id, status, note, actor, created_at) select id, 'cancelled', 'Closed: the center was not available', 'admin', v_now from x;
end $$;

drop function public.admin_set_center_status(uuid, public.center_status);
create function public.admin_set_center_status(p_center uuid, p_status public.center_status, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.centers; v_note text;
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  c := private.lock_center(p_center, true);
  if c.id is null then raise exception 'Center not found'; end if;
  if not coalesce(private.can_change_center(c.status, p_status), false) then raise exception 'Cannot change a % center to %', c.status, p_status; end if;
  if p_status in ('rejected', 'suspended') then v_note := private.reason(p_reason);
  else v_note := nullif(private.clean_name(p_reason), ''); perform private.refuse(private.text_error(v_note)); end if;

  if p_status = 'approved' then perform private.close_blocked_visits(c.id, c.opens_at, c.closes_at); else perform private.close_requests(c.id); end if;
  update public.centers set status = p_status where id = c.id;
  perform private.log_admin('center_' || p_status, c.id, v_note, private.clock());
end $$;

-- Why a center is rejected or suspended, for its owner and the admin. Not a column of centers: those are public, also through a booking.
create function public.center_reasons() returns table (center_id uuid, reason text, since timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, a.note, a.created_at from public.centers c
    cross join lateral (select note, created_at from public.admin_actions where target_id = c.id and action = 'center_' || c.status order by id desc limit 1) a
   where c.status in ('rejected', 'suspended') and (c.owner_id = auth.uid() or private.is_admin());
$$;

-- ---------- 4. The customer ----------
create or replace function public.cancel_booking(p_booking uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_center public.centers; v_now timestamptz; v_id uuid;
begin
  select center_id into v_id from public.bookings where id = p_booking and customer_id = auth.uid();
  if v_id is null then raise exception 'Booking not found'; end if;
  v_center := private.lock_center(v_id);
  b := private.lock_booking(p_booking);
  v_now := private.clock();
  perform private.refuse(private.cancel_error(b.status, b.expires_at, v_now, b.day, b.win, v_center.opens_at, v_center.closes_at, v_center.status));
  perform private.refuse(private.text_error(p_reason));
  update public.bookings set status = 'cancelled' where id = p_booking;
  -- The reason is in the timeline only: center_note belongs to the center. A blocked visit could not be marked, so that is not the center's fault.
  perform private.log_event(p_booking, 'cancelled', case when private.never_marked(b.status, v_now, b.day) and not private.is_blocked(b.status, v_center.status)
    then 'Closed: the center did not mark this visit' else p_reason end, 'customer', v_now);
end $$;

-- ---------- 5. The center ----------
-- A center that is not approved answers nothing and marks nothing. Cars already in the workshop go on: start, extra work and complete do not ask for the status.
create or replace function public.center_respond(p_booking uuid, p_action text, p_day date default null, p_win public.time_window default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_center public.centers; v_now timestamptz;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not private.owns_center(b.center_id) then raise exception 'Request not found'; end if;
  if p_action is null or p_action not in ('accept', 'reject', 'propose') then raise exception 'Unknown action'; end if;
  if p_action = 'propose' and (p_day is null or p_win is null) then raise exception 'Pick the new day and window'; end if;
  v_center := private.lock_center(b.center_id);
  b := private.lock_booking(p_booking);
  if p_action = 'propose' then perform private.lock_slot(b.center_id, p_day, p_win); end if;
  v_now := private.clock();
  if v_center.status <> 'approved' then raise exception 'Your center is not active now. You can only finish the cars that are already in the workshop'; end if;
  if not private.is_open(b.status, b.expires_at, v_now) or b.status <> 'requested' then raise exception 'This request was already answered or expired'; end if;
  perform private.refuse(private.text_error(p_note));

  if p_action = 'accept' then -- it uses the spot that it already holds
    perform private.refuse(private.accept_error(v_now, b.day, b.win, v_center.opens_at, v_center.closes_at));
    update public.bookings set status = 'confirmed', center_note = p_note, expires_at = null, proposed_day = null, proposed_win = null where id = p_booking;
    perform private.log_event(p_booking, 'confirmed', p_note, 'center', v_now);
  elsif p_action = 'reject' then
    update public.bookings set status = 'rejected', center_note = p_note, expires_at = null where id = p_booking;
    perform private.log_event(p_booking, 'rejected', p_note, 'center', v_now);
  else
    perform private.refuse(private.time_error(v_now, p_day, p_win, v_center.opens_at, v_center.closes_at));
    perform private.refuse(private.slot_error(b.center_id, p_day, p_win, v_now, b.id));
    update public.bookings set proposed_day = p_day, proposed_win = p_win, center_note = p_note,
      expires_at = private.suggestion_until(v_now, p_day, p_win, v_center.opens_at, v_center.closes_at) where id = p_booking;
    perform private.log_event(p_booking, 'requested', coalesce(nullif(p_note, ''), 'Center suggested another time'), 'center', v_now);
  end if;
end $$;

create or replace function public.advance_booking(p_booking uuid, p_status public.booking_status, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_center public.centers; v_customer public.profiles; v_now timestamptz;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not private.owns_center(b.center_id) then raise exception 'Booking not found'; end if;
  if p_status = 'no_show' then v_customer := private.lock_customer(b.customer_id); end if;
  v_center := private.lock_center(b.center_id);
  b := private.lock_booking(p_booking);
  v_now := private.clock();
  if not coalesce(private.can_advance(b.status, p_status), false) then raise exception 'Cannot move a % booking to %', b.status, p_status; end if;
  if private.is_blocked(b.status, v_center.status) then raise exception 'Your center is not active now. You can only finish the cars that are already in the workshop'; end if;
  if p_status = 'no_show' then perform private.refuse(private.no_show_error(v_now, b.day, b.win, v_center.opens_at, v_center.closes_at)); end if;
  perform private.refuse(private.text_error(p_note));
  update public.bookings set status = p_status where id = p_booking;
  perform private.log_event(p_booking, p_status, p_note, 'center', v_now);
  if p_status = 'no_show' then
    update public.profiles set no_show_count = private.no_shows(v_customer.no_show_count, v_customer.last_no_show_at, v_now) + 1, last_no_show_at = v_now where id = b.customer_id;
  end if;
end $$;

-- ---------- 6. What is visible of a customer and a car ----------
-- Both tables are now for the person themselves only. Everyone who is signed in has the same database role, so columns cannot be granted to centers alone:
-- they get exactly what visit_details returns, and no row of the two tables.
drop policy "own, customers and admin" on public.profiles;
create policy "own" on public.profiles for select to authenticated using (id = (select auth.uid()));
drop policy "booked and admin" on public.cars;

-- In a list of bookings: select=*,visit_details. Null when the caller may not see it, and then the app says "hidden".
-- The center: open bookings, completed and missed visits. The admin: only visits that a center cannot carry out, to call those customers.
-- Whoever calls it can make up the row, so only its id is used. A removed car says only that it was removed.
create function public.visit_details(b public.bookings) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.bookings; v_now timestamptz := private.clock();
begin
  select * into v from public.bookings where id = b.id;
  if v.id is null then return null; end if;
  if private.owns_center(v.center_id) then
    if not private.details_shown(v.status, v.expires_at, v_now) then return null; end if;
  elsif not (private.is_admin() and private.is_blocked(v.status, (select status from public.centers where id = v.center_id))) then return null;
  end if;
  return (select jsonb_build_object(
      'customer', jsonb_build_object('full_name', p.full_name, 'phone', p.phone, 'no_show_count', private.no_shows(p.no_show_count, p.last_no_show_at, v_now)),
      'car', case when k.archived_at is null then jsonb_build_object('car_model_id', k.car_model_id, 'year', k.year, 'plate', k.plate, 'current_mileage', k.current_mileage)
        else jsonb_build_object('archived_at', k.archived_at) end)
    from public.profiles p, public.cars k where p.id = v.customer_id and k.id = v.car_id);
end $$;

-- ---------- 7. Missed visits: support ----------
-- The whole mobile number, never a part of it. Two accounts can have the same number, so there can be two rows.
create function public.admin_find_customer(p_mobile text) returns table (id uuid, full_name text, phone text, no_show_count int, last_no_show_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_mobile text := private.normalize_mobile(p_mobile); v_now timestamptz := private.clock();
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  if v_mobile is null then raise exception 'Enter an Egyptian mobile number, like 010 1234 5678'; end if;
  return query select p.id, p.full_name, p.phone, private.no_shows(p.no_show_count, p.last_no_show_at, v_now), p.last_no_show_at
    from public.profiles p where p.role = 'customer' and private.normalize_mobile(p.phone) = v_mobile order by p.created_at, p.id;
end $$;

create function public.admin_clear_no_shows(p_customer uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_now timestamptz; v_note text;
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  p := private.lock_customer(p_customer);
  v_now := private.clock();
  if p.id is null or p.role <> 'customer' then raise exception 'Customer not found'; end if;
  if private.no_shows(p.no_show_count, p.last_no_show_at, v_now) = 0 then raise exception 'This customer has no missed visits'; end if;
  v_note := private.reason(p_reason);
  update public.profiles set no_show_count = 0, last_no_show_at = null where id = p.id;
  perform private.log_admin('no_shows_cleared', p.id, v_note, v_now);
end $$;

-- ---------- 8. Reviews ----------
alter table public.reviews add column if not exists hidden_at timestamptz;

create or replace function private.refresh_center_rating() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.centers c set
    rating_avg = coalesce((select round(avg(rating)::numeric, 1) from public.reviews where center_id = c.id and hidden_at is null), 0),
    rating_count = (select count(*) from public.reviews where center_id = c.id and hidden_at is null)
  where c.id = coalesce(new.center_id, old.center_id);
  return null;
end $$;

create or replace function public.center_reviews(p_center uuid)
returns table (id uuid, center_id uuid, rating smallint, comment text, created_at timestamptz, reviewer_name text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.center_id, r.rating, r.comment, r.created_at, r.reviewer_name from public.reviews r
   where r.center_id = p_center and r.hidden_at is null and private.can_see_center(p_center)
   order by r.created_at desc;
$$;

-- add_review does not touch hidden_at, so a hidden review stays hidden when its customer edits it.
create function public.admin_hide_review(p_review uuid, p_hidden boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_center uuid; v_now timestamptz; v_note text;
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  if p_hidden is null then raise exception 'Unknown action'; end if;
  select center_id into v_center from public.reviews where id = p_review;
  if v_center is null then raise exception 'Review not found'; end if;
  if p_hidden then v_note := private.reason(p_reason);
  else v_note := nullif(private.clean_name(p_reason), ''); perform private.refuse(private.text_error(v_note)); end if;
  perform private.lock_center(v_center, true); -- its rating changes
  v_now := private.clock();
  update public.reviews set hidden_at = case when p_hidden then v_now end where id = p_review and (hidden_at is null) = p_hidden;
  if not found then raise exception 'This review was already changed'; end if;
  perform private.log_admin(case when p_hidden then 'review_hidden' else 'review_shown' end, p_review, v_note, v_now);
end $$;

-- ---------- 9. The numbers on the admin page ----------
-- The admin no longer reads the list of customers, so the database counts them.
create function public.platform_stats() returns table (centers int, customers int, bookings int, completed int, no_shows int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  return query select (select count(*)::int from public.centers where status = 'approved'), (select count(*)::int from public.profiles where role = 'customer'),
    count(*)::int, (count(*) filter (where b.status = 'completed'))::int, (count(*) filter (where b.status = 'no_show'))::int from public.bookings b;
end $$;

-- ---------- 10. Rows that exist ----------
do $$
declare c uuid;
begin
  for c in select id from public.centers where status <> 'approved' order by id loop perform private.close_requests(c); end loop;
end $$;
-- Only after an undo can there be hidden reviews already.
update public.reviews set hidden_at = hidden_at where hidden_at is not null;

-- ---------- 11. Who may call what ----------
revoke all on function
  public.admin_set_center_status(uuid, public.center_status, text), public.center_reasons(), public.visit_details(public.bookings),
  public.admin_find_customer(text), public.admin_clear_no_shows(uuid, text), public.admin_hide_review(uuid, boolean, text), public.platform_stats(),
  private.can_change_center(public.center_status, public.center_status), private.is_blocked(public.booking_status, public.center_status),
  private.accept_error(timestamptz, date, public.time_window, time, time), private.no_show_error(timestamptz, date, public.time_window, time, time),
  private.no_shows(int, timestamptz, timestamptz), private.details_shown(public.booking_status, timestamptz, timestamptz),
  private.cancel_error(public.booking_status, timestamptz, timestamptz, date, public.time_window, time, time, public.center_status),
  private.log_admin(text, uuid, text, timestamptz), private.reason(text), private.close_requests(uuid), private.close_blocked_visits(uuid, time, time)
from public, anon, authenticated, service_role;
grant execute on function
  public.admin_set_center_status(uuid, public.center_status, text), public.center_reasons(), public.visit_details(public.bookings),
  public.admin_find_customer(text), public.admin_clear_no_shows(uuid, text), public.admin_hide_review(uuid, boolean, text), public.platform_stats()
to authenticated;

commit;

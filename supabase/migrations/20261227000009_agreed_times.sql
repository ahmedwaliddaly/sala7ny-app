-- Sala7ny 09: an agreement keeps the times it was made with (docs/DATABASE-PLAN.md, section F.5).
-- It closes a hole of 07 and 08. The end of a visit was worked out from the hours that the center has today. So a center could change its hours to 8:00-8:30,
-- and a drop-off that was confirmed until 19:00 was over: the center marked a missed visit, and the customer could no longer cancel.
-- Now the end is saved on the booking when it is made, and the end of a suggested time when it is suggested. Accepting the suggestion moves it over.
-- New hours, closed days and spots count for new bookings and new suggestions only.
-- New rule: a center that accepts less than 2 hours before the visit ends cannot mark a missed visit.
-- One transaction: if anything fails, nothing of it stays. No row is deleted.
-- The app has to change in the same release: it shows the saved end, and explains the new rule.
-- To undo it, run supabase/undo/20261227000009_agreed_times_undo.sql, together with the older version of the app.
--
-- LOCK ORDER: the same six steps as at the top of 08. One function takes less: accept_proposal no longer needs step 6, because the suggestion already holds its spot.
begin;

-- ---------- 1. What was agreed ----------
alter table public.bookings
  add column ends_at          timestamptz,       -- the end of the visit, with the hours of the day it was agreed
  add column proposed_ends_at timestamptz,       -- the same for the suggested time
  add column confirmed_at     timestamptz,
  add column confirmed_by     public.user_role;  -- center: it accepted the request. customer: accepted the time that the center suggested

-- Rows that exist: the hours that their center has now, because older ones were never saved. Who confirmed, and when, comes from the timeline.
alter table public.bookings disable trigger bookings_touch; -- nobody changed these rows, so updated_at keeps its value
update public.bookings b set
    ends_at = private.window_end(b.day, b.win, c.opens_at, c.closes_at),
    proposed_ends_at = private.window_end(b.proposed_day, b.proposed_win, c.opens_at, c.closes_at)
  from public.centers c where c.id = b.center_id;
update public.bookings b set confirmed_at = e.created_at, confirmed_by = e.actor
  from (select distinct on (booking_id) booking_id, created_at, actor from public.booking_events where status = 'confirmed' order by booking_id, created_at desc, id desc) e
 where e.booking_id = b.id;
alter table public.bookings enable trigger bookings_touch;

alter table public.bookings alter column ends_at set not null,
  add constraint bookings_suggested_end check ((proposed_day is null) = (proposed_ends_at is null)),
  add constraint bookings_confirmed check ((confirmed_at is null) = (confirmed_by is null));

-- ---------- 2. The rules ----------
-- The same as in src/lib/logic.ts. tests/db/rules.test.ts runs one list of cases against both.
drop function private.accept_error(timestamptz, date, public.time_window, time, time);
drop function private.no_show_error(timestamptz, date, public.time_window, time, time);
drop function private.cancel_error(public.booking_status, timestamptz, timestamptz, date, public.time_window, time, time, public.center_status);
drop function private.close_blocked_visits(uuid, time, time);

-- Accepting means the time the customer asked for. A suggested time has a later deadline, so that alone does not say whether the original time is over.
create function private.accept_error(p_now timestamptz, p_ends timestamptz) returns text
language sql immutable set search_path = '' as $$
  select case when p_now >= p_ends then 'The requested time has ended. Suggest a new time or decline' end;
$$;

-- The customer had almost no time left to hear that the visit goes on. Not when the customer accepted the time.
create function private.accepted_late(p_ends timestamptz, p_confirmed_at timestamptz, p_confirmed_by public.user_role) returns boolean
language sql immutable set search_path = '' as $$ select coalesce(p_confirmed_by = 'center' and p_ends - p_confirmed_at < interval '2 hours', false) $$;

-- From the end of the visit until the end of the third full day after it. From then on only the customer can close it: never_marked is the same border.
create function private.no_show_error(p_now timestamptz, p_day date, p_ends timestamptz, p_confirmed_at timestamptz, p_confirmed_by public.user_role) returns text
language sql immutable set search_path = '' as $$
  select case
    when private.accepted_late(p_ends, p_confirmed_at, p_confirmed_by) then 'You accepted this booking less than 2 hours before the visit ended, so it cannot be marked as a no-show'
    when p_now < p_ends then 'You can mark a no-show after the visit time has ended'
    when private.never_marked('confirmed', p_now, p_day) then 'The time to mark this visit has ended. Only the customer can close it now'
  end;
$$;

-- p_center: a visit that cannot go ahead can be cancelled at any time.
create function private.cancel_error(p_status public.booking_status, p_expires timestamptz, p_now timestamptz, p_day date, p_ends timestamptz, p_center public.center_status) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_status not in ('requested', 'confirmed') or private.is_overdue(p_status, p_expires, p_now) then 'This booking can no longer be cancelled'
    when p_status = 'confirmed' and not private.is_blocked(p_status, p_center) and p_now >= p_ends and not private.never_marked(p_status, p_now, p_day)
      then 'The visit time has ended. If the center does not mark the visit, you can close it 3 days later'
  end;
$$;

-- Closes confirmed visits whose time passed while the center could not mark them. Nobody gets a missed visit for them.
create function private.close_blocked_visits(p_center uuid) returns void
language plpgsql set search_path = '' as $$
declare v_ids uuid[]; v_now timestamptz;
begin
  select array_agg(x.id) into v_ids from (select id from public.bookings where center_id = p_center and status = 'confirmed' order by id for no key update) x;
  v_now := private.clock();
  with x as (
    update public.bookings set status = 'cancelled' where id = any (v_ids) and v_now >= ends_at returning id
  ) insert into public.booking_events (booking_id, status, note, actor, created_at) select id, 'cancelled', 'Closed: the center was not available', 'admin', v_now from x;
end $$;

-- ---------- 3. The functions that use them ----------
-- As in 07 and 08. Only what is said about the end of a visit is different.
create or replace function public.create_booking(p_car uuid, p_center uuid, p_package uuid, p_day date, p_win public.time_window, p_expected_price int, p_notes text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me public.profiles; v_center public.centers; v_car public.cars; v_service public.service_packages;
  v_price int; v_now timestamptz; v_until timestamptz; v_id uuid;
begin
  v_me := private.lock_customer(auth.uid());
  if v_me.role is distinct from 'customer' then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.cars where id = p_car and owner_id = v_me.id) then raise exception 'This car is not in your garage'; end if;
  v_center := private.lock_center(p_center);
  v_car := private.lock_car(p_car);
  v_service := private.lock_service(p_package);
  perform private.expire_requests(p_car);
  if p_day is not null and p_win is not null then perform private.lock_slot(p_center, p_day, p_win); end if;
  v_now := private.clock();

  if v_car.archived_at is not null then raise exception 'This car is not in your garage'; end if;
  if v_center.status is distinct from 'approved' then raise exception 'This center is not taking bookings'; end if;
  if v_center.owner_id = v_me.id or exists (select 1 from public.profiles where id = v_center.owner_id and private.normalize_mobile(phone) = private.normalize_mobile(v_me.phone)) then
    raise exception 'You cannot book your own center';
  end if;
  if not exists (select 1 from public.center_brands b join public.car_models m on m.brand_id = b.brand_id where b.center_id = p_center and m.id = v_car.car_model_id) then
    raise exception 'This center does not service your car brand';
  end if;
  if v_service.center_id is distinct from p_center or v_service.archived_at is not null then raise exception 'Service not found'; end if;
  select price_egp into v_price from public.package_prices where package_id = p_package and car_model_id = v_car.car_model_id and v_service.active;
  if v_price is null then raise exception 'No price for this service on your car model yet'; end if;
  if p_expected_price is distinct from v_price then raise exception 'The price changed. Check the new price before sending'; end if;

  if private.is_paused(v_me.no_show_count, v_me.last_no_show_at, v_now) then raise exception 'Booking is paused after 3 missed visits. Contact support to continue'; end if;
  if (select count(*) from public.bookings where customer_id = v_me.id and status = 'requested' and private.is_open(status, expires_at, v_now)) >= 5 then
    raise exception 'You have 5 requests waiting for an answer. Wait for one, or cancel one';
  end if;
  if (select count(*) from public.bookings where customer_id = v_me.id and created_at >= private.cairo_moment(private.cairo_day(v_now), interval '0')) >= 10 then
    raise exception 'You sent 10 requests today. Try again tomorrow';
  end if;

  perform private.refuse(private.time_error(v_now, p_day, p_win, v_center.opens_at, v_center.closes_at));
  if private.has_open_booking(p_car, v_now, p_day, p_win) then raise exception 'This car already has an open booking at that time'; end if;
  perform private.refuse(private.slot_error(p_center, p_day, p_win, v_now));
  v_until := private.answer_by(v_now, v_center.opens_at, v_center.closes_at, v_center.closed_days,
    array(select day from public.capacity_blocks where center_id = p_center and win is null and day between private.cairo_day(v_now) - 1 and p_day), v_center.response_hours, p_day, p_win);
  if v_until is null then raise exception 'The center is closed until then, so it cannot answer in time. Pick a later time'; end if;
  perform private.refuse(private.text_error(p_notes));

  begin
    insert into public.bookings (customer_id, car_id, center_id, package_id, day, win, quoted_price_egp, customer_notes, expires_at, service_name, service_name_ar, created_at, ends_at)
    values (v_me.id, p_car, p_center, p_package, p_day, p_win, v_price, nullif(private.clean_name(p_notes), ''), v_until, v_service.name, v_service.name_ar, v_now,
      private.window_end(p_day, p_win, v_center.opens_at, v_center.closes_at))
    returning id into v_id;
  exception when unique_violation then raise exception 'This car already has an open booking at that time';
  end;
  perform private.log_event(v_id, 'requested', null, 'customer', v_now);
  return v_id;
end $$;

create or replace function public.cancel_booking(p_booking uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_center public.centers; v_now timestamptz; v_id uuid;
begin
  select center_id into v_id from public.bookings where id = p_booking and customer_id = auth.uid();
  if v_id is null then raise exception 'Booking not found'; end if;
  v_center := private.lock_center(v_id);
  b := private.lock_booking(p_booking);
  v_now := private.clock();
  perform private.refuse(private.cancel_error(b.status, b.expires_at, v_now, b.day, b.ends_at, v_center.status));
  perform private.refuse(private.text_error(p_reason));
  update public.bookings set status = 'cancelled' where id = p_booking;
  -- The reason is in the timeline only: center_note belongs to the center. A blocked visit could not be marked, so that is not the center's fault.
  perform private.log_event(p_booking, 'cancelled', case when private.never_marked(b.status, v_now, b.day) and not private.is_blocked(b.status, v_center.status)
    then 'Closed: the center did not mark this visit' else p_reason end, 'customer', v_now);
end $$;

create or replace function public.accept_proposal(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_center public.centers; v_now timestamptz;
begin
  select * into b from public.bookings where id = p_booking and customer_id = auth.uid();
  if b.id is null then raise exception 'Booking not found'; end if;
  v_center := private.lock_center(b.center_id);
  perform private.lock_car(b.car_id);
  perform private.expire_requests(b.car_id);
  b := private.lock_booking(p_booking);
  if b.status <> 'requested' or b.proposed_day is null then raise exception 'There is no new time to accept'; end if;
  v_now := private.clock();
  if private.is_overdue(b.status, b.expires_at, v_now) then raise exception 'There is no new time to accept'; end if;
  if v_center.status <> 'approved' then raise exception 'This center is not taking bookings'; end if;
  -- Not asked again: the hours, the closed days and the spots of today. The suggestion has held its spot since it was made, and expires_at is never later than its start.
  if private.has_open_booking(b.car_id, v_now, b.proposed_day, b.proposed_win, b.id) then raise exception 'This car already has an open booking at that time'; end if;
  begin
    update public.bookings set day = b.proposed_day, win = b.proposed_win, ends_at = b.proposed_ends_at, proposed_day = null, proposed_win = null, proposed_ends_at = null,
      status = 'confirmed', expires_at = null, confirmed_at = v_now, confirmed_by = 'customer' where id = p_booking;
  exception when unique_violation then raise exception 'This car already has an open booking at that time';
  end;
  perform private.log_event(p_booking, 'confirmed', 'Customer accepted the new time', 'customer', v_now);
end $$;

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
    perform private.refuse(private.accept_error(v_now, b.ends_at));
    update public.bookings set status = 'confirmed', center_note = p_note, expires_at = null, proposed_day = null, proposed_win = null, proposed_ends_at = null,
      confirmed_at = v_now, confirmed_by = 'center' where id = p_booking;
    perform private.log_event(p_booking, 'confirmed', p_note, 'center', v_now);
  elsif p_action = 'reject' then
    update public.bookings set status = 'rejected', center_note = p_note, expires_at = null where id = p_booking;
    perform private.log_event(p_booking, 'rejected', p_note, 'center', v_now);
  else
    perform private.refuse(private.time_error(v_now, p_day, p_win, v_center.opens_at, v_center.closes_at));
    perform private.refuse(private.slot_error(b.center_id, p_day, p_win, v_now, b.id));
    update public.bookings set proposed_day = p_day, proposed_win = p_win, proposed_ends_at = private.window_end(p_day, p_win, v_center.opens_at, v_center.closes_at), center_note = p_note,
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
  if p_status = 'no_show' then perform private.refuse(private.no_show_error(v_now, b.day, b.ends_at, b.confirmed_at, b.confirmed_by)); end if;
  perform private.refuse(private.text_error(p_note));
  update public.bookings set status = p_status where id = p_booking;
  perform private.log_event(p_booking, p_status, p_note, 'center', v_now);
  if p_status = 'no_show' then
    update public.profiles set no_show_count = private.no_shows(v_customer.no_show_count, v_customer.last_no_show_at, v_now) + 1, last_no_show_at = v_now where id = b.customer_id;
  end if;
end $$;

create or replace function public.admin_set_center_status(p_center uuid, p_status public.center_status, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.centers; v_note text;
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  c := private.lock_center(p_center, true);
  if c.id is null then raise exception 'Center not found'; end if;
  if not coalesce(private.can_change_center(c.status, p_status), false) then raise exception 'Cannot change a % center to %', c.status, p_status; end if;
  if p_status in ('rejected', 'suspended') then v_note := private.reason(p_reason);
  else v_note := nullif(private.clean_name(p_reason), ''); perform private.refuse(private.text_error(v_note)); end if;

  if p_status = 'approved' then perform private.close_blocked_visits(c.id); else perform private.close_requests(c.id); end if;
  update public.centers set status = p_status where id = c.id;
  perform private.log_admin('center_' || p_status, c.id, v_note, private.clock());
end $$;

-- ---------- 4. Who may call what ----------
revoke all on function
  private.accept_error(timestamptz, timestamptz), private.accepted_late(timestamptz, timestamptz, public.user_role),
  private.no_show_error(timestamptz, date, timestamptz, timestamptz, public.user_role),
  private.cancel_error(public.booking_status, timestamptz, timestamptz, date, timestamptz, public.center_status), private.close_blocked_visits(uuid)
from public, anon, authenticated, service_role;

commit;

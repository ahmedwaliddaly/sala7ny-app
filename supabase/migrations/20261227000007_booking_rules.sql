-- Sala7ny 07: the booking rules (docs/DATABASE-PLAN.md, sections E, G and J).
-- Every function that changes a booking follows them, and answers with our own messages.
-- One transaction: if anything fails, nothing of it stays.
-- The app has to change in the same release: create_booking needs the price the customer saw, and free_spots replaces window_capacity.
-- To undo it, run supabase/undo/20261227000007_booking_rules_undo.sql, together with the older version of the app.
--
-- LOCK ORDER. Every function takes what it needs in this order and never goes back, so two of them cannot wait for each other forever:
--   1. the customer's profile   lock_customer   create_booking (limits, pause), advance_booking (no-show)
--   2. the center               lock_center     create_booking, cancel_booking, accept_proposal, center_respond, advance_booking, complete_booking, add_review, a new block
--   3. the car                  lock_car        create_booking, accept_proposal, complete_booking, archive_car. Editing a car locks it too, before check_car
--   4. the service              lock_service    create_booking
--   5. the booking              lock_booking    every function on a booking. expire_requests(car) takes the overdue ones of a car whose lock is held.
--                                               The scheduled job skips a booking that is locked, so it never waits. Extra work comes after its booking
--   6. the spots                lock_slot       create_booking, accept_proposal, center_respond (suggest), a new block. A whole day: morning, afternoon, drop-off
-- Who owns a booking or a center never changes, so that is checked first. Everything else is read after the lock, and the clock after the last one.
-- "for no key update" and "for share", never "for update": a new booking points at the profile, center and car, and that must not wait here.
begin;

-- ---------- 1. Time ----------
-- The only clock of the rules. No function that the API reaches takes a time. The tests replace this one, inside a transaction they undo.
create function private.clock() returns timestamptz
language sql volatile set search_path = '' as $$ select clock_timestamp() $$;

create function private.cairo_day(p_at timestamptz) returns date
language sql immutable set search_path = '' as $$ select (p_at at time zone 'Africa/Cairo')::date $$;

-- '24:00' is the end of the day. A time that a clock change skips or repeats becomes one moment, the same as cairoMoment() in src/lib/logic.ts.
create function private.cairo_moment(p_day date, p_time interval) returns timestamptz
language sql immutable set search_path = '' as $$ select (p_day + p_time) at time zone 'Africa/Cairo' $$;

-- Morning 9:00-13:00, afternoon 13:00-18:00, drop-off until closing. A center that closes at or after midnight counts as 24:00.
create function private.window_end(p_day date, p_win public.time_window, p_opens time, p_closes time) returns timestamptz
language sql immutable set search_path = '' as $$
  select private.cairo_moment(p_day, case p_win when 'morning' then interval '13 hours' when 'afternoon' then interval '18 hours'
    else case when p_closes <= p_opens then interval '24 hours' else p_closes::interval end end);
$$;
-- Morning and afternoon can be picked until they start, drop-off until it ends.
create function private.pick_until(p_day date, p_win public.time_window, p_opens time, p_closes time) returns timestamptz
language sql immutable set search_path = '' as $$
  select case p_win when 'morning' then private.cairo_moment(p_day, interval '9 hours') when 'afternoon' then private.cairo_moment(p_day, interval '13 hours')
    else private.window_end(p_day, p_win, p_opens, p_closes) end;
$$;

-- When the center has to have answered (J14). Only its opening hours count: not a closed weekday, and not a day in p_closures.
-- At the latest the end of the requested window. Null: it would have no time to answer at all.
create function private.answer_by(p_now timestamptz, p_opens time, p_closes time, p_closed_days smallint[], p_closures date[], p_hours int, p_day date, p_win public.time_window)
returns timestamptz language plpgsql immutable set search_path = '' as $$
declare
  v_end timestamptz := private.window_end(p_day, p_win, p_opens, p_closes);
  v_left interval := make_interval(hours => p_hours);
  v_from timestamptz; v_to timestamptz; v_any boolean := false;
  v_date date := private.cairo_day(p_now) - 1; -- yesterday's hours can go on after midnight
begin
  while v_date <= p_day loop
    if not (extract(dow from v_date)::smallint = any (p_closed_days) or v_date = any (p_closures)) then
      v_from := greatest(p_now, private.cairo_moment(v_date, p_opens::interval));
      v_to := least(v_end, private.cairo_moment(case when p_closes <= p_opens then v_date + 1 else v_date end, p_closes::interval));
      if v_to > v_from then
        if v_to - v_from >= v_left then return v_from + v_left; end if;
        v_left := v_left - (v_to - v_from); v_any := true;
      end if;
    end if;
    v_date := v_date + 1;
  end loop;
  return case when v_any then v_end end;
end $$;

-- A suggested time waits 24 hours for the customer, or until it can no longer be picked (J16).
create function private.suggestion_until(p_now timestamptz, p_day date, p_win public.time_window, p_opens time, p_closes time) returns timestamptz
language sql immutable set search_path = '' as $$ select least(p_now + interval '24 hours', private.pick_until(p_day, p_win, p_opens, p_closes)) $$;

-- ---------- 2. The rules ----------
-- The same as in src/lib/logic.ts. tests/db/rules.test.ts runs one list of cases against both.
-- A function named ..._error returns our message, or null when everything is fine.
create function private.refuse(p_message text) returns void
language plpgsql set search_path = '' as $$
begin
  if p_message is not null then raise exception using message = p_message; end if;
end $$;

create function private.text_error(p_text text) returns text
language sql immutable set search_path = '' as $$ select case when length(p_text) > 1000 then 'This text is too long. Shorten it' end $$;

-- Nobody answered in time. Counts from that moment, also before the scheduled job writes it down.
create function private.is_overdue(p_status public.booking_status, p_expires timestamptz, p_now timestamptz) returns boolean
language sql immutable set search_path = '' as $$ select p_status = 'requested' and coalesce(p_expires <= p_now, false) $$;

create function private.is_open(p_status public.booking_status, p_expires timestamptz, p_now timestamptz) returns boolean
language sql immutable set search_path = '' as $$
  select p_status in ('requested', 'confirmed', 'arrived', 'in_progress') and not private.is_overdue(p_status, p_expires, p_now);
$$;

create function private.time_error(p_now timestamptz, p_day date, p_win public.time_window, p_opens time, p_closes time) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_day is null or p_win is null then 'Pick a day and a time'
    when p_day < private.cairo_day(p_now) then 'Pick today or a later day'
    when p_day > private.cairo_day(p_now) + 30 then 'Pick a day within the next 30 days'
    when p_now >= private.pick_until(p_day, p_win, p_opens, p_closes) then 'That time has already started. Pick another time'
  end;
$$;

-- 3 missed visits, the last one less than 90 days ago.
create function private.is_paused(p_count int, p_last timestamptz, p_now timestamptz) returns boolean
language sql immutable set search_path = '' as $$ select p_count >= 3 and coalesce(p_last > p_now - interval '2160 hours', false) $$;

create function private.can_advance(p_from public.booking_status, p_to public.booking_status) returns boolean
language sql immutable set search_path = '' as $$
  select (p_from = 'confirmed' and p_to in ('arrived', 'no_show')) or (p_from = 'arrived' and p_to = 'in_progress');
$$;

-- 3 full days after the visit day, the customer can close a visit that the center never marked (J17).
create function private.never_marked(p_status public.booking_status, p_now timestamptz, p_day date) returns boolean
language sql immutable set search_path = '' as $$ select p_status = 'confirmed' and private.cairo_day(p_now) > p_day + 3 $$;

create function private.cancel_error(p_status public.booking_status, p_expires timestamptz, p_now timestamptz, p_day date, p_win public.time_window, p_opens time, p_closes time) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_status not in ('requested', 'confirmed') or private.is_overdue(p_status, p_expires, p_now) then 'This booking can no longer be cancelled'
    when p_status = 'confirmed' and p_now >= private.window_end(p_day, p_win, p_opens, p_closes) and not private.never_marked(p_status, p_now, p_day)
      then 'The visit time has ended. If the center does not mark the visit, you can close it 3 days later'
  end;
$$;

-- p_agreed: the quote and the approved extra work.
create function private.completion_error(p_price int, p_mileage int, p_confirmed boolean, p_agreed int, p_current int) returns text
language sql immutable set search_path = '' as $$
  select case
    when coalesce(p_price, 0) <= 0 then 'Enter a price above 0'
    when p_price > p_agreed then 'The final price is above the agreed total. Ask the customer to approve extra work first'
    when coalesce(p_mileage, 0) <= 0 then 'Enter the mileage'
    when p_mileage > 2000000 then 'Enter a mileage up to 2,000,000'
    when p_mileage < p_current and not coalesce(p_confirmed, false) then 'This mileage is lower than the last reading. Confirm it is correct'
  end;
$$;

-- ---------- 3. Locks (the order is at the top) ----------
create function private.lock_customer(p_id uuid) returns public.profiles
language plpgsql set search_path = '' as $$
declare r public.profiles;
begin select * into r from public.profiles where id = p_id for no key update; return r; end $$;

-- p_change: this function is going to change the center. Asking for that later could make two of them wait for each other.
create function private.lock_center(p_id uuid, p_change boolean default false) returns public.centers
language plpgsql set search_path = '' as $$
declare r public.centers;
begin
  if p_change then select * into r from public.centers where id = p_id for no key update;
  else select * into r from public.centers where id = p_id for share; end if;
  return r;
end $$;

create function private.lock_car(p_id uuid) returns public.cars
language plpgsql set search_path = '' as $$
declare r public.cars;
begin select * into r from public.cars where id = p_id for no key update; return r; end $$;

create function private.lock_service(p_id uuid) returns public.service_packages
language plpgsql set search_path = '' as $$
declare r public.service_packages;
begin select * into r from public.service_packages where id = p_id for share; return r; end $$;

create function private.lock_booking(p_id uuid) returns public.bookings
language plpgsql set search_path = '' as $$
declare r public.bookings;
begin select * into r from public.bookings where id = p_id for no key update; return r; end $$;

create function private.lock_slot(p_center uuid, p_day date, p_win public.time_window) returns void
language plpgsql set search_path = '' as $$
begin perform pg_advisory_xact_lock(hashtextextended(p_center || ' ' || p_day || ' ' || p_win, 7)); end $$;

-- ---------- 4. Free spots ----------
create function private.slot_total(p_center uuid, p_day date, p_win public.time_window) returns int
language sql stable set search_path = '' as $$
  select coalesce((select w.slots::int from public.capacity_windows w join public.centers c on c.id = w.center_id
    where w.center_id = p_center and w.weekday = extract(dow from p_day)::smallint and w.win = p_win
      and not extract(dow from p_day)::smallint = any (c.closed_days)
      and not exists (select 1 from public.capacity_blocks b where b.center_id = p_center and b.day = p_day and b.win is null)), 0);
$$;
-- Open bookings, blocks and suggested times. A booking counts once in a window, and not at all while it is the one being moved (p_except).
create function private.slot_used(p_center uuid, p_day date, p_win public.time_window, p_now timestamptz, p_except uuid default null) returns int
language sql stable set search_path = '' as $$
  select (select count(*)::int from public.bookings b where b.center_id = p_center and b.id is distinct from p_except
            and b.status in ('requested', 'confirmed', 'arrived', 'in_progress') and private.is_open(b.status, b.expires_at, p_now)
            and ((b.day = p_day and b.win = p_win) or (b.status = 'requested' and b.proposed_day = p_day and b.proposed_win = p_win)))
       + coalesce((select sum(k.slots)::int from public.capacity_blocks k where k.center_id = p_center and k.day = p_day and k.win = p_win), 0);
$$;
create function private.slot_error(p_center uuid, p_day date, p_win public.time_window, p_now timestamptz, p_except uuid default null) returns text
language sql stable set search_path = '' as $$
  select case when private.slot_total(p_center, p_day, p_win) <= private.slot_used(p_center, p_day, p_win, p_now, p_except) then 'That window is full. Pick another time' end;
$$;
create index bookings_suggested_slot on public.bookings (center_id, proposed_day, proposed_win) where status = 'requested' and proposed_day is not null;

-- For the pages: numbers only, one call for a whole range. No rows for a center that the caller may not see.
-- Other days than today and the next 30 are for its owner and the admin; for others they show no spots.
-- p_except: a booking of the caller that is being moved. Someone else's is ignored.
drop function public.window_capacity(uuid, date, public.time_window);
create function public.free_spots(p_center uuid, p_from date, p_to date, p_except uuid default null)
returns table (day date, win public.time_window, total int, used int, free int)
language plpgsql stable security definer set search_path = '' as $$
declare v_now timestamptz := private.clock(); v_today date := private.cairo_day(v_now); v_all boolean; v_except uuid;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 30 then raise exception 'Ask for 31 days at most'; end if;
  if not private.can_see_center(p_center) then return; end if;
  v_all := private.owns_center(p_center) or private.is_admin();
  select b.id into v_except from public.bookings b
   where b.id = p_except and b.center_id = p_center and (b.customer_id = auth.uid() or private.owns_center(b.center_id));
  return query
    select x.day, x.win, x.total, x.used, greatest(x.total - x.used, 0) from (
      select s.day, s.win, s.total, case when s.total = 0 then 0 else private.slot_used(p_center, s.day, s.win, v_now, v_except) end as used from (
        select d.day, w.win, case when v_all or d.day between v_today and v_today + 30 then private.slot_total(p_center, d.day, w.win) else 0 end as total
          from (select p_from + n as day from generate_series(0, p_to - p_from) n) d, unnest(enum_range(null::public.time_window)) w (win)
      ) s
    ) x order by 1, 2;
end $$;

-- ---------- 5. Internal helpers ----------
-- The time of the event itself: two actions that waited for each other would otherwise show in the wrong order.
drop function private.log_event(uuid, public.booking_status, text, public.user_role);
create function private.log_event(p_booking uuid, p_status public.booking_status, p_note text, p_actor public.user_role, p_at timestamptz default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.booking_events (booking_id, status, note, actor, created_at) values (p_booking, p_status, p_note, p_actor, coalesce(p_at, private.clock()));
$$;

-- Writes down what is overdue, and says who did not answer. The suggested time stays on the booking.
-- p_car: only that car. Its lock is held, and an old request must not stand in the way of the unique index.
drop function private.expire_requests();
create function private.expire_requests(p_car uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_now timestamptz := private.clock(); v_ids uuid[]; n int;
begin
  if p_car is null then
    select array_agg(x.id) into v_ids from (select id from public.bookings where status = 'requested' and expires_at <= v_now order by id for no key update skip locked) x;
  else
    select array_agg(x.id) into v_ids from (select id from public.bookings where status = 'requested' and expires_at <= v_now and car_id = p_car order by id for no key update) x;
  end if;
  with x as (
    update public.bookings set status = 'expired' where id = any (v_ids) returning id, expires_at, proposed_day
  ), e as (
    insert into public.booking_events (booking_id, status, note, actor, created_at)
    select id, 'expired', case when proposed_day is null then 'Center did not respond in time' else 'Customer did not answer in time' end, 'admin', expires_at from x
  )
  select count(*) into n from x;
  return n;
end $$;
-- Schedule every 5 minutes with pg_cron (migration 12):
-- select cron.schedule('expire-requests', '*/5 * * * *', 'select private.expire_requests()');

create function private.has_open_booking(p_car uuid, p_now timestamptz, p_day date default null, p_win public.time_window default null, p_except uuid default null) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.bookings where car_id = p_car and id is distinct from p_except and private.is_open(status, expires_at, p_now)
    and (p_day is null or (day = p_day and win = p_win)));
$$;

-- ---------- 6. Rows that exist ----------
alter table public.bookings add column if not exists completed_at timestamptz;
alter table public.bookings disable trigger bookings_touch; -- nobody changed these rows, so updated_at keeps its value
update public.bookings b set completed_at = coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = b.id and e.status = 'completed'), b.updated_at)
 where b.status = 'completed' and b.completed_at is null;
-- Open requests from before 07 get the end that the new rules give them. Until now a suggested time never ended.
update public.bookings b set expires_at = case
    when b.proposed_day is not null then coalesce(b.expires_at, private.suggestion_until(b.updated_at, b.proposed_day, b.proposed_win, c.opens_at, c.closes_at))
    else least(b.expires_at, private.window_end(b.day, b.win, c.opens_at, c.closes_at)) end
  from public.centers c where c.id = b.center_id and b.status = 'requested';
alter table public.bookings enable trigger bookings_touch;

-- ---------- 7. The customer ----------
drop function public.create_booking(uuid, uuid, uuid, date, public.time_window, text);
create function public.create_booking(p_car uuid, p_center uuid, p_package uuid, p_day date, p_win public.time_window, p_expected_price int, p_notes text default null) returns uuid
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
    insert into public.bookings (customer_id, car_id, center_id, package_id, day, win, quoted_price_egp, customer_notes, expires_at, service_name, service_name_ar, created_at)
    values (v_me.id, p_car, p_center, p_package, p_day, p_win, v_price, nullif(private.clean_name(p_notes), ''), v_until, v_service.name, v_service.name_ar, v_now)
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
  perform private.refuse(private.cancel_error(b.status, b.expires_at, v_now, b.day, b.win, v_center.opens_at, v_center.closes_at));
  perform private.refuse(private.text_error(p_reason));
  update public.bookings set status = 'cancelled' where id = p_booking;
  -- The reason is in the timeline only: center_note belongs to the center.
  perform private.log_event(p_booking, 'cancelled', case when private.never_marked(b.status, v_now, b.day) then 'Closed: the center did not mark this visit' else p_reason end, 'customer', v_now);
end $$;

-- Customer taps "Confirm" on the reminder.
create or replace function public.confirm_attendance(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings;
begin
  if not exists (select 1 from public.bookings where id = p_booking and customer_id = auth.uid()) then raise exception 'Booking not found'; end if;
  b := private.lock_booking(p_booking);
  if b.status <> 'confirmed' then raise exception 'Only confirmed bookings can be confirmed'; end if;
  update public.bookings set customer_confirmed = true where id = p_booking;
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
  perform private.lock_slot(b.center_id, b.proposed_day, b.proposed_win);
  v_now := private.clock();
  if private.is_overdue(b.status, b.expires_at, v_now) then raise exception 'There is no new time to accept'; end if;
  if v_center.status <> 'approved' then raise exception 'This center is not taking bookings'; end if;
  perform private.refuse(private.time_error(v_now, b.proposed_day, b.proposed_win, v_center.opens_at, v_center.closes_at));
  if private.has_open_booking(b.car_id, v_now, b.proposed_day, b.proposed_win, b.id) then raise exception 'This car already has an open booking at that time'; end if;
  perform private.refuse(private.slot_error(b.center_id, b.proposed_day, b.proposed_win, v_now, b.id));
  begin
    update public.bookings set day = b.proposed_day, win = b.proposed_win, proposed_day = null, proposed_win = null, status = 'confirmed', expires_at = null where id = p_booking;
  exception when unique_violation then raise exception 'This car already has an open booking at that time';
  end;
  perform private.log_event(p_booking, 'confirmed', 'Customer accepted the new time', 'customer', v_now);
end $$;

create or replace function public.decide_extra_work(p_extra uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_booking uuid;
begin
  select e.booking_id into v_booking from public.extra_work e join public.bookings b on b.id = e.booking_id where e.id = p_extra and b.customer_id = auth.uid();
  if v_booking is null then raise exception 'Request not found'; end if;
  if p_approve is null then raise exception 'Unknown action'; end if;
  perform private.lock_booking(v_booking);
  update public.extra_work set status = case when p_approve then 'approved'::public.extra_status else 'declined'::public.extra_status end, decided_at = private.clock()
   where id = p_extra and status = 'pending';
  if not found then raise exception 'This request was already answered'; end if;
end $$;

create or replace function public.add_review(p_booking uuid, p_rating smallint, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_name text;
begin
  select * into b from public.bookings where id = p_booking and customer_id = auth.uid();
  if b.id is null then raise exception 'Booking not found'; end if;
  perform private.lock_center(b.center_id, true); -- the review changes its rating
  b := private.lock_booking(p_booking);
  if b.status <> 'completed' then raise exception 'You can review a center after a completed visit'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Pick 1 to 5 stars'; end if;
  perform private.refuse(private.text_error(p_comment));
  select private.first_name(full_name) into v_name from public.profiles where id = auth.uid();
  insert into public.reviews (booking_id, center_id, customer_id, rating, comment, reviewer_name)
  values (p_booking, b.center_id, auth.uid(), p_rating, p_comment, v_name)
  on conflict (booking_id) do update set rating = excluded.rating, comment = excluded.comment;
end $$;

create or replace function public.archive_car(p_car uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.cars;
begin
  if not exists (select 1 from public.cars where id = p_car and owner_id = auth.uid()) then raise exception 'This car is not in your garage'; end if;
  c := private.lock_car(p_car);
  if c.archived_at is not null then raise exception 'This car is not in your garage'; end if;
  perform private.expire_requests(p_car);
  if private.has_open_booking(p_car, private.clock()) then raise exception 'This car has an open booking. Cancel it first'; end if;
  update public.cars set archived_at = private.clock() where id = p_car;
end $$;

-- ---------- 8. The center ----------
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
  if not private.is_open(b.status, b.expires_at, v_now) or b.status <> 'requested' then raise exception 'This request was already answered or expired'; end if;
  perform private.refuse(private.text_error(p_note));

  if p_action = 'accept' then -- it uses the spot that it already holds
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
declare b public.bookings; v_center public.centers; v_now timestamptz;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not private.owns_center(b.center_id) then raise exception 'Booking not found'; end if;
  if p_status = 'no_show' then perform private.lock_customer(b.customer_id); end if;
  v_center := private.lock_center(b.center_id);
  b := private.lock_booking(p_booking);
  v_now := private.clock();
  if not coalesce(private.can_advance(b.status, p_status), false) then raise exception 'Cannot move a % booking to %', b.status, p_status; end if;
  if p_status = 'no_show' and v_now < private.window_end(b.day, b.win, v_center.opens_at, v_center.closes_at) then
    raise exception 'You can mark a no-show after the visit time has ended';
  end if;
  perform private.refuse(private.text_error(p_note));
  update public.bookings set status = p_status where id = p_booking;
  perform private.log_event(p_booking, p_status, p_note, 'center', v_now);
  if p_status = 'no_show' then
    update public.profiles set no_show_count = no_show_count + 1, last_no_show_at = v_now where id = b.customer_id;
  end if;
end $$;

create or replace function public.request_extra_work(p_booking uuid, p_description text, p_price int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_id uuid;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not private.owns_center(b.center_id) then raise exception 'Booking not found'; end if;
  b := private.lock_booking(p_booking);
  if b.status not in ('arrived', 'in_progress') then raise exception 'Booking not in service'; end if;
  if coalesce(private.clean_name(p_description), '') = '' or coalesce(p_price, 0) <= 0 then raise exception 'Describe the work and enter a price'; end if;
  if p_price > 1000000 then raise exception 'Enter a price up to 1,000,000'; end if;
  perform private.refuse(private.text_error(p_description));
  insert into public.extra_work (booking_id, description, price_egp, created_at) values (p_booking, private.clean_name(p_description), p_price, private.clock()) returning id into v_id;
  return v_id;
end $$;

drop function public.complete_booking(uuid, int, int, date, int, text);
create function public.complete_booking(p_booking uuid, p_final_price int, p_mileage int, p_mileage_confirmed boolean default false, p_next_date date default null, p_next_km int default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_center public.centers; v_car public.cars; v_now timestamptz; v_agreed int; v_title text; v_title_ar text;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not private.owns_center(b.center_id) then raise exception 'Booking not found'; end if;
  v_center := private.lock_center(b.center_id);
  v_car := private.lock_car(b.car_id);
  b := private.lock_booking(p_booking);
  v_now := private.clock();
  if b.status not in ('arrived', 'in_progress') then raise exception 'Start the service before completing it'; end if;
  if exists (select 1 from public.extra_work where booking_id = p_booking and status = 'pending') then raise exception 'Wait for the customer to answer the extra-work request'; end if;
  v_agreed := least(2147483647, b.quoted_price_egp + (select coalesce(sum(price_egp), 0) from public.extra_work where booking_id = p_booking and status = 'approved'));
  perform private.refuse(private.completion_error(p_final_price, p_mileage, p_mileage_confirmed, v_agreed, v_car.current_mileage));
  perform private.refuse(private.text_error(p_note));

  -- The service as the customer booked it, also when it was renamed or archived since. The center as it is called today.
  v_title := b.service_name; v_title_ar := b.service_name_ar;
  if v_title is null then select name, name_ar into v_title, v_title_ar from public.service_packages where id = b.package_id; end if;

  update public.bookings set status = 'completed', final_price_egp = p_final_price, mileage_at_service = p_mileage, center_note = coalesce(p_note, center_note), completed_at = v_now where id = p_booking;
  perform private.log_event(p_booking, 'completed', p_note, 'center', v_now);
  insert into public.service_records (car_id, booking_id, center_id, title, title_ar, center_name, center_name_ar, service_date, mileage, price_egp, next_service_date, next_service_km, verified, notes)
  values (b.car_id, b.id, b.center_id, v_title, v_title_ar, v_center.name, v_center.name_ar, private.cairo_day(v_now), p_mileage, p_final_price, p_next_date, case when p_next_km > 0 then p_next_km end, true, p_note);
  -- A lower reading only gets here once the center confirmed it, so it replaces a mistyped higher one.
  update public.cars set current_mileage = p_mileage where id = b.car_id;
end $$;

-- ---------- 9. What people write straight into a table ----------
-- As in 06, and: the price of a booking belongs to the model it was made for.
create or replace function private.check_car() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' or new.year is distinct from old.year)
     and new.year not between 1980 and extract(year from now() at time zone 'Africa/Cairo') + 1 then
    raise exception 'Pick the model and year';
  end if;
  if tg_op = 'UPDATE' and new.car_model_id is distinct from old.car_model_id and private.has_open_booking(new.id, private.clock()) then
    raise exception 'This car has an open booking, so its model cannot change now';
  end if;
  return new;
end $$;

-- A block takes spots that are free. Closing a whole day is always possible: the bookings of that day stay, and the center sees them.
create function private.check_block() returns trigger
language plpgsql security definer set search_path = '' as $$
declare w public.time_window; v_now timestamptz;
begin
  if auth.uid() is not null and not private.owns_center(new.center_id) then return new; end if; -- the policy refuses it
  perform private.lock_center(new.center_id);
  foreach w in array enum_range(null::public.time_window) loop
    if new.win is null or new.win = w then perform private.lock_slot(new.center_id, new.day, w); end if;
  end loop;
  v_now := private.clock();
  if new.day < private.cairo_day(v_now) then raise exception 'Pick today or a later day'; end if;
  if new.win is null then new.slots := 0; return new; end if;
  if new.slots < 1 then raise exception 'Enter how many spots, 1 or more'; end if;
  if new.slots > private.slot_total(new.center_id, new.day, new.win) - private.slot_used(new.center_id, new.day, new.win, v_now) then
    raise exception 'There are not that many free spots to block';
  end if;
  return new;
end $$;
create trigger capacity_blocks_check before insert on public.capacity_blocks for each row execute function private.check_block();

-- ---------- 10. Who may call what ----------
revoke all on function
  public.free_spots(uuid, date, date, uuid),
  public.create_booking(uuid, uuid, uuid, date, public.time_window, int, text),
  public.complete_booking(uuid, int, int, boolean, date, int, text),
  private.clock(), private.cairo_day(timestamptz), private.cairo_moment(date, interval),
  private.window_end(date, public.time_window, time, time), private.pick_until(date, public.time_window, time, time),
  private.answer_by(timestamptz, time, time, smallint[], date[], int, date, public.time_window), private.suggestion_until(timestamptz, date, public.time_window, time, time),
  private.refuse(text), private.text_error(text),
  private.is_overdue(public.booking_status, timestamptz, timestamptz), private.is_open(public.booking_status, timestamptz, timestamptz),
  private.time_error(timestamptz, date, public.time_window, time, time), private.is_paused(int, timestamptz, timestamptz),
  private.can_advance(public.booking_status, public.booking_status), private.never_marked(public.booking_status, timestamptz, date),
  private.cancel_error(public.booking_status, timestamptz, timestamptz, date, public.time_window, time, time), private.completion_error(int, int, boolean, int, int),
  private.lock_customer(uuid), private.lock_center(uuid, boolean), private.lock_car(uuid), private.lock_service(uuid), private.lock_booking(uuid),
  private.lock_slot(uuid, date, public.time_window),
  private.slot_total(uuid, date, public.time_window), private.slot_used(uuid, date, public.time_window, timestamptz, uuid), private.slot_error(uuid, date, public.time_window, timestamptz, uuid),
  private.log_event(uuid, public.booking_status, text, public.user_role, timestamptz), private.expire_requests(uuid),
  private.has_open_booking(uuid, timestamptz, date, public.time_window, uuid), private.check_block()
from public, anon, authenticated, service_role;
grant execute on function
  public.free_spots(uuid, date, date, uuid),
  public.create_booking(uuid, uuid, uuid, date, public.time_window, int, text),
  public.complete_booking(uuid, int, int, boolean, date, int, text)
to authenticated;

commit;

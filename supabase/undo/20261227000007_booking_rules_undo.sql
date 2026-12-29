-- Undoes supabase/migrations/20261227000007_booking_rules.sql. Not advised: it brings back every hole that 07 closed, such as two people
-- taking the last spot, a price that changes without a word, and visits completed above the agreed price.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Use it only if 07 breaks the app, together with the version of the app from before 07. Then remove 07 from
-- supabase_migrations.schema_migrations if the CLI ran it. Only for a database that stopped at 07.
--
-- No row is changed or lost, and bookings.completed_at stays with what it holds. What you will notice:
-- * Requests keep the deadline that 07 gave them. New ones count every hour again, also at night.
-- * Suggested times never end and hold no spot, so a center can promise one spot to two people.
-- * Visits completed after the undo have no completed_at. If 07 runs again later, it fills them.
begin;

drop trigger capacity_blocks_check on public.capacity_blocks;
drop index public.bookings_suggested_slot;
drop function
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
  private.has_open_booking(uuid, timestamptz, date, public.time_window, uuid), private.check_block();

-- The functions as they were in 04, 05 and 06
create or replace function public.window_capacity(p_center uuid, p_day date, p_win public.time_window)
returns table (total int, used int, free int)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_total int;
  v_used int;
  v_closed boolean;
begin
  select exists (select 1 from public.capacity_blocks where center_id = p_center and day = p_day and win is null)
      or extract(dow from p_day)::smallint = any (c.closed_days)
    into v_closed
    from public.centers c where c.id = p_center and private.can_see_center(c.id);

  if coalesce(v_closed, true) then
    return query select 0, 0, 0; return;
  end if;

  select coalesce((select slots from public.capacity_windows
                    where center_id = p_center and weekday = extract(dow from p_day)::smallint and win = p_win), 0)
    into v_total;

  select (select count(*) from public.bookings
           where center_id = p_center and day = p_day and win = p_win
             and status in ('requested', 'confirmed', 'arrived', 'in_progress'))
       + coalesce((select sum(slots) from public.capacity_blocks
                    where center_id = p_center and day = p_day and win = p_win), 0)
    into v_used;

  return query select v_total, v_used, greatest(v_total - v_used, 0);
end $$;

create or replace function private.log_event(p_booking uuid, p_status public.booking_status, p_note text, p_actor public.user_role)
returns void language sql security definer set search_path = '' as $$
  insert into public.booking_events (booking_id, status, note, actor) values (p_booking, p_status, p_note, p_actor);
$$;

create or replace function private.expire_requests() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with x as (
    update public.bookings set status = 'expired'
     where status = 'requested' and expires_at < now() and proposed_day is null
     returning id
  ), e as (
    insert into public.booking_events (booking_id, status, note, actor)
    select id, 'expired', 'Center did not respond in time', 'admin' from x
  )
  select count(*) into n from x;
  return n;
end $$;

create or replace function public.create_booking(
  p_car uuid, p_center uuid, p_package uuid, p_day date, p_win public.time_window, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_model int; v_brand smallint; v_price int; v_free int; v_hours smallint;
  v_noshows int; v_last timestamptz; v_id uuid; v_service public.service_packages%rowtype;
begin
  select car_model_id into v_model from public.cars where id = p_car and owner_id = auth.uid() and archived_at is null for share;
  if v_model is null then raise exception 'This car is not in your garage'; end if;

  if not exists (select 1 from public.centers where id = p_center and status = 'approved') then
    raise exception 'This center is not taking bookings';
  end if;

  select brand_id into v_brand from public.car_models where id = v_model;
  if not exists (select 1 from public.center_brands where center_id = p_center and brand_id = v_brand) then
    raise exception 'This center does not service your car brand';
  end if;

  select * into v_service from public.service_packages where id = p_package and center_id = p_center for share;
  if v_service.archived_at is not null then raise exception 'Service not found'; end if;
  select price_egp into v_price from public.package_prices
   where package_id = v_service.id and car_model_id = v_model and v_service.active;
  if v_price is null then raise exception 'No price for this service on your car model yet'; end if;

  if p_day < current_date then raise exception 'Pick today or a later day'; end if;

  select free into v_free from public.window_capacity(p_center, p_day, p_win);
  if v_free <= 0 then raise exception 'That window is full. Pick another time'; end if;

  -- Repeat no-shows: 3 in 90 days pauses booking until a deposit flow is added.
  select no_show_count, last_no_show_at into v_noshows, v_last from public.profiles where id = auth.uid();
  if v_noshows >= 3 and v_last > now() - interval '90 days' then
    raise exception 'Booking is paused after 3 missed visits. Contact support to continue';
  end if;

  select response_hours into v_hours from public.centers where id = p_center;

  insert into public.bookings (customer_id, car_id, center_id, package_id, day, win, quoted_price_egp, customer_notes, expires_at, service_name, service_name_ar)
  values (auth.uid(), p_car, p_center, p_package, p_day, p_win, v_price, p_notes, now() + make_interval(hours => v_hours), v_service.name, v_service.name_ar)
  returning id into v_id;

  perform private.log_event(v_id, 'requested', null, 'customer');
  return v_id;
end $$;

create or replace function public.cancel_booking(p_booking uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.bookings set status = 'cancelled', center_note = coalesce(p_reason, center_note)
   where id = p_booking and customer_id = auth.uid() and status in ('requested', 'confirmed');
  if not found then raise exception 'This booking can no longer be cancelled'; end if;
  perform private.log_event(p_booking, 'cancelled', p_reason, 'customer');
end $$;

create or replace function public.confirm_attendance(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.bookings set customer_confirmed = true
   where id = p_booking and customer_id = auth.uid() and status = 'confirmed';
  if not found then raise exception 'Only confirmed bookings can be confirmed'; end if;
end $$;

create or replace function public.accept_proposal(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.bookings set day = proposed_day, win = proposed_win, proposed_day = null, proposed_win = null,
                      status = 'confirmed', expires_at = null
   where id = p_booking and customer_id = auth.uid() and status = 'requested' and proposed_day is not null;
  if not found then raise exception 'There is no new time to accept'; end if;
  perform private.log_event(p_booking, 'confirmed', 'Customer accepted the new time', 'customer');
end $$;

create or replace function public.decide_extra_work(p_extra uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.extra_work e set status = case when p_approve then 'approved'::public.extra_status else 'declined'::public.extra_status end,
                          decided_at = now()
    from public.bookings b
   where e.id = p_extra and b.id = e.booking_id and b.customer_id = auth.uid() and e.status = 'pending';
  if not found then raise exception 'This request was already answered'; end if;
end $$;

create or replace function public.add_review(p_booking uuid, p_rating smallint, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_center uuid; v_name text;
begin
  select center_id into v_center from public.bookings
   where id = p_booking and customer_id = auth.uid() and status = 'completed';
  if v_center is null then raise exception 'You can review a center after a completed visit'; end if;
  select private.first_name(full_name) into v_name from public.profiles where id = auth.uid();
  insert into public.reviews (booking_id, center_id, customer_id, rating, comment, reviewer_name)
  values (p_booking, v_center, auth.uid(), p_rating, p_comment, v_name)
  on conflict (booking_id) do update set rating = excluded.rating, comment = excluded.comment;
end $$;

create or replace function public.archive_car(p_car uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.cars where id = p_car and owner_id = auth.uid() and archived_at is null for update;
  if not found then raise exception 'This car is not in your garage'; end if;
  -- A new statement, so it also sees a booking that was written while the line above waited.
  if exists (select 1 from public.bookings where car_id = p_car and status in ('requested', 'confirmed', 'arrived', 'in_progress')) then
    raise exception 'This car has an open booking. Cancel it first';
  end if;
  update public.cars set archived_at = now() where id = p_car;
end $$;

create or replace function public.center_respond(
  p_booking uuid, p_action text, p_day date default null, p_win public.time_window default null, p_note text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_center uuid;
begin
  select center_id into v_center from public.bookings where id = p_booking and status = 'requested';
  if v_center is null or not private.owns_center(v_center) then raise exception 'Request not found'; end if;

  if p_action = 'accept' then
    update public.bookings set status = 'confirmed', center_note = p_note, expires_at = null where id = p_booking;
    perform private.log_event(p_booking, 'confirmed', p_note, 'center');
  elsif p_action = 'reject' then
    update public.bookings set status = 'rejected', center_note = p_note where id = p_booking;
    perform private.log_event(p_booking, 'rejected', p_note, 'center');
  elsif p_action = 'propose' then
    if p_day is null or p_win is null then raise exception 'Pick the new day and window'; end if;
    update public.bookings set proposed_day = p_day, proposed_win = p_win, center_note = p_note, expires_at = null
     where id = p_booking;
    perform private.log_event(p_booking, 'requested', coalesce(p_note, 'Center suggested another time'), 'center');
  else
    raise exception 'Unknown action';
  end if;
end $$;

create or replace function public.advance_booking(p_booking uuid, p_status public.booking_status, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_center uuid; v_from public.booking_status; v_customer uuid;
begin
  select center_id, status, customer_id into v_center, v_from, v_customer from public.bookings where id = p_booking;
  if v_center is null or not private.owns_center(v_center) then raise exception 'Booking not found'; end if;

  if not (
       (v_from = 'confirmed' and p_status in ('arrived', 'no_show'))
    or (v_from = 'arrived' and p_status = 'in_progress')
  ) then
    raise exception 'Cannot move a % booking to %', v_from, p_status;
  end if;

  update public.bookings set status = p_status where id = p_booking;
  perform private.log_event(p_booking, p_status, p_note, 'center');

  if p_status = 'no_show' then
    update public.profiles set no_show_count = no_show_count + 1, last_no_show_at = now() where id = v_customer;
  end if;
end $$;

create or replace function public.request_extra_work(p_booking uuid, p_description text, p_price int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_center uuid; v_id uuid;
begin
  select center_id into v_center from public.bookings where id = p_booking and status in ('arrived', 'in_progress');
  if v_center is null or not private.owns_center(v_center) then raise exception 'Booking not in service'; end if;
  insert into public.extra_work (booking_id, description, price_egp) values (p_booking, p_description, p_price)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.complete_booking(
  p_booking uuid, p_final_price int, p_mileage int, p_next_date date, p_next_km int, p_note text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings%rowtype; v_title text; v_title_ar text; v_center text; v_center_ar text;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not private.owns_center(b.center_id) then raise exception 'Booking not found'; end if;
  if b.status not in ('arrived', 'in_progress') then raise exception 'Start the service before completing it'; end if;
  if exists (select 1 from public.extra_work where booking_id = p_booking and status = 'pending') then
    raise exception 'Wait for the customer to answer the extra-work request';
  end if;

  -- The service as the customer booked it, also when it was renamed or archived since. The center as it is called today.
  v_title := b.service_name; v_title_ar := b.service_name_ar;
  if v_title is null then select name, name_ar into v_title, v_title_ar from public.service_packages where id = b.package_id; end if;
  select name, name_ar into v_center, v_center_ar from public.centers where id = b.center_id;

  update public.bookings set status = 'completed', final_price_egp = p_final_price, mileage_at_service = p_mileage,
                      center_note = coalesce(p_note, center_note)
   where id = p_booking;
  perform private.log_event(p_booking, 'completed', p_note, 'center');

  insert into public.service_records (car_id, booking_id, center_id, title, title_ar, center_name, center_name_ar, service_date, mileage, price_egp,
                               next_service_date, next_service_km, verified, notes)
  values (b.car_id, b.id, b.center_id, v_title, v_title_ar, v_center, v_center_ar, current_date, p_mileage, p_final_price,
          p_next_date, p_next_km, true, p_note);

  update public.cars set current_mileage = greatest(current_mileage, coalesce(p_mileage, 0)) where id = b.car_id;
end $$;

create or replace function private.check_car() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' or new.year is distinct from old.year)
     and new.year not between 1980 and extract(year from now() at time zone 'Africa/Cairo') + 1 then
    raise exception 'Pick the model and year';
  end if;
  return new;
end $$;

revoke all on function
  public.window_capacity(uuid, date, public.time_window), public.create_booking(uuid, uuid, uuid, date, public.time_window, text),
  public.complete_booking(uuid, int, int, date, int, text), private.log_event(uuid, public.booking_status, text, public.user_role), private.expire_requests()
from public, anon, authenticated, service_role;
grant execute on function
  public.window_capacity(uuid, date, public.time_window), public.create_booking(uuid, uuid, uuid, date, public.time_window, text),
  public.complete_booking(uuid, int, int, date, int, text)
to authenticated;

commit;

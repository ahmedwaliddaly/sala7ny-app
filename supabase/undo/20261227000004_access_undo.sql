-- Undoes supabase/migrations/20261227000004_access.sql. It brings every hole of 0.2 (1 to 4) back.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Use it only if 04 breaks the app, together with the version of the app from before 04. Then remove 04 from
-- supabase_migrations.schema_migrations if the CLI ran it. No row is changed.
-- It opens every table to the API roles, as older Supabase projects did, because the older app needs that.
-- Only for a database that stopped at 04. If a later migration has run, undo that one first.
begin;

-- Policies and triggers of 04
do $$ declare p record; begin
  for p in select policyname, tablename from pg_catalog.pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
drop trigger profiles_guard on public.profiles;
drop trigger centers_guard on public.centers;
drop function private.guard_profile(), private.guard_center(), private.make_admin(text), private.is_center_account(),
  private.can_see_center(uuid), private.was_customer_of(uuid),
  public.center_reviews(uuid), public.center_plans(), public.admin_set_center_status(uuid, public.center_status);

alter function private.is_admin() set schema public;
alter function private.owns_center(uuid) set schema public;
alter function private.handle_new_user() set schema public;
alter function private.refresh_center_rating() set schema public;
alter function private.touch_updated_at() set schema public;
alter function private.log_event(uuid, public.booking_status, text, public.user_role) set schema public;
alter function private.expire_requests() set schema public;
drop schema private;

-- The functions as they were in the first migrations
set local search_path = public;
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function owns_center(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from centers where id = c and owner_id = auth.uid());
$$;

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, phone, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    new.raw_user_meta_data->>'phone',
    case when new.raw_user_meta_data->>'role' = 'center' then 'center'::user_role else 'customer'::user_role end
  );
  return new;
end $$;

create or replace function refresh_center_rating() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update centers c set
    rating_avg = coalesce((select round(avg(rating)::numeric, 1) from reviews where center_id = c.id), 0),
    rating_count = (select count(*) from reviews where center_id = c.id)
  where c.id = coalesce(new.center_id, old.center_id);
  return null;
end $$;

create or replace function protect_profile_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() and current_setting('sala7ny.internal', true) is distinct from 'on' then
    new.role := old.role;
    new.no_show_count := old.no_show_count;
    new.last_no_show_at := old.last_no_show_at;
  end if;
  return new;
end $$;

create or replace function protect_center_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then
    if tg_op = 'INSERT' then
      new.status := 'pending';
      new.plan := 'trial';
      new.trial_ends_at := current_date + 90;
      new.rating_avg := 0;
      new.rating_count := 0;
    else
      new.status := old.status;
      new.plan := old.plan;
      new.trial_ends_at := old.trial_ends_at;
      new.monthly_fee_egp := old.monthly_fee_egp;
      new.owner_id := old.owner_id;
    end if;
  end if;
  return new;
end $$;

create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create or replace function window_capacity(p_center uuid, p_day date, p_win time_window)
returns table (total int, used int, free int)
language plpgsql stable security definer set search_path = public as $$
declare
  v_total int;
  v_used int;
  v_closed boolean;
begin
  select exists (select 1 from capacity_blocks where center_id = p_center and day = p_day and win is null)
      or extract(dow from p_day)::smallint = any (c.closed_days)
    into v_closed
    from centers c where c.id = p_center;

  if coalesce(v_closed, true) then
    return query select 0, 0, 0; return;
  end if;

  select coalesce((select slots from capacity_windows
                    where center_id = p_center and weekday = extract(dow from p_day)::smallint and win = p_win), 0)
    into v_total;

  select (select count(*) from bookings
           where center_id = p_center and day = p_day and win = p_win
             and status in ('requested', 'confirmed', 'arrived', 'in_progress'))
       + coalesce((select sum(slots) from capacity_blocks
                    where center_id = p_center and day = p_day and win = p_win), 0)
    into v_used;

  return query select v_total, v_used, greatest(v_total - v_used, 0);
end $$;

create or replace function log_event(p_booking uuid, p_status booking_status, p_note text, p_actor user_role)
returns void language sql security definer set search_path = public as $$
  insert into booking_events (booking_id, status, note, actor) values (p_booking, p_status, p_note, p_actor);
$$;

create or replace function expire_requests() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with x as (
    update bookings set status = 'expired'
     where status = 'requested' and expires_at < now() and proposed_day is null
     returning id
  )
  select count(*) into n from x;
  insert into booking_events (booking_id, status, note, actor)
    select id, 'expired', 'Center did not respond in time', 'admin' from bookings
     where status = 'expired' and updated_at > now() - interval '1 minute';
  return n;
end $$;

create or replace function create_booking(
  p_car uuid, p_center uuid, p_package uuid, p_day date, p_win time_window, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_model int; v_brand smallint; v_price int; v_free int; v_hours smallint;
  v_noshows int; v_last timestamptz; v_id uuid;
begin
  select car_model_id into v_model from cars where id = p_car and owner_id = auth.uid();
  if v_model is null then raise exception 'This car is not in your garage'; end if;

  if not exists (select 1 from centers where id = p_center and status = 'approved') then
    raise exception 'This center is not taking bookings';
  end if;

  select brand_id into v_brand from car_models where id = v_model;
  if not exists (select 1 from center_brands where center_id = p_center and brand_id = v_brand) then
    raise exception 'This center does not service your car brand';
  end if;

  select pp.price_egp into v_price
    from package_prices pp join service_packages sp on sp.id = pp.package_id
   where pp.package_id = p_package and pp.car_model_id = v_model and sp.center_id = p_center and sp.active;
  if v_price is null then raise exception 'No price for this service on your car model yet'; end if;

  if p_day < current_date then raise exception 'Pick today or a later day'; end if;

  select free into v_free from window_capacity(p_center, p_day, p_win);
  if v_free <= 0 then raise exception 'That window is full. Pick another time'; end if;

  -- Repeat no-shows: 3 in 90 days pauses booking until a deposit flow is added.
  select no_show_count, last_no_show_at into v_noshows, v_last from profiles where id = auth.uid();
  if v_noshows >= 3 and v_last > now() - interval '90 days' then
    raise exception 'Booking is paused after 3 missed visits. Contact support to continue';
  end if;

  select response_hours into v_hours from centers where id = p_center;

  insert into bookings (customer_id, car_id, center_id, package_id, day, win, quoted_price_egp, customer_notes, expires_at)
  values (auth.uid(), p_car, p_center, p_package, p_day, p_win, v_price, p_notes, now() + make_interval(hours => v_hours))
  returning id into v_id;

  perform log_event(v_id, 'requested', null, 'customer');
  return v_id;
end $$;

create or replace function cancel_booking(p_booking uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  update bookings set status = 'cancelled', center_note = coalesce(p_reason, center_note)
   where id = p_booking and customer_id = auth.uid() and status in ('requested', 'confirmed');
  if not found then raise exception 'This booking can no longer be cancelled'; end if;
  perform log_event(p_booking, 'cancelled', p_reason, 'customer');
end $$;

create or replace function confirm_attendance(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update bookings set customer_confirmed = true
   where id = p_booking and customer_id = auth.uid() and status = 'confirmed';
  if not found then raise exception 'Only confirmed bookings can be confirmed'; end if;
end $$;

create or replace function accept_proposal(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update bookings set day = proposed_day, win = proposed_win, proposed_day = null, proposed_win = null,
                      status = 'confirmed', expires_at = null
   where id = p_booking and customer_id = auth.uid() and status = 'requested' and proposed_day is not null;
  if not found then raise exception 'There is no new time to accept'; end if;
  perform log_event(p_booking, 'confirmed', 'Customer accepted the new time', 'customer');
end $$;

create or replace function decide_extra_work(p_extra uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update extra_work e set status = case when p_approve then 'approved'::extra_status else 'declined'::extra_status end,
                          decided_at = now()
    from bookings b
   where e.id = p_extra and b.id = e.booking_id and b.customer_id = auth.uid() and e.status = 'pending';
  if not found then raise exception 'This request was already answered'; end if;
end $$;

create or replace function add_review(p_booking uuid, p_rating smallint, p_comment text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_center uuid;
begin
  select center_id into v_center from bookings
   where id = p_booking and customer_id = auth.uid() and status = 'completed';
  if v_center is null then raise exception 'You can review a center after a completed visit'; end if;
  insert into reviews (booking_id, center_id, customer_id, rating, comment)
  values (p_booking, v_center, auth.uid(), p_rating, p_comment)
  on conflict (booking_id) do update set rating = excluded.rating, comment = excluded.comment;
end $$;

create or replace function center_respond(
  p_booking uuid, p_action text, p_day date default null, p_win time_window default null, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare v_center uuid;
begin
  select center_id into v_center from bookings where id = p_booking and status = 'requested';
  if v_center is null or not owns_center(v_center) then raise exception 'Request not found'; end if;

  if p_action = 'accept' then
    update bookings set status = 'confirmed', center_note = p_note, expires_at = null where id = p_booking;
    perform log_event(p_booking, 'confirmed', p_note, 'center');
  elsif p_action = 'reject' then
    update bookings set status = 'rejected', center_note = p_note where id = p_booking;
    perform log_event(p_booking, 'rejected', p_note, 'center');
  elsif p_action = 'propose' then
    if p_day is null or p_win is null then raise exception 'Pick the new day and window'; end if;
    update bookings set proposed_day = p_day, proposed_win = p_win, center_note = p_note, expires_at = null
     where id = p_booking;
    perform log_event(p_booking, 'requested', coalesce(p_note, 'Center suggested another time'), 'center');
  else
    raise exception 'Unknown action';
  end if;
end $$;

create or replace function advance_booking(p_booking uuid, p_status booking_status, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare v_center uuid; v_from booking_status; v_customer uuid;
begin
  select center_id, status, customer_id into v_center, v_from, v_customer from bookings where id = p_booking;
  if v_center is null or not owns_center(v_center) then raise exception 'Booking not found'; end if;

  if not (
       (v_from = 'confirmed' and p_status in ('arrived', 'no_show'))
    or (v_from = 'arrived' and p_status = 'in_progress')
  ) then
    raise exception 'Cannot move a % booking to %', v_from, p_status;
  end if;

  update bookings set status = p_status where id = p_booking;
  perform log_event(p_booking, p_status, p_note, 'center');

  if p_status = 'no_show' then
    perform set_config('sala7ny.internal', 'on', true);
    update profiles set no_show_count = no_show_count + 1, last_no_show_at = now() where id = v_customer;
  end if;
end $$;

create or replace function request_extra_work(p_booking uuid, p_description text, p_price int) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_center uuid; v_id uuid;
begin
  select center_id into v_center from bookings where id = p_booking and status in ('arrived', 'in_progress');
  if v_center is null or not owns_center(v_center) then raise exception 'Booking not in service'; end if;
  insert into extra_work (booking_id, description, price_egp) values (p_booking, p_description, p_price)
  returning id into v_id;
  return v_id;
end $$;

create or replace function complete_booking(
  p_booking uuid, p_final_price int, p_mileage int, p_next_date date, p_next_km int, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; v_title text;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or not owns_center(b.center_id) then raise exception 'Booking not found'; end if;
  if b.status not in ('arrived', 'in_progress') then raise exception 'Start the service before completing it'; end if;
  if exists (select 1 from extra_work where booking_id = p_booking and status = 'pending') then
    raise exception 'Wait for the customer to answer the extra-work request';
  end if;

  select name into v_title from service_packages where id = b.package_id;

  update bookings set status = 'completed', final_price_egp = p_final_price, mileage_at_service = p_mileage,
                      center_note = coalesce(p_note, center_note)
   where id = p_booking;
  perform log_event(p_booking, 'completed', p_note, 'center');

  insert into service_records (car_id, booking_id, center_id, title, service_date, mileage, price_egp,
                               next_service_date, next_service_km, verified, notes)
  values (b.car_id, b.id, b.center_id, v_title, current_date, p_mileage, p_final_price,
          p_next_date, p_next_km, true, p_note);

  update cars set current_mileage = greatest(current_mileage, coalesce(p_mileage, 0)) where id = b.car_id;
end $$;

alter function touch_updated_at() reset search_path;
create trigger profiles_protect before update on profiles
  for each row execute function protect_profile_columns();
create trigger centers_protect before insert or update on centers
  for each row execute function protect_center_columns();

-- Catalog: public read
create policy "catalog read" on brands for select using (true);
create policy "catalog read" on car_models for select using (true);
create policy "admin writes brands" on brands for all using (is_admin()) with check (is_admin());
create policy "admin writes models" on car_models for all using (is_admin()) with check (is_admin());

-- Profiles
create policy "own profile" on profiles for select using (id = auth.uid() or is_admin());
create policy "centers see their customers" on profiles for select using (
  exists (select 1 from bookings b where b.customer_id = profiles.id and owns_center(b.center_id))
);
create policy "edit own profile" on profiles for update using (id = auth.uid() or is_admin());

-- Centers
create policy "approved centers are public" on centers for select
  using (status = 'approved' or owner_id = auth.uid() or is_admin());
create policy "owners create centers" on centers for insert with check (owner_id = auth.uid());
create policy "owners edit centers" on centers for update using (owner_id = auth.uid() or is_admin());

-- Center-owned config: public read, owner write
create policy "public read" on center_brands for select using (true);
create policy "owner write" on center_brands for all using (owns_center(center_id)) with check (owns_center(center_id));
create policy "public read" on service_packages for select using (true);
create policy "owner write" on service_packages for all using (owns_center(center_id)) with check (owns_center(center_id));
create policy "public read" on package_prices for select using (true);
create policy "owner write" on package_prices for all
  using (exists (select 1 from service_packages p where p.id = package_id and owns_center(p.center_id)))
  with check (exists (select 1 from service_packages p where p.id = package_id and owns_center(p.center_id)));
create policy "public read" on capacity_windows for select using (true);
create policy "owner write" on capacity_windows for all using (owns_center(center_id)) with check (owns_center(center_id));
create policy "owner read" on capacity_blocks for select using (owns_center(center_id) or is_admin());
create policy "owner write" on capacity_blocks for all using (owns_center(center_id)) with check (owns_center(center_id));

-- Cars
create policy "own cars" on cars for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "centers see booked cars" on cars for select using (
  exists (select 1 from bookings b where b.car_id = cars.id and owns_center(b.center_id))
);

-- Bookings: read by the two parties; all writes go through the functions above
create policy "parties read bookings" on bookings for select
  using (customer_id = auth.uid() or owns_center(center_id) or is_admin());
create policy "parties read events" on booking_events for select using (
  exists (select 1 from bookings b where b.id = booking_id and (b.customer_id = auth.uid() or owns_center(b.center_id) or is_admin()))
);
create policy "parties read extra work" on extra_work for select using (
  exists (select 1 from bookings b where b.id = booking_id and (b.customer_id = auth.uid() or owns_center(b.center_id)))
);

-- Service history: owner reads all; can add old records by hand (never marked verified)
create policy "owner reads history" on service_records for select using (
  exists (select 1 from cars c where c.id = car_id and c.owner_id = auth.uid())
  or (center_id is not null and owns_center(center_id))
);
create policy "owner adds manual records" on service_records for insert with check (
  verified = false and booking_id is null
  and exists (select 1 from cars c where c.id = car_id and c.owner_id = auth.uid())
);

-- Reviews: public read; written through add_review()
create policy "public reviews" on reviews for select using (true);

-- Grants as on an older Supabase project
alter default privileges grant execute on functions to public;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
-- Revoking on the table also removes the grants on single columns.
revoke all on
  public.brands, public.car_models, public.profiles, public.centers, public.center_brands, public.service_packages, public.package_prices,
  public.capacity_windows, public.capacity_blocks, public.cars, public.bookings, public.booking_events, public.extra_work, public.service_records, public.reviews
from anon, authenticated, service_role;
grant all on
  public.brands, public.car_models, public.profiles, public.centers, public.center_brands, public.service_packages, public.package_prices,
  public.capacity_windows, public.capacity_blocks, public.cars, public.bookings, public.booking_events, public.extra_work, public.service_records, public.reviews
to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant execute on function
  public.window_capacity(uuid, date, public.time_window),
  public.create_booking(uuid, uuid, uuid, date, public.time_window, text),
  public.cancel_booking(uuid, text),
  public.confirm_attendance(uuid),
  public.accept_proposal(uuid),
  public.decide_extra_work(uuid, boolean),
  public.add_review(uuid, smallint, text),
  public.center_respond(uuid, text, date, public.time_window, text),
  public.advance_booking(uuid, public.booking_status, text),
  public.request_extra_work(uuid, text, int),
  public.complete_booking(uuid, int, int, date, int, text),
  public.is_admin(),
  public.owns_center(uuid),
  public.handle_new_user(),
  public.refresh_center_rating(),
  public.touch_updated_at(),
  public.log_event(uuid, public.booking_status, text, public.user_role),
  public.expire_requests(),
  public.protect_profile_columns(),
  public.protect_center_columns()
to public, anon, authenticated, service_role;
revoke execute on function public.expire_requests() from anon, authenticated;
revoke execute on function public.log_event(uuid, public.booking_status, text, public.user_role) from anon, authenticated;

commit;

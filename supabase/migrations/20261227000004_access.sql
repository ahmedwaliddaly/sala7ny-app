-- Sala7ny 04: close the doors. Who may read, change and call what (docs/DATABASE-PLAN.md, sections D and F).
-- The booking rules themselves do not change here. They change in 07.
-- One transaction: if anything fails, nothing of it stays.
-- To undo it, run supabase/undo/20261227000004_access_undo.sql, together with the older version of the app.
begin;

-- ---------- 1. Later tables and functions start closed ----------
-- For everything the current role creates from now on. EXECUTE for PUBLIC can only be removed without "in schema".
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;

-- ---------- 2. Helpers move to a schema the API does not show ----------
create schema private;
revoke all on schema private from public, anon, authenticated, service_role;

-- The policies and triggers that use them follow by themselves. Function bodies do not, so all of those are written again below.
alter function public.is_admin() set schema private;
alter function public.owns_center(uuid) set schema private;
alter function public.log_event(uuid, public.booking_status, text, public.user_role) set schema private;
alter function public.expire_requests() set schema private;
alter function public.handle_new_user() set schema private;
alter function public.refresh_center_rating() set schema private;
alter function public.touch_updated_at() set schema private;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function private.owns_center(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.centers where id = c and owner_id = auth.uid());
$$;

create or replace function private.log_event(p_booking uuid, p_status public.booking_status, p_note text, p_actor public.user_role)
returns void language sql security definer set search_path = '' as $$
  insert into public.booking_events (booking_id, status, note, actor) values (p_booking, p_status, p_note, p_actor);
$$;

create or replace function private.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, phone, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    new.raw_user_meta_data->>'phone',
    case when new.raw_user_meta_data->>'role' = 'center' then 'center'::public.user_role else 'customer'::public.user_role end
  );
  return new;
end $$;

create or replace function private.refresh_center_rating() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.centers c set
    rating_avg = coalesce((select round(avg(rating)::numeric, 1) from public.reviews where center_id = c.id), 0),
    rating_count = (select count(*) from public.reviews where center_id = c.id)
  where c.id = coalesce(new.center_id, old.center_id);
  return null;
end $$;

-- Running it twice no longer repeats the event.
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
-- Schedule every 5 minutes with pg_cron:
-- select cron.schedule('expire-requests', '*/5 * * * *', 'select private.expire_requests()');

create function private.is_center_account() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'center');
$$;

-- The signed-in person booked this center, or has its stamp in the service book of a car.
create function private.was_customer_of(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bookings where center_id = c and customer_id = auth.uid())
      or exists (select 1 from public.service_records r join public.cars k on k.id = r.car_id
                  where r.center_id = c and r.verified and k.owner_id = auth.uid());
$$;

-- The same rule as the policies on centers, for functions, which skip policies.
create function private.can_see_center(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.centers where id = c and (status = 'approved' or owner_id = auth.uid()))
      or private.is_admin() or private.was_customer_of(c);
$$;

-- ---------- 3. Protected columns ----------
-- The grants below already refuse these. This is the second lock, for the day someone grants too much.
-- SECURITY INVOKER on purpose: in a definer function current_user is the owner, and the check would never fire.
-- Our own functions run as the owner, so they pass: a review still updates the rating. So does the SQL editor.
drop trigger profiles_protect on public.profiles;
drop trigger centers_protect on public.centers;
drop function public.protect_profile_columns();
drop function public.protect_center_columns();

create function private.guard_profile() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.id, new.role, new.no_show_count, new.last_no_show_at, new.created_at)
         is distinct from (old.id, old.role, old.no_show_count, old.last_no_show_at, old.created_at) then
    raise exception 'Not allowed';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function private.guard_profile();

create function private.guard_center() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    if new.status <> 'pending' or new.plan <> 'trial' or new.monthly_fee_egp <> 800
       or new.trial_ends_at <> current_date + 90 or new.rating_avg <> 0 or new.rating_count <> 0 then
      raise exception 'Not allowed';
    end if;
  elsif (new.id, new.owner_id, new.status, new.plan, new.trial_ends_at, new.monthly_fee_egp, new.rating_avg, new.rating_count, new.created_at)
        is distinct from (old.id, old.owner_id, old.status, old.plan, old.trial_ends_at, old.monthly_fee_egp, old.rating_avg, old.rating_count, old.created_at) then
    raise exception 'Not allowed';
  end if;
  return new;
end $$;
create trigger centers_guard before insert or update on public.centers
  for each row execute function private.guard_center();

-- ---------- 4. Booking functions ----------
-- The same rules as before. Only the names inside are written in full, and window_capacity hides centers the caller cannot see.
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

create or replace function public.create_booking(
  p_car uuid, p_center uuid, p_package uuid, p_day date, p_win public.time_window, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_model int; v_brand smallint; v_price int; v_free int; v_hours smallint;
  v_noshows int; v_last timestamptz; v_id uuid;
begin
  select car_model_id into v_model from public.cars where id = p_car and owner_id = auth.uid();
  if v_model is null then raise exception 'This car is not in your garage'; end if;

  if not exists (select 1 from public.centers where id = p_center and status = 'approved') then
    raise exception 'This center is not taking bookings';
  end if;

  select brand_id into v_brand from public.car_models where id = v_model;
  if not exists (select 1 from public.center_brands where center_id = p_center and brand_id = v_brand) then
    raise exception 'This center does not service your car brand';
  end if;

  select pp.price_egp into v_price
    from public.package_prices pp join public.service_packages sp on sp.id = pp.package_id
   where pp.package_id = p_package and pp.car_model_id = v_model and sp.center_id = p_center and sp.active;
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

  insert into public.bookings (customer_id, car_id, center_id, package_id, day, win, quoted_price_egp, customer_notes, expires_at)
  values (auth.uid(), p_car, p_center, p_package, p_day, p_win, v_price, p_notes, now() + make_interval(hours => v_hours))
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
declare v_center uuid;
begin
  select center_id into v_center from public.bookings
   where id = p_booking and customer_id = auth.uid() and status = 'completed';
  if v_center is null then raise exception 'You can review a center after a completed visit'; end if;
  insert into public.reviews (booking_id, center_id, customer_id, rating, comment)
  values (p_booking, v_center, auth.uid(), p_rating, p_comment)
  on conflict (booking_id) do update set rating = excluded.rating, comment = excluded.comment;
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
declare b public.bookings%rowtype; v_title text;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not private.owns_center(b.center_id) then raise exception 'Booking not found'; end if;
  if b.status not in ('arrived', 'in_progress') then raise exception 'Start the service before completing it'; end if;
  if exists (select 1 from public.extra_work where booking_id = p_booking and status = 'pending') then
    raise exception 'Wait for the customer to answer the extra-work request';
  end if;

  select name into v_title from public.service_packages where id = b.package_id;

  update public.bookings set status = 'completed', final_price_egp = p_final_price, mileage_at_service = p_mileage,
                      center_note = coalesce(p_note, center_note)
   where id = p_booking;
  perform private.log_event(p_booking, 'completed', p_note, 'center');

  insert into public.service_records (car_id, booking_id, center_id, title, service_date, mileage, price_egp,
                               next_service_date, next_service_km, verified, notes)
  values (b.car_id, b.id, b.center_id, v_title, current_date, p_mileage, p_final_price,
          p_next_date, p_next_km, true, p_note);

  update public.cars set current_mileage = greatest(current_mileage, coalesce(p_mileage, 0)) where id = b.car_id;
end $$;

-- ---------- 5. New functions ----------
-- What everyone may know about a review: not who wrote it, and not for which booking.
create function public.center_reviews(p_center uuid)
returns table (id uuid, center_id uuid, rating smallint, comment text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.center_id, r.rating, r.comment, r.created_at from public.reviews r
   where r.center_id = p_center and private.can_see_center(p_center)
   order by r.created_at desc;
$$;

-- Plan, trial date and fee: the owner's own center, or every center for an admin. 09 changes where it reads them.
create function public.center_plans()
returns table (center_id uuid, plan public.center_plan, trial_ends_at date, monthly_fee_egp int)
language sql stable security definer set search_path = '' as $$
  select c.id, c.plan, c.trial_ends_at, c.monthly_fee_egp from public.centers c
   where c.owner_id = auth.uid() or private.is_admin();
$$;

-- Changes the status only. 08 adds what else happens on a suspension and keeps the parameters.
create function public.admin_set_center_status(p_center uuid, p_status public.center_status) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  update public.centers set status = p_status where id = p_center;
  if not found then raise exception 'Center not found'; end if;
end $$;

-- Run it in the SQL editor: select private.make_admin('you@example.com');
create function private.make_admin(p_email text) returns text
language plpgsql security invoker set search_path = '' as $$
declare v_email text;
begin
  update public.profiles p set role = 'admin' from auth.users u
   where u.id = p.id and lower(u.email) = lower(trim(p_email))
  returning u.email into v_email;
  if v_email is null then raise exception 'No account uses this email. Sign up on the website first'; end if;
  return v_email || ': admin';
end $$;

-- ---------- 6. Policies ----------
drop policy "catalog read" on public.brands;
drop policy "catalog read" on public.car_models;
drop policy "admin writes brands" on public.brands;
drop policy "admin writes models" on public.car_models;
drop policy "own profile" on public.profiles;
drop policy "centers see their customers" on public.profiles;
drop policy "edit own profile" on public.profiles;
drop policy "approved centers are public" on public.centers;
drop policy "owners create centers" on public.centers;
drop policy "owners edit centers" on public.centers;
drop policy "public read" on public.center_brands;
drop policy "owner write" on public.center_brands;
drop policy "public read" on public.service_packages;
drop policy "owner write" on public.service_packages;
drop policy "public read" on public.package_prices;
drop policy "owner write" on public.package_prices;
drop policy "public read" on public.capacity_windows;
drop policy "owner write" on public.capacity_windows;
drop policy "owner read" on public.capacity_blocks;
drop policy "owner write" on public.capacity_blocks;
drop policy "own cars" on public.cars;
drop policy "centers see booked cars" on public.cars;
drop policy "parties read bookings" on public.bookings;
drop policy "parties read events" on public.booking_events;
drop policy "parties read extra work" on public.extra_work;
drop policy "owner reads history" on public.service_records;
drop policy "owner adds manual records" on public.service_records;
drop policy "public reviews" on public.reviews;

-- Cars and models: read only. The list changes by migration.
create policy "everyone reads" on public.brands for select to anon, authenticated using (true);
create policy "everyone reads" on public.car_models for select to anon, authenticated using (true);

create policy "own, customers and admin" on public.profiles for select to authenticated using (
  id = (select auth.uid()) or (select private.is_admin())
  or exists (select 1 from public.bookings b where b.customer_id = profiles.id and private.owns_center(b.center_id))
);
create policy "edit own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- No policy on a table that was_customer_of reads leads back here: it is SECURITY DEFINER, so policies do not run inside it.
create policy "approved" on public.centers for select to anon using (status = 'approved');
create policy "approved, own, booked and admin" on public.centers for select to authenticated using (
  status = 'approved' or owner_id = (select auth.uid()) or (select private.is_admin()) or private.was_customer_of(id)
);
create policy "center accounts create their own" on public.centers for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.is_center_account()));
create policy "edit own" on public.centers for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Parts of a center: whoever can see the center can see them. The policies on centers decide.
create policy "with the center" on public.center_brands for select to anon, authenticated
  using (exists (select 1 from public.centers c where c.id = center_id));
create policy "with the center" on public.service_packages for select to anon, authenticated
  using (exists (select 1 from public.centers c where c.id = center_id));
create policy "with the center" on public.capacity_windows for select to anon, authenticated
  using (exists (select 1 from public.centers c where c.id = center_id));
create policy "with the service" on public.package_prices for select to anon, authenticated
  using (exists (select 1 from public.service_packages p where p.id = package_id));

create policy "own center" on public.center_brands for all to authenticated
  using (private.owns_center(center_id)) with check (private.owns_center(center_id));
create policy "own center" on public.service_packages for all to authenticated
  using (private.owns_center(center_id)) with check (private.owns_center(center_id));
create policy "own center" on public.capacity_windows for all to authenticated
  using (private.owns_center(center_id)) with check (private.owns_center(center_id));
create policy "own center" on public.package_prices for all to authenticated
  using (exists (select 1 from public.service_packages p where p.id = package_id and private.owns_center(p.center_id)))
  with check (exists (select 1 from public.service_packages p where p.id = package_id and private.owns_center(p.center_id)));
create policy "own center" on public.capacity_blocks for all to authenticated
  using (private.owns_center(center_id)) with check (private.owns_center(center_id));
create policy "admin reads" on public.capacity_blocks for select to authenticated using ((select private.is_admin()));

create policy "own" on public.cars for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "booked and admin" on public.cars for select to authenticated using (
  (select private.is_admin())
  or exists (select 1 from public.bookings b where b.car_id = cars.id and private.owns_center(b.center_id))
);

-- Bookings: read by the two sides and the admin. Every change goes through the functions above.
create policy "both sides and admin" on public.bookings for select to authenticated using (
  customer_id = (select auth.uid()) or private.owns_center(center_id) or (select private.is_admin())
);
create policy "with the booking" on public.booking_events for select to authenticated
  using (exists (select 1 from public.bookings b where b.id = booking_id));
create policy "with the booking" on public.extra_work for select to authenticated
  using (exists (select 1 from public.bookings b where b.id = booking_id));

create policy "own cars, own stamps and admin" on public.service_records for select to authenticated using (
  exists (select 1 from public.cars c where c.id = car_id and c.owner_id = (select auth.uid()))
  or (verified and private.owns_center(center_id)) or (select private.is_admin())
);
create policy "own car, never stamped" on public.service_records for insert to authenticated with check (
  not verified and booking_id is null and center_id is null
  and exists (select 1 from public.cars c where c.id = car_id and c.owner_id = (select auth.uid()))
);

-- The rows name the customer and the booking, so only those two sides read them. Everyone else uses center_reviews().
create policy "both sides and admin" on public.reviews for select to authenticated using (
  customer_id = (select auth.uid()) or private.owns_center(center_id) or (select private.is_admin())
);

-- ---------- 7. Grants on tables ----------
revoke all on
  public.brands, public.car_models, public.profiles, public.centers, public.center_brands, public.service_packages, public.package_prices,
  public.capacity_windows, public.capacity_blocks, public.cars, public.bookings, public.booking_events, public.extra_work, public.service_records, public.reviews
from public, anon, authenticated, service_role;
revoke all on all sequences in schema public from anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema private to authenticated; -- for the policy helpers below. The API does not show this schema

grant select on public.brands, public.car_models, public.center_brands, public.service_packages, public.package_prices, public.capacity_windows
  to anon, authenticated;
-- Not plan, trial_ends_at and monthly_fee_egp: those come from center_plans(). So "select *" on centers fails, on purpose.
grant select (id, owner_id, name, name_ar, area, address, lat, lng, phone, whatsapp, opens_at, closes_at, closed_days,
              response_hours, status, rating_avg, rating_count, created_at) on public.centers to anon, authenticated;
grant select on public.profiles, public.capacity_blocks, public.cars, public.bookings, public.booking_events, public.extra_work,
  public.service_records, public.reviews to authenticated;

grant update (full_name, phone) on public.profiles to authenticated;
grant insert (owner_id, name, name_ar, area, address, lat, lng, phone, whatsapp, opens_at, closes_at, closed_days, response_hours),
      update (name, name_ar, area, address, lat, lng, phone, whatsapp, opens_at, closes_at, closed_days, response_hours)
  on public.centers to authenticated;
grant insert, delete on public.center_brands to authenticated;
grant insert (center_id, name, name_ar, kind, description, duration_min, active),
      update (name, name_ar, kind, description, duration_min, active), delete
  on public.service_packages to authenticated;
-- The app saves these two with "add or change", which also writes the key columns. The policies keep them inside the own center.
grant insert, update, delete on public.package_prices to authenticated;
grant insert, update on public.capacity_windows to authenticated;
grant insert (center_id, day, win, slots, reason), delete on public.capacity_blocks to authenticated;
grant insert (owner_id, car_model_id, year, plate, current_mileage, nickname),
      update (car_model_id, year, plate, current_mileage, nickname), delete
  on public.cars to authenticated;
grant insert (car_id, title, service_date, mileage, price_egp, next_service_date, next_service_km, notes) on public.service_records to authenticated;

-- The secret key, for the later job that sends messages. It only reads what a message needs, and it skips row level security.
grant select on public.bookings, public.profiles, public.centers, public.service_packages, public.cars, public.car_models, public.brands to service_role;

-- ---------- 8. Grants on functions ----------
revoke all on function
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
  public.center_reviews(uuid),
  public.center_plans(),
  public.admin_set_center_status(uuid, public.center_status),
  private.is_admin(),
  private.owns_center(uuid),
  private.is_center_account(),
  private.was_customer_of(uuid),
  private.can_see_center(uuid),
  private.log_event(uuid, public.booking_status, text, public.user_role),
  private.expire_requests(),
  private.handle_new_user(),
  private.refresh_center_rating(),
  private.touch_updated_at(),
  private.guard_profile(),
  private.guard_center(),
  private.make_admin(text)
from public, anon, authenticated, service_role;

-- One role for everyone who is signed in. Each function checks who is calling.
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
  public.center_reviews(uuid),
  public.center_plans(),
  public.admin_set_center_status(uuid, public.center_status)
to authenticated;
grant execute on function public.center_reviews(uuid) to anon;
-- Policies run as the reader, so the reader needs these.
grant execute on function private.is_admin(), private.owns_center(uuid), private.is_center_account(), private.was_customer_of(uuid) to authenticated;

commit;

-- Undoes supabase/migrations/20261227000013_accounts.sql: nobody can delete an account, and the rules are as they were after 12.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Then remove 13 from supabase_migrations.schema_migrations if the CLI ran it. Only for a database that stopped at 13.
--
-- WHAT IT CANNOT UNDO: a deleted account stays deleted. The sign-in, name, phone, plate, nickname, notes and own records are gone, and only a backup has them.
-- Their visits, stamps and reviews stay, under the name "Former customer". The date of the deletion is lost with the column. Running 13 again marks them again, with the date of that day.
begin;

drop function public.delete_my_account();
drop function private.without_person(text, text[], text);
drop function private.signed_in_now();
drop trigger profiles_admin on public.profiles;
drop function private.keep_an_admin();
drop trigger reviews_rating on public.reviews;
create trigger reviews_rating after insert or update or delete on public.reviews for each row execute function private.refresh_center_rating();
drop trigger service_records_own on public.service_records;
drop function private.check_own_record();

do $$
declare t text;
begin
  foreach t in array array['admin_actions', 'app_settings', 'booking_events', 'bookings', 'brands', 'capacity_blocks', 'capacity_windows', 'car_models', 'cars', 'center_brands', 'centers', 'extra_work', 'package_prices', 'profiles', 'reviews', 'service_packages', 'service_records'] loop
    execute format('drop policy "only with an account" on public.%I', t);
  end loop;
end $$;

-- The functions as they were after 12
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

create or replace function public.confirm_attendance(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings;
begin
  if not exists (select 1 from public.bookings where id = p_booking and customer_id = auth.uid()) then raise exception 'Booking not found'; end if;
  b := private.lock_booking(p_booking);
  if b.status <> 'confirmed' then raise exception 'Only confirmed bookings can be confirmed'; end if;
  update public.bookings set customer_confirmed = true where id = p_booking;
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

create or replace function private.can_see_center(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.centers where id = c and (status = 'approved' or owner_id = auth.uid()))
      or private.is_admin() or private.was_customer_of(c);
$$;

create or replace function private.guard_profile() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.id, new.role, new.no_show_count, new.last_no_show_at, new.created_at)
         is distinct from (old.id, old.role, old.no_show_count, old.last_no_show_at, old.created_at) then
    raise exception 'Not allowed';
  end if;
  return new;
end $$;

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_data jsonb := new.raw_user_meta_data; v_name text := ''; v_phone text;
begin
  if jsonb_typeof(v_data -> 'full_name') = 'string' then
    v_name := private.clean_name(left(private.clean_name(v_data ->> 'full_name'), 80));
  end if;
  if jsonb_typeof(v_data -> 'phone') = 'string' then v_phone := private.normalize_mobile(v_data ->> 'phone'); end if;
  insert into public.profiles (id, full_name, phone, role) values (new.id, v_name, v_phone,
    -- Only these two exactly. Nobody signs up as an admin.
    case when v_data -> 'role' = '"center"'::jsonb then 'center'::public.user_role else 'customer'::public.user_role end);
  return new;
end $$;

drop function private.lock_me();
drop function private.has_account();

alter table public.profiles drop constraint profiles_deleted, drop constraint profiles_account_id_key, drop constraint profiles_account_id_fkey, drop column account_id, drop column deleted_at;
-- "not valid": former customers have no sign-in. It counts for every new row. Without a former customer it is the same link as before.
alter table public.profiles add constraint profiles_id_fkey foreign key (id) references auth.users(id) on delete restrict not valid;
do $$
begin
  if not exists (select 1 from public.profiles p where not exists (select 1 from auth.users u where u.id = p.id)) then alter table public.profiles validate constraint profiles_id_fkey; end if;
end $$;

commit;

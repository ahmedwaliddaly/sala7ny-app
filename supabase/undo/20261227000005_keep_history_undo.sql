-- Undoes supabase/migrations/20261227000005_keep_history.sql. It brings hole 5 back: deleting a car or an account erases history again.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Use it only if 05 breaks the app, together with the version of the app from before 05. Then remove 05 from
-- supabase_migrations.schema_migrations if the CLI ran it. Only for a database that stopped at 05.
--
-- No row is deleted, and the new columns stay with what they hold. What is lost:
-- * Archived cars and services come back: the older app does not know archived_at, so removed cars return to the garage and
--   deleted services are for sale again.
-- * Visits, stamps and reviews made after the undo have no saved names. The Arabic address, descriptions, "Includes" and record titles
--   are no longer shown, and nobody can write them.
-- * The next delete of a car, center or account erases its bookings, records and reviews for good.
-- If 05 runs again later, it keeps what is archived and saved, and fills only what is empty. A text that was changed in English meanwhile
-- keeps its old Arabic translation.
begin;

drop trigger centers_translation on public.centers;
drop trigger service_packages_translation on public.service_packages;
drop trigger package_prices_translation on public.package_prices;
drop function public.archive_car(uuid), public.archive_service(uuid), public.center_reviews(uuid), private.drop_old_translation();

-- The functions as they were in 04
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

create function public.center_reviews(p_center uuid)
returns table (id uuid, center_id uuid, rating smallint, comment text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.center_id, r.rating, r.comment, r.created_at from public.reviews r
   where r.center_id = p_center and private.can_see_center(p_center)
   order by r.created_at desc;
$$;
drop function private.first_name(text);

-- The policies as they were in 04
drop policy "own" on public.cars;
drop policy "add own" on public.cars;
drop policy "edit own" on public.cars;
create policy "own" on public.cars for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy "with the center" on public.service_packages;
drop policy "with the center, archived with a booking" on public.service_packages;
drop policy "add to own center" on public.service_packages;
drop policy "edit in own center" on public.service_packages;
create policy "with the center" on public.service_packages for select to anon, authenticated
  using (exists (select 1 from public.centers c where c.id = center_id));
create policy "own center" on public.service_packages for all to authenticated
  using (private.owns_center(center_id)) with check (private.owns_center(center_id));
drop policy "own center" on public.package_prices;
create policy "own center" on public.package_prices for all to authenticated
  using (exists (select 1 from public.service_packages p where p.id = package_id and private.owns_center(p.center_id)))
  with check (exists (select 1 from public.service_packages p where p.id = package_id and private.owns_center(p.center_id)));
drop policy "own car, never stamped" on public.service_records;
create policy "own car, never stamped" on public.service_records for insert to authenticated with check (
  not verified and booking_id is null and center_id is null
  and exists (select 1 from public.cars c where c.id = car_id and c.owner_id = (select auth.uid()))
);

-- The grants as they were in 04
revoke select (address_ar) on public.centers from anon, authenticated;
revoke insert (address_ar), update (address_ar) on public.centers from authenticated;
revoke insert (description_ar), update (description_ar) on public.service_packages from authenticated;
revoke insert (title_ar) on public.service_records from authenticated;
grant delete on public.cars, public.service_packages to authenticated;
revoke all on function public.center_reviews(uuid) from public, anon, authenticated, service_role;
grant execute on function public.center_reviews(uuid) to anon, authenticated;

-- The links as they were in 01
alter table public.profiles drop constraint profiles_id_fkey, add constraint profiles_id_fkey foreign key (id) references auth.users(id) on delete cascade;
alter table public.centers drop constraint centers_owner_id_fkey, add constraint centers_owner_id_fkey foreign key (owner_id) references public.profiles(id) on delete cascade;
alter table public.cars drop constraint cars_owner_id_fkey, add constraint cars_owner_id_fkey foreign key (owner_id) references public.profiles(id) on delete cascade;
alter table public.cars drop constraint cars_car_model_id_fkey, add constraint cars_car_model_id_fkey foreign key (car_model_id) references public.car_models(id);
alter table public.car_models drop constraint car_models_brand_id_fkey, add constraint car_models_brand_id_fkey foreign key (brand_id) references public.brands(id) on delete cascade;
alter table public.center_brands drop constraint center_brands_brand_id_fkey, add constraint center_brands_brand_id_fkey foreign key (brand_id) references public.brands(id) on delete cascade;
alter table public.package_prices drop constraint package_prices_car_model_id_fkey, add constraint package_prices_car_model_id_fkey foreign key (car_model_id) references public.car_models(id) on delete cascade;
alter table public.bookings drop constraint bookings_customer_id_fkey, add constraint bookings_customer_id_fkey foreign key (customer_id) references public.profiles(id) on delete cascade;
alter table public.bookings drop constraint bookings_car_id_fkey, add constraint bookings_car_id_fkey foreign key (car_id) references public.cars(id) on delete cascade;
alter table public.bookings drop constraint bookings_center_id_fkey, add constraint bookings_center_id_fkey foreign key (center_id) references public.centers(id) on delete cascade;
alter table public.bookings drop constraint bookings_package_id_fkey, add constraint bookings_package_id_fkey foreign key (package_id) references public.service_packages(id);
alter table public.booking_events drop constraint booking_events_booking_id_fkey, add constraint booking_events_booking_id_fkey foreign key (booking_id) references public.bookings(id) on delete cascade;
alter table public.extra_work drop constraint extra_work_booking_id_fkey, add constraint extra_work_booking_id_fkey foreign key (booking_id) references public.bookings(id) on delete cascade;
alter table public.service_records drop constraint service_records_car_id_fkey, add constraint service_records_car_id_fkey foreign key (car_id) references public.cars(id) on delete cascade;
alter table public.service_records drop constraint service_records_booking_id_fkey, add constraint service_records_booking_id_fkey foreign key (booking_id) references public.bookings(id) on delete set null;
alter table public.service_records drop constraint service_records_center_id_fkey, add constraint service_records_center_id_fkey foreign key (center_id) references public.centers(id) on delete set null;
alter table public.reviews drop constraint reviews_booking_id_fkey, add constraint reviews_booking_id_fkey foreign key (booking_id) references public.bookings(id) on delete cascade;
alter table public.reviews drop constraint reviews_center_id_fkey, add constraint reviews_center_id_fkey foreign key (center_id) references public.centers(id) on delete cascade;
alter table public.reviews drop constraint reviews_customer_id_fkey, add constraint reviews_customer_id_fkey foreign key (customer_id) references public.profiles(id) on delete cascade;

commit;

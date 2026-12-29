-- Sala7ny 05: never lose history (docs/DATABASE-PLAN.md, sections C, D and F).
-- Cars and services are archived, not deleted. Nothing that is deleted can take a booking, event, extra work, record or review with it.
-- One transaction: if anything fails, nothing of it stays.
-- To undo it, run supabase/undo/20261227000005_keep_history_undo.sql, together with the older version of the app.
begin;

-- ---------- 1. New columns ----------
-- "if not exists", because the undo keeps them: 05 can then run again and keep what they hold.
alter table public.centers add column if not exists address_ar text;
alter table public.service_packages add column if not exists description_ar text, add column if not exists archived_at timestamptz;
alter table public.package_prices add column if not exists includes_ar text;
alter table public.cars add column if not exists archived_at timestamptz;
alter table public.bookings add column if not exists service_name text, add column if not exists service_name_ar text;
alter table public.service_records add column if not exists title_ar text, add column if not exists center_name text, add column if not exists center_name_ar text;
alter table public.reviews add column if not exists reviewer_name text;

comment on column public.bookings.service_name is 'The name when it was booked. Empty: not known, show the current name';
comment on column public.service_records.center_name is 'The name on the day of the visit. Empty: not known, show the current name';
comment on column public.reviews.reviewer_name is 'First name only, copied when the review was written';

-- "Ahmed Fathy" -> "Ahmed". Null when the name is blank.
create function private.first_name(p_name text) returns text
language sql immutable set search_path = '' as $$
  select substring(p_name from '[^[:space:]\u00A0]+');
$$;

-- ---------- 2. Fill them for rows that exist ----------
-- Nobody changed these rows, so updated_at keeps its value.
alter table public.bookings disable trigger bookings_touch;
-- A finished visit has the name in its record. If the service was renamed since, that one is right and its Arabic is not known.
update public.bookings b set service_name = coalesce(r.title, p.name), service_name_ar = case when r.title is null or r.title = p.name then p.name_ar end
  from public.service_packages p, public.bookings b2 left join public.service_records r on r.booking_id = b2.id and r.verified
 where b.service_name is null and b2.id = b.id and p.id = b.package_id;
alter table public.bookings enable trigger bookings_touch;

update public.service_records r set title_ar = p.name_ar
  from public.bookings b join public.service_packages p on p.id = b.package_id
 where r.title_ar is null and r.verified and b.id = r.booking_id and p.name = r.title;
-- Records whose center is already gone keep an empty name.
update public.service_records r set center_name = c.name, center_name_ar = c.name_ar
  from public.centers c where r.center_name is null and r.verified and c.id = r.center_id;
update public.reviews r set reviewer_name = private.first_name(p.full_name)
  from public.profiles p where r.reviewer_name is null and p.id = r.customer_id;

-- ---------- 3. Links: refuse the delete, never erase ----------
-- Until 11, a sign-in account with a profile cannot be deleted at all.
alter table public.profiles        drop constraint profiles_id_fkey,                 add constraint profiles_id_fkey                 foreign key (id)           references auth.users(id)              on delete restrict;
alter table public.centers         drop constraint centers_owner_id_fkey,            add constraint centers_owner_id_fkey            foreign key (owner_id)     references public.profiles(id)         on delete restrict;
alter table public.cars            drop constraint cars_owner_id_fkey,               add constraint cars_owner_id_fkey               foreign key (owner_id)     references public.profiles(id)         on delete restrict,
                                   drop constraint cars_car_model_id_fkey,           add constraint cars_car_model_id_fkey           foreign key (car_model_id) references public.car_models(id)       on delete restrict;
alter table public.car_models      drop constraint car_models_brand_id_fkey,         add constraint car_models_brand_id_fkey         foreign key (brand_id)     references public.brands(id)           on delete restrict;
alter table public.center_brands   drop constraint center_brands_brand_id_fkey,      add constraint center_brands_brand_id_fkey      foreign key (brand_id)     references public.brands(id)           on delete restrict;
alter table public.package_prices  drop constraint package_prices_car_model_id_fkey, add constraint package_prices_car_model_id_fkey foreign key (car_model_id) references public.car_models(id)       on delete restrict;
alter table public.bookings        drop constraint bookings_customer_id_fkey,        add constraint bookings_customer_id_fkey        foreign key (customer_id)  references public.profiles(id)         on delete restrict,
                                   drop constraint bookings_car_id_fkey,             add constraint bookings_car_id_fkey             foreign key (car_id)       references public.cars(id)             on delete restrict,
                                   drop constraint bookings_center_id_fkey,          add constraint bookings_center_id_fkey          foreign key (center_id)    references public.centers(id)          on delete restrict,
                                   drop constraint bookings_package_id_fkey,         add constraint bookings_package_id_fkey         foreign key (package_id)   references public.service_packages(id) on delete restrict;
alter table public.booking_events  drop constraint booking_events_booking_id_fkey,   add constraint booking_events_booking_id_fkey   foreign key (booking_id)   references public.bookings(id)         on delete restrict;
alter table public.extra_work      drop constraint extra_work_booking_id_fkey,       add constraint extra_work_booking_id_fkey       foreign key (booking_id)   references public.bookings(id)         on delete restrict;
alter table public.service_records drop constraint service_records_car_id_fkey,      add constraint service_records_car_id_fkey      foreign key (car_id)       references public.cars(id)             on delete restrict,
                                   drop constraint service_records_booking_id_fkey,  add constraint service_records_booking_id_fkey  foreign key (booking_id)   references public.bookings(id)         on delete restrict,
                                   drop constraint service_records_center_id_fkey,   add constraint service_records_center_id_fkey   foreign key (center_id)    references public.centers(id)          on delete restrict;
alter table public.reviews         drop constraint reviews_booking_id_fkey,          add constraint reviews_booking_id_fkey          foreign key (booking_id)   references public.bookings(id)         on delete restrict,
                                   drop constraint reviews_center_id_fkey,           add constraint reviews_center_id_fkey           foreign key (center_id)    references public.centers(id)          on delete restrict,
                                   drop constraint reviews_customer_id_fkey,         add constraint reviews_customer_id_fkey         foreign key (customer_id)  references public.profiles(id)         on delete restrict;
-- These still follow the center or service that is deleted, because they are settings and not history:
-- center_brands, service_packages, capacity_windows and capacity_blocks with the center, package_prices with the service.
-- A center or service with a single booking is refused by the links above, so none of them can reach a booking.

-- ---------- 4. A translation goes when its text changes ----------
-- The screens have no Arabic field for these three yet. An old translation of a new text would be wrong, as in the demo.
create function private.drop_old_translation() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_table_name = 'centers' then
    if new.address is distinct from old.address and new.address_ar is not distinct from old.address_ar then new.address_ar := null; end if;
  elsif tg_table_name = 'service_packages' then
    if new.description is distinct from old.description and new.description_ar is not distinct from old.description_ar then new.description_ar := null; end if;
  elsif tg_table_name = 'package_prices' then
    if new.includes is distinct from old.includes and new.includes_ar is not distinct from old.includes_ar then new.includes_ar := null; end if;
  end if;
  return new;
end $$;
create trigger centers_translation before update on public.centers for each row execute function private.drop_old_translation();
create trigger service_packages_translation before update on public.service_packages for each row execute function private.drop_old_translation();
create trigger package_prices_translation before update on public.package_prices for each row execute function private.drop_old_translation();

-- ---------- 5. Archive ----------
-- Lock order for every function: center, car, service, booking, then the free spot (07).
-- create_booking holds the car and the service until it has written the booking. So either it sees the archive, or the archive sees the booking.
create function public.archive_car(p_car uuid) returns void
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

-- Open bookings for the service go on as agreed. Its prices stay, for the center's own use.
create function public.archive_service(p_service uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.service_packages set archived_at = now()
   where id = p_service and archived_at is null and private.owns_center(center_id);
  if not found then raise exception 'Service not found'; end if;
end $$;

-- ---------- 6. The functions that write history ----------
-- The same as in 04, except for the archive check, the two locks and the saved names. The other rules change in 07.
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

-- What everyone may know about a review: the first name, but not the account and not the booking.
drop function public.center_reviews(uuid);
create function public.center_reviews(p_center uuid)
returns table (id uuid, center_id uuid, rating smallint, comment text, created_at timestamptz, reviewer_name text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.center_id, r.rating, r.comment, r.created_at, r.reviewer_name from public.reviews r
   where r.center_id = p_center and private.can_see_center(p_center)
   order by r.created_at desc;
$$;

-- ---------- 7. Policies: what is archived is closed ----------
-- The checks on archived_at and on the saved names are also the second lock, for the day someone grants too much.
drop policy "own" on public.cars;
create policy "own" on public.cars for select to authenticated using (owner_id = (select auth.uid()));
create policy "add own" on public.cars for insert to authenticated with check (owner_id = (select auth.uid()) and archived_at is null);
create policy "edit own" on public.cars for update to authenticated
  using (owner_id = (select auth.uid()) and archived_at is null) with check (owner_id = (select auth.uid()) and archived_at is null);

-- An archived service is shown only to its center, the admin, and customers who booked it.
drop policy "with the center" on public.service_packages;
drop policy "own center" on public.service_packages;
create policy "with the center" on public.service_packages for select to anon
  using (archived_at is null and exists (select 1 from public.centers c where c.id = center_id));
create policy "with the center, archived with a booking" on public.service_packages for select to authenticated using (
  exists (select 1 from public.centers c where c.id = center_id)
  and (archived_at is null or private.owns_center(center_id) or (select private.is_admin())
       or exists (select 1 from public.bookings b where b.package_id = service_packages.id and b.customer_id = (select auth.uid())))
);
create policy "add to own center" on public.service_packages for insert to authenticated
  with check (private.owns_center(center_id) and archived_at is null);
create policy "edit in own center" on public.service_packages for update to authenticated
  using (private.owns_center(center_id) and archived_at is null) with check (private.owns_center(center_id) and archived_at is null);

drop policy "own center" on public.package_prices;
create policy "own center" on public.package_prices for all to authenticated
  using (exists (select 1 from public.service_packages p where p.id = package_id and p.archived_at is null and private.owns_center(p.center_id)))
  with check (exists (select 1 from public.service_packages p where p.id = package_id and p.archived_at is null and private.owns_center(p.center_id)));

drop policy "own car, never stamped" on public.service_records;
create policy "own car, never stamped" on public.service_records for insert to authenticated with check (
  not verified and booking_id is null and center_id is null and center_name is null and center_name_ar is null
  and exists (select 1 from public.cars c where c.id = car_id and c.owner_id = (select auth.uid()) and c.archived_at is null)
);

-- ---------- 8. Grants ----------
revoke delete on public.cars, public.service_packages from authenticated;
grant select (address_ar) on public.centers to anon, authenticated;
grant insert (address_ar), update (address_ar) on public.centers to authenticated;
grant insert (description_ar), update (description_ar) on public.service_packages to authenticated;
grant insert (title_ar) on public.service_records to authenticated;
-- Nobody gets to write archived_at, service_name, center_name or reviewer_name: only the functions above do.

revoke all on function
  public.archive_car(uuid), public.archive_service(uuid), public.center_reviews(uuid),
  private.first_name(text), private.drop_old_translation()
from public, anon, authenticated, service_role;
grant execute on function public.archive_car(uuid), public.archive_service(uuid), public.center_reviews(uuid) to authenticated;
grant execute on function public.center_reviews(uuid) to anon;

commit;

-- Undoes supabase/migrations/20261227000006_checks.sql. It brings holes N8, N11 and N12 back, and blank names and wrong phones.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Use it only if 06 breaks the app. Then remove 06 from supabase_migrations.schema_migrations if the CLI ran it.
-- Only for a database that stopped at 06: undo 07 first.
--
-- No row is changed or lost. What was saved while 06 was there stays as it is: phones without spaces, names without spaces around them,
-- and an empty name or phone for people who typed something wrong when they signed up.
-- 06 runs again only if no row broke a rule in between. Otherwise it stops and lists them.
begin;

drop trigger profiles_check on public.profiles;
drop trigger centers_check on public.centers;
drop trigger cars_check on public.cars;

-- As it was in 04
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
drop function private.check_profile(), private.check_center(), private.check_car(), private.normalize_mobile(text), private.clean_phone(text), private.clean_name(text);

drop index public.bookings_one_open, public.bookings_open_slot, public.bookings_center_status, public.bookings_waiting, public.cars_owner,
  public.extra_work_booking, public.booking_events_booking, public.service_records_car, public.reviews_center, public.capacity_blocks_day;

alter table public.profiles drop constraint profiles_name;
alter table public.centers drop constraint centers_one_per_owner, drop constraint centers_name, drop constraint centers_text, drop constraint centers_response_hours,
  drop constraint centers_closed_days, drop constraint centers_place;
alter table public.service_packages drop constraint service_packages_name, drop constraint service_packages_text, drop constraint service_packages_duration;
alter table public.package_prices drop constraint package_prices_price_max, drop constraint package_prices_intervals, drop constraint package_prices_text;
alter table public.capacity_windows drop constraint capacity_windows_slots_max;
alter table public.capacity_blocks drop constraint capacity_blocks_spots, drop constraint capacity_blocks_text;
alter table public.cars drop constraint cars_mileage, drop constraint cars_text;
alter table public.bookings drop constraint bookings_quote, drop constraint bookings_final_price, drop constraint bookings_suggestion, drop constraint bookings_text;
alter table public.booking_events drop constraint booking_events_text;
alter table public.extra_work drop constraint extra_work_description, drop constraint extra_work_price_max;
alter table public.service_records drop constraint service_records_stamp, drop constraint service_records_text, drop constraint service_records_numbers;
alter table public.reviews drop constraint reviews_text;

commit;

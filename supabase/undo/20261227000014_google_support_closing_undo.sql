-- Undoes supabase/migrations/20261227000014_google_support_closing.sql: the rules are as they were after 13.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Then remove 14 from supabase_migrations.schema_migrations if the CLI ran it. Only for a database that stopped at 14, and together with the app from before it.
--
-- WHAT IT CANNOT UNDO
-- A closed center stays closed: its owner's name, number and sign-in are gone, and only a backup has them. Its visits stay cancelled.
-- While there is a closed center, the table closed_centers stays, with the phone and the address, closed to the API. Running 14 again uses it.
-- UNTIL THEN NOTHING STOPS AN ADMIN FROM APPROVING A CLOSED CENTER. Nobody would answer its requests, so don't.
-- The support number for calls is lost. Turn the Google button off first: people who only have Google keep their account, but cannot delete it without a password.
begin;

drop trigger cars_own on public.cars;
drop function private.check_own_car();
drop function public.admin_close_center(uuid, text);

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
  -- The free trial starts with the first approval. Suspending and approving again never restarts it.
  if p_status = 'approved' then update public.center_billing set trial_ends_on = private.cairo_day(private.clock()) + 90 where center_id = c.id and trial_ends_on is null; end if;
  perform private.log_admin('center_' || p_status, c.id, v_note, private.clock());
end $$;

create or replace function public.visit_details(b public.bookings) returns jsonb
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
drop function private.ended_by_closing(uuid);

create or replace function private.check_center() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.phone is distinct from old.phone then
    new.phone := private.clean_phone(new.phone);
    if new.phone is null then raise exception 'Enter the phone number using digits'; end if;
  end if;
  if new.whatsapp is not null and (tg_op = 'INSERT' or new.whatsapp is distinct from old.whatsapp) then
    new.whatsapp := private.normalize_mobile(new.whatsapp);
    if new.whatsapp is null then raise exception 'Enter an Egyptian mobile number, like 010 1234 5678'; end if;
  end if;
  return new;
end $$;
drop trigger centers_closed on public.centers;
drop function private.guard_closed();
drop policy "admin reads" on public.closed_centers;
drop policy "only with an account" on public.closed_centers;
revoke all on public.closed_centers from public, anon, authenticated, service_role;
do $$
begin
  if not exists (select 1 from public.closed_centers) then drop table public.closed_centers; end if;
end $$;
alter table public.centers drop constraint centers_closed, drop column closed_at;

drop function public.admin_set_support(text, text);
create or replace function public.admin_set_support(p_mobile text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text; v_new text := private.normalize_mobile(p_mobile); v_now timestamptz;
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  if v_new is null and coalesce(private.clean_name(p_mobile), '') <> '' then raise exception 'Enter an Egyptian mobile number, like 010 1234 5678'; end if;
  select support_whatsapp into v_old from public.app_settings for no key update;
  v_now := private.clock();
  if v_old is not distinct from v_new then return; end if;
  update public.app_settings set support_whatsapp = v_new, updated_at = v_now, updated_by = auth.uid();
  perform private.log_admin('support_changed', '00000000-0000-0000-0000-000000000000', coalesce(v_old, 'none') || ' to ' || coalesce(v_new, 'none'), v_now);
end $$;
revoke all on function public.admin_set_support(text) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_support(text) to authenticated;
alter table public.app_settings drop constraint app_settings_phone, drop column support_phone;
drop function private.normalize_call(text);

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

create or replace function private.signed_in_now() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select bool_or(case when jsonb_typeof(a -> 'timestamp') = 'number' and a ->> 'method' = 'password'
      then to_timestamp((a ->> 'timestamp')::double precision) > private.clock() - interval '5 minutes' end)
    from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]' end) a), false);
$$;

-- With its trigger. Only the owner of auth.users, which is Supabase, may drop that one by itself.
drop function private.forget_stranger() cascade;
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_data jsonb := new.raw_user_meta_data; v_name text := ''; v_phone text;
  -- Only these two exactly. Nobody signs up as an admin.
  v_role public.user_role := case when v_data -> 'role' = '"center"'::jsonb then 'center' else 'customer' end;
begin
  begin
    if jsonb_typeof(v_data -> 'full_name') = 'string' then
      v_name := private.clean_name(left(private.clean_name(v_data ->> 'full_name'), 80));
    end if;
    if jsonb_typeof(v_data -> 'phone') = 'string' then v_phone := private.normalize_mobile(v_data ->> 'phone'); end if;
    insert into public.profiles (id, full_name, phone, role) values (new.id, v_name, v_phone, v_role);
  exception when others then -- an error here would refuse the sign-up. The person fills in the name and the phone later
    raise warning 'Sala7ny: a new account got an empty profile (%)', sqlstate;
    insert into public.profiles (id, full_name, role) values (new.id, '', v_role) on conflict (id) do nothing;
  end;
  return new;
end $$;
drop function private.name_in(jsonb);

commit;

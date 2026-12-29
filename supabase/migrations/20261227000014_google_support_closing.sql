-- Sala7ny 14: Google sign-in for customers, a phone number for support, and closing a center (docs/DATABASE-PLAN.md, batch 7B).
-- One transaction: if anything fails, nothing of it stays. The new app needs it, and the app before it cannot save the support number any more, so run it together with the new app.
-- To undo it, run supabase/undo/20261227000014_google_support_closing_undo.sql. A closed center does not come back.
begin;

-- ---------- 1. Google ----------
-- The name that came with a sign-up. Google calls it full_name or name. Never the photo.
create function private.name_in(p_data jsonb) returns text
language sql immutable set search_path = '' as $$
  select coalesce((select private.clean_name(left(private.clean_name(p_data ->> k), 80)) from unnest(array['full_name', 'name']) with ordinality x (k, n)
    where jsonb_typeof(p_data -> k) = 'string' and private.clean_name(p_data ->> k) <> '' order by n limit 1), '');
$$;

-- As in 13. New: whoever does not come from our own form is a customer without a number, whatever the data says.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_data jsonb := new.raw_user_meta_data; v_name text := ''; v_phone text;
  -- Only these two exactly. Nobody signs up as an admin.
  v_mail boolean := coalesce(new.raw_app_meta_data ->> 'provider', 'email') = 'email'; -- our own form. Everybody else, such as Google, brings a customer
  v_role public.user_role := case when v_mail and v_data -> 'role' = '"center"'::jsonb then 'center' else 'customer' end;
begin
  begin
    v_name := private.name_in(v_data);
    if v_mail and jsonb_typeof(v_data -> 'phone') = 'string' then v_phone := private.normalize_mobile(v_data ->> 'phone'); end if;
    insert into public.profiles (id, full_name, phone, role) values (new.id, v_name, v_phone, v_role);
  exception when others then -- an error here would refuse the sign-up. The person fills in the name and the phone later
    raise warning 'Sala7ny: a new account got an empty profile (%)', sqlstate;
    insert into public.profiles (id, full_name, role) values (new.id, '', v_role) on conflict (id) do nothing;
  end;
  return new;
end $$;

-- Somebody can sign up with the email of another person and never confirm it. When the owner of the email then comes with Google, Supabase removes that password
-- and confirms the same account. What the stranger typed on our form (name, number, role) must not stay either, so the profile starts again. An account that was never confirmed was never used.
-- It needs "Confirm email" to be on: without it every account counts as confirmed, and the stranger's password would go on working.
create function private.forget_stranger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.profiles where id = new.id and role <> 'admin';
  if found then insert into public.profiles (id, full_name, role) values (new.id, private.name_in(new.raw_user_meta_data), 'customer'); end if;
  return new;
exception when foreign_key_violation then
  raise warning 'Sala7ny: an account was used before it was confirmed, so its profile stays'; -- only when "Confirm email" was off for a while
  return new;
end $$;
create trigger on_first_confirmed after update on auth.users for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null and coalesce(new.encrypted_password, '') = '')
  execute function private.forget_stranger();

-- As in 13. New: a recent Google sign-in counts as well. The token says only "oauth", not with whom, so the account must have Google. Google is the only one we turn on.
create or replace function private.signed_in_now() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select bool_or(case when jsonb_typeof(a -> 'timestamp') = 'number' and (a ->> 'method' = 'password' or (a ->> 'method' = 'oauth'
        and exists (select 1 from auth.users where id = auth.uid() and raw_app_meta_data -> 'providers' @> '["google"]')))
      then to_timestamp((a ->> 'timestamp')::double precision) > private.clock() - interval '5 minutes' end)
    from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]' end) a), false);
$$;

-- As in 09. New: no booking without a mobile number.
create or replace function public.create_booking(p_car uuid, p_center uuid, p_package uuid, p_day date, p_win public.time_window, p_expected_price int, p_notes text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me public.profiles; v_center public.centers; v_car public.cars; v_service public.service_packages;
  v_price int; v_now timestamptz; v_until timestamptz; v_id uuid;
begin
  v_me := private.lock_customer(auth.uid());
  if v_me.role is distinct from 'customer' then raise exception 'Not allowed'; end if;
  -- The center has to be able to call. Somebody who signed up with Google has no number yet.
  if private.normalize_mobile(v_me.phone) is null then raise exception 'Add your mobile number before you book'; end if;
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

-- ---------- 2. Support: a number to call ----------
-- normalizeCall(): an Egyptian mobile, a landline with its area code, or a short number such as 19xxx. Null when it is none of them.
create function private.normalize_call(p_phone text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(private.normalize_mobile(d.n), case when d.n ~ '^(0(2[0-9]{8}|3[0-9]{7}|(1[35]|[4-9][0-9])[0-9]{7})|1[5-9][0-9]{3})$' then d.n end)
    from (select regexp_replace(regexp_replace(translate(p_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
      '[\s,،٬()\u00A0\u00AD\u061C\u1680\u2000-\u200F\u2028-\u202F\u205F-\u2064\u2066-\u206F\u3000\uFEFF-]', '', 'g'), '^\+200?', '0') as n) d;
$$;
alter table public.app_settings add column support_phone text,
  add constraint app_settings_phone check (support_phone ~ '^(01[0125][0-9]{8}|0(2[0-9]{8}|3[0-9]{7}|(1[35]|[4-9][0-9])[0-9]{7})|1[5-9][0-9]{3})$');
grant select (support_phone) on public.app_settings to anon, authenticated;

-- Both numbers at once. Empty: no number, and the app hides that button.
drop function public.admin_set_support(text);
create function public.admin_set_support(p_whatsapp text, p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old public.app_settings; v_whatsapp text := private.normalize_mobile(p_whatsapp); v_phone text := private.normalize_call(p_phone); v_now timestamptz;
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  if v_whatsapp is null and coalesce(private.clean_name(p_whatsapp), '') <> '' then raise exception 'Enter an Egyptian mobile number, like 010 1234 5678'; end if;
  if v_phone is null and coalesce(private.clean_name(p_phone), '') <> '' then raise exception 'Enter a mobile, a landline with its area code, or a short number like 19xxx'; end if;
  select * into v_old from public.app_settings for no key update;
  v_now := private.clock();
  if (v_old.support_whatsapp, v_old.support_phone) is not distinct from (v_whatsapp, v_phone) then return; end if;
  update public.app_settings set support_whatsapp = v_whatsapp, support_phone = v_phone, updated_at = v_now, updated_by = auth.uid();
  perform private.log_admin('support_changed', '00000000-0000-0000-0000-000000000000', concat_ws(', ',
    case when v_old.support_whatsapp is distinct from v_whatsapp then 'WhatsApp ' || coalesce(v_old.support_whatsapp, 'none') || ' to ' || coalesce(v_whatsapp, 'none') end,
    case when v_old.support_phone is distinct from v_phone then 'calls ' || coalesce(v_old.support_phone, 'none') || ' to ' || coalesce(v_phone, 'none') end), v_now);
end $$;

-- ---------- 3. Closing a center ----------
-- A column, not a new status: a new value of a type cannot be used in the transaction that adds it. The status stays as it was, and is never "approved".
alter table public.centers add column closed_at timestamptz, add constraint centers_closed check (closed_at is null or status <> 'approved');
grant select (closed_at) on public.centers to anon, authenticated;

-- How to reach a closed center. Only for the admin: customers who were there can still read the center itself. "if not exists": the undo keeps this table when it has rows.
create table if not exists public.closed_centers (
  center_id  uuid primary key references public.centers(id) on delete restrict,
  closed_at  timestamptz not null,
  phone      text not null,
  whatsapp   text,
  address    text not null,
  address_ar text,
  lat        double precision,
  lng        double precision
);
alter table public.closed_centers enable row level security;
revoke all on public.closed_centers from public, anon, authenticated, service_role;
grant select on public.closed_centers to authenticated;
create policy "admin reads" on public.closed_centers for select to authenticated using ((select private.is_admin()));
create policy "only with an account" on public.closed_centers as restrictive for all to authenticated using ((select private.has_account())) with check ((select private.has_account()));
update public.centers c set closed_at = x.closed_at from public.closed_centers x where x.center_id = c.id; -- only after an undo of this file

-- The last lock, also for our own functions and the SQL editor: after closing, only its rating can change. So it is never approved again,
-- and an owner who was saving the profile at that moment does not bring the phone number back.
create function private.guard_closed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if to_jsonb(new) - array['rating_avg', 'rating_count'] is distinct from to_jsonb(old) - array['rating_avg', 'rating_count'] then raise exception 'This center is closed for good'; end if;
  return new;
end $$;
create trigger centers_closed before update on public.centers for each row when (old.closed_at is not null) execute function private.guard_closed();

-- As in 06. New: closing empties the phone number.
create or replace function private.check_center() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.closed_at is null and (tg_op = 'INSERT' or new.phone is distinct from old.phone) then
    new.phone := private.clean_phone(new.phone);
    if new.phone is null then raise exception 'Enter the phone number using digits'; end if;
  end if;
  if new.whatsapp is not null and (tg_op = 'INSERT' or new.whatsapp is distinct from old.whatsapp) then
    new.whatsapp := private.normalize_mobile(new.whatsapp);
    if new.whatsapp is null then raise exception 'Enter an Egyptian mobile number, like 010 1234 5678'; end if;
  end if;
  return new;
end $$;

-- A visit that ended because its center closed. The admin calls these customers.
create function private.ended_by_closing(p_booking uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bookings b join public.centers c on c.id = b.center_id join public.booking_events e on e.booking_id = b.id
    where b.id = p_booking and e.actor = 'admin' and e.status in ('rejected', 'cancelled') and e.created_at = c.closed_at);
$$;
-- As in 08. New: the admin also sees who to call after closing a center.
create or replace function public.visit_details(b public.bookings) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.bookings; v_now timestamptz := private.clock();
begin
  select * into v from public.bookings where id = b.id;
  if v.id is null then return null; end if;
  if private.owns_center(v.center_id) then
    if not private.details_shown(v.status, v.expires_at, v_now) then return null; end if;
  elsif not (private.is_admin() and (private.is_blocked(v.status, (select status from public.centers where id = v.center_id)) or private.ended_by_closing(v.id))) then return null;
  end if;
  return (select jsonb_build_object(
      'customer', jsonb_build_object('full_name', p.full_name, 'phone', p.phone, 'no_show_count', private.no_shows(p.no_show_count, p.last_no_show_at, v_now)),
      'car', case when k.archived_at is null then jsonb_build_object('car_model_id', k.car_model_id, 'year', k.year, 'plate', k.plate, 'current_mileage', k.current_mileage)
        else jsonb_build_object('archived_at', k.archived_at) end)
    from public.profiles p, public.cars k where p.id = v.customer_id and k.id = v.car_id);
end $$;

-- As in 10. New: never for a closed center.
create or replace function public.admin_set_center_status(p_center uuid, p_status public.center_status, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.centers; v_note text;
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  c := private.lock_center(p_center, true);
  if c.id is null then raise exception 'Center not found'; end if;
  if c.closed_at is not null then raise exception 'This center is closed for good'; end if;
  if not coalesce(private.can_change_center(c.status, p_status), false) then raise exception 'Cannot change a % center to %', c.status, p_status; end if;
  if p_status in ('rejected', 'suspended') then v_note := private.reason(p_reason);
  else v_note := nullif(private.clean_name(p_reason), ''); perform private.refuse(private.text_error(v_note)); end if;

  if p_status = 'approved' then perform private.close_blocked_visits(c.id); else perform private.close_requests(c.id); end if;
  update public.centers set status = p_status where id = c.id;
  -- The free trial starts with the first approval. Suspending and approving again never restarts it.
  if p_status = 'approved' then update public.center_billing set trial_ends_on = private.cairo_day(private.clock()) + 90 where center_id = c.id and trial_ends_on is null; end if;
  perform private.log_admin('center_' || p_status, c.id, v_note, private.clock());
end $$;

-- p_name: the admin types the name of the center, so that the wrong one is not closed.
-- Lock order: the profile of the owner first, then the center, then its bookings, as everywhere. Every step of a booking that could matter here also waits for the center.
create function public.admin_close_center(p_center uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner public.profiles; c public.centers; v_former uuid := gen_random_uuid(); v_now timestamptz; v_ids uuid[]; v_typed text := lower(private.clean_name(p_name));
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  if not private.signed_in_now() then raise exception 'Type your password again to close the center'; end if;
  select p.* into v_owner from public.profiles p where p.id = (select owner_id from public.centers where id = p_center) for update;
  c := private.lock_center(p_center, true);
  if c.id is null then raise exception 'Center not found'; end if;
  if c.closed_at is not null then raise exception 'This center is closed for good'; end if;
  if c.status = 'approved' then raise exception 'Suspend the center before you close it'; end if;
  if v_typed is null or v_typed not in (lower(private.clean_name(c.name)), coalesce(lower(private.clean_name(c.name_ar)), lower(private.clean_name(c.name)))) then raise exception 'Type the name of the center as it is written here'; end if;
  if v_owner.role is distinct from 'center' then raise exception 'The account of this owner has other records, so it cannot be deleted'; end if;

  select array_agg(x.id) into v_ids from (select id from public.bookings where center_id = c.id and status in ('requested', 'confirmed', 'arrived', 'in_progress') order by id for no key update) x;
  if exists (select 1 from public.bookings where id = any (v_ids) and status in ('arrived', 'in_progress')) then raise exception 'A car is still in the workshop of this center. That visit has to be completed first'; end if;
  v_now := private.clock();

  -- Nobody gets a missed visit. A request that was already overdue becomes expired, as it would have without this.
  insert into public.booking_events (booking_id, status, note, actor, created_at)
    select id, 'expired'::public.booking_status, case when proposed_day is null then 'Center did not respond in time' else 'Customer did not answer in time' end, 'admin'::public.user_role, expires_at
      from public.bookings where id = any (v_ids) and private.is_overdue(status, expires_at, v_now)
    union all select id, case when status = 'requested' then 'rejected'::public.booking_status else 'cancelled'::public.booking_status end, 'The center closed for good', 'admin', v_now
      from public.bookings where id = any (v_ids) and not private.is_overdue(status, expires_at, v_now);
  update public.bookings set status = case when private.is_overdue(status, expires_at, v_now) then 'expired'::public.booking_status when status = 'requested' then 'rejected'::public.booking_status else 'cancelled'::public.booking_status end
   where id = any (v_ids);

  insert into public.closed_centers (center_id, closed_at, phone, whatsapp, address, address_ar, lat, lng) values (c.id, v_now, c.phone, c.whatsapp, c.address, c.address_ar, c.lat, c.lng);
  insert into public.profiles (id, full_name, phone, role, created_at, deleted_at) values (v_former, 'Former owner', null, 'center', v_owner.created_at, v_now);
  update public.centers set owner_id = v_former, closed_at = v_now, phone = '', whatsapp = null, address = '', address_ar = null, lat = null, lng = null where id = c.id;

  -- A center account can have cars of its own, but no visits. Everything that still names this person refuses here, and then nothing at all happened.
  begin
    delete from public.service_records where car_id in (select id from public.cars where owner_id = v_owner.id) and not verified;
    delete from public.cars where owner_id = v_owner.id;
    delete from public.profiles where id = v_owner.id;
  exception when foreign_key_violation then raise exception 'The account of this owner has other records, so it cannot be deleted';
  end;
  delete from auth.users where id = v_owner.id; -- with the password, Google and every session, so the email is free again
  perform private.log_admin('center_closed', c.id, null, v_now);
end $$;

-- ---------- 4. A car that is added while its owner deletes the account ----------
-- It waited for the deletion and then failed in database language. An own record already asks like this (13).
create function private.check_own_car() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then perform private.lock_me(); end if;
  return new;
end $$;
create trigger cars_own before insert on public.cars for each row execute function private.check_own_car();

-- ---------- 5. Who may call what ----------
revoke all on function private.name_in(jsonb), private.forget_stranger(), private.normalize_call(text), private.guard_closed(), private.ended_by_closing(uuid), private.check_own_car(),
  public.admin_set_support(text, text), public.admin_close_center(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_support(text, text), public.admin_close_center(uuid, text) to authenticated;

commit;

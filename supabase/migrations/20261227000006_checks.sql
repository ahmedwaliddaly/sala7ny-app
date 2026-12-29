-- Sala7ny 06: checks (docs/DATABASE-PLAN.md, sections C, E and F).
-- What may be in a row, whoever writes it. The booking rules themselves change in 07.
-- One transaction: if anything fails, nothing of it stays.
-- If rows from before break a rule, it stops and lists them. It never changes or deletes them: that is for a person to decide.
-- To undo it, run supabase/undo/20261227000006_checks_undo.sql.
begin;

-- ---------- 1. Rules a row can be checked against alone ----------
-- "not valid" first: rows that exist are checked in part 2, all together, so the list is complete.
-- src/lib/store/supabase.ts has the message for each name.
alter table public.profiles
  -- Empty means "not known": sign-up without a name must still work. A person cannot save an empty one (part 4).
  add constraint profiles_name check (full_name = '' or (full_name ~ '[^[:space:]\u00A0]' and length(full_name) <= 80)) not valid;
alter table public.centers
  add constraint centers_name check (name ~ '[^[:space:]\u00A0]' and length(name) <= 120) not valid,
  add constraint centers_text check (length(name_ar) <= 120 and length(area) <= 60 and length(address) <= 300 and length(address_ar) <= 300 and length(phone) <= 30 and length(whatsapp) <= 30) not valid,
  add constraint centers_response_hours check (response_hours between 1 and 24) not valid,
  add constraint centers_closed_days check (closed_days <@ '{0,1,2,3,4,5,6}'::smallint[] and cardinality(closed_days) <= 7) not valid,
  add constraint centers_place check (lat between -90 and 90 and lng between -180 and 180) not valid;
alter table public.service_packages
  add constraint service_packages_name check (name ~ '[^[:space:]\u00A0]' and length(name) <= 120) not valid,
  add constraint service_packages_text check (length(name_ar) <= 120 and length(description) <= 1000 and length(description_ar) <= 1000) not valid,
  add constraint service_packages_duration check (duration_min > 0) not valid;
alter table public.package_prices
  add constraint package_prices_price_max check (price_egp <= 1000000) not valid,
  add constraint package_prices_intervals check (interval_km > 0 and interval_days > 0) not valid,
  add constraint package_prices_text check (length(includes) <= 1000 and length(includes_ar) <= 1000) not valid;
alter table public.capacity_windows
  add constraint capacity_windows_slots_max check (slots <= 100) not valid;
alter table public.capacity_blocks
  add constraint capacity_blocks_spots check (case when win is null then slots = 0 else slots between 1 and 100 end) not valid,
  add constraint capacity_blocks_text check (length(reason) <= 200) not valid;
alter table public.cars
  add constraint cars_mileage check (current_mileage between 0 and 2000000) not valid,
  add constraint cars_text check (length(plate) <= 30 and length(nickname) <= 60) not valid;
alter table public.bookings
  add constraint bookings_quote check (quoted_price_egp > 0) not valid,
  add constraint bookings_final_price check (final_price_egp > 0) not valid,
  add constraint bookings_suggestion check ((proposed_day is null) = (proposed_win is null)) not valid,
  add constraint bookings_text check (length(customer_notes) <= 1000 and length(center_note) <= 1000) not valid;
alter table public.booking_events
  add constraint booking_events_text check (length(note) <= 1000) not valid;
alter table public.extra_work
  add constraint extra_work_description check (description ~ '[^[:space:]\u00A0]' and length(description) <= 1000) not valid,
  add constraint extra_work_price_max check (price_egp <= 1000000) not valid;
alter table public.service_records
  -- A record from the owner never names a visit or a center. A stamp does, but before 05 deleting a center emptied that link,
  -- and nobody could correct those rows, so they are allowed. Only complete_booking writes stamps.
  add constraint service_records_stamp check (verified or (booking_id is null and center_id is null)) not valid,
  add constraint service_records_text check (title ~ '[^[:space:]\u00A0]' and length(title) <= 200 and length(title_ar) <= 200 and length(notes) <= 1000) not valid,
  add constraint service_records_numbers check (mileage between 0 and 2000000 and price_egp >= 0 and next_service_km > 0) not valid;
alter table public.reviews
  add constraint reviews_text check (length(comment) <= 1000) not valid;

-- ---------- 2. Rows from before ----------
-- Names the table, the row and the rule, and nothing a person typed.
do $$
declare r record; v_row record; v_found text[] := '{}'; v_keys text;
begin
  for r in select c.conname, c.conrelid, c.conrelid::regclass::text as tab, pg_get_expr(c.conbin, c.conrelid) as rule
             from pg_constraint c where c.contype = 'c' and not c.convalidated and c.connamespace = 'public'::regnamespace order by 3, 1 loop
    select string_agg(format('%L || t.%I', a.attname || '=', a.attname), $q$ || ', ' || $q$ order by a.attnum) into v_keys
      from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) where i.indrelid = r.conrelid and i.indisprimary;
    for v_row in execute format('select %s as k from %s t where (%s) is false order by 1', v_keys, r.conrelid::regclass, r.rule) loop
      v_found := v_found || format('%s (%s): %s', r.tab, v_row.k, r.conname);
    end loop;
  end loop;
  for v_row in select owner_id, string_agg(id::text, ', ' order by created_at, id) as ids from public.centers group by 1 having count(*) > 1 loop
    v_found := v_found || format('centers (%s): one owner has several centers', v_row.ids);
  end loop;
  for v_row in select string_agg(id::text, ', ' order by created_at, id) as ids from public.bookings
                where status in ('requested', 'confirmed', 'arrived', 'in_progress') group by car_id, day, win having count(*) > 1 loop
    v_found := v_found || format('bookings (%s): the same car, day and time is open more than once', v_row.ids);
  end loop;
  if cardinality(v_found) > 0 then
    raise exception using message = format('Migration 06 stopped and changed nothing. %s rows or groups of rows break a new rule:%s', cardinality(v_found), E'\n' || array_to_string(v_found[1:200], E'\n')),
      hint = 'Decide what is right for each one, correct it, and run 06 again. Requests that nobody answered can be closed with: select private.expire_requests();';
  end if;
  for r in select conname, conrelid::regclass as tab from pg_constraint where contype = 'c' and not convalidated and connamespace = 'public'::regnamespace loop
    execute format('alter table %s validate constraint %I', r.tab, r.conname);
  end loop;
end $$;

-- ---------- 3. Indexes ----------
alter table public.centers add constraint centers_one_per_owner unique (owner_id);
create unique index bookings_one_open on public.bookings (car_id, day, win) where status in ('requested', 'confirmed', 'arrived', 'in_progress');
create index bookings_open_slot on public.bookings (center_id, day, win) where status in ('requested', 'confirmed', 'arrived', 'in_progress');
create index bookings_center_status on public.bookings (center_id, status);
create index bookings_waiting on public.bookings (expires_at) where status = 'requested';
create index cars_owner on public.cars (owner_id);
create index extra_work_booking on public.extra_work (booking_id);
create index booking_events_booking on public.booking_events (booking_id);
create index service_records_car on public.service_records (car_id);
create index reviews_center on public.reviews (center_id);
create index capacity_blocks_day on public.capacity_blocks (center_id, day);

-- ---------- 4. Rules that compare with the row before, or with today ----------
-- These three are the same as in src/lib/logic.ts. tests/db/rules.test.ts runs one list of cases against both.
-- nameToSave(): without the spaces around it.
create function private.clean_name(p_name text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(p_name, '^[\s\u00A0]+|[\s\u00A0]+$', '', 'g');
$$;
-- phoneToSave(): Western digits, without invisible characters. Null when it isn't a phone number.
create function private.clean_phone(p_phone text) returns text
language sql immutable set search_path = '' as $$
  select case when d.n ~ '^\+?[0-9\s\u00A0()-]{3,}$' then d.n end
    from (select private.clean_name(regexp_replace(translate(p_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
      '[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]', '', 'g')) as n) d;
$$;
-- normalizeMobile(): "+20 100 123 4567" -> "01001234567". Null when it isn't an Egyptian mobile.
create function private.normalize_mobile(p_phone text) returns text
language sql immutable set search_path = '' as $$
  select case when d.n ~ '^01[0125][0-9]{8}$' then d.n end
    from (select regexp_replace(regexp_replace(translate(p_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
      '[\s,،٬\u00A0\u00AD\u061C\u1680\u2000-\u200F\u2028-\u202F\u205F-\u2064\u2066-\u206F\u3000\uFEFF]', '', 'g'), '^\+200?', '0') as n) d;
$$;

-- An unchanged name or phone stays as it is, so older accounts can still edit everything else.
create function private.check_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.full_name is distinct from old.full_name then
    new.full_name := private.clean_name(new.full_name);
    if coalesce(new.full_name, '') = '' then raise exception 'Enter a name'; end if;
  end if;
  if new.phone is distinct from old.phone and new.phone is not null then
    new.phone := private.normalize_mobile(new.phone);
    if new.phone is null then raise exception 'Enter an Egyptian mobile number, like 010 1234 5678'; end if;
  end if;
  return new;
end $$;
create trigger profiles_check before update on public.profiles for each row execute function private.check_profile();

-- The main phone may be a landline or a short number. WhatsApp has to be a mobile.
create function private.check_center() returns trigger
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
create trigger centers_check before insert or update on public.centers for each row execute function private.check_center();

-- A trigger, because "next year" moves.
create function private.check_car() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' or new.year is distinct from old.year)
     and new.year not between 1980 and extract(year from now() at time zone 'Africa/Cairo') + 1 then
    raise exception 'Pick the model and year';
  end if;
  return new;
end $$;
create trigger cars_check before insert or update on public.cars for each row execute function private.check_car();

-- ---------- 5. Sign-up ----------
-- It must never fail because of what someone typed, or nobody could sign up: what is wrong or missing becomes empty, what is too long is cut.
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

revoke all on function private.clean_name(text), private.clean_phone(text), private.normalize_mobile(text), private.check_profile(), private.check_center(), private.check_car() from public, anon, authenticated, service_role;

commit;

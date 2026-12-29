-- Sala7ny 13: accounts (docs/DATABASE-PLAN.md, item 12). A customer can delete their account, and a deleted account can do nothing any more.
-- What a deletion does, in one transaction: the visits, prices, stamps and reviews move to a new profile without a person ("Former customer"),
-- and then the old profile and the sign-in are really deleted. The old id is in no row any more, so a token that is still valid finds nothing of its own.
-- What is new in between: profiles.id no longer hangs on auth.users by itself, because the visits stay. The link is now account_id, which is empty for a former customer.
-- As before, nobody can delete a sign-in that still has a profile, also not in the dashboard.
-- One transaction: if anything fails, nothing of it stays.
-- The app before this batch keeps working with it. The new app needs it.
-- To undo it, run supabase/undo/20261227000013_accounts_undo.sql. People who deleted their account do not come back.
begin;

-- ---------- 1. Former customers ----------
alter table public.profiles add column deleted_at timestamptz;
-- Only after an undo of this file: people who were deleted before it.
update public.profiles p set deleted_at = now() where not exists (select 1 from auth.users u where u.id = p.id);
alter table public.profiles
  add column account_id uuid generated always as (case when deleted_at is null then id end) stored,
  drop constraint profiles_id_fkey,
  add constraint profiles_account_id_fkey foreign key (account_id) references auth.users(id) on delete restrict,
  add constraint profiles_account_id_key unique (account_id),
  add constraint profiles_deleted check (deleted_at is null or phone is null);

create or replace function private.guard_profile() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.id, new.role, new.no_show_count, new.last_no_show_at, new.created_at, new.deleted_at)
         is distinct from (old.id, old.role, old.no_show_count, old.last_no_show_at, old.created_at, old.deleted_at) then
    raise exception 'Not allowed';
  end if;
  return new;
end $$;

-- ---------- 2. Nobody without a profile ----------
-- A token works for up to an hour after its account was deleted.
create function private.has_account() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid());
$$;
revoke all on function private.has_account() from public, anon, authenticated, service_role;
grant execute on function private.has_account() to authenticated; -- the policies call it

-- Restrictive: on top of every other policy of the table, also of one that is added later.
do $$
declare t text;
begin
  foreach t in array array['admin_actions', 'app_settings', 'booking_events', 'bookings', 'brands', 'capacity_blocks', 'capacity_windows', 'car_models', 'cars', 'center_brands', 'centers', 'extra_work', 'package_prices', 'profiles', 'reviews', 'service_packages', 'service_records'] loop
    execute format('create policy "only with an account" on public.%I as restrictive for all to authenticated using ((select private.has_account())) with check ((select private.has_account()))', t);
  end loop;
end $$;

-- For free_spots() and center_reviews(). A visitor without a token still sees approved centers.
create or replace function private.can_see_center(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (auth.uid() is null or private.has_account()) and (exists (select 1 from public.centers where id = c and (status = 'approved' or owner_id = auth.uid()))
      or private.is_admin() or private.was_customer_of(c));
$$;

-- ---------- 3. What a customer does waits for a deletion of the same account ----------
-- Lock order: the own profile first, then center, car, service, slot, booking, as in 07. Everybody may hold this lock together. Only a deletion needs the profile alone.
create function private.lock_me() returns void
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.profiles where id = auth.uid() for key share;
  if not found then raise exception 'Sign in first'; end if;
end $$;
revoke all on function private.lock_me() from public, anon, authenticated, service_role;

create or replace function public.accept_proposal(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_center public.centers; v_now timestamptz;
begin
  perform private.lock_me();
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
  perform private.lock_me();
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
  perform private.lock_me();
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
  perform private.lock_me();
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
  perform private.lock_me();
  if not exists (select 1 from public.bookings where id = p_booking and customer_id = auth.uid()) then raise exception 'Booking not found'; end if;
  b := private.lock_booking(p_booking);
  if b.status <> 'confirmed' then raise exception 'Only confirmed bookings can be confirmed'; end if;
  update public.bookings set customer_confirmed = true where id = p_booking;
end $$;

create or replace function public.decide_extra_work(p_extra uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_booking uuid;
begin
  perform private.lock_me();
  select e.booking_id into v_booking from public.extra_work e join public.bookings b on b.id = e.booking_id where e.id = p_extra and b.customer_id = auth.uid();
  if v_booking is null then raise exception 'Request not found'; end if;
  if p_approve is null then raise exception 'Unknown action'; end if;
  perform private.lock_booking(v_booking);
  update public.extra_work set status = case when p_approve then 'approved'::public.extra_status else 'declined'::public.extra_status end, decided_at = private.clock()
   where id = p_extra and status = 'pending';
  if not found then raise exception 'This request was already answered'; end if;
end $$;

-- An own record is added without a function. A car waits by itself, through its link to the profile.
create function private.check_own_record() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.verified and auth.uid() is not null then perform private.lock_me(); end if;
  return new;
end $$;
revoke all on function private.check_own_record() from public, anon, authenticated, service_role;
create trigger service_records_own before insert on public.service_records for each row execute function private.check_own_record();

-- A new name on a review does not change the rating, so it does not need the center.
drop trigger reviews_rating on public.reviews;
create trigger reviews_rating after insert or delete or update of center_id, rating, hidden_at on public.reviews for each row execute function private.refresh_center_rating();

-- ---------- 4. Signing up never fails because of us ----------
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

-- ---------- 5. There is always an admin ----------
create function private.keep_an_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    perform pg_advisory_xact_lock(hashtextextended('sala7ny: the last admin', 13)); -- two admins who are removed in the same moment
    if not exists (select 1 from public.profiles where role = 'admin' and id <> old.id) then raise exception 'The last admin cannot be removed'; end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.keep_an_admin() from public, anon, authenticated, service_role;
create trigger profiles_admin before delete or update of role on public.profiles for each row execute function private.keep_an_admin();

-- ---------- 6. Deleting an account ----------
-- The password was typed in the last 5 minutes. The sign-in service writes that into the token (amr), and renewing a token does not change it. The browser cannot make it up.
create function private.signed_in_now() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select bool_or(case when jsonb_typeof(a -> 'timestamp') = 'number' and a ->> 'method' = 'password'
      then to_timestamp((a ->> 'timestamp')::double precision) > private.clock() - interval '5 minutes' end)
    from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]' end) a), false);
$$;
revoke all on function private.signed_in_now() from public, anon, authenticated, service_role;

-- A review stays, but not the person in it: the whole name, the email, the plates, and the mobile however it was written.
create function private.without_person(p_text text, p_words text[], p_mobile text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := p_text; w text; v_gap constant text := '[\s\u00A0().-]*'; v_letter constant text := '[[:alnum:]\u0620-\u0669\u066E-\u06D3\u06D5-\u06FF]'; -- not the Arabic comma, semicolon and question mark
begin
  foreach w in array p_words loop
    w := private.clean_name(w);
    continue when coalesce(length(w), 0) < 2;
    w := regexp_replace(regexp_replace(w, '([^[:alnum:]\s\u0600-\u06FF])', '\\\1', 'g'), '\s+', '\\s+', 'g');
    v := regexp_replace(v, '(?<!' || v_letter || ')' || w || '(?!' || v_letter || ')', '…', 'gi');
  end loop;
  if p_mobile is not null then
    select string_agg('[' || d || chr(1632 + d::int) || chr(1776 + d::int) || ']', v_gap order by n) into w from regexp_split_to_table(right(p_mobile, 10), '') with ordinality x (d, n);
    v := regexp_replace(v, '(([+]|[0٠۰]{2})?' || v_gap || '[2٢۲]' || v_gap || ')?([0٠۰]' || v_gap || ')?' || w, '…', 'g');
  end if;
  return v;
end $$;
revoke all on function private.without_person(text, text[], text) from public, anon, authenticated, service_role;

create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me public.profiles; v_former uuid := gen_random_uuid(); v_now timestamptz; v_cars uuid[]; v_bookings uuid[]; v_open text; v_words text[]; v_mobile text;
begin
  -- Alone with the profile: from here on nothing new starts for this person, and what already started has ended.
  select * into v_me from public.profiles where id = auth.uid() for update;
  if v_me.id is null then raise exception 'Sign in first'; end if;
  if v_me.role = 'center' then raise exception 'A center account cannot be deleted here. Ask us to delete it'; end if;
  if v_me.role <> 'customer' then raise exception 'An admin account cannot be deleted here'; end if;
  if not private.signed_in_now() then raise exception 'Type your password again to delete the account'; end if;

  -- A center can still answer a request or finish a visit, so these rows are locked too, in the same order as everywhere.
  select array_agg(x.id) into v_cars from (select id from public.cars where owner_id = v_me.id order by id for no key update) x;
  select array_agg(x.id) into v_bookings from (select id from public.bookings where customer_id = v_me.id order by id for no key update) x;
  perform private.expire_requests(c) from unnest(v_cars) c;
  v_now := private.clock();
  select string_agg(id::text, ',' order by day, id) into v_open from public.bookings where id = any (v_bookings) and private.is_open(status, expires_at, v_now);
  if v_open is not null then raise exception 'You still have an open booking. Cancel it, or wait until the visit is finished' using detail = v_open; end if;

  select array[v_me.full_name, v_me.phone, (select email from auth.users where id = v_me.id)] || array(select plate from public.cars where id = any (v_cars)) into v_words;
  v_mobile := private.normalize_mobile(v_me.phone);

  insert into public.profiles (id, full_name, phone, role, no_show_count, last_no_show_at, created_at, deleted_at)
    values (v_former, 'Former customer', null, 'customer', v_me.no_show_count, v_me.last_no_show_at, v_me.created_at, v_now);
  update public.bookings set customer_id = v_former, customer_notes = null where id = any (v_bookings);
  -- The reasons that the person typed. The other two texts are ours.
  update public.booking_events set note = null where booking_id = any (v_bookings) and actor = 'customer' and note not in ('Customer accepted the new time', 'Closed: the center did not mark this visit');
  update public.reviews set customer_id = v_former, reviewer_name = 'Former customer', comment = private.without_person(comment, v_words, v_mobile) where customer_id = v_me.id;
  delete from public.service_records where car_id = any (v_cars) and not verified; -- what the person wrote down. Stamps stay
  update public.cars set owner_id = v_former, plate = null, nickname = null, archived_at = coalesce(archived_at, v_now) where id = any (v_cars);
  update public.admin_actions set target_id = v_former where target_id = v_me.id;

  -- Everything that still names this person refuses here, and then nothing at all was deleted.
  begin
    delete from public.profiles where id = v_me.id;
  exception when foreign_key_violation then raise exception 'An admin account cannot be deleted here'; -- a former admin, whose records stay
  end;
  delete from auth.users where id = v_me.id; -- with the password and every session
end $$;
revoke all on function public.delete_my_account() from public, anon, authenticated, service_role;
grant execute on function public.delete_my_account() to authenticated;

commit;

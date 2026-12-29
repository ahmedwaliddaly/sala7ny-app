-- Undoes supabase/migrations/20261227000008_center_status.sql. Not advised: suspended centers can answer and mark missed visits again,
-- a no-show can be marked months later, and centers see every customer who ever booked with them.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Use it only if 08 breaks the app, together with the version of the app from before 08. Then remove 08 from
-- supabase_migrations.schema_migrations if the CLI ran it. Only for a database that stopped at 08.
--
-- No row is lost. What you will notice:
-- * Requests and visits that 08 closed stay closed, and missed visits that an admin cleared stay cleared.
-- * admin_actions stays with what it holds, but nobody can read it through the API. If 08 runs again later, it goes on where it stopped.
-- * reviews.hidden_at stays too, but the older functions do not know it: HIDDEN REVIEWS ARE PUBLIC AGAIN and count in the rating.
begin;

drop function
  public.admin_set_center_status(uuid, public.center_status, text), public.center_reasons(), public.visit_details(public.bookings),
  public.admin_find_customer(text), public.admin_clear_no_shows(uuid, text), public.admin_hide_review(uuid, boolean, text), public.platform_stats(),
  private.can_change_center(public.center_status, public.center_status), private.is_blocked(public.booking_status, public.center_status),
  private.accept_error(timestamptz, date, public.time_window, time, time), private.no_show_error(timestamptz, date, public.time_window, time, time),
  private.no_shows(int, timestamptz, timestamptz), private.details_shown(public.booking_status, timestamptz, timestamptz),
  private.cancel_error(public.booking_status, timestamptz, timestamptz, date, public.time_window, time, time, public.center_status),
  private.log_admin(text, uuid, text, timestamptz), private.reason(text), private.close_requests(uuid), private.close_blocked_visits(uuid, time, time);

drop policy "admin reads" on public.admin_actions;
revoke all on public.admin_actions from authenticated;

-- The functions as they were in 04, 05 and 07
create function private.cancel_error(p_status public.booking_status, p_expires timestamptz, p_now timestamptz, p_day date, p_win public.time_window, p_opens time, p_closes time) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_status not in ('requested', 'confirmed') or private.is_overdue(p_status, p_expires, p_now) then 'This booking can no longer be cancelled'
    when p_status = 'confirmed' and p_now >= private.window_end(p_day, p_win, p_opens, p_closes) and not private.never_marked(p_status, p_now, p_day)
      then 'The visit time has ended. If the center does not mark the visit, you can close it 3 days later'
  end;
$$;

create or replace function public.cancel_booking(p_booking uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_center public.centers; v_now timestamptz; v_id uuid;
begin
  select center_id into v_id from public.bookings where id = p_booking and customer_id = auth.uid();
  if v_id is null then raise exception 'Booking not found'; end if;
  v_center := private.lock_center(v_id);
  b := private.lock_booking(p_booking);
  v_now := private.clock();
  perform private.refuse(private.cancel_error(b.status, b.expires_at, v_now, b.day, b.win, v_center.opens_at, v_center.closes_at));
  perform private.refuse(private.text_error(p_reason));
  update public.bookings set status = 'cancelled' where id = p_booking;
  -- The reason is in the timeline only: center_note belongs to the center.
  perform private.log_event(p_booking, 'cancelled', case when private.never_marked(b.status, v_now, b.day) then 'Closed: the center did not mark this visit' else p_reason end, 'customer', v_now);
end $$;

create or replace function public.center_respond(p_booking uuid, p_action text, p_day date default null, p_win public.time_window default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_center public.centers; v_now timestamptz;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not private.owns_center(b.center_id) then raise exception 'Request not found'; end if;
  if p_action is null or p_action not in ('accept', 'reject', 'propose') then raise exception 'Unknown action'; end if;
  if p_action = 'propose' and (p_day is null or p_win is null) then raise exception 'Pick the new day and window'; end if;
  v_center := private.lock_center(b.center_id);
  b := private.lock_booking(p_booking);
  if p_action = 'propose' then perform private.lock_slot(b.center_id, p_day, p_win); end if;
  v_now := private.clock();
  if not private.is_open(b.status, b.expires_at, v_now) or b.status <> 'requested' then raise exception 'This request was already answered or expired'; end if;
  perform private.refuse(private.text_error(p_note));

  if p_action = 'accept' then -- it uses the spot that it already holds
    update public.bookings set status = 'confirmed', center_note = p_note, expires_at = null, proposed_day = null, proposed_win = null where id = p_booking;
    perform private.log_event(p_booking, 'confirmed', p_note, 'center', v_now);
  elsif p_action = 'reject' then
    update public.bookings set status = 'rejected', center_note = p_note, expires_at = null where id = p_booking;
    perform private.log_event(p_booking, 'rejected', p_note, 'center', v_now);
  else
    perform private.refuse(private.time_error(v_now, p_day, p_win, v_center.opens_at, v_center.closes_at));
    perform private.refuse(private.slot_error(b.center_id, p_day, p_win, v_now, b.id));
    update public.bookings set proposed_day = p_day, proposed_win = p_win, center_note = p_note,
      expires_at = private.suggestion_until(v_now, p_day, p_win, v_center.opens_at, v_center.closes_at) where id = p_booking;
    perform private.log_event(p_booking, 'requested', coalesce(nullif(p_note, ''), 'Center suggested another time'), 'center', v_now);
  end if;
end $$;

create or replace function public.advance_booking(p_booking uuid, p_status public.booking_status, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_center public.centers; v_now timestamptz;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not private.owns_center(b.center_id) then raise exception 'Booking not found'; end if;
  if p_status = 'no_show' then perform private.lock_customer(b.customer_id); end if;
  v_center := private.lock_center(b.center_id);
  b := private.lock_booking(p_booking);
  v_now := private.clock();
  if not coalesce(private.can_advance(b.status, p_status), false) then raise exception 'Cannot move a % booking to %', b.status, p_status; end if;
  if p_status = 'no_show' and v_now < private.window_end(b.day, b.win, v_center.opens_at, v_center.closes_at) then
    raise exception 'You can mark a no-show after the visit time has ended';
  end if;
  perform private.refuse(private.text_error(p_note));
  update public.bookings set status = p_status where id = p_booking;
  perform private.log_event(p_booking, p_status, p_note, 'center', v_now);
  if p_status = 'no_show' then
    update public.profiles set no_show_count = no_show_count + 1, last_no_show_at = v_now where id = b.customer_id;
  end if;
end $$;

create function public.admin_set_center_status(p_center uuid, p_status public.center_status) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  update public.centers set status = p_status where id = p_center;
  if not found then raise exception 'Center not found'; end if;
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

create or replace function public.center_reviews(p_center uuid)
returns table (id uuid, center_id uuid, rating smallint, comment text, created_at timestamptz, reviewer_name text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.center_id, r.rating, r.comment, r.created_at, r.reviewer_name from public.reviews r
   where r.center_id = p_center and private.can_see_center(p_center)
   order by r.created_at desc;
$$;

-- The policies as they were in 04
drop policy "own" on public.profiles;
create policy "own, customers and admin" on public.profiles for select to authenticated using (
  id = (select auth.uid()) or (select private.is_admin())
  or exists (select 1 from public.bookings b where b.customer_id = profiles.id and private.owns_center(b.center_id))
);
create policy "booked and admin" on public.cars for select to authenticated using (
  (select private.is_admin())
  or exists (select 1 from public.bookings b where b.car_id = cars.id and private.owns_center(b.center_id))
);

-- Counts the hidden reviews again.
update public.reviews set rating = rating where hidden_at is not null;

revoke all on function private.cancel_error(public.booking_status, timestamptz, timestamptz, date, public.time_window, time, time),
  public.admin_set_center_status(uuid, public.center_status)
from public, anon, authenticated, service_role;
grant execute on function public.admin_set_center_status(uuid, public.center_status) to authenticated;

commit;

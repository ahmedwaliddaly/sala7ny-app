-- Sala7ny 11: saving a center all at once, and numbers that the database counts (docs/DATABASE-PLAN.md, section F.5).
-- Until now the app saved a center in up to four steps (the row, 21 windows, the brands out, the brands in), so a lost connection left half a center.
-- And it loaded every booking to count them. The API gives 1,000 rows at most, so a busy center saw wrong numbers and no error.
-- One transaction: if anything fails, nothing of it stays. No row is changed or deleted.
-- The app has to change in the same release: nobody can write centers and center_brands directly any more.
-- To undo it, run supabase/undo/20261227000011_reports_undo.sql, together with the older version of the app.
--
-- LOCK ORDER: as at the top of 08 and 10. save_center changes the center, so it takes step 2 with p_change. It waits for a booking there that is being answered, and the other way round.
begin;

-- ---------- 1. Saving a center ----------
-- The checks of the row are in its triggers and constraints (06). Empty brands would hide the center from every customer.
create function private.save_brands(p_center uuid, p_brands int[]) returns void
language plpgsql set search_path = '' as $$
begin
  if coalesce(cardinality(p_brands), 0) = 0 then raise exception 'Pick at least one brand'; end if;
  delete from public.center_brands where center_id = p_center and brand_id <> all (p_brands);
  insert into public.center_brands (center_id, brand_id) select p_center, b from (select distinct unnest(p_brands) b) x on conflict do nothing;
end $$;

-- A new center waits for approval. Its spots: 3 in the morning and the afternoon, 2 for drop-off, and none on a closed day.
create function public.create_center(p_name text, p_name_ar text, p_area text, p_address text, p_lat double precision, p_lng double precision, p_phone text, p_whatsapp text,
  p_opens_at time, p_closes_at time, p_closed_days smallint[], p_response_hours int, p_brands int[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.is_center_account() then raise exception 'Not allowed'; end if;
  begin
    insert into public.centers (owner_id, name, name_ar, area, address, lat, lng, phone, whatsapp, opens_at, closes_at, closed_days, response_hours)
    values (auth.uid(), private.clean_name(p_name), p_name_ar, p_area, p_address, p_lat, p_lng, p_phone, p_whatsapp, p_opens_at, p_closes_at, p_closed_days, p_response_hours) returning id into v_id;
  exception when unique_violation then raise exception 'This account already has a center';
  end;
  perform private.save_brands(v_id, p_brands);
  insert into public.capacity_windows (center_id, weekday, win, slots)
    select v_id, d, w, case when d = any (p_closed_days) then 0 when w = 'dropoff' then 2 else 3 end from generate_series(0, 6) d, unnest(enum_range(null::public.time_window)) w;
  return v_id;
end $$;

-- Every field, as the form shows them. Not the status, the plan or the rating. New hours count for new bookings only (09).
create function public.save_center(p_center uuid, p_name text, p_name_ar text, p_area text, p_address text, p_lat double precision, p_lng double precision, p_phone text, p_whatsapp text,
  p_opens_at time, p_closes_at time, p_closed_days smallint[], p_response_hours int, p_brands int[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.owns_center(p_center) then raise exception 'Not your center'; end if;
  perform private.lock_center(p_center, true);
  update public.centers set name = private.clean_name(p_name), name_ar = p_name_ar, area = p_area, address = p_address, lat = p_lat, lng = p_lng, phone = p_phone, whatsapp = p_whatsapp,
    opens_at = p_opens_at, closes_at = p_closes_at, closed_days = p_closed_days, response_hours = p_response_hours where id = p_center;
  perform private.save_brands(p_center, p_brands);
end $$;

-- What they replace
drop policy "center accounts create their own" on public.centers;
drop policy "edit own" on public.centers;
drop policy "own center" on public.center_brands;
revoke insert (owner_id, name, name_ar, area, address, address_ar, lat, lng, phone, whatsapp, opens_at, closes_at, closed_days, response_hours),
       update (name, name_ar, area, address, address_ar, lat, lng, phone, whatsapp, opens_at, closes_at, closed_days, response_hours) on public.centers from authenticated;
revoke insert, delete on public.center_brands from authenticated;
revoke execute on function private.is_center_account() from authenticated; -- only that policy needed it

-- ---------- 2. Numbers ----------
-- Both are for the owner of the center. The demo counts the same in src/lib/store/local.ts, and tests/db/reports.test.ts compares the two.

-- Only customers whose details the center may see (J6): with an open, completed or missed visit. One value instead of rows, because the API cuts a list after 1,000.
create function public.center_customers(p_center uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_now timestamptz := private.clock();
begin
  if not private.owns_center(p_center) then raise exception 'Not your center'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'full_name', p.full_name, 'phone', p.phone, 'no_show_count', private.no_shows(p.no_show_count, p.last_no_show_at, v_now),
      'visits', x.visits, 'spent', x.spent, 'last_visit', x.last_visit) order by x.last_visit desc nulls last, p.id), '[]')
    from (select b.customer_id, count(*) filter (where b.status = 'completed') visits, coalesce(sum(b.final_price_egp) filter (where b.status = 'completed'), 0) spent, max(b.day) filter (where b.status = 'completed') last_visit
            from public.bookings b where b.center_id = p_center and private.details_shown(b.status, b.expires_at, v_now) group by b.customer_id) x
    join public.profiles p on p.id = x.customer_id);
end $$;

-- An overdue request counts as expired, also before the job writes it down. The month is the one in Cairo.
create function public.center_numbers(p_center uuid)
returns table (work bigint, booked int, completed int, revenue bigint, customers int, repeat_customers int, no_shows int, extras bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_now timestamptz := private.clock(); v_month date := date_trunc('month', private.cairo_day(v_now))::date;
begin
  if not private.owns_center(p_center) then raise exception 'Not your center'; end if;
  return query
    with b as (
      select id, customer_id, status, quoted_price_egp, final_price_egp, created_at >= private.cairo_moment(v_month, interval '0') as this_month,
             status not in ('cancelled', 'rejected', 'expired') and not private.is_overdue(status, expires_at, v_now) as counts
        from public.bookings where center_id = p_center
    ), c as (select customer_id, count(*) n from b where counts group by customer_id)
    select coalesce(sum(coalesce(b.final_price_egp, b.quoted_price_egp)) filter (where b.counts and b.this_month), 0)::bigint, (count(*) filter (where b.counts and b.this_month))::int,
      (count(*) filter (where b.status = 'completed'))::int, coalesce(sum(b.final_price_egp) filter (where b.status = 'completed'), 0)::bigint,
      (select count(*)::int from c), (select count(*)::int from c where n >= 2), (count(*) filter (where b.status = 'no_show'))::int,
      (select coalesce(sum(x.price_egp), 0)::bigint from public.extra_work x join b on b.id = x.booking_id where x.status = 'approved')
    from b;
end $$;

-- ---------- 3. Who may call what ----------
revoke all on function
  public.create_center(text, text, text, text, double precision, double precision, text, text, time, time, smallint[], int, int[]), public.save_center(uuid, text, text, text, text, double precision, double precision, text, text, time, time, smallint[], int, int[]), public.center_customers(uuid), public.center_numbers(uuid), private.save_brands(uuid, int[])
from public, anon, authenticated, service_role;
grant execute on function
  public.create_center(text, text, text, text, double precision, double precision, text, text, time, time, smallint[], int, int[]), public.save_center(uuid, text, text, text, text, double precision, double precision, text, text, time, time, smallint[], int, int[]), public.center_customers(uuid), public.center_numbers(uuid)
to authenticated;

commit;

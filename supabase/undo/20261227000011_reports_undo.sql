-- Undoes supabase/migrations/20261227000011_reports.sql. Not advised: the older app shows a busy center wrong numbers, and can save half a center.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Use it only if 11 breaks the app, together with the version of the app from before 11. Then remove 11 from
-- supabase_migrations.schema_migrations if the CLI ran it. Only for a database that stopped at 11.
--
-- It loses nothing: 11 changed no row.
begin;

drop function public.create_center(text, text, text, text, double precision, double precision, text, text, time, time, smallint[], int, int[]), public.save_center(uuid, text, text, text, text, double precision, double precision, text, text, time, time, smallint[], int, int[]), public.center_customers(uuid), public.center_numbers(uuid), private.save_brands(uuid, int[]);

-- The policies and grants as they were in 04 and 05
create policy "center accounts create their own" on public.centers for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.is_center_account()));
create policy "edit own" on public.centers for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "own center" on public.center_brands for all to authenticated
  using (private.owns_center(center_id)) with check (private.owns_center(center_id));
grant insert (owner_id, name, name_ar, area, address, address_ar, lat, lng, phone, whatsapp, opens_at, closes_at, closed_days, response_hours),
      update (name, name_ar, area, address, address_ar, lat, lng, phone, whatsapp, opens_at, closes_at, closed_days, response_hours) on public.centers to authenticated;
grant insert, delete on public.center_brands to authenticated;
grant execute on function private.is_center_account() to authenticated;

commit;

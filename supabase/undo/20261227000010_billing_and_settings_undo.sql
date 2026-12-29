-- Undoes supabase/migrations/20261227000010_billing_and_settings.sql. Not advised: nobody can record a payment any more.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Use it only if 10 breaks the app, together with the version of the app from before 10. Then remove 10 from
-- supabase_migrations.schema_migrations if the CLI ran it. Only for a database that stopped at 10.
--
-- IT STOPS WHEN THERE IS A PAYMENT, also a voided one: payments are our accounts, and this would delete them. Save them somewhere first (see the message).
-- What it loses: THE NUMBER OF OUR SUPPORT, and that a center which was never approved has no trial date yet.
-- What it keeps: the plan, the fee and the trial date of every approved center, because centers has a copy of them. Everything in admin_actions stays.
begin;

lock table public.center_payments in access exclusive mode;
do $$
declare n int := (select count(*) from public.center_payments);
begin
  if n > 0 then raise exception 'The undo of 10 stopped and changed nothing. It would delete % payments. Copy public.center_payments first, then empty it with: truncate public.center_payments', n; end if;
end $$;

drop trigger centers_billing on public.centers;
drop function private.lock_billing(uuid);
drop table public.center_billing, public.center_payments, public.app_settings;
drop function public.center_plans(), public.billing_payments(uuid), public.admin_record_payment(uuid, uuid, int, date, date, date, text, text, text), public.admin_void_payment(uuid, text),
  public.admin_set_plan(uuid, public.center_plan, int, text), public.admin_set_support(text),
  private.payment_error(int, date, date, date, text, text, text, date), private.paid_until(date, date[], date[], date),
  private.add_billing(), private.copy_billing(), private.guard_payment();

-- The functions as they were in 04 and 09
create function public.center_plans()
returns table (center_id uuid, plan public.center_plan, trial_ends_at date, monthly_fee_egp int)
language sql stable security definer set search_path = '' as $$
  select c.id, c.plan, c.trial_ends_at, c.monthly_fee_egp from public.centers c
   where c.owner_id = auth.uid() or private.is_admin();
$$;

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
  perform private.log_admin('center_' || p_status, c.id, v_note, private.clock());
end $$;

revoke all on function public.center_plans() from public, anon, authenticated, service_role;
grant execute on function public.center_plans() to authenticated;

commit;

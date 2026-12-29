-- Sala7ny 12: the plan, the trial date and the fee leave centers (docs/DATABASE-PLAN.md, section F.2). They are in center_billing since 10.
-- It compares both copies first. ANY DIFFERENCE STOPS IT, and then it changed nothing: the message lists the centers.
-- What names the three columns: guard_center (04), which would fail only when somebody saves a center, and copy_billing (10), which has nothing left to copy.
-- No view, policy or grant names them. After the columns are gone it looks through every function once more.
-- One transaction: if anything fails, nothing of it stays.
-- The app does not change: it reads them from center_plans() since 04.
-- To undo it, run supabase/undo/20261227000012_cleanup_undo.sql.
begin;

lock table public.centers, public.center_billing in share row exclusive mode; -- nobody changes one copy while they are compared

-- ---------- 1. Compare ----------
-- A center that was never approved has no trial date in center_billing, and the old column has a default there that means nothing.
do $$
declare v_wrong text;
begin
  select string_agg(format('%s (%s): %s', c.name, c.id, concat_ws(', ',
      case when b.center_id is null then 'missing in center_billing' end,
      case when b.plan <> c.plan then format('plan %s and %s', c.plan, b.plan) end,
      case when b.monthly_fee_egp <> c.monthly_fee_egp then format('fee %s and %s', c.monthly_fee_egp, b.monthly_fee_egp) end,
      case when b.trial_ends_on <> c.trial_ends_at then format('trial until %s and %s', c.trial_ends_at, b.trial_ends_on) end,
      case when b.center_id is not null and b.trial_ends_on is null and c.status in ('approved', 'suspended') then 'approved without a trial date' end)), E'\n' order by c.id)
    into v_wrong from public.centers c left join public.center_billing b on b.center_id = c.id
   where b.center_id is null or b.plan <> c.plan or b.monthly_fee_egp <> c.monthly_fee_egp or b.trial_ends_on <> c.trial_ends_at
      or (b.trial_ends_on is null and c.status in ('approved', 'suspended'));
  if v_wrong is not null then raise exception E'Migration 12 stopped and changed nothing. centers and center_billing are not the same:\n%', v_wrong; end if;
end $$;

-- ---------- 2. What names the columns ----------
create or replace function private.guard_center() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    if new.status <> 'pending' or new.rating_avg <> 0 or new.rating_count <> 0 then
      raise exception 'Not allowed';
    end if;
  elsif (new.id, new.owner_id, new.status, new.rating_avg, new.rating_count, new.created_at)
        is distinct from (old.id, old.owner_id, old.status, old.rating_avg, old.rating_count, old.created_at) then
    raise exception 'Not allowed';
  end if;
  return new;
end $$;
drop trigger center_billing_copy on public.center_billing;
drop function private.copy_billing();

-- ---------- 3. Remove ----------
alter table public.centers drop column plan, drop column trial_ends_at, drop column monthly_fee_egp;

-- PL/pgSQL looks at a column only when it runs, so dropping one says nothing about the functions that use it.
do $$
declare v_left text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into v_left from pg_catalog.pg_proc p
   where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosrc ~ '(trial_ends_at|(c|new|old|v_center)\.(plan|monthly_fee_egp))\M';
  if v_left is not null then raise exception 'Migration 12 stopped and changed nothing. These functions still use the old columns: %', v_left; end if;
end $$;

commit;

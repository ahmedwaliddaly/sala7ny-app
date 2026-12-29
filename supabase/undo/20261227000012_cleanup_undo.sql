-- Undoes supabase/migrations/20261227000012_cleanup.sql: centers has the plan, the trial date and the fee again, copied from center_billing.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Then remove 12 from supabase_migrations.schema_migrations if the CLI ran it. Only for a database that stopped at 12.
--
-- It loses nothing. A center that was never approved gets a trial date in the old column again, 90 days from the day of this undo. center_billing still says that it has none.
-- The three columns come back at the end of the table, so "select *" gives them in another order than before.
begin;

alter table public.centers add column plan public.center_plan not null default 'trial', add column trial_ends_at date not null default (current_date + 90), add column monthly_fee_egp int not null default 800;
update public.centers c set plan = b.plan, trial_ends_at = coalesce(b.trial_ends_on, c.trial_ends_at), monthly_fee_egp = b.monthly_fee_egp from public.center_billing b where b.center_id = c.id;

-- The functions and the trigger as they were in 04 and 10
create or replace function private.guard_center() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    if new.status <> 'pending' or new.plan <> 'trial' or new.monthly_fee_egp <> 800
       or new.trial_ends_at <> current_date + 90 or new.rating_avg <> 0 or new.rating_count <> 0 then
      raise exception 'Not allowed';
    end if;
  elsif (new.id, new.owner_id, new.status, new.plan, new.trial_ends_at, new.monthly_fee_egp, new.rating_avg, new.rating_count, new.created_at)
        is distinct from (old.id, old.owner_id, old.status, old.plan, old.trial_ends_at, old.monthly_fee_egp, old.rating_avg, old.rating_count, old.created_at) then
    raise exception 'Not allowed';
  end if;
  return new;
end $$;

create function private.copy_billing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.centers set plan = new.plan, trial_ends_at = coalesce(new.trial_ends_on, trial_ends_at), monthly_fee_egp = new.monthly_fee_egp where id = new.center_id;
  return null;
end $$;
create trigger center_billing_copy after update on public.center_billing for each row execute function private.copy_billing();
revoke all on function private.copy_billing() from public, anon, authenticated, service_role;

commit;

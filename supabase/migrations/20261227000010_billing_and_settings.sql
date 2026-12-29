-- Sala7ny 10: what a center pays us, and the number of our support (docs/DATABASE-PLAN.md, sections C and F.2).
-- center_billing: the plan, the end of the free trial and the monthly fee. One row for each center, made together with the center.
-- center_payments: what was paid outside the app. Never edited and never deleted. A mistake is voided, with a reason, and the row stays.
-- app_settings: one row, with the WhatsApp number of our support.
-- "Paid until" is not saved anywhere. private.paid_until works it out from the payments that are not voided.
-- Nothing happens by itself to a center that is overdue. The admin sees it.
-- One transaction: if anything fails, nothing of it stays. No row is deleted.
-- The app has to change in the same release: center_plans returns other columns.
-- To undo it, run supabase/undo/20261227000010_billing_and_settings_undo.sql, together with the older version of the app.
--
-- LOCK ORDER: as at the top of 08, with one more step right after the center. Taken by the admin functions only, and always after the lock of the center:
--   2b. the billing row         lock_billing    admin_record_payment, admin_void_payment, admin_set_plan. admin_set_center_status writes it with the center already locked
-- Every date is a day in Cairo.
begin;

-- ---------- 1. Tables ----------
create table public.center_billing (
  center_id       uuid primary key references public.centers(id) on delete cascade,
  plan            public.center_plan not null default 'trial',
  trial_ends_on   date,                      -- null: never approved, so the trial has not started
  monthly_fee_egp int not null default 800,
  constraint center_billing_fee check (monthly_fee_egp between 0 and 1000000)
);
create table public.center_payments (
  id          uuid primary key,              -- made by the form, so that sending it twice is recognised
  center_id   uuid not null references public.centers(id) on delete restrict,
  amount_egp  int not null,
  paid_on     date not null,
  covers_from date not null,
  covers_to   date not null,
  method      text not null,
  reference   text,                          -- never card or bank account numbers: the form says so
  note        text,
  recorded_by uuid not null references public.profiles(id) on delete restrict,
  created_at  timestamptz not null,
  voided_at   timestamptz,
  voided_by   uuid references public.profiles(id) on delete restrict,
  void_reason text,
  constraint center_payments_amount check (amount_egp between 1 and 1000000),
  constraint center_payments_period check (covers_to between covers_from and covers_from + 366),
  constraint center_payments_method check (method in ('cash', 'instapay', 'bank_transfer', 'wallet', 'other')),
  constraint center_payments_text check (length(reference) <= 100 and length(note) <= 1000 and length(void_reason) <= 1000),
  constraint center_payments_void check ((voided_at is null) = (void_reason is null) and (voided_at is null) = (voided_by is null))
);
create index center_payments_center on public.center_payments (center_id, covers_from);
create table public.app_settings (
  id               boolean primary key default true,
  support_whatsapp text,
  updated_at       timestamptz,
  updated_by       uuid references public.profiles(id) on delete restrict,
  constraint app_settings_one_row check (id),
  constraint app_settings_mobile check (support_whatsapp ~ '^01[0125][0-9]{8}$')
);
insert into public.app_settings default values;

-- Nobody reads or writes the first two directly. A center and an admin have the same database role, so a grant could not hide our notes from the center.
alter table public.center_billing enable row level security;
alter table public.center_payments enable row level security;
alter table public.app_settings enable row level security;
revoke all on public.center_billing, public.center_payments, public.app_settings from public, anon, authenticated, service_role;
-- The number is for everyone, also signed out. Who changed it is not.
grant select (support_whatsapp) on public.app_settings to anon, authenticated;
create policy "everyone reads" on public.app_settings for select to anon, authenticated using (true);

-- The last lock on a payment, also for our own functions and the SQL editor: it can be voided once, and nothing else.
create function private.guard_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.voided_at is null and new.voided_at is not null
     and to_jsonb(new) - array['voided_at', 'voided_by', 'void_reason'] = to_jsonb(old) - array['voided_at', 'voided_by', 'void_reason'] then return new; end if;
  raise exception 'A payment is never changed or deleted. Void it instead';
end $$;
create trigger center_payments_guard before update or delete on public.center_payments for each row execute function private.guard_payment();

-- ---------- 2. Rows that exist ----------
-- A center that was approved keeps the date it has been shown. One that never was has none: no approval in the record, and no booking.
insert into public.center_billing (center_id, plan, trial_ends_on, monthly_fee_egp)
  select c.id, c.plan, case when c.status in ('approved', 'suspended') or exists (select 1 from public.bookings b where b.center_id = c.id)
      or exists (select 1 from public.admin_actions a where a.target_id = c.id and a.action = 'center_approved') then c.trial_ends_at end, c.monthly_fee_egp
    from public.centers c;

create function private.add_billing() returns trigger
language plpgsql security definer set search_path = '' as $$ begin insert into public.center_billing (center_id) values (new.id); return null; end $$;
create trigger centers_billing after insert on public.centers for each row execute function private.add_billing();

-- Only until 12: the three old columns of centers follow, so that 12 can compare both copies before it removes them.
create function private.copy_billing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.centers set plan = new.plan, trial_ends_at = coalesce(new.trial_ends_on, trial_ends_at), monthly_fee_egp = new.monthly_fee_egp where id = new.center_id;
  return null;
end $$;
create trigger center_billing_copy after update on public.center_billing for each row execute function private.copy_billing();

-- ---------- 3. The rules ----------
-- The same as in src/lib/logic.ts. tests/db/rules.test.ts runs one list of cases against both.
create function private.payment_error(p_amount int, p_paid_on date, p_from date, p_to date, p_method text, p_reference text, p_note text, p_today date) returns text
language sql immutable set search_path = '' as $$
  select case
    when coalesce(p_amount, 0) <= 0 then 'Enter an amount above 0'
    when p_amount > 1000000 then 'Enter an amount up to 1,000,000'
    when p_paid_on is null then 'Pick the payment date'
    when p_paid_on > p_today then 'The payment date cannot be in the future'
    when p_from is null or p_to is null then 'Pick the first and the last day it covers'
    when p_to < p_from then 'The last day cannot be before the first day'
    when p_to > p_from + 366 then 'One payment covers a year at most'
    when p_method is null or p_method not in ('cash', 'instapay', 'bank_transfer', 'wallet', 'other') then 'Pick how it was paid'
    when length(p_reference) > 100 then 'This text is too long. Shorten it'
    else private.text_error(p_note)
  end;
$$;

-- The last day that is paid for, from the payments that are not voided. Days that follow each other count as one, also right after the free trial.
-- A gap ends it: with January and March paid, it is 31 January until February is paid too. Null: nothing was paid for days until now.
create function private.paid_until(p_trial date, p_from date[], p_to date[], p_today date) returns date
language plpgsql immutable set search_path = '' as $$
declare v_start date := greatest(p_trial, p_today - 1); v_end date := greatest(p_trial, p_today - 1); v_next date;
begin
  loop
    select max(t) into v_next from unnest(p_from, p_to) x (f, t) where f <= v_end + 1 and t > v_end;
    exit when v_next is null;
    v_end := v_next;
  end loop;
  if v_end > v_start then return v_end; end if;
  return (select max(t) from unnest(p_from, p_to) x (f, t) where t < p_today);
end $$;

create function private.lock_billing(p_center uuid) returns public.center_billing
language plpgsql set search_path = '' as $$
declare r public.center_billing;
begin select * into r from public.center_billing where center_id = p_center for no key update; return r; end $$;

-- ---------- 4. Reading ----------
drop function public.center_plans();
-- The caller's own center, or every center for an admin.
create function public.center_plans() returns table (center_id uuid, plan public.center_plan, trial_ends_on date, monthly_fee_egp int, paid_until date)
language sql stable security definer set search_path = '' as $$
  select c.id, b.plan, b.trial_ends_on, b.monthly_fee_egp, private.paid_until(b.trial_ends_on, p.f, p.t, private.cairo_day(private.clock()))
    from public.centers c join public.center_billing b on b.center_id = c.id
    cross join lateral (select coalesce(array_agg(covers_from), '{}') f, coalesce(array_agg(covers_to), '{}') t from public.center_payments where center_id = c.id and voided_at is null) p
   where c.owner_id = auth.uid() or private.is_admin();
$$;
-- The payments of one center, for its owner and the admin. Our note, and why a payment was voided, are for the admin only.
create function public.billing_payments(p_center uuid)
returns table (id uuid, center_id uuid, amount_egp int, paid_on date, covers_from date, covers_to date, method text, reference text, note text, created_at timestamptz, voided_at timestamptz, void_reason text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.center_id, p.amount_egp, p.paid_on, p.covers_from, p.covers_to, p.method, p.reference, case when private.is_admin() then p.note end, p.created_at, p.voided_at, case when private.is_admin() then p.void_reason end
    from public.center_payments p where p.center_id = p_center and (private.is_admin() or private.owns_center(p_center)) order by p.covers_from desc, p.created_at desc;
$$;

-- ---------- 5. What an admin changes ----------
-- p_id comes from the form. The same form sent twice is one payment. Two admins have two forms, and then the period is already paid for.
create function public.admin_record_payment(p_id uuid, p_center uuid, p_amount int, p_paid_on date, p_from date, p_to date, p_method text, p_reference text default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_billing public.center_billing; v_now timestamptz; v_old public.center_payments; v_reference text := nullif(private.clean_name(p_reference), ''); v_note text := nullif(private.clean_name(p_note), '');
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  perform private.lock_center(p_center, true);
  v_billing := private.lock_billing(p_center);
  v_now := private.clock();
  if v_billing.center_id is null then raise exception 'Center not found'; end if;
  select * into v_old from public.center_payments where id = p_id;
  if v_old.id is not null then
    if (v_old.center_id, v_old.amount_egp, v_old.paid_on, v_old.covers_from, v_old.covers_to, v_old.method) = (p_center, p_amount, p_paid_on, p_from, p_to, p_method) and v_old.voided_at is null then return; end if;
    raise exception 'This payment was already recorded';
  end if;
  if v_billing.trial_ends_on is null then raise exception 'Approve the center before you record a payment'; end if;
  perform private.refuse(private.payment_error(p_amount, p_paid_on, p_from, p_to, p_method, v_reference, v_note, private.cairo_day(v_now)));
  if exists (select 1 from public.center_payments where center_id = p_center and voided_at is null and covers_from <= p_to and covers_to >= p_from) then
    raise exception 'Some of these days are already paid for';
  end if;
  insert into public.center_payments (id, center_id, amount_egp, paid_on, covers_from, covers_to, method, reference, note, recorded_by, created_at)
    values (coalesce(p_id, gen_random_uuid()), p_center, p_amount, p_paid_on, p_from, p_to, p_method, v_reference, v_note, auth.uid(), v_now) returning * into v_old;
  perform private.log_admin('payment_recorded', v_old.id, 'EGP ' || p_amount || ' for ' || p_from || ' to ' || p_to, v_now);
end $$;

create function public.admin_void_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_center uuid; v_now timestamptz; v_note text;
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  select center_id into v_center from public.center_payments where id = p_payment;
  if v_center is null then raise exception 'Payment not found'; end if;
  v_note := private.reason(p_reason);
  perform private.lock_center(v_center, true);
  perform private.lock_billing(v_center);
  v_now := private.clock();
  update public.center_payments set voided_at = v_now, voided_by = auth.uid(), void_reason = v_note where id = p_payment and voided_at is null;
  if not found then raise exception 'This payment was already voided'; end if;
  perform private.log_admin('payment_voided', p_payment, v_note, v_now);
end $$;

-- What was recorded stays as it was: an older payment keeps its amount and its days.
create function public.admin_set_plan(p_center uuid, p_plan public.center_plan, p_fee int, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.center_billing; v_note text;
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  perform private.lock_center(p_center, true);
  b := private.lock_billing(p_center);
  if b.center_id is null then raise exception 'Center not found'; end if;
  if p_plan is null then raise exception 'Unknown action'; end if;
  if p_fee is null or p_fee not between 0 and 1000000 then raise exception 'Enter a fee from 0 to 1,000,000'; end if;
  if (b.plan, b.monthly_fee_egp) = (p_plan, p_fee) then raise exception 'Pick another plan or fee'; end if;
  v_note := private.reason(p_reason);
  update public.center_billing set plan = p_plan, monthly_fee_egp = p_fee where center_id = p_center;
  perform private.log_admin('plan_changed', p_center, b.plan || ' ' || b.monthly_fee_egp || ' to ' || p_plan || ' ' || p_fee || ': ' || v_note, private.clock());
end $$;

-- Empty: no number, and the app hides the button. The line in the record has no center or customer, so its target is all zeros.
create function public.admin_set_support(p_mobile text) returns void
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

-- As in 09, and it starts the trial.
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

-- ---------- 6. Who may call what ----------
revoke all on function
  public.center_plans(), public.billing_payments(uuid), public.admin_record_payment(uuid, uuid, int, date, date, date, text, text, text), public.admin_void_payment(uuid, text),
  public.admin_set_plan(uuid, public.center_plan, int, text), public.admin_set_support(text),
  private.payment_error(int, date, date, date, text, text, text, date), private.paid_until(date, date[], date[], date), private.lock_billing(uuid),
  private.add_billing(), private.copy_billing(), private.guard_payment()
from public, anon, authenticated, service_role;
grant execute on function
  public.center_plans(), public.billing_payments(uuid), public.admin_record_payment(uuid, uuid, int, date, date, date, text, text, text), public.admin_void_payment(uuid, text),
  public.admin_set_plan(uuid, public.center_plan, int, text), public.admin_set_support(text)
to authenticated;

commit;

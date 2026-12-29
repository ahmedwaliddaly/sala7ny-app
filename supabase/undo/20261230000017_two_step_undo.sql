-- Undoes supabase/migrations/20261230000017_two_step.sql: a password alone is enough for an admin again.
-- NOT a migration: it is kept outside supabase/migrations so that nobody runs it by mistake.
-- Then remove 17 from supabase_migrations.schema_migrations if the CLI ran it. The new app keeps asking admins for the 6 digits, which does no harm.
--
-- WHAT IT CANNOT UNDO
-- The codes that admins set up stay in Supabase. How often a message was held back is lost, and nothing else: messages that wait keep waiting.
-- Put the older send-messages function back too. The new one reports "held", which the older database does not know: such a message is then free again after 3 minutes, and fails after five tries.
begin;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.message_done(p_id bigint, p_lease uuid, p_result text, p_problem text default null, p_wait int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare m private.messages; v_now timestamptz; v_why text := case when p_problem is not null then coalesce(substring(p_problem from '^[a-z0-9_]{1,40}$'), 'other') end;
begin
  if p_result is null or p_result not in ('sent', 'refused', 'later', 'back') then raise exception 'Unknown action'; end if;
  select * into m from private.messages where id = p_id and lease = p_lease and status = 'sending' for update;
  if m.id is null then return; end if; -- the person is gone, or it took too long and somebody else has it
  v_now := private.clock();
  update private.messages set lease = null, lease_until = null, problem = v_why,
      status = case when p_result = 'sent' then 'sent' when p_result = 'refused' or (p_result = 'later' and m.attempts >= 5) then 'failed' else 'waiting' end,
      done_at = case when p_result in ('sent', 'refused') or (p_result = 'later' and m.attempts >= 5) then v_now end,
      next_try_at = case p_result when 'later' then v_now + greatest(make_interval(mins => (array[1, 5, 20, 60, 60])[greatest(m.attempts, 1)]), make_interval(secs => least(greatest(coalesce(p_wait, 0), 0), 3600)))
        when 'back' then v_now + interval '1 minute' else next_try_at end
   where id = p_id;
end $$;
alter table private.messages drop column held;

commit;

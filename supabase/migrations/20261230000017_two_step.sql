-- Sala7ny 17: two steps for admins, and emails that wait while our own settings are wrong (docs/DATABASE-PLAN.md, batch 9).
-- An admin can see every number and every payment, so a password alone is not enough: the session also needs the 6 digits from the app on the admin's phone. Supabase calls that level "aal2".
-- Every right of an admin asks private.is_admin(), in every policy and function, so this one place is enough. tests/db/twostep.test.ts checks each of them, and fails when a new one asks something else.
-- Nothing changes for customers and centers, for jobs, and for messages to admins: none of them asks private.is_admin().
-- One transaction: if anything fails, nothing of it stays. Publish the app of the same version with it: the older one has no screen for the 6 digits, so its admin page stays empty.
-- To undo it, run supabase/undo/20261230000017_two_step_undo.sql.
begin;

-- ---------- 1. Two steps ----------
-- No level in the token, or an empty one, is the same as a password alone.
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal' = 'aal2', false) and exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------- 2. A wrong sender loses no email ----------
-- How often the provider said no because of us (our key, our sender, our domain), or in words that we do not know. Those tries do not count.
alter table private.messages add column held smallint not null default 0;

-- As in 16. New: held. The message waits 1, 5 and then 20 minutes, again and again, until it is no longer useful. So it is never lost on the first day of a wrong setting, and one bad email steps aside for the others.
create or replace function public.message_done(p_id bigint, p_lease uuid, p_result text, p_problem text default null, p_wait int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare m private.messages; v_now timestamptz; v_why text := case when p_problem is not null then coalesce(substring(p_problem from '^[a-z0-9_]{1,40}$'), 'other') end;
begin
  if p_result is null or p_result not in ('sent', 'refused', 'later', 'back', 'held') then raise exception 'Unknown action'; end if;
  select * into m from private.messages where id = p_id and lease = p_lease and status = 'sending' for update;
  if m.id is null then return; end if; -- the person is gone, or it took too long and somebody else has it
  v_now := private.clock();
  if p_result = 'held' then
    update private.messages set lease = null, lease_until = null, problem = v_why, status = 'waiting', attempts = greatest(m.attempts - 1, 0), held = least(m.held + 1, 30000),
        next_try_at = v_now + greatest(make_interval(mins => (array[1, 5, 20])[least(m.held + 1, 3)]), make_interval(secs => least(greatest(coalesce(p_wait, 0), 0), 3600)))
     where id = p_id;
    return;
  end if;
  update private.messages set lease = null, lease_until = null, problem = v_why,
      status = case when p_result = 'sent' then 'sent' when p_result = 'refused' or (p_result = 'later' and m.attempts >= 5) then 'failed' else 'waiting' end,
      done_at = case when p_result in ('sent', 'refused') or (p_result = 'later' and m.attempts >= 5) then v_now end,
      next_try_at = case p_result when 'later' then v_now + greatest(make_interval(mins => (array[1, 5, 20, 60, 60])[greatest(m.attempts, 1)]), make_interval(secs => least(greatest(coalesce(p_wait, 0), 0), 3600)))
        when 'back' then v_now + interval '1 minute' else next_try_at end
   where id = p_id;
end $$;

commit;

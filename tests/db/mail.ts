// Stand-ins for pg_cron and pg_net, and one run of the sender in SQL. The real function is tested in tests/unit/send.test.ts and tests/db/store.apitest.ts.
import type { Bench } from './bench';

/** With the names and parameters from https://supabase.com/docs/guides/cron and https://supabase.com/docs/guides/database/extensions/pg_net */
export const CRON = `create schema cron; create table cron.job (jobid bigserial, jobname text unique, schedule text, command text);
  create table cron.job_run_details (runid bigserial, end_time timestamptz);
  create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
    insert into cron.job (jobname, schedule, command) values (job_name, schedule, command) on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
  create function cron.unschedule(job_name text) returns boolean language sql as $$ delete from cron.job where jobname = job_name returning true $$;
  grant usage on schema cron to owner; grant all on all tables in schema cron to owner; grant all on all sequences in schema cron to owner;`;
export const NET = `create schema net; create table net.asked (id bigserial, url text, body jsonb, headers jsonb, timeout_milliseconds int);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 2000) returns bigint language sql as $$
    insert into net.asked (url, body, headers, timeout_milliseconds) values (url, body, headers, timeout_milliseconds) returning id $$;
  grant usage on schema net to owner; grant all on all tables in schema net to owner; grant all on all sequences in schema net to owner;`;
export const ADDRESS = 'https://made-up.supabase.co/functions/v1/send-messages';
export const turnOn = async (b: Bench) => { await b.db.exec(NET); await b.sql('select private.set_sender($1)', [ADDRESS]); };

export interface Sent { id: number; lease: string; kind: string; lang: string; to: string; key: string; data: Record<string, unknown> }
/** The ticket of a new start, or null when there was nothing to send. */
export const ticket = async (b: Bench) => ((await b.one('select private.start_sending() s')).s === 'started' ? (await b.one(`select headers ->> 'x-sala7ny-ticket' t from net.asked order by id desc limit 1`)).t as string : null);
export const take = async (b: Bench) => { const t = await ticket(b); return t ? (await b.as('service', 'select * from take_messages($1)', [t])) as { id: number; lease: string }[] : []; };
export const read = async (b: Bench, m: { id: number; lease: string }) => { const r = (await b.as('service', 'select message_to_send($1, $2) m', [m.id, m.lease]))[0].m; return r ? { ...m, ...r } as Sent : null; };
export const report = (b: Bench, m: { id: number; lease: string }, result: string, problem: string | null = null, wait: number | null = null) => b.as('service', 'select message_done($1, $2, $3, $4, $5)', [m.id, m.lease, result, problem, wait]);
/** Takes everything that is due and says that all of it arrived. */
export async function deliver(b: Bench) {
  const out: Sent[] = [];
  for (let group = await take(b); group.length; group = await take(b)) for (const m of group) { const s = await read(b, m); if (s) { out.push(s); await report(b, s, 'sent'); } }
  return out;
}
export const outbox = (b: Bench, where = 'true') => b.sql(`select *, about_day::text as about_day from private.messages where ${where} order by id`);

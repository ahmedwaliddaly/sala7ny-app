// Sends what waits in the outbox. All of it is here and not in index.ts, so that our tests can run it without Deno.
//
// WHO MAY START IT: only the database, every minute. It sends a ticket that it made a moment ago, for one use and good for 2 minutes.
// take_messages() checks and uses up the ticket, and without a right one it gives nothing. So knowing the address of this function is worth nothing.
// SECRETS: Supabase gives the function its own key for the database. The key of the email provider is saved in Edge Functions > Secrets. Neither is in the code, in a table or in the log.
// LOG: numbers of messages, counts and codes. Never an address, a name, a phone, a ticket or the text of an error.
import { compose, type Message } from './emails.ts';
import { PROVIDERS, type MakeProvider, type Outcome, type Provider } from './provider.ts';

export interface Settings { url: string; key: string; app: string; provider: Provider }
export interface Options { log?: (line: object) => void; fetch?: typeof fetch; /** Milliseconds: how long a run may take new messages, and how long one email may take. */ budget?: number; patience?: number }

/** The settings from the secrets, or the names of the ones that are missing or wrong. Never their values. */
export function settings(env: (name: string) => string | undefined, providers: Record<string, MakeProvider> = PROVIDERS): Settings | string[] {
  let key = env('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  try { key = (JSON.parse(env('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>).default ?? key; } catch { /* the older key */ }
  const url = env('SUPABASE_URL') ?? '', app = (env('APP_URL') ?? '').replace(/\/+$/, ''), make = Object.hasOwn(providers, env('MAIL_PROVIDER') ?? '') ? providers[env('MAIL_PROVIDER')!] : undefined;
  const mail = env('MAIL_KEY') ?? '', from = env('MAIL_FROM') ?? '';
  const missing = Object.entries({ SUPABASE_URL: url, SUPABASE_SECRET_KEYS: key, APP_URL: /^(https:\/\/[\w.-]+|http:\/\/127\.0\.0\.1)(:\d+)?$/.test(app), MAIL_PROVIDER: make, MAIL_KEY: mail, MAIL_FROM: from }).filter(([, v]) => !v).map(([name]) => name);
  return missing.length ? missing : { url, key, app, provider: make!({ key: mail, from }) };
}

const answer = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const code = (c: unknown) => (typeof c === 'string' && /^[a-z0-9_]{1,40}$/.test(c) ? c : 'other');

export async function handle(req: Request, ready: Settings | string[], { log = (l) => console.log(JSON.stringify(l)), fetch: ask = fetch, budget = 40_000, patience = 10_000 }: Options = {}): Promise<Response> {
  if (req.method !== 'POST') return answer(405, { error: 'not allowed' });
  const ticket = req.headers.get('x-sala7ny-ticket') ?? '';
  if (!/^[0-9a-f]{64}$/.test(ticket)) return answer(401, { error: 'not allowed' });
  if (Array.isArray(ready)) { log({ stopped: 'settings are missing', names: ready }); return answer(503, { error: 'not ready' }); } // the ticket is not used, and the messages wait

  const { url, key, app, provider } = ready, end = Date.now() + budget;
  const call = async (name: string, body: object) => {
    const res = await ask(`${url}/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json', apikey: key, ...(key.startsWith('eyJ') ? { authorization: `Bearer ${key}` } : {}) } }); // only the older kind of key is a token
    if (!res.ok) { await res.body?.cancel(); throw new Error(String(res.status)); }
    return res.status === 204 ? null : res.json();
  };

  let group: { id: number; lease: string }[];
  try { group = await call('take_messages', { p_ticket: ticket }); } catch (e) {
    const refused = /^4/.test((e as Error).message);
    if (!refused) log({ stopped: 'the database did not answer' });
    return answer(refused ? 401 : 502, { error: refused ? 'not allowed' : 'no database' });
  }

  const count: Record<string, number> = { sent: 0, refused: 0, later: 0, held: 0, back: 0, not_needed: 0, unreported: 0 }, problems: object[] = [];
  let down = false, puzzles = 0;
  for (const { id, lease } of group) {
    const report = async (result: string, problem?: string, wait?: number) => {
      const body = { p_id: id, p_lease: lease, p_result: result, p_problem: problem ?? null, p_wait: wait ?? null };
      for (const last of [false, true]) try { await call('message_done', body); return; } catch { if (last) { count.unreported++; problems.push({ id, code: `unreported_${result}` }); } } // it is free again after 3 minutes
    };
    if (down || Date.now() > end) { count.back++; await report('back'); continue; }
    let message: Message | null;
    // Asked again for each one, right before it leaves
    try { message = await call('message_to_send', { p_id: id, p_lease: lease }); } catch { count.back++; problems.push({ id, code: 'not_read' }); await report('back'); continue; }
    if (!message) { count.not_needed++; continue; }

    let out: Outcome;
    try {
      const email = compose(message, app), stop = AbortSignal.timeout(patience);
      out = !/^[^\s@,;<>"]+@[^\s@,;<>"]+$/.test(message.to) ? { result: 'refused', code: 'bad_address' }
        : await Promise.race([provider.send({ to: message.to, ...email }, message.key, stop), new Promise<never>((_, no) => stop.addEventListener('abort', () => no(new Error('slow'))))]).catch(() => ({ result: 'down', code: stop.aborted ? 'slow' : 'no_answer' }) as Outcome);
    } catch { out = { result: 'later', code: 'not_written' }; } // our own mistake: the next one can still go
    if (out.result === 'sent') { count.sent++; await report('sent'); continue; }
    // Two answers that nobody understands, and not one email that left: it is probably us, so the rest waits
    if (out.result === 'later' && out.held) puzzles++;
    down = out.result === 'down' || (puzzles >= 2 && !count.sent);
    const result = out.result === 'refused' ? 'refused' : out.held ? 'held' : 'later';
    count[result]++; problems.push({ id, code: code(out.code) });
    await report(result, code(out.code), Number.isFinite(out.wait) ? Math.round(out.wait!) : undefined);
  }
  if (group.length) log({ taken: group.length, ...count, problems });
  return answer(200, { taken: group.length, sent: count.sent });
}

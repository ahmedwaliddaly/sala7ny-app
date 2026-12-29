// The function send-messages as it is, with the real SQL behind it and a stand-in for the email provider.
import { describe, expect, it, vi } from 'vitest';
import { USERS, type Bench } from './bench';
import { outbox, ticket, turnOn } from './mail';
import { usePglite } from './pglite';
import { StandIn } from './provider';
import { handle, settings, type Options } from '../../supabase/functions/send-messages/handler.ts';
import { outcomeOf } from '../../supabase/functions/send-messages/provider.ts';

const KEY = 'sb_secret_made_up', APP = 'https://app.test';
/** What PostgREST does with the three calls of the function, on our test database. */
const wire = (b: Bench, broken: (name: string) => boolean = () => false) => (async (url: string, init: RequestInit) => {
  const name = String(url).split('/rpc/')[1], h = init.headers as Record<string, string>, p = JSON.parse(init.body as string);
  if (h.apikey !== KEY || h.authorization) return new Response('{}', { status: 401 });
  if (broken(name)) return new Response('{}', { status: 503 });
  const calls: Record<string, [string, unknown[]]> = { take_messages: ['select * from take_messages($1)', [p.p_ticket]], message_to_send: ['select message_to_send($1, $2) r', [p.p_id, p.p_lease]], message_done: ['select message_done($1, $2, $3, $4, $5)', [p.p_id, p.p_lease, p.p_result, p.p_problem, p.p_wait]] };
  try { const rows = await b.as('service', ...calls[name]); return name === 'message_done' ? new Response(null, { status: 204 }) : Response.json(name === 'take_messages' ? rows : rows[0].r); } catch (e) { return Response.json({ message: (e as Error).message }, { status: 400 }); }
}) as unknown as typeof fetch;
const ask = (t: string | null, method = 'POST') => new Request('https://made-up.supabase.co/functions/v1/send-messages', { method, headers: t === null ? {} : { 'x-sala7ny-ticket': t } });

describe('D: sending', () => {
  const test = usePglite('new'), lines: object[] = [];
  /** One minute of pg_cron: starts the function only when something is due. */
  const minute = async (b: Bench, provider: StandIn, options: Options & { broken?: (name: string) => boolean } = {}) => {
    const t = await ticket(b); if (!t) return null;
    const res = await handle(ask(t), { url: 'https://made-up.supabase.co', key: KEY, app: APP, provider }, { log: (l) => lines.push(l), patience: 60, ...options, fetch: options.fetch ?? wire(b, options.broken) });
    return { status: res.status, ...(await res.json() as { taken?: number; sent?: number }) };
  };
  const on = (fn: (b: Bench, p: StandIn) => Promise<void>) => test(async (b) => { lines.length = 0; await turnOn(b); await b.setClock(await b.at(1, '10:00')); await fn(b, new StandIn()); });
  const clock = async (b: Bench, minutes: number) => b.setClock((await b.one(`select to_json(private.clock() + make_interval(mins => $1)) #>> '{}' t`, [minutes])).t);
  const book = (b: Bench, n: 'customerA' | 'customerB' = 'customerA', day = 9) => b.day(day).then((d) => b.book(n, { day: d }));

  it('success: one email to the right person, once', on(async (b, p) => {
    await book(b); expect(await minute(b, p)).toEqual({ status: 200, taken: 1, sent: 1 }); expect(await minute(b, p)).toBeNull();
    expect(p.box.map((m) => [m.to, m.key])).toEqual([['center-a@test.local', expect.stringMatching(/^sala7ny-message-\d+$/)]]);
    expect(p.box[0].text).toContain('أودي'); expect((await outbox(b)).map((m) => [m.status, m.attempts])).toEqual([['sent', 1]]);
  }));
  it('slow: stops waiting, tries again a minute later, and the rest of the group waits without losing a try', on(async (b, p) => {
    await book(b); await book(b, 'customerB'); p.mood = 'slow';
    expect(await minute(b, p)).toMatchObject({ taken: 2, sent: 0 }); expect((await outbox(b)).map((m) => [m.status, m.attempts, m.problem])).toEqual([['waiting', 1, 'slow'], ['waiting', 0, null]]);
    p.mood = 'fine'; expect(await minute(b, p)).toBeNull(); await clock(b, 1); expect(await minute(b, p)).toMatchObject({ taken: 2, sent: 2 });
  }));
  it('a refused address is not tried again, and the others still go', on(async (b, p) => {
    await b.respond(await book(b), 'accept'); await b.respond(await book(b, 'customerB'), 'accept');
    p.mood = (to) => (to.startsWith('customer-a') ? 'refuse' : 'fine'); expect(await minute(b, p)).toMatchObject({ sent: 1 }); await clock(b, 600); expect(await minute(b, p)).toBeNull();
    expect((await outbox(b, `kind = 'accepted'`)).map((m) => [m.status, m.attempts, m.problem])).toEqual([['failed', 1, 'bad_address'], ['sent', 1, null]]);
  }));
  it('too many requests: stops at once and waits as long as the provider asks', on(async (b, p) => {
    await book(b); await book(b, 'customerB'); p.mood = 'many'; await minute(b, p); expect(p.asked).toHaveLength(1);
    const [first] = await b.sql('select extract(epoch from next_try_at - private.clock())::int s from private.messages order by id'); expect(first.s).toBe(600);
  }));
  it('down for an hour: nothing is lost, nothing is sent twice, and everything arrives within the next hour', on(async (b, p) => {
    await b.respond(await book(b), 'accept'); await b.respond(await book(b, 'customerB'), 'accept'); await book(b, 'customerA', 10); p.mood = 'down';
    let starts = 0; for (let i = 0; i < 60; i++) { if (await minute(b, p)) starts++; await clock(b, 1); }
    expect(p.box).toEqual([]); expect(await b.count('private.messages', `status = 'failed'`)).toBe(0); expect(starts).toBeLessThan(20);
    p.mood = 'fine'; let after = 0; while ((await b.count('private.messages', `status in ('waiting', 'sending')`)) && after < 200) { await minute(b, p); await clock(b, 1); after++; }
    expect(after).toBeLessThanOrEqual(61); expect(p.box.map((m) => m.to).sort()).toEqual(['center-a@test.local', 'customer-a@test.local', 'customer-b@test.local']); expect(new Set(p.box.map((m) => m.key)).size).toBe(3);
  }));
  it('down for a day: it fails after five tries, or is late. It is counted, and the summary says it', on(async (b, p) => {
    await b.respond(await book(b), 'accept'); p.mood = 'down'; for (let i = 0; i < 100; i++) { await minute(b, p); await clock(b, 1); }
    expect((await outbox(b, `kind = 'accepted'`)).map((m) => [m.status, m.attempts])).toEqual([['failed', 5]]);
    p.mood = 'fine'; await b.setClock(await b.at(2, '10:00')); await b.sql('select private.queue_timed()'); await minute(b, p); expect(p.box.map((m) => m.to)).toEqual(['admin@test.local']); expect(p.box[0].text).toContain('رسايل متبعتتش: 1');
  }));
  it.each([[true, 1], [false, 2]])('an answer that gets lost: provider knows our key: %s, so the person gets it %i times', (keys, times) => on(async (b) => {
    const p = new StandIn(keys); await book(b); p.mood = 'lost'; await minute(b, p); p.mood = 'fine'; await clock(b, 1); await minute(b, p); expect(p.box).toHaveLength(times); expect(new Set(p.asked).size).toBe(1);
  })());
  it('sent, but the database does not hear it: asked twice, then free again after 3 minutes with the same key', on(async (b, p) => {
    await book(b); await minute(b, p, { broken: (n) => n === 'message_done' }); expect(lines).toMatchObject([{ sent: 1, unreported: 1 }]);
    await clock(b, 2); expect(await minute(b, p)).toBeNull(); await clock(b, 1); await minute(b, p); expect(p.box).toHaveLength(1); expect((await outbox(b))[0].status).toBe('sent');
  }));
  it('no time left: the rest goes back untouched. The database breaks in the middle: nothing is lost', on(async (b, p) => {
    await book(b); await book(b, 'customerB'); expect(await minute(b, p, { budget: -1 })).toMatchObject({ sent: 0 }); expect((await outbox(b)).map((m) => [m.status, m.attempts])).toEqual([['waiting', 0], ['waiting', 0]]);
    await clock(b, 1); await minute(b, p, { broken: (n) => n === 'message_to_send' }); expect(p.asked).toEqual([]); await clock(b, 1); await minute(b, p); expect(p.box).toHaveLength(2);
  }));
  it('C5: cancelled while the group is being sent: the next one is asked again, so it does not leave', on(async (b, p) => {
    await book(b); const second = await book(b, 'customerB'); p.during = async () => { p.during = undefined; await b.as('customerB', 'select cancel_booking($1)', [second]); };
    expect(await minute(b, p, { patience: 5000 })).toMatchObject({ taken: 2, sent: 1 }); await clock(b, 5); await minute(b, p); expect(p.box).toHaveLength(1);
  }));

  // ---------- The endpoint ----------
  it('D4: without the right ticket it does nothing, whoever asks and with whatever key', on(async (b, p) => {
    await book(b); const ready = { url: 'https://made-up.supabase.co', key: KEY, app: APP, provider: p }, asked = vi.fn(wire(b)), o = { fetch: asked as unknown as typeof fetch, log: (l: object) => lines.push(l) };
    for (const [t, method] of [[null, 'POST'], ['', 'POST'], ['x', 'POST'], [`${'a'.repeat(64)}'--`, 'POST'], ['a'.repeat(64), 'GET'], ['a'.repeat(64), 'OPTIONS']] as const) expect((await handle(ask(t, method), ready, o)).status).toBeGreaterThanOrEqual(401);
    expect(asked).not.toHaveBeenCalled(); // it does not even ask the database
    const forged = new Request('https://made-up.supabase.co/x', { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${KEY}`, 'x-sala7ny-ticket': 'a'.repeat(64) } }); expect((await handle(forged, ready, o)).status).toBe(401);
    const good = (await ticket(b))!; expect((await handle(ask(good), ready, o)).status).toBe(200); await book(b, 'customerB'); expect((await handle(ask(good), ready, o)).status).toBe(401);
    expect(p.box).toHaveLength(1);
  }));
  it('without a provider or settings it stops before using the ticket, and the messages wait', on(async (b, p) => {
    await book(b); const t = (await ticket(b))!, none = settings((n) => ({ SUPABASE_URL: 'https://x.test', SUPABASE_SERVICE_ROLE_KEY: 'k', APP_URL: APP, MAIL_PROVIDER: 'constructor', MAIL_KEY: 'secret-value', MAIL_FROM: 'f' })[n]);
    expect(none).toEqual(['MAIL_PROVIDER']); expect((await handle(ask(t), none, { fetch: wire(b), log: (l) => lines.push(l) })).status).toBe(503);
    expect((await outbox(b))[0]).toMatchObject({ status: 'waiting', attempts: 0 }); expect((await handle(ask(t), { url: 'https://made-up.supabase.co', key: KEY, app: APP, provider: p }, { fetch: wire(b), log: () => {} })).status).toBe(200);
    expect(settings(() => undefined)).toEqual(['SUPABASE_URL', 'SUPABASE_SECRET_KEYS', 'APP_URL', 'MAIL_PROVIDER', 'MAIL_KEY', 'MAIL_FROM']);
  }));
  it('the settings: the new kind of key first, the older one as a token, and only our own https address', async () => {
    const env = (more: Record<string, string> = {}) => settings((n) => ({ SUPABASE_URL: 'https://x.test', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_new"}', SUPABASE_SERVICE_ROLE_KEY: 'eyJold', APP_URL: `${APP}/`, MAIL_PROVIDER: 'x', MAIL_KEY: 'k', MAIL_FROM: 'f', ...more } as Record<string, string>)[n], { x: () => new StandIn() });
    expect(env()).toMatchObject({ key: 'sb_secret_new', app: APP }); expect(env({ SUPABASE_SECRET_KEYS: 'not json' })).toMatchObject({ key: 'eyJold' });
    for (const bad of ['http://app.test', 'https://app.test/path', 'javascript:x', 'https://a@b']) expect(env({ APP_URL: bad })).toEqual(['APP_URL']);
    const seen: Record<string, string>[] = []; await handle(ask('a'.repeat(64)), { url: 'https://x.test', key: 'eyJold', app: APP, provider: new StandIn() }, { fetch: (async (_: string, i: RequestInit) => { seen.push(i.headers as Record<string, string>); return Response.json([]); }) as unknown as typeof fetch });
    expect(seen[0].authorization).toBe('Bearer eyJold');
  });
  it('D6: the log has numbers and codes, and never an address, a name, a number, a ticket or a key', on(async (b, p) => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {}), out: string[] = [];
    try {
      for (const mood of ['fine', 'refuse', 'slow', 'many', 'down', 'lost', 'crash'] as const) { p.mood = mood; await b.arrange('delete from private.messages'); await b.arrange('delete from bookings'); await b.respond(await book(b), 'accept'); await minute(b, p, { log: undefined }); }
      out.push(...spy.mock.calls.map((c) => c.join(' ')));
    } finally { spy.mockRestore(); }
    expect(out).toHaveLength(7); for (const l of out) expect(l).not.toMatch(/@|Customer|Center A|0100|sb_|test\.local|[0-9a-f]{32}/); expect(out.at(-1)).toContain('"other"');
    expect((await outbox(b)).at(-1)!.problem).toBe('other');
  }));
  it('index.ts starts exactly this', async () => {
    let served: ((r: Request) => Promise<Response>) | undefined; vi.stubGlobal('Deno', { serve: (f: typeof served) => { served = f; }, env: { get: () => undefined } });
    await import('../../supabase/functions/send-messages/index.ts'); expect((await served!(ask(null))).status).toBe(401); vi.unstubAllGlobals();
  });
  it('the usual web answers of a provider', () => {
    expect([200, 202, 400, 422, 429, 401, 403, 500, 503, 409].map((s) => outcomeOf(s, s === 429 ? '30' : null).result)).toEqual(['sent', 'sent', 'later', 'later', 'down', 'down', 'down', 'down', 'down', 'later']); expect(outcomeOf(429, '30')).toMatchObject({ wait: 30 }); expect(outcomeOf(429, 'Wed, 21 Oct')).toMatchObject({ wait: undefined });
  });
  it('9A: only a clear answer about the receiver is final. Our key, sender or domain, and an answer that nobody understands, never use up a try', () => {
    for (const s of [400, 404, 422]) { expect(outcomeOf(s, null, 'receiver')).toEqual({ result: 'refused', code: 'bad_address' }); expect(outcomeOf(s, null, 'us')).toMatchObject({ result: 'down', held: true }); }
    for (const s of [401, 403, 429, 500, 503]) for (const about of ['receiver', undefined] as const) expect(outcomeOf(s, null, about).result, `${s}`).toBe('down'); // no answer about a person counts while our key does not work
    for (const s of [400, 422]) expect(outcomeOf(s, null)).toMatchObject({ result: 'later', held: true }); expect(outcomeOf(200, null, 'us')).toEqual({ result: 'sent' });
    for (const s of [429, 500, 503]) expect(outcomeOf(s, null)).not.toHaveProperty('held', true);
  });
  // MAIL_FROM is wrong, or its domain is not verified yet, and we notice it five hours later
  it.each(['sender', 'key', 'puzzle'] as const)('9A: every email is answered with "%s" for five hours: nothing is lost, the admin sees that they wait, and all of them leave after the correction', (mood) => on(async (b, p) => {
    await b.respond(await book(b), 'accept'); await b.respond(await book(b, 'customerB'), 'accept'); await b.respond(await book(b, 'customerA', 10), 'accept'); const waiting = async () => (await b.as('admin', 'select waiting, not_sent from admin_messages()'))[0];
    await b.arrange(`delete from private.messages where kind = 'new_request' and booking_id in (select id from bookings where status = 'confirmed')`); p.mood = mood;
    for (let i = 0; i < 300; i++) { await minute(b, p); await clock(b, 1); }
    expect(await waiting()).toEqual({ waiting: 3, not_sent: 0 }); expect((await outbox(b)).map((m) => [m.status, m.attempts])).toEqual(Array(3).fill(['waiting', 0])); expect((await outbox(b)).every((m) => m.held > 5)).toBe(true);
    expect(p.asked.length).toBeLessThan(60); // and it does not hammer the provider
    p.mood = 'fine'; for (let i = 0; i < 21; i++) { await minute(b, p); await clock(b, 1); }
    expect(p.box.map((m) => m.to).sort()).toEqual(['customer-a@test.local', 'customer-a@test.local', 'customer-b@test.local']); expect(await waiting()).toEqual({ waiting: 0, not_sent: 0 });
  })());
  it('9A: a problem with our sender stops the group after one email. Two answers in a row that nobody understands stop it too', on(async (b, p) => {
    for (const [who, day] of [['customerA', 9], ['customerB', 9], ['customerA', 10], ['customerB', 10]] as const) await book(b, who, day);
    p.mood = 'sender'; await minute(b, p); expect(p.asked).toHaveLength(1); expect((await outbox(b)).map((m) => [m.status, m.problem])).toEqual([['waiting', 'sender_refused'], ['waiting', null], ['waiting', null], ['waiting', null]]);
    await clock(b, 1); p.asked = []; p.mood = 'puzzle'; await minute(b, p); expect(p.asked).toHaveLength(2);
  }));
  it.each(['puzzle', 'sender'] as const)('9A: one email that is always answered with "%s" does not stop the others, today or later', (mood) => on(async (b, p) => {
    await b.respond(await book(b), 'accept'); await b.respond(await book(b, 'customerB'), 'accept'); await b.arrange(`delete from private.messages where kind = 'new_request'`);
    p.mood = (to) => (to.startsWith('customer-a') ? mood : 'fine'); // the first in the row
    for (let i = 0; i < 3; i++) { await minute(b, p); await clock(b, 1); } expect(p.box.map((m) => m.to)).toEqual(['customer-b@test.local']);
    for (let i = 0; i < 180; i++) { await minute(b, p); await clock(b, 1); } // the bad one has been tried many times by now
    await book(b, 'customerB', 11); for (let i = 0; i < 3; i++) { await minute(b, p); await clock(b, 1); } expect(p.box.map((m) => m.to)).toEqual(['customer-b@test.local', 'center-a@test.local']);
    await b.setClock(await b.at(10, '12:00')); await minute(b, p); await b.sql('select private.mark_late()'); expect((await outbox(b, `kind = 'accepted'`)).map((m) => m.status)).toEqual(['late', 'sent']); // it ends when it is no longer useful, and the summary counts it
    expect((await b.sql('select private.not_sent($1::timestamptz) n', ['2020-01-01']))[0].n).toBe(1);
  })());
  it('9A: tries that did not count do not use up the five real ones, and the center never heard of the request', on(async (b, p) => {
    const id = await book(b); p.mood = 'sender'; for (let i = 0; i < 40; i++) { await minute(b, p); await clock(b, 1); }
    p.mood = 'down'; await clock(b, 20); await minute(b, p); expect((await outbox(b)).map((m) => [m.status, m.attempts])).toEqual([['waiting', 1]]);
    await b.arrange('update private.messages set attempts = 0'); await b.as('customerA', 'select cancel_booking($1)', [id]); p.mood = 'fine'; await clock(b, 5); await minute(b, p); expect(p.box).toEqual([]);
  }));
  it('C3: a person who left while the group was being sent gets nothing', on(async (b, p) => {
    for (const who of ['customerB', 'customerA'] as const) await b.respond(await book(b, who), 'reject'); // both messages stay true, so only the deletion can stop the second one
    const now = (await b.one('select extract(epoch from private.clock())::int n')).n;
    p.during = async () => { p.during = undefined; await b.leave(USERS.customerA, { amr: [{ method: 'password', timestamp: now }] }); };
    await minute(b, p, { patience: 5000 }); expect(await b.count('profiles', `id = '${USERS.customerA}'`)).toBe(0); expect(p.box.map((m) => m.to)).not.toContain('customer-a@test.local'); expect(p.box.map((m) => m.to)).toContain('customer-b@test.local');
  }));
});

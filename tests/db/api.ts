// Supabase's API layer on this laptop: a real Postgres, the real PostgREST, and one web address in front of both.
// Stand-ins: the sign-in service (made-up passwords and tokens), and the gateway that swaps the public key for "signed out".
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { PASSWORD, prepare, type Grants } from './bench';
import { freePort, startServer } from './server';
import { newSecret, rightCode } from './totp';

// The version Supabase ships. It stays outside the project.
const VERSION = '14.18';
const FOLDER = path.join(process.env.LOCALAPPDATA ?? process.env.HOME ?? '', 'sala7ny-tools', `postgrest-v${VERSION}`);
const PROGRAM = process.env.POSTGREST_BIN ?? path.join(FOLDER, process.platform === 'win32' ? 'postgrest.exe' : 'postgrest');
const HOW = `This test needs PostgREST ${VERSION}.
1. Download postgrest-v${VERSION}-windows-x86-64.zip from https://github.com/PostgREST/postgrest/releases/tag/v${VERSION}
2. Check that its SHA-256 is f24ca175b34d1ec0f3fc6d4c778f279f70577f6b3784b19aaa321e22bc3959b9
3. Unpack it to ${FOLDER}, or set POSTGREST_BIN to the program.`;
/** On Windows it needs libpq.dll, which comes with our Postgres. */
const env = { ...process.env, PATH: `${path.resolve(`node_modules/@embedded-postgres/windows-x64/native/bin`)}${path.delimiter}${process.env.PATH}` };

export const PUBLIC_KEY = 'sb_publishable_made_up_for_this_test';
/** The same, but with "Enable CAPTCHA protection" switched on. */
export const CHECKED_KEY = `${PUBLIC_KEY}_with_captcha`;
/** As in Supabase, the gateway knows it and turns it into the role that skips row level security. Only a function has it. */
export const SECRET_KEY = 'sb_secret_made_up_for_this_test';

const listen = (server: http.Server) => new Promise<number>((resolve) => { server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port)); });
const body = async (req: http.IncomingMessage) => { const parts: Buffer[] = []; for await (const p of req) parts.push(p as Buffer); return Buffer.concat(parts); };

export async function startApi(grants: Grants) {
  if (!fs.existsSync(PROGRAM)) throw new Error(HOW);
  const version = spawnSync(PROGRAM, ['--version'], { env, encoding: 'utf8' });
  if (!version.stdout?.includes(VERSION)) throw new Error(`${PROGRAM} is not version ${VERSION}: ${version.stdout}${version.stderr}\n${HOW}`);

  const pg = await startServer();
  let rest: ChildProcess | undefined;
  let gateway: http.Server | undefined;
  const log: string[] = [];
  const stop = async () => {
    gateway?.closeAllConnections(); gateway?.close();
    if (rest && rest.exitCode === null) { const gone = new Promise((r) => rest!.once('exit', r)); rest.kill(); await gone; }
    await pg.stop();
  };
  try {
    const owner = await pg.connect();
    await prepare(owner, grants);
    const dbPassword = randomUUID(); const secret = randomBytes(32).toString('hex'); // new ones for each run, never saved
    await owner.exec(`create role authenticator login noinherit password '${dbPassword}'; grant anon, authenticated, service_role to authenticator`);

    const [port, adminPort] = [await freePort(), await freePort()];
    rest = spawn(PROGRAM, [], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...env,
      PGRST_DB_URI: `postgres://authenticator:${dbPassword}@127.0.0.1:${pg.port}/postgres`, PGRST_DB_SCHEMAS: 'public', PGRST_DB_ANON_ROLE: 'anon', PGRST_JWT_SECRET: secret,
      PGRST_DB_MAX_ROWS: '1000', PGRST_SERVER_HOST: '127.0.0.1', PGRST_SERVER_PORT: String(port), PGRST_ADMIN_SERVER_HOST: '127.0.0.1', PGRST_ADMIN_SERVER_PORT: String(adminPort) } });
    for (const s of [rest.stdout!, rest.stderr!]) s.on('data', (d) => log.push(String(d)));
    for (let i = 0; ; i++) {
      if (await fetch(`http://127.0.0.1:${adminPort}/ready`).then((r) => r.ok, () => false)) break;
      if (i > 150 || rest.exitCode !== null) throw new Error(`PostgREST did not start:\n${log.join('')}`);
      await new Promise((r) => setTimeout(r, 100));
    }

    // ---------- Sign-in stand-in ----------
    // Requests come at the same time, but one connection takes one question at a time.
    let last: Promise<unknown> = Promise.resolve();
    const users = await pg.connect();
    const ask = (sql: string, params: unknown[]) => { const next = last.then(() => users.query(sql, params)); last = next.catch(() => {}); return next; };
    const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const sign = (text: string) => createHmac('sha256', secret).update(text).digest('base64url');
    /** As in Supabase: a sign-in is a session. Renewing gives new tokens for it, and signing out ends it. */
    type Amr = { method: string; timestamp: number }[];
    const sessions = new Map<string, { user: string; refresh: string; amr: Amr; aal: 'aal1' | 'aal2' }>();
    /** The phones of admins. together: this account is used by tests at the same time, so one sign-in doesn't end the unfinished ones of the others. */
    interface Phone { id: string; factor_type: 'totp'; status: 'verified' | 'unverified'; friendly_name: string; secret: string; together?: boolean }
    const phones = new Map<string, Phone[]>(), challenges = new Map<string, { phone: string; at: number }>();
    const phoneOf = (user: string) => phones.get(user)?.find((p) => p.status === 'verified');
    /** Only for accounts that differ from the usual one: the same password for all, and a confirmed email. */
    const passwords = new Map<string, string | null>(), unconfirmed = new Set<string>();
    /** Emails that would have been sent, made from our own files in supabase/templates. Only a hash of the token is in the link, as in Supabase. */
    const mailbox: { to: string; type: 'signup' | 'recovery'; link: string; hash: string; expires: number; used: boolean }[] = [];
    const send = (to: string, type: 'signup' | 'recovery', redirect: string | null) => {
      for (const m of mailbox) if (m.to === to && m.type === type) m.used = true; // a new link takes the place of the older one
      const hash = createHash('sha224').update(randomBytes(32)).digest('hex');
      const home = redirect && /^http:\/\/127\.0\.0\.1:\d+\/(app|index)\.html$/.test(redirect) ? redirect : 'http://127.0.0.1/index.html'; // the list of allowed addresses, and the Site URL
      const text = fs.readFileSync(`supabase/templates/${type === 'signup' ? 'confirm' : 'reset'}.html`, 'utf8').replaceAll('{{ .RedirectTo }}', home).replaceAll('{{ .TokenHash }}', hash);
      if (text.includes('{{')) throw new Error('A part of the email was not filled in');
      mailbox.push({ to, type, hash, link: /href="([^"]+)"/.exec(text)![1].replaceAll('&amp;', '&'), expires: Date.now() + 3_600_000, used: false });
    };
    /** Null: this account has none, so nothing that is typed fits. */
    const passwordOf = (id: string) => (passwords.has(id) ? passwords.get(id)! : PASSWORD);
    const spent = new Set<string>();
    const mustConfirm = (email: string) => api.confirm || email.endsWith('@mail.test.local');
    // Google, made up. The page asks who you are, and sends the browser back with a code, as Supabase does with PKCE.
    const flows = new Map<string, { challenge: string; back: string; user?: string; code?: string; made: number; used?: boolean }>();
    const lastSignIn = new Map<string, string>();
    const google = async (email: string, name: string) => {
      const data = { iss: 'https://accounts.google.com', name, full_name: name, email, email_verified: true, avatar_url: 'https://photo.test.local/1', picture: 'https://photo.test.local/1', role: 'admin', phone: '01000000099' }; // more than Google sends: none of it may count
      const had = await userOf('email', email);
      if (!had) { await ask(`insert into auth.users (email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) values ($1, $2, '{"provider":"google","providers":["google"]}', now())`, [email, data]); const made = await userOf('email', email); passwords.set(made.id, null); return made.id as string; }
      if (unconfirmed.has(had.id)) { // models/linking.go and RemoveUnconfirmedIdentities in models/user.go
        await ask(`update auth.users set encrypted_password = null, raw_user_meta_data = $2, raw_app_meta_data = '{"provider":"google","providers":["google"]}' where id = $1`, [had.id, data]);
        await ask('update auth.users set email_confirmed_at = now() where id = $1', [had.id]);
        passwords.set(had.id, null); unconfirmed.delete(had.id);
      } else await ask(`update auth.users set raw_user_meta_data = raw_user_meta_data || $2, raw_app_meta_data = '{"provider":"email","providers":["email","google"]}' where id = $1 and not coalesce(raw_app_meta_data -> 'providers' @> '["google"]', false)`, [had.id, data]);
      return had.id as string;
    };
    const token = (sub: string, session_id: string, life: number, amr: Amr, aal: string) => { const t = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, session_id, role: 'authenticated', aud: 'authenticated', amr, aal, exp: Math.floor(Date.now() / 1000) + life })}`; return `${t}.${sign(t)}`; };
    const userOf = async (where: string, value: string) => {
      const { rows } = await ask(`select id, email, raw_user_meta_data, raw_app_meta_data from auth.users where ${where} = $1`, [value]);
      return rows[0] && { id: rows[0].id, aud: 'authenticated', role: 'authenticated', email: rows[0].email, user_metadata: rows[0].raw_user_meta_data, app_metadata: rows[0].raw_app_meta_data ?? {}, created_at: new Date().toISOString(), last_sign_in_at: lastSignIn.get(rows[0].id), ...(phones.get(rows[0].id)?.length && { factors: phones.get(rows[0].id)!.map(({ id, factor_type, status, friendly_name }) => ({ id, factor_type, status, friendly_name })) }) };
    };
    const session = (user: { id: string }, method = 'password', id = randomUUID() as string, life = 3600) => {
      if (!sessions.has(id)) { lastSignIn.set(user.id, new Date().toISOString()); user = { ...user, last_sign_in_at: lastSignIn.get(user.id) } as typeof user; }
      const refresh_token = randomUUID(), amr = sessions.get(id)?.amr ?? [{ method, timestamp: Math.floor(Date.now() / 1000) - api.ago }]; // renewing does not make the sign-in newer
      const aal = sessions.get(id)?.aal ?? 'aal1';
      sessions.set(id, { user: user.id, refresh: refresh_token, amr, aal });
      return { access_token: token(user.id, id, life, amr, aal), token_type: 'bearer', expires_in: life, refresh_token, user };
    };
    const auth = async (url: string, req: http.IncomingMessage): Promise<[number, object | null]> => {
      const input = req.method === 'POST' || req.method === 'PUT' ? JSON.parse((await body(req)).toString() || '{}') : {};
      const redirect = new URL(url, 'http://x').searchParams.get('redirect_to');
      if (url.startsWith('/_tokens')) return [200, [...spent]];
      // As in Supabase: only these calls, before anything else is looked at, and a token works once.
      if (req.headers.apikey === CHECKED_KEY && /^\/(signup|recover|resend|otp|magiclink|token\?grant_type=password)/.test(url)) {
        const given = input.gotrue_meta_security?.captcha_token as string | undefined;
        if (!given?.startsWith('tok-') || spent.has(given)) return [400, { code: 400, error_code: 'captcha_failed', msg: 'captcha protection: request disallowed (invalid-input-response)' }];
        spent.add(given);
      }
      // Only in this stand-in: what a person does in their mail program, and time that passes.
      if (url.startsWith('/_mail')) { const to = new URL(url, 'http://x').searchParams.get('to'); return [200, mailbox.filter((m) => m.to === to)]; }
      if (url.startsWith('/_late')) { for (const m of mailbox) if (m.to === input.to) m.expires = 0; return [200, {}]; }
      if (url.startsWith('/_sessions')) { const u = await userOf('email', input.email); return [200, { n: [...sessions.values()].filter((s) => s.user === u?.id).length }]; }
      // A phone that was set up before the test, and what the owner of the project does when a phone is lost (section I of the plan).
      if (url.startsWith('/_phone')) { const u = await userOf('email', input.email); phones.set(u.id, [{ id: randomUUID(), factor_type: 'totp', status: 'verified', friendly_name: 'made up', secret: input.secret, together: input.together }]); return [200, {}]; }
      if (url.startsWith('/_lost')) { const u = await userOf('email', input.email); phones.delete(u.id); for (const [id, s] of sessions) if (s.user === u.id) sessions.delete(id); return [200, {}]; }
      if (url.startsWith('/_old')) { for (const f of flows.values()) f.made -= 5 * 60_000 + 1000; return [200, {}]; }
      if (url.startsWith('/settings')) return [200, { external: { google: api.google, email: true }, mailer_autoconfirm: false }];
      if (url.startsWith('/token?grant_type=pkce')) {
        const f = [...flows.values()].find((x) => x.code && x.code === input.auth_code);
        if (!f || f.used) return [404, { code: 404, error_code: 'flow_state_not_found', msg: 'invalid flow state, no valid flow state found' }];
        if (Date.now() - f.made > 5 * 60_000) return [422, { code: 422, error_code: 'flow_state_expired', msg: 'invalid flow state, flow state has expired' }];
        if (createHash('sha256').update(input.code_verifier ?? '').digest('base64url') !== f.challenge) return [400, { code: 400, error_code: 'bad_code_verifier', msg: 'code challenge does not match previously saved code verifier' }];
        f.used = true;
        return [200, session(await userOf('id', f.user!), 'oauth')];
      }
      if (url.startsWith('/recover')) { if (await userOf('email', input.email)) send(input.email, 'recovery', redirect); return [200, {}]; }
      if (url.startsWith('/resend')) { const u = await userOf('email', input.email); if (u && unconfirmed.has(u.id)) send(input.email, 'signup', redirect); return [200, {}]; }
      if (url.startsWith('/verify')) {
        // The worst case: type=email also takes the token of a reset, but never the other way round.
        const m = mailbox.find((x) => x.hash === input.token_hash && (x.type === (input.type === 'recovery' ? 'recovery' : 'signup') || input.type === 'email'));
        const user = m && !m.used && m.expires > Date.now() && await userOf('email', m.to);
        if (!user) return [403, { code: 403, error_code: 'otp_expired', msg: 'Email link is invalid or has expired' }];
        m.used = true; if (unconfirmed.delete(user.id)) await ask('update auth.users set email_confirmed_at = now() where id = $1', [user.id]);
        return [200, session(user, m.type === 'recovery' ? 'recovery' : 'otp')];
      }
      if (url.startsWith('/signup')) {
        const had = await userOf('email', input.email);
        if (mustConfirm(input.email)) {
          if (!had) {
            await ask(`insert into auth.users (email, raw_user_meta_data, raw_app_meta_data, encrypted_password) values ($1, $2, '{"provider":"email","providers":["email"]}', 'x')`, [input.email, input.data]);
            const made = await userOf('email', input.email); passwords.set(made.id, input.password); unconfirmed.add(made.id);
          }
          if (!had || unconfirmed.has(had.id)) send(input.email, 'signup', redirect);
          return [200, { id: randomUUID(), aud: 'authenticated', email: input.email, identities: [], user_metadata: input.data, app_metadata: {}, created_at: new Date().toISOString() }]; // the same for both
        }
        if (had) return [422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' }];
        await ask(`insert into auth.users (email, raw_user_meta_data, raw_app_meta_data, encrypted_password, email_confirmed_at) values ($1, $2, '{"provider":"email","providers":["email"]}', 'x', now())`, [input.email, input.data]);
        const made = await userOf('email', input.email); passwords.set(made.id, input.password);
        return [200, session(made)];
      }
      if (url.startsWith('/token?grant_type=refresh_token')) {
        const [id, s] = [...sessions].find(([, x]) => x.refresh === input.refresh_token) ?? [];
        const user = s && await userOf('id', s.user);
        return user ? [200, session(user, undefined, id)] : [400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }];
      }
      if (url.startsWith('/token')) {
        const found = await userOf('email', input.email), user = found && input.password === passwordOf(found.id) && found;
        if (user && unconfirmed.has(user.id)) return [400, { code: 400, error_code: 'email_not_confirmed', msg: 'Email not confirmed' }];
        return user ? [200, session(user)] : [400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }];
      }
      const { sub, session_id, exp } = JSON.parse(Buffer.from((req.headers.authorization ?? '').split('.')[1] ?? 'e30', 'base64url').toString());
      if (!sub || exp * 1000 < Date.now()) return [403, { code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' }];
      if (!sessions.has(session_id)) return [403, { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }];
      if (url.startsWith('/logout')) {
        const scope = new URL(url, 'http://x').searchParams.get('scope') ?? 'global'; // the service's own default is every device
        for (const [id, s] of sessions) if (s.user === sub && (scope === 'global' || (id === session_id) === (scope === 'local'))) sessions.delete(id);
        return [204, null];
      }
      const user = await userOf('id', sub), mine = sessions.get(session_id)!, low = !!phoneOf(sub) && mine.aal !== 'aal2';
      const no = (status: number, error_code: string, msg: string): [number, object] => [status, { code: status, error_code, msg }];
      if (user && url.startsWith('/factors')) {
        const [, , id, what] = url.split('/'), list = phones.get(sub) ?? [], phone = list.find((p) => p.id === id);
        if (!id) {
          if (low) return no(403, 'insufficient_aal', 'AAL2 required to enroll a new factor');
          if (list.some((p) => p.friendly_name === input.friendly_name)) return no(422, 'mfa_factor_name_conflict', 'A factor with the friendly name for this user already exists');
          if (list.length >= 10) return no(422, 'too_many_enrolled_mfa_factors', 'Maximum number of verified factors reached, unenroll to continue');
          const made: Phone = { id: randomUUID(), factor_type: 'totp', status: 'unverified', friendly_name: input.friendly_name, secret: newSecret() };
          phones.set(sub, [...list, made]);
          return [200, { id: made.id, type: 'totp', friendly_name: made.friendly_name, totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5 5"><path fill="#ffffff" d="M0 0h5v5H0z"/><path fill="#000000" d="M0 0h2v2H0zM3 0h2v2H3zM0 3h2v2H0zM3 3h1v1H3z"/></svg>', secret: made.secret, uri: `otpauth://totp/x?secret=${made.secret}` } }];
        }
        if (!phone) return no(404, 'mfa_factor_not_found', 'Factor not found');
        if (req.method === 'DELETE') {
          if (phone.status === 'verified' && mine.aal !== 'aal2') return no(422, 'insufficient_aal', 'AAL2 required to unenroll verified factor');
          phones.set(sub, list.filter((p) => p !== phone)); return [200, { id }];
        }
        if (what === 'challenge') { const c = randomUUID(); challenges.set(c, { phone: id, at: Date.now() - (api.slow ? 301_000 : 0) }); return [200, { id: c, type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 }]; }
        const c = challenges.get(input.challenge_id);
        if (!c || c.phone !== id) return no(404, 'mfa_factor_not_found', 'Challenge not found');
        if (Date.now() - c.at > 300_000) return no(422, 'mfa_challenge_expired', 'MFA challenge has expired, verify against another challenge or create a new challenge.');
        if (!rightCode(phone.secret, input.code)) return no(422, 'mfa_verification_failed', 'Invalid TOTP code entered');
        challenges.delete(input.challenge_id);
        phone.status = 'verified'; phones.set(sub, list.filter((p) => p.status === 'verified'));
        mine.aal = 'aal2'; mine.amr = [...mine.amr, { method: 'totp', timestamp: Math.floor(Date.now() / 1000) }];
        if (!phone.together) for (const [other, s] of sessions) if (s.user === sub && s.aal !== 'aal2') sessions.delete(other);
        return [200, session(user, undefined, session_id)];
      }
      if (user && req.method === 'PUT') {
        if (low) return no(401, 'insufficient_aal', 'AAL2 session is required to update email or password when MFA is enabled.');
        const now = passwordOf(sub);
        if (!sessions.get(session_id)!.amr.some((x) => x.method === 'recovery')) { // the setting "Require current password when changing password"
          if (!input.current_password) return [400, { code: 400, error_code: 'current_password_required', msg: 'Current password required when setting new password.' }];
          if (input.current_password !== now) return [400, { code: 400, error_code: 'current_password_mismatch', msg: 'Current password is wrong' }];
        }
        if (input.password.length < 8) return [422, { code: 422, error_code: 'weak_password', msg: 'Password should be at least 8 characters.' }];
        if (input.password === now) return [422, { code: 422, error_code: 'same_password', msg: 'New password should be different from the old password.' }];
        passwords.set(sub, input.password); // the other sessions stay: the worst case, so ending them is up to us
      }
      return user ? [200, user] : [403, { code: 403, error_code: 'user_not_found', msg: 'User from sub claim in JWT does not exist' }];
    };

    // ---------- One address in front, which can also break on purpose ----------
    const api = { url: '', /** "Google" is switched on in the dashboard. */ google: true, /** How many seconds ago the next sign-in was. */ ago: 0, /** The person needs more than 5 minutes for the 6 digits. */ slow: false, phones, owner, stop, sessions, mailbox, /** Every new account has to confirm its email. Always so for ...@mail.test.local. */ confirm: false, /** Return a status to fail with, or 'drop' to cut the connection. */ fault: null as null | ((url: string) => number | 'drop' | undefined), /** The database does it, but the answer gets lost. */ lose: null as null | ((url: string) => boolean) };
    gateway = http.createServer(async (req, res) => {
      try {
        const url = req.url!; const fault = api.fault?.(url);
        if (fault === 'drop') { req.socket.destroy(); return; }
        if (fault) { res.writeHead(fault, { 'content-type': 'application/json' }).end(JSON.stringify({ code: String(fault), message: 'broken on purpose', msg: 'broken on purpose' })); return; }
        // The two pages that a person sees outside our app
        if (url.startsWith('/auth/v1/authorize')) {
          const q = new URL(url, 'http://x').searchParams, id = randomUUID();
          if (!api.google || q.get('provider') !== 'google' || q.get('code_challenge_method') !== 's256' || !/^http:\/\/127\.0\.0\.1:\d+\/app\.html$/.test(q.get('redirect_to') ?? '')) { res.writeHead(400).end('not allowed'); return; }
          flows.set(id, { challenge: q.get('code_challenge')!, back: q.get('redirect_to')!, made: Date.now() });
          res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html lang="en"><title>Stand-in for Google</title><link rel="icon" href="data:,"><h1>Pick an account</h1><form action="/auth/v1/_google"><input type="hidden" name="flow" value="${id}"><input name="email" aria-label="Email" value="${(q.get('login_hint') ?? '').replace(/[^\w@.+-]/g, '')}"><input name="name" aria-label="Name"><button>Continue</button><button name="error" value="access_denied">Cancel</button></form>`); return;
        }
        if (url.startsWith('/auth/v1/_google')) {
          const q = new URL(url, 'http://x').searchParams, f = flows.get(q.get('flow') ?? '')!, error = q.get('error');
          if (error) { const why = `error=${error}&error_code=${q.get('error_code') ?? 'unexpected_failure'}&error_description=made+up`; res.writeHead(302, { location: `${f.back}?${why}#${why}&sb=` }).end(); return; }
          f.user = await google(q.get('email')!, q.get('name') || 'Google Person'); f.code = randomUUID(); f.made = Date.now();
          res.writeHead(302, { location: `${f.back}?code=${f.code}` }).end(); return;
        }
        if (url.startsWith('/auth/v1')) {
          const [status, answer] = await auth(url.slice('/auth/v1'.length), req);
          res.writeHead(status, { 'content-type': 'application/json' }).end(answer ? JSON.stringify(answer) : undefined); return;
        }
        const headers = { ...req.headers, host: `127.0.0.1:${port}` };
        if (headers.apikey === SECRET_KEY) { const t = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role: 'service_role', exp: Math.floor(Date.now() / 1000) + 60 })}`; headers.authorization = `Bearer ${t}.${sign(t)}`; }
        delete headers.apikey;
        if (headers.authorization === `Bearer ${PUBLIC_KEY}` || headers.authorization === `Bearer ${CHECKED_KEY}`) delete headers.authorization; // PostgREST then uses anon
        const up = http.request({ host: '127.0.0.1', port, method: req.method, path: url.slice('/rest/v1'.length), headers }, (r) => { if (api.lose?.(url)) { r.resume(); r.on('end', () => req.socket.destroy()); return; } res.writeHead(r.statusCode!, r.headers); r.pipe(res); });
        up.on('error', () => res.destroy());
        req.pipe(up);
      } catch (e) { log.push(String(e)); res.writeHead(500).end(); }
    });
    api.url = `http://127.0.0.1:${await listen(gateway)}`;
    return api;
  } catch (e) { await stop().catch(() => {}); throw e; }
}

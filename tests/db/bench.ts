// Runs our real migrations in a test database and lets a test act as each kind of user.
// Used by the PGlite tests (npm run test), and on a real server by the race and API tests (npm run test:race, test:api).
//
// What is a stand-in for Supabase: the three API roles, auth.users, auth.uid(), auth.jwt() and the default grants.
// Everything else is our own SQL. Migrations run as "owner", which is not a superuser, like `postgres` on Supabase.
import fs from 'node:fs';
import path from 'node:path';

/** old: Supabase opened every new table to the API. new: nothing is open until a migration grants it. */
export type Grants = 'old' | 'new';
export const GRANTS: Grants[] = ['old', 'new'];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
/** What PGlite and a pg client have in common. exec can hold several statements. */
export interface Db {
  query(sql: string, params?: unknown[]): Promise<{ rows: Row[] }>;
  exec(sql: string): Promise<unknown>;
}

/** Of every made-up account. */
export const PASSWORD = 'made-up-password';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const USERS = { customerA: id(1), customerB: id(2), centerA: id(3), centerB: id(4), pendingCenter: id(5), admin: id(6) };
export type User = keyof typeof USERS;
/** service: the secret key, which skips row level security. */
export type Who = User | 'signedOut' | 'service';
export const CENTERS = { a: id(101), b: id(102), pending: id(103) };
/** One service per center. */
export const SERVICES = { a: id(201), b: id(202), pending: id(203) };
export const CARS = { a: id(301), b: id(302) };
/** Audi A3 (customer A), Golf 7 (customer B), and a Skoda that nobody owns. */
export const MODELS = { a: 201, b: 101, unused: 301 };
export const PRICE = { a: 4200, b: 3000 };

const MIGRATIONS = path.resolve('supabase/migrations');
export const migrationFiles = () => fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();

const standIns = (grants: Grants) => `
  set timezone = 'UTC';
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  create role owner nologin createrole bypassrls; -- owns our tables and runs the SQL editor
  create role auth_service nologin;               -- signs people up, and knows nothing about our tables
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, raw_user_meta_data jsonb not null default '{}',
    raw_app_meta_data jsonb, encrypted_password text, email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as
    $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant usage on schema auth to owner, auth_service;
  grant all on auth.users to owner, auth_service;
  grant create on schema public to owner;
  do $$ begin execute format('grant create on database %I to owner', current_database()); end $$;
  ${grants === 'old' ? `
  alter default privileges for role owner in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges for role owner in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges for role owner in schema public grant all on sequences to anon, authenticated, service_role;` : ''}
`;

/** Two customers with a car each, two approved centers and one waiting for approval, and an admin. Every window has 2 spots, every day. */
const seed = `
  insert into auth.users (id, email, raw_user_meta_data) values
    ('${USERS.customerA}', 'customer-a@test.local', '{"full_name":"Customer A","phone":"01000000001","role":"customer"}'),
    ('${USERS.customerB}', 'customer-b@test.local', '{"full_name":"Customer B","phone":"01000000002","role":"customer"}'),
    ('${USERS.centerA}', 'center-a@test.local', '{"full_name":"Owner A","phone":"01000000003","role":"center"}'),
    ('${USERS.centerB}', 'center-b@test.local', '{"full_name":"Owner B","phone":"01000000004","role":"center"}'),
    ('${USERS.pendingCenter}', 'pending@test.local', '{"full_name":"Owner P","phone":"01000000005","role":"center"}'),
    ('${USERS.admin}', 'admin@test.local', '{"full_name":"Admin","phone":"01000000006"}');
  insert into centers (id, owner_id, name, area, address, phone, closed_days) values
    ('${CENTERS.a}', '${USERS.centerA}', 'Center A', 'Nasr City', '1 Test St', '01000000003', '{}'),
    ('${CENTERS.b}', '${USERS.centerB}', 'Center B', 'Maadi', '2 Test St', '01000000004', '{}'),
    ('${CENTERS.pending}', '${USERS.pendingCenter}', 'Center P', 'Nozha', '3 Test St', '01000000005', '{}');
  -- "replica" skips triggers, so this also works on the database before 04.
  set session_replication_role = replica;
  update profiles set role = 'admin' where id = '${USERS.admin}';
  update centers set status = 'approved' where id <> '${CENTERS.pending}';
  set session_replication_role = origin;
  insert into center_brands (center_id, brand_id) select c.id, b from centers c, unnest(array[1, 2, 3]) b;
  insert into service_packages (id, center_id, name, name_ar) values
    ('${SERVICES.a}', '${CENTERS.a}', 'Oil change', 'تغيير زيت'),
    ('${SERVICES.b}', '${CENTERS.b}', 'Oil change', 'تغيير زيت'),
    ('${SERVICES.pending}', '${CENTERS.pending}', 'Oil change', 'تغيير زيت');
  insert into package_prices (package_id, car_model_id, price_egp)
    select p.id, m.id, m.price from service_packages p,
      (values (${MODELS.a}, ${PRICE.a}), (${MODELS.b}, ${PRICE.b}), (${MODELS.unused}, 2000)) m (id, price);
  insert into capacity_windows (center_id, weekday, win, slots)
    select c.id, d, w, 2 from centers c, generate_series(0, 6) d, unnest(enum_range(null::time_window)) w;
  insert into cars (id, owner_id, car_model_id, year, plate, current_mileage) values
    ('${CARS.a}', '${USERS.customerA}', ${MODELS.a}, 2019, 'A 1', 60000),
    ('${CARS.b}', '${USERS.customerB}', ${MODELS.b}, 2017, 'B 1', 90000);
`;

export const readMigration = (file: string) => fs.readFileSync(path.join(MIGRATIONS, file), 'utf8');
/** Runs a file as Supabase's SQL editor would: not as a superuser. */
export async function runAsOwner(db: Db, sql: string) {
  await db.exec('set role owner');
  try { await db.exec(sql); } catch (e) { await db.exec('rollback'); throw e; } finally { await db.exec('reset role'); }
}
/** upTo: stop after that many migrations, to test what a later one changes. */
export async function prepare(db: Db, grants: Grants, upTo = Infinity) {
  await db.exec(standIns(grants));
  for (const f of migrationFiles().slice(0, upTo)) await runAsOwner(db, readMigration(f));
  await db.exec(seed);
  // The seed skips the approval, so it starts the trial of the approved centers here.
  if (upTo >= 10) await db.exec(`update center_billing set trial_ends_on = c.trial from (select id, (now() at time zone 'Africa/Cairo')::date + 90 trial from centers where status = 'approved') c where c.id = center_id`);
}

const roleOf = (who: Who) => (who === 'signedOut' ? 'anon' : who === 'service' ? 'service_role' : 'authenticated');
/** An admin has typed the 6 digits, unless a test says something else with asUser. Everybody else only has a password. */
const levelOf = (id: string) => ({ aal: id === USERS.admin ? 'aal2' : 'aal1' });
const becomeId = (id: string, claims: object = {}) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub: id, role: 'authenticated', ...claims })}', true); set local role authenticated`;
/** What the sign-in service writes into a token when somebody typed a password this many seconds ago. */
export const typed = (secondsAgo = 0, method = 'password') => ({ amr: [{ method, timestamp: Math.floor(Date.now() / 1000) - secondsAgo }] });
/** SQL that turns this connection into that user, as Supabase's API does for each request. */
export const become = (who: Who, local = true) => `
  select set_config('request.jwt.claims', '${who in USERS ? JSON.stringify({ sub: USERS[who as User], role: 'authenticated', ...levelOf(USERS[who as User]) }) : ''}', ${local});
  set ${local ? 'local ' : ''}role ${roleOf(who)};`;

/** save_center() with every field, or create_center() when there is no id. */
export const saveCenter = <T>(query: (sql: string, params: unknown[]) => Promise<T>, c: Row) => {
  const fields = [c.name, c.name_ar ?? null, c.area, c.address, c.lat ?? null, c.lng ?? null, c.phone, c.whatsapp ?? null, c.opens_at, c.closes_at, c.closed_days, c.response_hours, c.brand_ids];
  const types = ['text', 'text', 'text', 'text', 'float8', 'float8', 'text', 'text', 'time', 'time', 'smallint[]', 'int', 'int[]'];
  const list = (from: number) => types.map((t, i) => `$${i + from}::${t}`).join(', ');
  return c.id ? query(`select save_center($1::uuid, ${list(2)})`, [c.id, ...fields]) : query(`select create_center(${list(1)}) id`, fields);
};

/** Acts inside the transaction a test runs in. A refused statement is undone alone, so the test can go on. */
export class Bench {
  constructor(readonly db: Db, readonly grants: Grants) {}

  private async step(before: string, sql: string, params: unknown[]) {
    await this.db.exec('savepoint step');
    try {
      await this.db.exec(before);
      const { rows } = await this.db.query(sql, params);
      await this.db.exec(`reset role; select set_config('request.jwt.claims', '', true); set local session_replication_role = origin; release savepoint step`);
      return rows;
    } catch (e) {
      await this.db.exec('rollback to savepoint step; release savepoint step');
      throw e;
    }
  }
  /** One request to the API as this person: the database role really changes, so grants and row level security apply. */
  as(who: Who, sql: string, params: unknown[] = []) { return this.step(become(who), sql, params); }
  /** The same for someone who signed up during the test. */
  asUser(id: string, sql: string, params: unknown[] = [], claims: object = {}) { return this.step(becomeId(id, claims), sql, params); }
  /** Deletes the account of the person who asks, with the token that they have. */
  leave(id: string, claims: object = typed()) { return this.asUser(id, 'select delete_my_account()', [], claims); }
  /** The SQL editor: nobody is signed in, and row level security doesn't apply. */
  sql(sql: string, params: unknown[] = []) { return this.step('set local role owner', sql, params); }
  /** Closes a center as the admin, with the password typed a moment ago. */
  close(center: string, name: string, claims: object = typed(), who: User = 'admin') { return this.asUser(USERS[who], 'select admin_close_center($1::uuid, $2)', [center, name], { ...levelOf(USERS[who]), ...claims }); }
  /** Supabase's sign-in service, which has no rights on our tables. */
  signUp(id: string, email: string, data: object) { return this.step('set local role auth_service', 'insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id, email, JSON.stringify(data)]); }
  /** The first time with Google, as in Supabase: no password, a confirmed email, and Google's own data. */
  google(id: string, email: string, data: object = { name: 'Google Person', full_name: 'Google Person', avatar_url: 'https://photo.test/1', picture: 'https://photo.test/1' }) {
    return this.step('set local role auth_service', `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) values ($1, $2, $3, '{"provider":"google","providers":["google"]}', now())`, [id, email, JSON.stringify(data)]);
  }
  deleteAccount(id: string) { return this.step('set local role auth_service', 'delete from auth.users where id = $1', [id]); }
  /** Sets up a situation directly, without triggers. Never use it for the thing being tested. */
  arrange(sql: string, params: unknown[] = []) { return this.step('set local session_replication_role = replica', sql, params); }
  async one(sql: string, params: unknown[] = []) { return (await this.sql(sql, params))[0]; }

  /** Runs an attack. Being refused is fine, and so is changing nothing. Any other error means the test itself is broken. */
  async attack(who: Who, sql: string, params: unknown[] = []) {
    try { return await this.as(who, sql, params); } catch (e) {
      if (!/^(Not your center|This account already has a center|permission denied for|new row violates row-level security|Not allowed|This car is not in your garage|Booking not found|Request not found|Booking not in service|This booking can no longer|Only confirmed bookings|There is no new time|Service not found|This request was already answered|You can review a center after)/.test((e as Error).message)) throw e;
      return [];
    }
  }

  /** A day in Cairo, counted from today, as YYYY-MM-DD. */
  async day(offset = 7) { return (await this.one(`select ((now() at time zone 'Africa/Cairo')::date + $1::int)::text d`, [offset])).d as string; }

  async book(who: 'customerA' | 'customerB' = 'customerA', { center = 'a', day, win = 'morning' }: { center?: 'a' | 'b' | 'pending'; day?: string; win?: string } = {}) {
    const seen = who === 'customerA' ? PRICE.a : PRICE.b;
    const [r] = await this.as(who, `select create_booking(p_car => $1::uuid, p_center => $2::uuid, p_package => $3::uuid, p_day => $4::date, p_win => $5::time_window${await this.before07() ? '' : `, p_expected_price => ${seen}`}) id`,
      [who === 'customerA' ? CARS.a : CARS.b, CENTERS[center], SERVICES[center], day ?? await this.day(), win]);
    return r.id as string;
  }
  /** Some tests stop at an older migration, where these functions had other parameters. */
  private async before07() { return (await this.db.query(`select 1 from pg_proc where proname = 'free_spots'`)).rows.length === 0; }
  /** What the clock of the rules says, until the test ends. The API cannot do this: see "nobody can call the internal functions". */
  setClock(at: string) { return this.sql(`create or replace function private.clock() returns timestamptz language sql volatile set search_path = '' as $$ select '${at}'::timestamptz $$`); }
  /** A time in Cairo on a day counted from today, as a moment. */
  async at(offset: number, time = '08:00') { return (await this.one(`select to_json(private.cairo_moment($1::date, $2::interval)) #>> '{}' t`, [await this.day(offset), time])).t as string; }
  async free(center: string, day: string, win = 'morning', who: Who = 'customerA') { return (await this.as(who, 'select total, used, free from free_spots($1::uuid, $2::date, $2::date) where win = $3::time_window', [center, day, win]))[0]; }
  respond(booking: string, action: 'accept' | 'reject' | 'propose', day: string | null = null, win: string | null = null, who: Who = 'centerA') {
    return this.as(who, 'select center_respond($1::uuid, $2::text, $3::date, $4::time_window)', [booking, action, day, win]);
  }
  /** The owner of center A saves the profile with these changes. */
  async changeCenter(change: Record<string, unknown>) {
    const now = await this.one('select c.*, (select array_agg(brand_id order by brand_id) from center_brands where center_id = c.id) brand_ids from centers c where id = $1', [CENTERS.a]);
    return saveCenter((sql, params) => this.as('centerA', sql, params), { ...now, ...change });
  }
  advance(booking: string, status: 'arrived' | 'in_progress' | 'no_show', who: Who = 'centerA') {
    return this.as(who, 'select advance_booking($1::uuid, $2::booking_status)', [booking, status]);
  }
  complete(booking: string, price: number | null, mileage: number | null = 100_000, who: Who = 'centerA', confirmed = false) {
    return this.as(who, `select complete_booking(p_booking => $1::uuid, p_final_price => $2::int, p_mileage => $3::int, p_next_date => null::date, p_next_km => null::int${confirmed ? ', p_mileage_confirmed => true' : ''})`, [booking, price, mileage]);
  }
  /** A booking whose car is in the workshop. */
  async inWorkshop(who: 'customerA' | 'customerB' = 'customerA') {
    const b = await this.book(who);
    await this.respond(b, 'accept'); await this.advance(b, 'arrived');
    return b;
  }
  async completed() { const b = await this.inWorkshop(); await this.complete(b, PRICE.a); return b; }
  booking(b: string) { return this.one('select *, day::text as day, proposed_day::text as proposed_day from bookings where id = $1', [b]); }
  async count(table: string, where = 'true') { return Number((await this.one(`select count(*) n from ${table} where ${where}`)).n); }
}

/** Every permission outside the owner, on schemas, tables, columns, sequences and functions, plus what a later table and function would get. */
export async function permissions(db: Db) {
  const who = (acl: string, object: string) => `select ${object} || ' ' || coalesce(nullif(g.grantee, 0)::regrole::text, 'public') || ' ' || lower(g.privilege_type) as p
    , g.grantee from aclexplode(${acl}) g`;
  await db.exec('begin; set local role owner; create table later_table (id serial); create function later_function() returns int language sql as $$ select 1 $$; reset role');
  try {
    const { rows } = await db.query(`
      select p from pg_namespace n, lateral (${who("coalesce(nspacl, acldefault('n', nspowner))", "'schema ' || nspname")}) x where nspname in ('public', 'private') and grantee <> nspowner
      union all select p from pg_class c, lateral (${who("coalesce(relacl, acldefault((case relkind when 'S' then 's' else 'r' end)::\"char\", relowner))", "relname")}) x
        where relnamespace = 'public'::regnamespace and relkind in ('r', 'S') and grantee <> relowner
      union all select p from pg_class c join pg_attribute a on a.attrelid = c.oid, lateral (${who('attacl', "relname || '.' || attname")}) x where relnamespace = 'public'::regnamespace
      union all select p from pg_proc f, lateral (${who("coalesce(proacl, acldefault('f', proowner))", "'function ' || pronamespace::regnamespace || '.' || proname")}) x
        where pronamespace::regnamespace::text in ('public', 'private') and grantee <> proowner
          and not exists (select 1 from pg_depend d where d.objid = f.oid and d.deptype = 'e')
      order by 1`);
    return rows.map((r) => r.p as string);
  } finally { await db.exec('rollback'); }
}
/** Everything a migration can define, as text: functions, policies, triggers, columns and constraints. */
export async function structure(db: Db) {
  const { rows } = await db.query(`
    select replace(pg_get_functiondef(p.oid), chr(13), '') d from pg_proc p where pronamespace::regnamespace::text in ('public', 'private')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    union all select to_jsonb(p)::text from pg_policies p
    union all select pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
    union all select conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
    union all select table_name || '.' || column_name || ' ' || udt_name || ' ' || is_nullable || ' ' || coalesce(column_default, '') from information_schema.columns where table_schema = 'public'
    union all select indexdef from pg_indexes where schemaname = 'public'
    union all select 'schema ' || nspname from pg_namespace where nspname !~ '^pg_'
    order by 1`);
  return rows.map((r) => r.d as string);
}

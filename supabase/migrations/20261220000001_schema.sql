-- Sala7ny database schema
-- Customers book trusted service centers; centers manage requests, prices and capacity.
-- Run in Supabase SQL editor or with `supabase db push`.

create extension if not exists "pgcrypto";

-- ---------- Enums ----------
create type user_role as enum ('customer', 'center', 'admin');
create type center_status as enum ('pending', 'approved', 'rejected', 'suspended');
create type center_plan as enum ('trial', 'pro', 'free');
create type time_window as enum ('morning', 'afternoon', 'dropoff');
create type booking_status as enum (
  'requested', 'confirmed', 'rejected', 'expired',
  'arrived', 'in_progress', 'completed', 'cancelled', 'no_show'
);
create type extra_status as enum ('pending', 'approved', 'declined');
create type package_kind as enum ('scheduled', 'oil', 'brakes', 'filters', 'diagnostic', 'other');

-- ---------- Catalog: brands and models (fixed list, never free text) ----------
create table brands (
  id          smallserial primary key,
  name        text not null unique,
  name_ar     text not null,
  group_name  text            -- e.g. 'VW Group', 'Stellantis'
);

create table car_models (
  id         serial primary key,
  brand_id   smallint not null references brands(id) on delete cascade,
  name       text not null,
  engine     text,
  year_from  smallint,
  year_to    smallint,
  unique (brand_id, name, engine)
);

-- ---------- People ----------
create table profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  full_name      text not null default '',
  phone          text,
  role           user_role not null default 'customer',
  no_show_count  int not null default 0,
  last_no_show_at timestamptz,
  created_at     timestamptz not null default now()
);

-- Create a profile automatically on sign-up. Role comes from sign-up metadata ('customer' or 'center').
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, phone, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    new.raw_user_meta_data->>'phone',
    case when new.raw_user_meta_data->>'role' = 'center' then 'center'::user_role else 'customer'::user_role end
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users for each row execute function handle_new_user();

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------- Centers ----------
create table centers (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references profiles(id) on delete cascade,
  name           text not null,
  name_ar        text,
  area           text not null,              -- 'Nasr City', 'New Cairo', ...
  address        text not null,
  lat            double precision,
  lng            double precision,
  phone          text not null,
  whatsapp       text,
  opens_at       time not null default '09:00',
  closes_at      time not null default '19:00',
  closed_days    smallint[] not null default '{5}',   -- 0=Sun ... 5=Fri
  response_hours smallint not null default 2,          -- time to answer a request
  status         center_status not null default 'pending',
  plan           center_plan not null default 'trial',
  trial_ends_at  date not null default (current_date + 90),
  monthly_fee_egp int not null default 800,
  rating_avg     numeric(2,1) not null default 0,
  rating_count   int not null default 0,
  created_at     timestamptz not null default now()
);
create index on centers (area);

create or replace function owns_center(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from centers where id = c and owner_id = auth.uid());
$$;

create table center_brands (
  center_id uuid not null references centers(id) on delete cascade,
  brand_id  smallint not null references brands(id) on delete cascade,
  primary key (center_id, brand_id)
);

-- ---------- Packages and per-model prices ----------
create table service_packages (
  id           uuid primary key default gen_random_uuid(),
  center_id    uuid not null references centers(id) on delete cascade,
  name         text not null,
  name_ar      text,
  kind         package_kind not null default 'other',
  description  text,
  duration_min smallint not null default 60,
  active       boolean not null default true
);

-- One price per package per car model: an Audi A3 and a Cupra Leon get their own rows.
create table package_prices (
  package_id    uuid not null references service_packages(id) on delete cascade,
  car_model_id  int not null references car_models(id) on delete cascade,
  price_egp     int not null check (price_egp > 0),
  includes      text,
  interval_km   int,          -- next service distance for THIS model
  interval_days int,          -- next service time for THIS model
  updated_at    timestamptz not null default now(),
  primary key (package_id, car_model_id)
);

-- ---------- Capacity: windows, not clinic slots ----------
create table capacity_windows (
  center_id uuid not null references centers(id) on delete cascade,
  weekday   smallint not null check (weekday between 0 and 6),
  win       time_window not null,
  slots     smallint not null default 4 check (slots >= 0),
  primary key (center_id, weekday, win)
);

-- Walk-ins, phone bookings, closures: they use up capacity so the app never overbooks.
create table capacity_blocks (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null references centers(id) on delete cascade,
  day        date not null,
  win        time_window,          -- null = whole day closed
  slots      smallint not null default 1,
  reason     text,
  created_at timestamptz not null default now()
);

-- ---------- Cars ----------
create table cars (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references profiles(id) on delete cascade,
  car_model_id    int not null references car_models(id),
  year            smallint not null,
  plate           text,
  current_mileage int not null default 0,
  nickname        text,
  created_at      timestamptz not null default now()
);

-- ---------- Bookings ----------
create table bookings (
  id                 uuid primary key default gen_random_uuid(),
  customer_id        uuid not null references profiles(id) on delete cascade,
  car_id             uuid not null references cars(id) on delete cascade,
  center_id          uuid not null references centers(id) on delete cascade,
  package_id         uuid not null references service_packages(id),
  day                date not null,
  win                time_window not null,
  status             booking_status not null default 'requested',
  quoted_price_egp   int not null,
  final_price_egp    int,
  customer_notes     text,
  center_note        text,
  proposed_day       date,
  proposed_win       time_window,
  expires_at         timestamptz,
  customer_confirmed boolean not null default false,
  mileage_at_service int,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index on bookings (center_id, day);
create index on bookings (customer_id);

create table booking_events (
  id         bigserial primary key,
  booking_id uuid not null references bookings(id) on delete cascade,
  status     booking_status not null,
  note       text,
  actor      user_role not null,
  created_at timestamptz not null default now()
);

-- Extra work found during service needs the customer's approval before it is done.
create table extra_work (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null references bookings(id) on delete cascade,
  description text not null,
  price_egp   int not null check (price_egp > 0),
  status      extra_status not null default 'pending',
  created_at  timestamptz not null default now(),
  decided_at  timestamptz
);

-- ---------- Verified service history ----------
create table service_records (
  id                uuid primary key default gen_random_uuid(),
  car_id            uuid not null references cars(id) on delete cascade,
  booking_id        uuid unique references bookings(id) on delete set null,
  center_id         uuid references centers(id) on delete set null,
  title             text not null,
  service_date      date not null,
  mileage           int,
  price_egp         int,
  next_service_date date,
  next_service_km   int,
  verified          boolean not null default false,   -- true only when created from a completed booking
  notes             text,
  created_at        timestamptz not null default now()
);

-- ---------- Reviews (completed bookings only) ----------
create table reviews (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null unique references bookings(id) on delete cascade,
  center_id   uuid not null references centers(id) on delete cascade,
  customer_id uuid not null references profiles(id) on delete cascade,
  rating      smallint not null check (rating between 1 and 5),
  comment     text,
  created_at  timestamptz not null default now()
);

create or replace function refresh_center_rating() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update centers c set
    rating_avg = coalesce((select round(avg(rating)::numeric, 1) from reviews where center_id = c.id), 0),
    rating_count = (select count(*) from reviews where center_id = c.id)
  where c.id = coalesce(new.center_id, old.center_id);
  return null;
end $$;
create trigger reviews_rating after insert or update or delete on reviews
  for each row execute function refresh_center_rating();

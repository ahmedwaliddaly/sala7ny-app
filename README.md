# Sala7ny (صلّحني)

Car owners in Cairo book maintenance at service centers that work on their brand, at a fixed price for their exact model. Centers get a booking inbox, a price list per model, capacity control, a customer list and a stamped digital service book for every car they touch.

Two products in one codebase, a customer app and a website for centers and admins:

| Who | Route | What they do |
|---|---|---|
| Car owner | `/app.html` | Add cars, see when service is due, find centers for their brand, book a time window, approve or decline extra work, keep a verified service book, review completed visits |
| Service center | `/#/center` | Answer requests (accept, suggest another time, decline), run the day (arrived, in service, completed, no-show), ask approval for extra work, set prices per package × model, set capacity per window, block spots for walk-ins, see customers and results, plan |
| Admin | `/#/admin` | Approve new centers, suspend centers, platform numbers |

## Product rules built in

- Centers only appear for brands they service. Each package has its own price per car model.
- Booking is a **request** for a time window (morning, afternoon, drop-off) with a capacity per window. The center must answer within its response time (default 2 h). Unanswered requests expire.
- Statuses: requested, confirmed, rejected, expired, arrived, in service, completed, cancelled, no-show.
- Extra work found during service must be approved by the customer in the app. A visit cannot be completed while a request is pending.
- Completing a visit writes a **verified** record (stamped by the center) into the car's service book and sets the next due date and km. Records the owner adds themselves are shown as "Added by owner".
- Reminders are time first; km counts only once the owner updates mileage.
- Reviews only after a completed visit, one per booking.
- 3 no-shows in 90 days pauses booking for that customer.
- Centers: 90-day free trial, then 800 EGP/month. No commission on bookings.
- WhatsApp and Google Maps links on every center and booking. Arabic (Egyptian) and English, full RTL.

## Run it

```bash
npm install
npm run dev
# Website (landing, centers, admin):  http://localhost:5173
# Customer app:                       http://localhost:5173/app.html
```

With no `.env` the app runs in **demo mode**: data is kept in the browser (localStorage) and seeded with fictional centers, cars and bookings. Sign in from the demo list on each product's sign-in page (password for all demo users: `demo`). The admin sign-in is at `/#/admin`. "Reset demo data" in the top bar restores the seed.

`npm run build:demo` builds the demo as two self-contained HTML files in `dist-demo/`: `index.html` and `app.html`.

See `AGENTS.md` for the project rules and tests, and `DB-FOLLOWUPS.md` for what live mode doesn't enforce yet.

## Connect Supabase (live mode)

1. Create a project at supabase.com.
2. Apply the migrations in order, either with the CLI:
   ```bash
   npx supabase link --project-ref <your-ref>
   npx supabase db push
   ```
   or by pasting each file from `supabase/migrations/` into the SQL editor, in name order:
   - `…0001_schema.sql` – tables, enums, helpers
   - `…0002_logic_and_security.sql` – booking functions, triggers, row-level security
   - `…0003_catalog_seed.sql` – 13 brands, 44 models (regenerate with `node supabase/gen-seed.mjs` after editing `src/lib/catalog.json`)
3. Expire unanswered requests every 5 minutes (Database → Extensions → enable `pg_cron`, then run):
   ```sql
   select cron.schedule('expire-requests', '*/5 * * * *', $$select public.expire_requests()$$);
   ```
4. Copy `.env.example` to `.env` and fill in **Project URL** and the **anon public key** (Settings → API):
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...
   ```
   Never put the `service_role` key in this app. Everything the browser does is checked by row-level security and the database functions.
5. Auth → Providers: keep Email on. For quick testing you can turn off "Confirm email".
6. Make yourself admin after signing up once:
   ```sql
   update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'you@example.com');
   ```
7. A center signs up on the website, fills in its profile, and appears to customers once an admin approves it.

### How the data is protected

- Customers see only their own cars, bookings and records. Centers see only bookings made with them and the cars on those bookings.
- Every status change goes through a `security definer` function (`create_booking`, `center_respond`, `advance_booking`, `request_extra_work`, `decide_extra_work`, `complete_booking`, `cancel_booking`, `add_review`…) that checks who is calling and whether the move is allowed. Direct updates to bookings are not granted.
- Triggers stop users from changing their own role, no-show count, center status, plan or rating.

## Deploy

Any static host works. On Vercel or Netlify: build command `npm run build`, output folder `dist`, and add the two `VITE_SUPABASE_*` variables. Routing uses `#/` URLs, so no rewrite rules are needed.

## Code map

```
src/
  lib/
    catalog.json        brands and models
    logic.ts            due dates, prices, windows, links
    i18n.tsx            Arabic and English text
    store/
      types.ts          the Store interface both backends implement
      supabase.ts       live backend
      local.ts          demo backend (same rules as the SQL)
      seed.ts           demo data
  components/           logo, icons, stamp, plate, modal, car form
  pages/
    Landing.tsx  SignIn.tsx
    customer/           Garage, Centers, CenterPage, Book, Bookings, BookingPage, History
    center/             Today, Schedule, Prices, Capacity, Customers, Insights, Plan, CenterProfile, CenterBooking
    admin/Admin.tsx
supabase/migrations/    schema, logic + security, catalog seed
```

## Brand

Wrench 7 logo. Ink `#1E1B4B`, orange `#F97316`, paper `#F6F5FB`, stamp green `#0E7C55`. Type: Outfit (Latin display), IBM Plex Sans Arabic (body, both scripts).

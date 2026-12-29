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
- Booking is a **request** for a time window (morning, afternoon, drop-off) with a capacity per window. The center must answer within its response time (default 2 h), which counts only its opening hours, and before the requested window ends. Unanswered requests expire. A suggested time waits 24 hours for the customer.
- Bookings go up to 30 days ahead. A customer can have 5 requests waiting and send 10 a day.
- A customer can cancel until the visit window ends. If the center never marks the visit, the customer can close it after 3 full days.
- Statuses: requested, confirmed, rejected, expired, arrived, in service, completed, cancelled, no-show.
- Extra work found during service must be approved by the customer in the app. A visit cannot be completed while a request is pending.
- Completing a visit writes a **verified** record (stamped by the center) into the car's service book and sets the next due date and km. Records the owner adds themselves are shown as "Added by owner".
- Reminders are time first; km counts only once the owner updates mileage.
- Reviews only after a completed visit, one per booking.
- 3 no-shows pause booking for that customer, until 90 days after the last one.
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

See `AGENTS.md` for the project rules and tests, `docs/REHEARSAL.md` for the first real Supabase project, and `DB-FOLLOWUPS.md` for what is still open.

## Connect Supabase (live mode)

**The first time, follow [docs/REHEARSAL.md](docs/REHEARSAL.md)**: a checklist for a new test project, with what you must see at each step. In short:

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
   - `20261227000004_access.sql` – who may read, change and call what
   - `20261227000005_keep_history.sql` – cars and services are archived, and deleting never erases history
   - `20261227000006_checks.sql` – limits on names, phones, prices and texts. If old rows break one, it stops and lists them, and changes nothing
   - `20261227000007_booking_rules.sql` – the booking rules, in Cairo time. Publish the app of the same version with it: older versions cannot book any more
   - `20261227000008_center_status.sql` – suspended centers, missed visits, hidden reviews, a record of admin changes, and what a center may see of a customer. Publish the app of the same version with it. It closes open requests at centers that are not approved
   - `20261227000009_agreed_times.sql` – the end of a visit is saved on the booking, so later changes of the opening hours do not touch it
   - `20261227000010_billing_and_settings.sql` – plans, payments and the support number
   - `20261227000011_reports.sql` – saving a center in one step, and the numbers of a center counted in the database
   - `20261227000012_cleanup.sql` – removes the old plan columns from `centers`. It compares both copies first, and stops if they differ

   - `20261227000013_accounts.sql` – deleting an account, and nothing works any more for one that was deleted
   - `20261227000014_google_support_closing.sql` – Google sign-in for customers, no booking without a mobile number, a support number to call, and closing a center for good

   - `20261229000015_jobs.sql` – the jobs that run by themselves, and the number of a customer stays while a booking is open
   - `20261229000016_messages.sql` – the emails that wait to be sent, and the language of each person
   - `20261230000017_two_step.sql` – an admin needs a 6-digit code after the password, and a wrong sender loses no email

   Run 09 to 17 together, and publish the app of the same version with them.

   Do not run the files in `supabase/undo/`. They take a migration back.

   Then run `supabase/checks/after_migrations.sql` in the SQL editor. It only reads, and answers OK or PROBLEM on 14 lines.
3. Jobs and emails: turn on Cron and `pg_net`, then follow steps 25 and 26 of section I in `docs/DATABASE-PLAN.md`. Without an email provider nothing is sent, and everything else works.
4. Copy `.env.example` to `.env` and fill in the **Project URL** and the **publishable key** (Settings → API Keys). The variable keeps its old name:
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=sb_publishable_...
   ```
   `VITE_GOOGLE_SIGNIN=on` shows "Continue with Google" in the customer app. Set it last, after steps 17 to 22 of section I. The Google secret belongs in Supabase, never here.

   `VITE_TURNSTILE_SITE_KEY` turns on the security check (Cloudflare Turnstile) in every form that asks for a password or sends an email. Without it nothing is loaded. Set it and publish the app **before** you turn on CAPTCHA in Supabase, or nobody can sign in. Its secret key belongs in Supabase, never here.

   Never put a secret key (`sb_secret_...`, or the older `service_role` key) in this app. Everything the browser does is checked by row-level security and the database functions.
5. Sign-in settings, addresses and the two emails in `supabase/templates/`: follow section I of `docs/DATABASE-PLAN.md`, steps 5 to 10. Keep "Confirm email" on, always when Google sign-in is on.
6. Make yourself admin. Sign up once on the website with a separate email, then run this in the SQL editor:
   ```sql
   select private.make_admin('you@example.com');
   ```
   It answers with the email and `admin`, or says that no account uses this email. Nobody can call it through the API. Then sign in at `/#/admin` **right away** and set up the 6-digit code with an authenticator app: until then, the first person with the password could do it. A lost phone: section I of the plan.
7. A center signs up on the website, fills in its profile, and appears to customers once an admin approves it.

### How the data is protected

- Customers see only their own cars, bookings and records. Centers see only bookings made with them and the cars on those bookings.
- Every status change goes through a `security definer` function (`create_booking`, `center_respond`, `advance_booking`, `request_extra_work`, `decide_extra_work`, `complete_booking`, `cancel_booking`, `add_review`…) that checks who is calling and whether the move is allowed. Direct updates to bookings are not granted.
- Each table is granted column by column. Nobody can write a role, a no-show count, or a center's status, plan, fee or rating, and a trigger refuses it a second time. A rating changes only through a review.
- Only an admin changes a center's status, with `admin_set_center_status`. Every admin change is recorded in `admin_actions`, which nobody can edit.
- A center sees a customer's name, mobile number and car only for open, completed and missed visits. Why a center was suspended is readable only by its owner and the admin.
- A center's plan, trial, fee and payments are readable only by its owner and the admin, through functions. A payment is never edited or deleted, only voided with a reason. Our notes on it are for the admin only. Public reviews do not say who wrote them.
- A customer can delete the account. The database asks for a password (or Google, for an account that has it) from the last 5 minutes, removes the person and the sign-in in one step, and keeps the visits as "Former customer". A sign-in in the address of a link is never used, and a code from Google only in the browser that asked for it a few minutes before.
- An admin needs two steps: the password, and a code from an app on the phone. The database checks it in every admin function and reading rule, not only the screen. With the password alone an admin can read nothing but the own profile.
- Only an admin closes a center, with the own password and a code again. It deletes the owner and hides the phone and address, and the history of the customers stays.
- New tables and functions start closed. Each migration grants what the app needs.

## Deploy

Any static host works. On Vercel or Netlify: build command `npm run build`, output folder `dist`, and add the two `VITE_SUPABASE_*` variables. Routing uses `#/` URLs, so no rewrite rules are needed.

## Code map

```
src/
  lib/
    catalog.json        brands and models
    logic.ts            due dates, prices, windows, links
    i18n.tsx            Arabic and English text
    link.ts             links from our emails; cleans the address
    captcha.ts          the security check (Cloudflare Turnstile), off without its setting
    store/
      types.ts          the Store interface both backends implement
      supabase.ts       live backend: data
      live.ts           live backend: the separate sign-ins and the accounts
      local.ts          demo backend (same rules as the SQL)
      seed.ts           demo data
  components/           logo, icons, stamp, plate, modal, car form
  pages/
    Landing.tsx
    customer/           Garage, Centers, CenterPage, Book, Bookings, BookingPage, History
    center/             Today, Schedule, Prices, Capacity, Customers, Insights, Plan, CenterProfile, CenterBooking
    admin/              Admin, TwoStep, Billing, CloseCenter
supabase/migrations/    schema, logic + security, catalog seed, access, history, checks, booking rules, center status, agreed times, billing, reports, cleanup, accounts, Google and closing, jobs, messages, two steps
supabase/checks/        a read-only check to run after the migrations
supabase/functions/     sends the emails
supabase/templates/     the two emails, to paste in Supabase
supabase/undo/          takes a migration back; never run with the others
```

## Brand

Wrench 7 logo. Ink `#1E1B4B`, orange `#F97316`, paper `#F6F5FB`, stamp green `#0E7C55`. Type: Outfit (Latin display), IBM Plex Sans Arabic (body, both scripts).

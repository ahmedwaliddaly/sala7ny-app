# Database plan

**Status: approved on 2026-12-27 with corrections, which are included below. Batches 1 (test bench), 2 (close the doors, migration 04), 3 (never lose history, migration 05), 4 (booking rules, migrations 06 and 07), 5A (suspended centers and privacy, migration 08), 5B (agreed times, payments, reports and cleanup, migrations 09 to 12), 6 (separate live sign-ins, no migration), 7 (accounts, migration 13), 7B (Google sign-in, support by phone and closing a center, migration 14), 8 (jobs and messages, migrations 15 and 16) and the code of 9 (two-step sign-in for admins and safer sending, migration 17, CAPTCHA, react-router 7) are built. All 17 migrations are written. No Supabase project was contacted: the rehearsal in `docs/REHEARSAL.md` is the next step, and only the owner can do it.**

**Batch 4, progress** (so the work can go on if a chat ends):

- [x] Decisions A1 to A4 added to sections E and J (J14 to J17)
- [x] Migration 06 `checks`, its undo file and `checks.test.ts`
- [x] Migration 07 `booking_rules`, its undo file, `rules.test.ts` (the shared cases), `booking.test.ts`, the holes, permissions and races
- [x] Both stores, `logic.ts`, texts, pages, seed
- [x] `test:api`, `test:live`, `test:e2e`, screenshots, the other documents, final checks

**Batch 5A, progress:**

- [x] The two holes found in the review of Batch 4, first as failing tests (`late.test.ts`, for both modes)
- [x] Migration 08 `center_status` and its undo file
- [x] Both stores, `logic.ts`, texts, pages, seed
- [x] `status.test.ts`, `privacy.test.ts`, the shared cases, races, `test:api`, `test:live`, `test:e2e`, screenshots, the other documents

**Batch 5B, progress:**

- [x] The hole with the opening hours, first as failing tests (`hours.test.ts`, for both modes), then migration 09 `agreed_times`
- [x] Migrations 10 `billing_and_settings`, 11 `reports` and 12 `cleanup`, each with its undo file
- [x] Both stores, `logic.ts`, texts, pages, seed
- [x] `billing.test.ts`, `reports.test.ts`, `cleanup.test.ts`, the shared cases, races, 2,500 bookings in `test:api`, `test:live`, `test:e2e`, screenshots, the other documents

**Batch 6, progress:**

- [x] Two false things on the screen: numbers that counted up from 0, and errors that stayed after the field was corrected (`honest.spec.ts`)
- [x] `live.ts` (one sign-in for each area) and `query.ts` (never show or keep the data of the previous user)
- [x] `signins.test.ts`, the attack test in `test:api`, `signins.spec.ts` in `test:live`, screenshots, the other documents

**Batch 7, progress:**

- [x] The hole of the review, a link that signs somebody in, first as failing tests (`links.spec.ts`)
- [x] Migration 13 `accounts` and its undo file, `accounts.test.ts`, `accounts.race.ts`
- [x] Both stores, `link.ts`, `LinkPage.tsx`, `Password.tsx`, `DeleteAccount.tsx`, texts, the two email templates
- [x] The attack tests in `test:api`, `accounts.spec.ts` in `test:live` and `test:e2e`, screenshots, the other documents

**Batch 7B, progress:**

- [x] Migration 14 `google_support_closing` and its undo file, `google.test.ts`, `closing.test.ts`, `closing.race.ts`
- [x] Both stores, `link.ts`, `ProviderButton.tsx`, `Mobile.tsx`, `CloseCenter.tsx`, `ContactUs.tsx`, texts
- [x] The attack tests in `test:api` with a stand-in for Google, `google.spec.ts` and `closing.spec.ts` in `test:live`, `closing.spec.ts` in `test:e2e`, screenshots, the other documents

**Batch 8, progress:**

- [x] Migrations 15 `jobs` and 16 `messages` with their undo files, `jobs.test.ts`, `messages.test.ts`, `messages.race.ts`
- [x] `supabase/functions/send-messages` and `supabase/config.toml`, `emails.test.ts`, `send.test.ts` with a stand-in provider, and one test through the real API
- [x] The automatic refresh (`refresh.ts`), the number in the browser tab, the language of the emails, the page that an email opens, `refresh.test.ts`, `refresh.spec.ts`
- [ ] The email provider is not chosen (J11). Until then nothing is sent

**Batch 9, progress:**

- [x] A: a wrong sender loses no email (`provider.ts`, `handler.ts`, `message_done` in 17)
- [x] B: react-router 7.18.8, alone, with a test of every route written first (`routes.spec.ts`)
- [x] C: migration 17 `two_step` and its undo file, the screens, `twostep.test.ts`, `twostep.spec.ts`
- [x] D: CAPTCHA with Cloudflare Turnstile, off until the setting is there (`captcha.ts`, `Check.tsx`, `check.spec.ts`)
- [x] E: `docs/REHEARSAL.md`, `supabase/checks/after_migrations.sql` with `selfcheck.test.ts`, the other documents
- [ ] The rehearsal on `sala7ny-test`

**The numbers changed twice.** In Batch 5B the new fix took 09, so billing is 10, reports 11, cleanup 12 and accounts 13. In Batch 7B Google, support and closing took 14, so jobs are 15 and messages 16. Batch 9 needed one more, 17.

How to read the evidence:

- `schema.sql` = `supabase/migrations/20261220000001_schema.sql`, `logic.sql` = `supabase/migrations/20261220000002_logic_and_security.sql`. `local.ts` and `supabase.ts` are in `src/lib/store/`.
- **Read** = proved by reading the code at that line.
- **Tested** = `tests/db/` proves it on this laptop (2026-12-27). Each known hole has a test with its number from this file.
- **Fixed in Batch 2** = closed by migration 04. The text below it describes the database before 04, and tests in `safe.test.ts` keep it closed.
- **Fixed in Batch 3** = closed by migration 05. `history.test.ts` keeps it closed.
- **Fixed in Batch 4** = closed by migrations 06 and 07. `checks.test.ts`, `rules.test.ts`, `booking.test.ts` and the races keep it closed.
- **Fixed in Batch 5A** = closed by migration 08. `late.test.ts`, `status.test.ts`, `privacy.test.ts` and the races keep it closed.
- **Fixed in Batch 5B** = closed by migrations 09 to 12. `hours.test.ts`, `billing.test.ts`, `reports.test.ts`, `cleanup.test.ts` and the races keep it closed.
- **Fixed in Batch 6** = `tests/unit/signins.test.ts` and `tests/live/signins.spec.ts` keep it closed.
- **Fixed in Batch 7** = `accounts.test.ts`, `accounts.race.ts`, `links.spec.ts` and the two `accounts.spec.ts` keep it closed.
- **Built in Batch 7B** = `google.test.ts`, `closing.test.ts`, `closing.race.ts`, and the `google.spec.ts` and `closing.spec.ts` files keep it working.
- **Built in Batch 8** = `jobs.test.ts`, `messages.test.ts`, `messages.race.ts`, `send.test.ts`, `emails.test.ts`, `refresh.test.ts` and `refresh.spec.ts` keep it working.
- **Built in Batch 9** = `twostep.test.ts`, `twostep.spec.ts`, `check.spec.ts`, `signins.test.ts`, `routes.spec.ts`, `send.test.ts` and `selfcheck.test.ts` keep it working.
- **Ran 23 Dec** = the audit in `FEATURES.md` ran the same SQL in PGlite. Line numbers in `logic.sql`, `schema.sql` and `supabase.ts` are from before Batch 2. The tests in `tests/db/` now prove most of these again. Section G has the list.
- **Docs** = checked on the official page on 2026-12-27. Links are at the end.
- **Not verified** = I could not check it.

---

## A. Summary

1. Closed in Batch 4: the live database did not follow our booking rules. Now both modes do, with the same messages.
2. The code for live mode is finished. It was never tried on a real Supabase project. Before launch it needs the rehearsal, a domain, an email provider and the lawyer's answers (section J).
3. Closed in Batch 2: anyone, even signed out, could add false messages to a booking.
4. Closed in Batch 2: a center could give itself 5 stars, or set its own monthly fee to 0. Since Batch 4 it cannot book itself either.
5. Closed in Batch 3: deleting a car erased its visits and service book, and deleting a user could erase a whole center and its customers' history.
6. Closed in Batch 4: two people could take the last spot at once, and prices of 0, or far above the agreed price, were accepted.
7. What already works: strangers cannot read other people's cars or bookings, and users cannot make themselves admin.
8. The plan had 9 batches and has 14 new migrations, 04 to 17. Old migrations are never edited. Demo mode keeps working without `.env`.
9. Docker is not installed. We can test almost everything on this laptop without it, then finish on a separate Supabase test project.
10. Your answers are in section J. What you do by hand is in section I, and as a checklist in `docs/REHEARSAL.md`.

---

## 0. The known problems, checked

Severity: **Blocker** (cannot launch), **High** (real harm to people, money or data), **Medium**, **Low**.

### 0.1 Summary

| # | Problem | Still true? | Severity | Fixed in |
|---|---|---|---|---|
| 1 | No safe first admin | **Fixed in Batch 2** | Blocker | Batch 2 |
| 2 | Missing table grants | **Fixed in Batch 2** | Blocker on new projects | Batch 2 |
| 3 | Functions anyone can call | **Fixed in Batch 2** | High | Batch 2 |
| 4 | Row level security | **All 8 holes fixed in Batch 2** | High | Batch 2 |
| 5 | Deleting a car erases bookings | **Fixed in Batch 3**, also for accounts, centers and services | High | Batch 3 |
| 6 | Fake ratings, self-booking | **Fixed in Batches 2 and 4** | High | Batches 2, 4 |
| 7 | Completing at EGP 0 | **Fixed in Batch 4** | High | Batch 4 |
| 8 | Rules only in the browser | **Fixed in Batches 4 and 5A** | High | Batches 4, 5A |
| 9 | Cairo time | **Fixed in Batch 4** | Medium | Batch 4 |
| 10 | Demo-only columns and features | Columns and reviewer name: fixed in Batch 3. Parameters: fixed in Batch 4. Separate sign-ins: yes | Medium | Batches 3 to 6 |
| 11 | One live sign-in for two dashboards | Fixed in Batch 6 | Medium | Batch 6 |
| 12 | Password reset, confirmation, deletion, limits | **Built in Batches 7 and 9.** CAPTCHA is off until you add the keys | High before launch | Batches 7, 9 |
| 13 | Notifications | Built, not switched on: no email provider yet | High for the business | Batch 8 |
| 14 | react-router upgrade | **Fixed in Batch 9** | Low | Batch 9 |

### 0.2 Details

**1. First admin. Fixed in Batch 2.**
- `logic.sql:5-16`: the trigger puts the old role back unless `is_admin()` is already true. In the SQL editor nobody is signed in, so `is_admin()` is false (`schema.sql:65-68`). The README SQL (`README.md:64-67`) reports success and changes nothing. Ran 23 Dec: the role stays `customer`.
- Approving a center by SQL is undone the same way (`logic.sql:28-29`).
- **Fix:** protect columns with column grants, plus a trigger that acts only when the database role is `anon` or `authenticated`. The SQL editor then works. **The trigger function must be `security invoker`.** In a `security definer` one, `current_user` is the function's owner, so the check never fires (tried in PGlite on 2026-12-27: a direct rating change got through). Add `private.make_admin(email)`, which is closed to the API and fails loudly when the email is not found. No API path can create an admin, not even for another admin.

**2. Table grants. Fixed in Batch 2.**
- `logic.sql:368-381` grants functions only. There is no `grant ... on table` in any migration.
- Docs: Supabase is changing the default so that new tables in `public` are not reachable until you grant access. New projects changed from 30 May 2026, and the changelog lists 30 October 2026 for existing projects. Tables that already existed keep their grants. See [Securing your API](https://supabase.com/docs/guides/api/securing-your-api) and [the changelog](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically).
- On an old project the opposite is true: `anon` and `authenticated` get every privilege, and only row level security protects us.
- `supabase.ts:71-72` ignores this error. A missing grant would look like "signed out" or "check your email".
- **Fix:** in one migration, `revoke all` on every table from `anon` and `authenticated`, then grant only what section D lists. The result is the same on old and new projects.

**3. Functions anyone can call. Fixed in Batch 2.**
- `logic.sql:380-381` revokes from `anon` and `authenticated`, but Postgres also gives every new function to `PUBLIC`, which stays. Docs: [Database functions](https://supabase.com/docs/guides/database/functions) says to revoke from both. Ran 23 Dec: a signed-out visitor added "FORGED: pay 9999 cash" to a timeline. The visitor needs the booking ID, which is random but is included in our WhatsApp messages (`BookingPage.tsx:42`).

All 19 security definer functions use `search_path = public`. All are callable by everyone today, because nothing is revoked from `PUBLIC`.

| Function | Line | Checks the caller? | Problem | Who should call it |
|---|---|---|---|---|
| `log_event` | `logic.sql:80` | **No** | Anyone can forge events | Other functions only |
| `expire_requests` | `logic.sql:85` | **No** | Anyone can run it; two runs within a minute duplicate events (`:95-97`) | Scheduled job only |
| `window_capacity` | `logic.sql:48` | No | Shows numbers for pending centers too | Signed-in users, for visible centers |
| `is_admin`, `owns_center` | `schema.sql:65,96` | They only describe the caller | None | Policies only |
| `create_booking` | `logic.sql:104` | Owns the car | Role not checked; many rules missing (8) | Customers |
| `cancel_booking`, `confirm_attendance`, `accept_proposal`, `decide_extra_work`, `add_review` | `logic.sql:150-198` | Yes, the customer of the booking | Missing rules (8) | Customers |
| `center_respond`, `advance_booking`, `request_extra_work`, `complete_booking` | `logic.sql:201-287` | Yes, the center's owner | Missing rules (8) | Centers |
| `handle_new_user`, `refresh_center_rating`, `protect_profile_columns`, `protect_center_columns` | `schema.sql:49,236`, `logic.sql:5,18` | Trigger functions | Cannot be called directly | Nobody |

`touch_updated_at` (`logic.sql:41`) is not security definer and is harmless.

- **Fix:** revoke explicitly on every existing function from `PUBLIC`, `anon` and `authenticated`, then grant one by one. For functions created later, two settings are needed, both for the role that creates them (`postgres` in the SQL editor):
  - `alter default privileges for role postgres revoke execute on functions from public;` **without** `in schema`. With `in schema` it has no effect (tried on 2026-12-27: `anon` could still call a new function).
  - `alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;` for the extra grants old Supabase projects add.
  - Every later migration still revokes on each function it creates, and a test creates a new function after the migrations and calls it as `anon`.
- **Also:** Move helpers to a `private` schema that the API does not expose. Use `search_path = ''` with full names, as the docs recommend.
- **Take care:** a policy that looks in another table needs the reader to have `select` on that table too. Reading `cars` fails without `select` on `bookings` (tested), and `profiles`, `booking_events`, `extra_work` and `service_records` have the same kind of policy. A policy that calls a function needs the reader to have `execute` on it. `anon` and `authenticated` therefore need `usage` on `private` and `execute` on the policy helpers only.

**4. Row level security. The holes are fixed in Batch 2.** It is on for all 15 tables (`logic.sql:290-304`). Assuming the tables are reachable:

| Role | Can read | Can change |
|---|---|---|
| Signed out | Brands, models, approved centers, **all** brands, services, prices and capacity windows including pending centers, all reviews with `customer_id` and `booking_id` | Nothing in tables. Through functions: forged events (problem 3) |
| Customer | The above, plus own profile, cars, bookings, events, extra work and records | Own profile (name, phone), cars, unverified records, **and may create a center** |
| Center | The above, plus own center, own bookings, and every customer and car that ever sent it a request | Own center, services, prices, capacity and blocks |
| Admin | Everything except extra work, service records and cars | Profiles, centers, brands and models |

Can someone read or change another person's cars, bookings or records? **No** (ran 23 Dec). Can someone make themselves admin? **No**: `schema.sql:57` accepts only `center` or `customer`, and the trigger blocks later changes. Can someone make themselves a center? **Yes, by design**, but it stays `pending` until approved.

Holes:

| Hole | Proof | Severity |
|---|---|---|
| A center can set `rating_avg` and `rating_count` | `logic.sql:28-34` leaves them out. Ran 23 Dec | High |
| A center can choose its own `monthly_fee_egp` when it is created | `logic.sql:22-27` does not reset it. Read | High (money) |
| A customer account can create a center | `logic.sql:322` checks the owner, not the role. Read | Medium |
| A customer can add an unverified record naming any center | `logic.sql:360-363` does not check `center_id`. The service book then shows that center's name (`History.tsx:151`), and the center can read it. Read | Medium |
| Everyone can read a center's plan, trial date and fee | `logic.sql:320` with `select *` in `supabase.ts:99`. Read | Medium |
| Pending centers' prices are public | `logic.sql:328,330`, `using (true)`. Read | Low |
| Review rows expose `customer_id` | `logic.sql:366`. Read | Low |
| A customer cannot read a suspended center, so stamps become "Added by owner" | `logic.sql:320`, `History.tsx:153`. Ran 23 Dec | High for trust |

**5. Deleting a car. Fixed in Batch 3.** What was wrong:
- `schema.sql:167` and `:211` delete bookings and records with the car. `supabase.ts:196` deletes with no check for open bookings. Ran 23 Dec: 8 bookings and 4 records became 0.
- **Also:** `schema.sql:39`, `:73`, `:166`, `:168` and `:230` chain from the sign-in account. Deleting a center owner deletes the center, all its bookings and other customers' reviews. Deleting a customer removes them from the center's history.
- **Fix:** archive, do not delete. `cars.archived_at` hides the car, and the cascades become `restrict`. A car with an open booking cannot be archived. The booking still shows "Removed car", as in the demo.

**6. Fake ratings. Fixed in Batches 2 and 4.** See the rating hole in 4. `create_booking` checks only that the caller owns the car (`logic.sql:112`), so a center account can book itself and review itself. Ran 23 Dec. The demo already refuses it (`local.ts:335`).
- **Fix:** customers only, and never at a center whose owner is the same person or has the same phone number. Ratings change only through the review trigger.
- **Cannot be fully prevented:** friends with separate accounts. The admin needs a way to hide a review.

**7. Completing at EGP 0. Fixed in Batch 4.** It was true in live only. `logic.sql:261-287` has no price check. Ran 23 Dec: 0, -500 and 99,999 on a 2,600 quote were all accepted. The demo refuses them (`local.ts:484`), and so does the live screen (`CenterBooking.tsx:144`), but a direct call gets past the screen.

**8. Rules only in the browser. Fixed in Batch 4,** and the last two rows (a suspended center, and the 90-day reset of the count) in Batch 5A.

| Rule | Live database before Batch 4 | Proof |
|---|---|---|
| Capacity on a new booking | Checked, with no lock. **Two people took the last spot in every one of 50 real races**, in each of three runs | `logic.sql:131-144`. Tested with two connections (`booking.race.ts`) |
| Capacity on a suggested or accepted time | Not checked | `logic.sql:216-220`, `:168-176`. Ran 23 Dec |
| One open booking per car, day and window | Not checked, no unique index | `schema.sql:185-186`. Ran 23 Dec |
| Window already started, or center closed for the day | Only past days are refused | `logic.sql:129` |
| Too far ahead | Accepts 10 years ahead | Ran 23 Dec |
| Request expiry | Works only if you add the scheduled job by hand. A late answer is still accepted | `logic.sql:207`. Ran 23 Dec |
| Status changes | Steps cannot be skipped, but two actions at once can overwrite each other. A center can accept a booking the customer just cancelled (tested with two connections). Completing twice is already safe: the second one fails | `logic.sql:207-211`, `:231-241`: read first, then update without checking again |
| Price changed since the customer saw it | Not checked. The price is stored on the booking, so a later price change does not affect it | `logic.sql:124-127`, `supabase.ts:207` |
| Final price at most quote + approved extras | Not checked | `logic.sql:276` |
| No-show only after the window | Not checked. Three false ones pause a customer everywhere | `logic.sql:235`. Ran 23 Dec |
| Suspended center | New bookings refused, but it can still answer requests, against your decision | `logic.sql:208`; same in `local.ts:442` |
| Paused customer | Pause ends after 90 days, but the count never resets. In the demo it never ends | `logic.sql:136`, `local.ts:346` |

**9. Cairo time. Fixed in Batch 4.** The demo was right already: `logic.ts:47-53`, tested in winter and summer. The live SQL uses `current_date` at `logic.sql:25`, `:129`, `:283` and `schema.sql:88`, which is normally UTC. Between midnight and 2:00 (3:00 in summer) in Cairo it is a day behind.
- Clock changes, calculated on this laptop: summer time starts on the last Friday of April at midnight (23:59 becomes 1:00) and ends on the last Thursday of October (23:59 becomes 23:00).
- **Fix:** one helper, `now() at time zone 'Africa/Cairo'`, compared with `day + time` in local time. No fixed +2 or +3 anywhere. `expires_at` stays an exact moment, so it is safe.
- Known small effect: on that October night, 23:00 to 24:00 happens twice. A center closing at 23:30 could look open again for 30 minutes. The demo does the same. I recommend accepting it.

**10. Demo only.** Fixed in Batch 3: the columns `address_ar`, `description_ar`, `includes_ar` and `title_ar`, the reviewer's first name, and keeping a removed car's bookings. Fixed in Batch 4: the parameters `expected_price_egp`, `mileage_confirmed` and the booking to leave out. Fixed in Batch 6: separate dashboard sign-ins. Section B has the full list. In neither mode: billing, support contact, password reset, account deletion, notifications.

**11. Separate live sign-ins. Fixed in Batch 6.** Before: `supabase.ts:47` creates one client with the default storage key, so the customer app, center dashboard and admin share one session. `signOut` with no options (`supabase.ts:87`) uses the `global` scope in the installed library (`GoTrueClient.js:3442`), so signing out on one device also ends the session on every other device.
- **Fix:** one client per area, with keys `sala7ny-auth-customer`, `-center` and `-admin`, chosen by `areaNow` in `product.ts`. Sign out with `scope: 'local'`.
- **Take care:** to match the demo, someone signing in on the "wrong" website form goes to their own side. Check the password with a temporary client that saves nothing, read the role, then give the session to the right client. Signing out the temporary client would end the session we just moved, so don't.
- **Built:** `src/lib/store/live.ts`. What it does beyond the fix above:
  - Only the area where the page was opened may read a sign-in from the address. The old session under the library's default name is removed and never used.
  - Signing out removes the session from the device first, then tells the server for at most 5 seconds. If that fails, the person reads that the device is signed out and that the server does not know yet.
  - The library ends a session after any refusal to renew it, also "too many requests" or a Wi-Fi sign-in page. Here only a refusal by the sign-in service itself counts.
  - When renewing fails, the library sends the call as if nobody were signed in, and lists come back empty. Here it is an error.
- **Known limit:** after a failed renewal the library waits up to 60 seconds before it asks again (`REFRESH_FAILURE_COOLDOWN_MS`). With an expired token, "Try again" can fail until then. Nobody is signed out.
- This separates sessions, not risk. All three still share one web origin. For stronger protection later, move admin to its own subdomain.

**12. Accounts. Fixed in Batch 7,** and CAPTCHA in Batch 9 (section L).

- **A link that signed somebody in.** The library was allowed to read a session from the address. A link such as `app.html?access_token=...`, made with somebody's own session, silently signed in whoever opened it, and also replaced who was signed in there. Now no client reads the address. `src/lib/link.ts` cleans it before anything else runs, and accepts only our own `?token_hash=...&type=email|recovery`. Such a link does nothing until a button is pressed.
- **Confirming an email:** customers come back to `app.html`, centers to `index.html`. These are two fixed addresses. "Send it again" waits 60 seconds.
- **Forgotten password:** on all three forms, with the same answer for every email. The link opens a session that only that page has. After the new password, every other session of the account ends on the server.
- **Changing the password** needs the current one. The app asks, and a setting makes the server ask too (section I, step 5). Without the setting, a copied session could change it.
- **Sign out on all devices:** on the account pages. An access token that was already given still works until it expires, 1 hour by default. The page says so.
- **Deleting a customer account:** `delete_my_account()` in migration 13, in one transaction, so it can never end half way:
  1. It locks the profile, then the cars, then the bookings. Everything that starts something new for a customer locks the profile first too.
  2. It checks the token: the password was typed at most 5 minutes ago (`amr`). A renewed older session does not pass.
  3. It refuses while a booking is open.
  4. The visits, stamps, cars and reviews move to a **new** profile called "Former customer". The old id is then nowhere.
  5. The old profile and the row in `auth.users` are really deleted, with the password and every session. No secret key and no Edge Function is needed.
- **A token of a deleted account** still looks valid for up to an hour. Every table has a policy "only with an account", and every function finds no profile. A test tries each one.
- **Centers** ask us, and an admin closes them (12c). **Admins** cannot be deleted in the app, and the database refuses to remove the last one.
- **Known limits:** in a review, a first name alone, a nickname or an address stays. A person cannot edit a review, so the page says to contact us first. Words that a center or an admin wrote stay. The count of missed visits stays with the former customer, so somebody who signs up again starts at 0.
- **Outside our tables:** Supabase's audit logs, the email provider's logs and backups can still hold an email or a number for a while. Ask the lawyer how long that may be (list in section J).

What happens to each column with personal text (`accounts.test.ts` has every text column of the database, so a new one must be added there on purpose):

| Column | After the deletion |
|---|---|
| `auth.users` (email, password, name and phone from the sign-up) and its sessions | Row deleted |
| `profiles.full_name` | "Former customer" |
| `profiles.phone` | Empty |
| `cars.plate`, `cars.nickname` | Empty |
| `bookings.customer_notes` | Empty |
| `booking_events.note` | Empty when the customer wrote it. Stays when the center or the system did |
| `service_records` that the customer added | Rows deleted |
| `service_records.notes` on a stamp, `bookings.center_note`, `extra_work.description` | Stay: written by the center |
| `reviews.reviewer_name` | "Former customer" |
| `reviews.comment` | Stays, with "…" in place of the whole name, email, mobile and plates |
| `admin_actions.note` | Stays: written by an admin |

**12b. Google sign-in for customers. Built in Batch 7B.** Off until `VITE_GOOGLE_SIGNIN=on`. The demo has no button.

- **The way back.** The library makes a secret (PKCE), and the app writes it down in this browser with the time, just before it goes to Google. When somebody comes back with a code, `src/lib/link.ts` takes that note away first, so it works once. The code counts only when the note is there and is at most 10 minutes old, and only in the customer app. Every other code or token is removed from the address and ignored. The code itself is good for 5 minutes and once (Docs), and only together with the secret.
- **A redirect, not a small window,** so a browser cannot block it as a popup. Before it leaves, the app asks the sign-in service if Google is on. With no connection the form stays and says so.
- **The role.** Whoever comes through Google becomes a customer, whatever the data says. A center or an admin sees the same page as with a password.
- **The name** comes from Google and can be changed. Our tables never get the photo. Supabase itself keeps what Google sent, which can include the link to the photo, in `auth.users` and `auth.identities`. It goes away with the account.
- **Somebody signed up with another person's email first (A4).** Read in Supabase's source (`external.go`, `linking.go`, and `RemoveUnconfirmedIdentities` in `user.go`): if the account was **never confirmed**, and Google says that the email is verified, Supabase removes the password and every other way in, and only then signs the owner in. **This needs "Confirm email" to be on.** With it off, every account counts as confirmed and the stranger's password goes on working. Migration 14 does the rest: the name, number and role that the stranger typed are thrown away too. An account that **was** confirmed keeps its password, because its owner proved the email.
- **The mobile number.** Asked once after the first sign-in, with "Later", and again when booking. `create_booking` refuses without one.
- **Deleting an account without a password:** Google again. `private.signed_in_now` accepts `password`, or `oauth` for an account that has Google, from the last 5 minutes. A link in an email, a code or a renewed session does not count. The app also checks that it is the same account.
- **Known limits:**
  - Google may not ask for its own password again. "Continue with Google again" proves a sign-in from the last minutes, not that a password was typed.
  - Picking another Google account while deleting changes nothing for the first one, but Supabase makes an empty account for the other one.
  - Reloading the delete page forgets the proof, so Google has to be asked again.
  - A customer can still remove the own number with a direct call to the API after booking. The app does not offer that, and the next booking is refused.

**Google and Apple inside the phone apps (not built).** The website way does not work there: Google does not allow its sign-in page inside the frame of an app (Docs).

| | iPhone | Android |
|---|---|---|
| Google | Google's own sign-in on the phone gives an ID token. The app passes it to `signInWithIdToken`. A separate client in Google Cloud, with the Bundle ID | The same, with a separate client that has the SHA-1 of the signing key |
| Apple | Apple's own sign-in on the phone, then `signInWithIdToken` | A redirect in the real browser of the phone, never inside the app frame |
| Supabase | All client IDs in one list with commas, the website's first. "Skip nonce check" only if the iPhone library cannot send one | The same list |

- Apple gives the name only the first time, so it has to be saved then. For the redirect, Apple's secret has to be made again every 6 months (Docs).
- Whether the App Store will ask for Apple sign-in next to Google: check Apple's rules before sending the app in (not verified).
- In the code, a second provider needs: its name in `Provider` (`store/types.ts`), its look in `ProviderButton.tsx`, its name in the list in `store/index.ts`, and its name in `signed_in_now` in a new migration. The phone apps change only `startWith` and `finishWith` in `live.ts`.

**12c. Closing a center. Built in Batch 7B.** `admin_close_center()`, in one transaction. It cannot be undone.

- Only for a suspended, rejected or pending center, and never while a car is in its workshop. The admin types the name of the center and the own password from the last 5 minutes.
- Requests and confirmed visits end without a missed visit. The customers read why. The admin sees their names and numbers.
- **No new status.** A new value of a type cannot be used in the transaction that adds it. `centers.closed_at` says it, the status stays as it was, and a constraint and a trigger refuse every later change except the rating. So it can never be approved again, not even in the SQL editor.
- The owner can sign up again with the same email, as a new center with a new trial.
- **Known limits:** a center's name, a note or a service text can contain a person's name. The app cannot know that, so it stays. If the owner's account also has bookings as a customer or is an admin, closing is refused and nothing changes.

What happens to the data of a closed center and its owner:

| Data | After closing |
|---|---|
| `auth.users` of the owner (email, password, Google, data from the sign-up) and every session | Row deleted |
| `profiles.full_name` of the owner | "Former owner", on a new id |
| `profiles.phone` of the owner | Deleted |
| The old id of the owner | Nowhere |
| Cars and own records of the owner, if there are any | Rows deleted |
| `centers.phone`, `whatsapp`, `address`, `address_ar`, `lat`, `lng` | Emptied. Moved to `closed_centers`, which only the admin can read |
| `centers.name`, `name_ar`, `area`, hours, closed days, rating | Stay. Only customers who have a booking or a stamp there, and the admin, can read them |
| `service_packages`, `package_prices`, `center_brands`, `capacity_windows`, `capacity_blocks` | Stay, readable only by the people who can still read the center |
| `bookings`, `booking_events`, `extra_work`, `service_records`, `reviews` | Stay, with the notes of the center |
| `center_billing`, `center_payments` | Stay, for the admin only |
| `admin_actions`, also the reasons an admin wrote | Stay, for the admin only |

**13. Notifications.** Built in Batch 8, see section K. Nothing is sent before an email provider is chosen. Before Batch 8: a center has 2 hours to answer but is told nothing, and an idle page does not refresh.

| Event | Who needs it | How urgent |
|---|---|---|
| New request | Center | **Critical**, it expires |
| Extra work waiting | Customer | **Critical**, the car is waiting |
| Accepted, declined, new time suggested, expired | Customer | High |
| Customer cancelled, accepted a new time, answered extra work | Center | High |
| Visit tomorrow | Customer | Medium |
| Center approved, rejected or suspended | Center | Medium |
| New center waiting | Admin | Medium |
| Trial or paid period ending | Center, admin | Medium |
| Service due, rate your visit | Customer | Low, later |

**Simplest first version:** (a) the open dashboard and booking page refresh every 30 seconds while visible; (b) an email for the "critical" and "high" rows. The database writes each message to an outbox table in the same transaction, and a scheduled function sends it. Phone push waits for Capacitor. Automatic WhatsApp needs a paid business API, so it waits.

**14. react-router. Fixed in Batch 9:** 7.18.8 is installed, and `npm audit` no longer names it. The table is about 6.30.6. One thing had changed: version 7 shows a new page a moment later, so signing out as an admin ended on the sign-in form instead of the home page. `useTransitions={false}` in `shell.tsx` keeps the old order.

| Advisory | Does it reach us? |
|---|---|
| Slow route matching ([GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87), high) | A bad link could freeze only the browser of the person who opens it. No server is involved |
| Open redirect in links ([GHSA-wrjc-x8rr-h8h6](https://github.com/advisories/GHSA-wrjc-x8rr-h8h6), moderate) | It needs an address supplied by an attacker. Every `Link` and `navigate` I found uses a fixed path or a database ID |
| Redirect with a tab character, and server rendering | Affect other modes. We use `HashRouter` (declarative mode) |

The `vite`, `vitest` and `tinypool` "critical" results affect development only. Until they are upgraded, run `dev:shared` only on a trusted Wi-Fi.

### 0.3 Problems that were not on your list

Batch 4 closed N1, N3, N4, N5, N8, N9, N11, N12, N16 and N17. Batch 5B closed N6 and N10.

| # | Problem | Proof | Severity | Fix |
|---|---|---|---|---|
| N1 | Changing a function's parameters creates a second copy. The old, unsafe copy would stay callable | Postgres behavior; affects `create_booking`, `complete_booking`, `window_capacity` | High, a trap in the fix | Drop the old version in the same migration. A test checks that each name exists once |
| N2 | Locking the rating columns in the current trigger would also block the real rating update | `schema.sql:239` updates `centers`, which fires `logic.sql:38` | High, a trap in the fix | A `security invoker` trigger that looks at the database role. Tests cover both sides: a direct change is refused, and a review still updates the rating |
| N3 | A suggested time never expires, so it holds the original spot forever, and it does not hold the new one | `logic.sql:218`, `local.ts:451` | Medium | J5 |
| N4 | A customer can cancel after the visit window ended and avoid a no-show | `logic.sql:153`, `local.ts:387` | Medium | Refuse after the window ends, in both modes, except when the center is suspended (F.3) |
| N5 | A center can accept a request after its time has passed | `logic.sql:210`, `local.ts:446` | Medium | A request expires at the earlier of the response time and the end of its window |
| N6 | The API returns at most 1,000 rows by default. The dashboard loads all bookings, so Results and Customers would be silently wrong for a busy center | `CenterLayout.tsx:25`, `supabase.ts:230`. Docs: `api.max_rows` | Medium | Count in the database; load open visits separately |
| N7 | Failed loads can look like real answers: admin totals show 0, and a profile error looks like "signed out" | `supabase.ts:271-278`, `:71` | Medium | Check every error |
| N8 | The database accepts bad center settings: response time of 0 or 30,000 hours, negative blocks (which add spots), any closed day | `schema.sql:84-85`, `:146` | Medium | Constraints |
| N9 | A customer can change a car's model after booking, and get the cheap model's price for another car | `logic.sql:340` | Medium | Refuse a model change while a booking is open |
| N10 | Saving a center takes 3 or more separate requests. If one fails, the center may have no capacity or no brands | `supabase.ts:119-142` | Medium | One function, all or nothing |
| N11 | One owner can have two centers, and then `myCenter` fails | `schema.sql:73`, `supabase.ts:116` | Low | Unique owner |
| N12 | No length limit on any text | All `text` columns | Low | Constraints |
| N13 | Supabase is deprecating the `anon` key in early 2027. The README tells you to use it | Docs: [API keys](https://supabase.com/docs/guides/getting-started/api-keys), `README.md:60` | Medium | Use the `sb_publishable_...` key. The variable name can stay |
| N14 | Free projects may be paused after 7 quiet days, and their backups cannot be downloaded | Docs: [production checklist](https://supabase.com/docs/guides/deployment/going-into-prod) | High at launch | J9 |
| N15 | **Fixed in Batch 2.** An admin could delete a brand by API, which also deleted centers' prices | `logic.sql:309`, `schema.sql:29,103,122` | Medium | Catalog changes by migration only |
| N16 | The demo does not check that a service is active and belongs to the chosen center | `local.ts:341`; the live SQL does (`logic.sql:126`) | Low | Add to the demo |
| N17 | The center's cancel note is overwritten by the customer's reason | `logic.sql:153` | Low | Keep it in the timeline only, as in the demo |

**N18, found in the review of Batch 5A. Fixed in Batch 5B (High).** The end of a visit was worked out from the center's opening hours of today. A center could shorten its hours to 08:00-08:30 during a visit day: the visit then counted as over, the center could mark a no-show, and the customer could no longer cancel. Now the end is saved on the booking, and the end of a suggested time when it is suggested. Changing hours, closed days or spots affects only new bookings and new suggestions.

### 0.4 Where the docs and the code disagree

| Document | Says | Code says |
|---|---|---|
| `README.md:64-67` | This SQL makes you admin | It changes nothing (1) |
| `README.md:74` | Triggers protect the rating | They do not (4) |
| `README.md:91` | `local.ts` has the same rules as the SQL | It is much stricter |
| `README.md`, Brand | Body font is IBM Plex Sans Arabic | `AGENTS.md` and the app use Alexandria |
| `README.md`, code map | `pages/SignIn.tsx` | `src/components/SignIn.tsx` |
| `README.md`, rules | 3 no-shows in 90 days | The count never resets, so 3 misses over years also pause |
| `FEATURES.md` | Demo accepts past windows, duplicates, price 0 and early no-shows; `updateProfile` is unused | All fixed in the demo since. Its line numbers for `src/` are old |
| `SHARED-REQUESTS.md` | Overnight cars disappear from Today; closed days cannot be reopened; no second suggestion | Fixed: `Today.tsx:30`, `Schedule.tsx:10`, `shared.tsx:128`. The 7-day Schedule still hides older visits |
| `DB-FOLLOWUPS.md` | Screens can only ask for a range of days | `centerBookings` works without dates, and `CenterLayout.tsx:25` uses it that way |
| `admin.ts:27,69` | A suspended center can still answer open requests | Your decision says it cannot. The text must change |

---

## B. Demo and live, function by function

After Batch 5B, all 56 functions of the live store were run through the real API layer (PostgREST 14.18) on this laptop, by the right person and by the wrong one (`npm run test:api`). Only the sign-in service was a stand-in. **Nothing has been tested on a real Supabase project.** "Works" and "Different" below compare live with the demo.

| Function | Demo | Live | What differs |
|---|---|---|---|
| `currentUser` | Works | Works | A failed load is now an error with "Try again" |
| `signedInElsewhere` | Works | Works | Fixed in Batch 6 |
| `signIn` | Works | Works | Fixed in Batch 6. Each area has its own |
| `signUp` | Works | Different | A bad name or phone is saved empty or shortened, where the demo refuses it (the form checks first). With an email that already has an account, live says "Check your email" to everybody, so nobody can find out |
| `signOut` | Works | Works | Fixed in Batch 6. One area on one device, also without a connection. "Sign out on all devices" is a button of its own since Batch 7 |
| `personas`, `signInAs`, `resetDemo`, `demoId` | Works | Not needed | Demo only, by design |
| `updateProfile` | Works | Works | |
| `listCenters` | Works | Works | |
| `getCenter` | Different | Works | Demo shows pending and suspended centers to everyone. Live shows them to the owner, the admin and past customers |
| `myCenter` | Works | Works | One center per owner |
| `saveCenter` | Works | Works | All or nothing since Batch 5B, brands included. The form is always sent whole. `address_ar` can be set only in the SQL editor, because the form has no field for it |
| `centerNumbers`, `centerOpenBookings`, `payments`, `support` | Works | Works | New in Batch 5B. `setCenterBrands` is gone: brands are saved with the center |
| `recordPayment`, `voidPayment`, `setPlan`, `setSupport` | Works | Works | New in Batch 5B, for the admin. `setSupport` saves both numbers since Batch 7B |
| `closeCenter` | Works | Works | New in Batch 7B, for the admin, the same rules |
| `centerReviews` | Works | Works | First name only, in both |
| `listPackages` | Works | Works | |
| `savePackage` | Works | Works | |
| `deletePackage` | Works | Works | Archives, in both |
| `savePrice` | Works | Works | |
| `deletePrice` | Works | Works | |
| `listWindows` | Works | Works | |
| `saveWindow` | Works | Works | 0 to 100 |
| `freeSpots` (was `capacity`) | Works | Works | One request for a range of up to 31 days |
| `listBlocks`, `removeBlock` | Works | Works | |
| `addBlock` | Works | Works | Only spots that are free. Closing a whole day is always possible |
| `myCars` | Works | Works | |
| `saveCar` | Works | Works | |
| `deleteCar` | Works | Works | Archives, in both. A request past its deadline does not count |
| `carRecords` | Works | Works | |
| `addManualRecord` | Works | Works | |
| `createBooking` | Works | Works | Same checks, in the same order |
| `myBookings` | Works | Works |  |
| `getBooking` | Works | Works |  |
| `cancelBooking` | Works | Works | |
| `confirmAttendance` | Works | Works | |
| `acceptProposal` | Works | Works | |
| `decideExtra` | Works | Works | |
| `addReview` | Works | Works | |
| `centerBookings` | Works | Works | Always for a range of days. Long lists are fetched 1,000 rows at a time, until all are there |
| `centerRespond` | Works | Works | A suspended center is refused, in both |
| `advanceBooking` | Works | Works | |
| `requestExtra` | Works | Works | |
| `completeBooking` | Works | Works | |
| `centerCustomers` | Works | Works | Counted in the database |
| `allCenters` | Works | Different | Sorted differently; the screen groups them anyway |
| `setCenterStatus` | Works | Works | By function, with a reason. Suspending closes open requests, and approving again closes visits that passed |
| `blockedVisits`, `findCustomer`, `clearNoShows`, `allReviews`, `hideReview` | Works | Works | New in Batch 5A, for the admin. The demo's `findCustomer` also takes the whole `02 0000` number of a demo person |
| `platformStats` | Works | Works | By function since Batch 5A. A failed count is an error, not 0 |
| `deleteAccount` | Works | Works | New in Batch 7, the same rules. In the demo nothing is sent anywhere, so it only asks for the password again. Since Batch 7B, live also takes Google again |
| `resendConfirm`, `sendReset`, `openLink`, `setNewPassword`, `closeReset`, `changePassword`, `signOutEverywhere`, `signedInHere` | Not there | Works | New in Batch 7. The demo has no emails and no real passwords, and says so |
| `startWith`, `finishWith`, `shownAgain`, `closeShown` | Not there | Works | New in Batch 7B: Google. The demo hides the button |

---

## C. Target database

Only changes are listed. Everything else stays as in `schema.sql`.

### Existing tables

| Table | New or changed columns | Constraints and relations |
|---|---|---|
| `profiles` | `deleted_at timestamptz`, `account_id` **(built in 13)** | Phone is null, an Egyptian mobile, or unchanged from before. Name 1 to 80 characters. The cascade from `auth.users` is removed. `account_id` is worked out by the database: the id, or empty for a former customer. The link to `auth.users` is on it |
| `centers` | `address_ar`, and `closed_at` **(built in 14)** | `unique (owner_id)`; owner `on delete restrict`; `response_hours` 1 to 24; closed days within 0 to 6; latitude and longitude ranges; WhatsApp must be a mobile; phone may be a landline; text lengths. `plan`, `trial_ends_at` and `monthly_fee_egp` moved to `center_billing` (removed in 12) |
| `center_brands`, `car_models`, `package_prices` | `package_prices.includes_ar` | Brand and model links become `restrict`; intervals above 0 or null; price at most 1,000,000 |
| `service_packages` | `description_ar`, `archived_at` | `duration_min` above 0; name not blank |
| `capacity_windows` | | `slots` 0 to 100 |
| `capacity_blocks` | | `slots` 1 to 100 for one window, 0 for a whole day |
| `cars` | `archived_at` | `current_mileage` 0 to 2,000,000; year from 1980 to next year (checked in a function, because "next year" moves) |
| `bookings` | `service_name`, `service_name_ar`, `completed_at`, and from 09 `ends_at`, `proposed_ends_at`, `confirmed_at`, `confirmed_by` | Car, center, customer and service all `restrict`; quote above 0; final price above 0 or null; suggested day and window are both set or both empty |
| `booking_events` | | Booking `restrict`; note length |
| `extra_work` | | Description not blank; booking `restrict` |
| `service_records` | `title_ar`, `center_name`, `center_name_ar` | Car and center `restrict`; unverified means no center and no booking; verified means both |
| `reviews` | `reviewer_name` (first name, copied when written), `hidden_at` | Customer, center and booking `restrict`; comment length |

`service_name` and `center_name` are copies taken at the time. The service book must stay true after a center renames a service.

**Built in 05:** `address_ar`, `includes_ar`, `description_ar`, `title_ar`, both `archived_at`, and the saved names on bookings, records and reviews. `title` and `title_ar` on a stamp are the service as it was booked; `center_name` is the center on the day it finished. A row whose name is not known stays empty, and the app shows the current name.

**Built in 06 and 07:** every constraint in the table above, and `bookings.completed_at`. One difference: the check on a stamp is "a record that is not verified has no center and no booking". It does not say that a verified one always has both, because before 05 deleting a center emptied that link, and nobody could repair such a row.

**Moved to the migration that first uses them:** `reviews.hidden_at` (08, built), `profiles.deleted_at` (13, built). `centers.status_changed_at` was dropped from the plan: `admin_actions` already says when, and `centers` is public. An empty column that nothing fills would only mislead. 13 also changes `reviews.reviewer_name`, as J12 asks.

**What a delete does, for every link in the database** (`history.test.ts` compares the whole list, so a new link must be added there on purpose):

| Link | Before 05 | Now |
|---|---|---|
| `profiles.account_id` → `auth.users` (until 13: `profiles.id`) | Deletes too | Refused. Only `delete_my_account()` deletes a sign-in, after it has moved everything |
| `centers.owner_id`, `cars.owner_id` → `profiles` | Deletes too | Refused |
| `bookings.customer_id` → `profiles` | Deletes too | Refused |
| `bookings.car_id` → `cars` | Deletes too | Refused |
| `bookings.center_id` → `centers` | Deletes too | Refused |
| `bookings.package_id` → `service_packages` | Refused | Refused |
| `booking_events.booking_id`, `extra_work.booking_id` → `bookings` | Deletes too | Refused |
| `service_records.car_id` → `cars` | Deletes too | Refused |
| `service_records.booking_id` → `bookings` | Empties the link | Refused |
| `service_records.center_id` → `centers` | Empties the link | Refused |
| `reviews.booking_id`, `.center_id`, `.customer_id` → `bookings`, `centers`, `profiles` | Deletes too | Refused |
| `cars.car_model_id` → `car_models` | Refused | Refused |
| `car_models.brand_id`, `center_brands.brand_id` → `brands` | Deletes too | Refused |
| `package_prices.car_model_id` → `car_models` | Deletes too | Refused |
| `center_billing.center_id` → `centers` | | Deletes too. A center with one payment is refused |
| `center_payments.center_id` → `centers`, `.recorded_by`, `.voided_by` → `profiles`, `app_settings.updated_by` → `profiles` | | Refused |
| `center_brands`, `service_packages`, `capacity_windows`, `capacity_blocks` `.center_id` → `centers` | Deletes too | Deletes too. Settings only, and a center with one booking is refused |
| `package_prices.package_id` → `service_packages` | Deletes too | Deletes too. Prices only, and a service with one booking is refused |

The last two rows matter only in the SQL editor: nobody can delete a center or a service through the API.

### New tables

| Table | Columns | Notes |
|---|---|---|
| `center_billing` **(built in 10)** | `center_id` primary key, `plan`, `trial_ends_on`, `monthly_fee_egp` | One row per center, made when the center is created. No `paid_until`: it is worked out from the payments. The trial is empty until the first approval |
| `center_payments` **(built in 10)** | `id`, `center_id`, `amount_egp`, `paid_on`, `covers_from`, `covers_to`, `method`, `reference`, `note`, `recorded_by`, `created_at`, `voided_at`, `voided_by`, `void_reason` | Never edited or deleted. A mistake is voided. The form makes the `id`, so a double click is the same payment |
| `app_settings` **(built in 10)** | `id` (always one row), `support_whatsapp`, `support_phone` (from 14), `updated_at`, `updated_by` | WhatsApp must be an Egyptian mobile, or empty. The number to call can also be a landline or a short number such as 19xxx |
| `closed_centers` **(built in 14)** | `center_id` primary key, `closed_at`, `phone`, `whatsapp`, `address`, `address_ar`, `lat`, `lng` | How to reach a closed center, for the admin only. Written only by `admin_close_center`. Center `restrict` |
| `admin_actions` **(built in 08)** | `id`, `admin_id`, `action`, `target_id`, `note`, `created_at` | Who approved, rejected, suspended, cleared missed visits, or hid or showed a review, and why. Later also who recorded or voided a payment |
| `private.messages` **(built in 16)** | `id`, `kind`, `channel` (email, later push), `account_id`, `booking_id`, `extra_id`, `center_id`, `about_day`, `once`, `urgent`, `useful_until`, `next_try_at`, `status`, `attempts`, `lease`, `lease_until`, `problem` (a code), `created_at`, `done_at` | Outbox. Ids only. Written by triggers and jobs. `account_id` has no foreign key on purpose: it would make a booking and a deletion wait for each other. A trigger on `profiles` deletes the messages of a person who is gone |
| `private.sender` **(built in 16)** | One row: `url`, `ticket` (a fingerprint), `ticket_until`, `started_at`, `answered_at` | How the function is started |
| `private.job_days` **(built in 15)** | `job`, `day` | The last day a daily job did its work |

Do not add a second link between `bookings` and `profiles` (such as `cancelled_by`). `supabase.ts:11-12` loads `customer:profiles(*)`, and the API refuses that when two links exist.

### Indexes

| Index | Why |
|---|---|
| `bookings (car_id, day, win)`, **unique** where status is requested, confirmed, arrived or in_progress | Two duplicate requests cannot both succeed |
| `bookings (center_id, day, win)` where the status is open | Fast capacity count |
| `bookings (center_id, status)`, `bookings (expires_at)` where requested | Open visits, expiry job |
| `cars (owner_id)`, `extra_work (booking_id)`, `booking_events (booking_id)`, `service_records (car_id)`, `reviews (center_id)`, `capacity_blocks (center_id, day)`, `center_payments (center_id)` | Links used by policies and pages; none has an index today |
| `private.messages (urgent, id)` where waiting or sending | Sending job |

---

## D. Permissions

**This is the final state, after migration 17.** Everything in the column "Admin" needs the second step (`aal2`), except reading the own profile. What holds now is written out, column by column, in `tests/db/permissions.test.ts`. Admins use the same database role as everyone else (`authenticated`), so a column that customers cannot change by grant cannot be changed by an admin either. Until a function exists for something, the app needs the direct write. F.1 says what is open in between.

R = read, I = add, U = change, D = delete, **F** = only through a function, — = nothing. "Own" is checked by row level security. Nobody has direct delete unless it is shown.

| Table | Signed out | Customer | Center | Admin |
|---|---|---|---|---|
| `brands`, `car_models` | R | R | R | R (changes by migration only) |
| `profiles` | — | R own, U own name and phone | R/U own. Customers of a booking: only through `visit_details` (F.4) | R own. Customers: only through functions |
| `centers` | R approved | R approved, or where they have a booking or record | R own; add and save by F | R; status by F |
| `center_brands`, `capacity_windows` | R approved | R visible centers | R own; brands by F, windows I/U own | R |
| `service_packages`, `package_prices` | R approved | R visible centers | R/I/U own; D own prices; archive a service by F | R |
| `capacity_blocks` | — | — | R/I/D own | R |
| `cars` | — | R own; I/U own listed columns; archive by F | — (only through `visit_details`) | — |
| `bookings`, `booking_events` | — | R own; changes by F | R own center's; changes by F | R |
| `extra_work` | — | R own; answer by F | R own center's; add by F | R |
| `service_records` | — | R own; I own, unverified, no center | R own center's; add by F | R |
| `reviews` | By F: rating, text, date (first name from 05) | R own; others' and own changes by F | R own center's; others' by F | R; hide by F |
| `center_billing`, `center_payments` | — | — | Own, through `center_plans` and `billing_payments` | R by F; changes by F |
| `app_settings` | R numbers | R numbers | R numbers | R numbers; change by F |
| `closed_centers` | — | — | — | R |
| `admin_actions` | — | — | — | R |
| `private.messages`, `private.sender`, `private.job_days` | — | — | — | Four numbers, by `admin_messages` |

Functions:

| Function | Signed out | Customer | Center | Admin |
|---|---|---|---|---|
| `center_reviews` | Yes | Yes | Yes | Yes |
| `center_plans` | — | Nothing | Own | All |
| `billing_payments` | — | Nothing | Own, without our note, the void reason and who recorded it | All |
| `center_reasons` | — | Nothing | Own | All |
| `visit_details` (F.4) | — | Nothing | Own center's bookings, when shown | Blocked visits only |
| `free_spots` (range of days, optional booking to leave out) | — | Yes | Yes | Yes |
| `create_booking`, `cancel_booking`, `confirm_attendance`, `accept_proposal`, `decide_extra_work`, `add_review`, `archive_car` | — | Yes, own | — | — |
| `create_center`, `save_center`, `archive_service`, `center_respond`, `advance_booking`, `request_extra_work`, `complete_booking`, `center_customers`, `center_numbers` | — | — | Yes, own | — |
| `admin_set_center_status`, `admin_record_payment`, `admin_void_payment`, `admin_set_plan`, `admin_set_support`, `admin_hide_review`, `admin_clear_no_shows`, `admin_find_customer`, `admin_messages`, `platform_stats` | — | — | — | Yes |
| `admin_close_center` **(built in 14)** | — | — | — | Yes, with a password from the last 5 minutes |
| `delete_my_account` **(built in 13)** | — | Yes, own, with a password or Google from the last 5 minutes | — | — |
| `private.*` (events, expiry, `make_admin`) | — | — | — | — (SQL editor and scheduled jobs only) |

**Why reviews go through a function:** `review:reviews(id)` in `BOOKING_SELECT` joins on `booking_id`, so the reader needs that column. Hiding it by grant would break every booking page. So only the two sides of a booking and the admin read the table, and `center_reviews()` gives everyone else the safe part.

`service_role` (the secret key) has no right on any table since 16. It can call three functions, and nothing else: `take_messages`, `message_to_send` and `message_done`. A later job that needs more gets it in its own migration.

The API has one database role for all signed-in people (`authenticated`). Customer, center and admin are therefore checked inside each function, not by grants.

---

## E. Who enforces each rule

"Database" = a constraint, index, grant or policy that holds even if a function has a bug. The browser repeats rules only to show a helpful message early.

| Rule | Enforced by |
|---|---|
| Nobody changes a role, rating, fee, plan, status or no-show count | Database (column grants + trigger) |
| People see only their own data | Database (policies) |
| One open booking per car, day and window | Database (unique index) |
| Capacity, and two people taking the last spot | Function, with a lock on that center, day and window |
| Allowed status changes | Function, with the booking row locked and checked again |
| Customers only; no booking your own center | Function |
| Center approved; brand and service match | Function, with the center row locked against a suspension at the same moment |
| Quote = the price the customer saw | Function (`expected_price`, required) |
| Quote never changes after booking | Database (no update grant) + functions never write it |
| Final price above 0 | Database (constraint) |
| Final price at most quote + approved extras; no waiting extras | Function |
| Mileage required; a lower one confirmed, then used | Function |
| Window not started; at most 30 days ahead | Function, Cairo time |
| The end of an agreed visit (09) | Saved when the booking or the suggestion is made. No later setting of the center changes it |
| A center that accepts less than 2 hours before the visit ends cannot mark a no-show (09). Not when the customer accepted a suggested time | Function, with the saved moment of the answer |
| No-show from the end of the window until the end of the 3rd full day after the visit; no cancelling in that time. Never both at once | Function, Cairo time |
| Requests expire | Function refuses late answers + scheduled job marks them |
| Time to answer a request (J14, J15) | Function: only opening hours count, in Cairo time. Fixed when the request is sent, never past the end of its window. No time left to answer: the booking is refused |
| Time to answer a suggested time (J16) | Function: 24 hours, or until that time can no longer be picked. Both spots are held until then |
| Closing a visit that the center never marked (J17) | Function: from 3 full days after the visit day, without a missed visit |
| Pause after 3 missed visits | Function: for 90 days after the last one. After that the count starts again at 0, without a job: the next missed visit makes it 1 |
| Suspended center: no answers; may finish cars in the workshop | Function, with the center row locked first |
| A center sees a customer and a car only for open, completed and missed visits (J6) | Database (nobody else can read `profiles` and `cars`) + one function that gives 7 facts |
| Every admin change is recorded, with a reason | Function, in the same transaction. Database: no grant to write, change or delete a line |
| Payments: only the admin, never edited or deleted, no two for the same days | Database (no grants, and a trigger that also stops the SQL editor) + function, with the center's billing row locked |
| The free trial starts once, at the first approval | Function |
| Stamped records come only from a completed visit | Database (constraint + grants) |
| Phone, name, duration and length checks | Database (constraints) + browser message |
| Number of open requests per customer | Function (J7) |
| Arabic digits, field focus, the "price changed" question | Browser |

**How the last spot is protected.** Every function takes locks in one order, so two actions cannot block each other forever: the customer's profile row, center row, billing row, car row, service row, booking row, then the slot (`pg_advisory_xact_lock` on center + day + window). The profile row comes first because two requests sent at once must not pass the limits in J7. The top of migration 07 says which function takes which. It counts free spots only after it holds the slot. The second person waits a moment, then gets "That window is full". A request past its deadline no longer counts, even before the job marks it.

**Two copies of the rules.** SQL cannot use `logic.ts`, so the rules exist twice. One shared list (times, deadlines, prices, mileage, phones, status changes, payments) is tested against both, in `rules.test.ts`. The error texts must be identical, and `tests/unit/errors.test.ts` already fails when a new SQL message has no translation.

---

## F. New migrations

### F.1 Direct writes the app makes today, and what replaces them

Every direct write in `supabase.ts`, checked one by one. Rule: **after every batch, the customer, center and admin pages must still work in live mode.** A migration that removes a grant and the `supabase.ts` change that stops needing it always ship in the same batch.

| Direct write | Line | Migration 04 grants | In between | Final replacement |
|---|---|---|---|---|
| `setCenterStatus` | 267 | **Nothing.** `admin_set_center_status` arrives in 04 in a safe, simple version: admin only, changes the status only | It does not close open requests yet, so a suspended center can still answer until 08, as today | 08 replaces the body and keeps the parameters |
| `saveCenter`, new | 126 | Insert on `owner_id` and the profile columns. Not status, plan, trial, fee or rating. The policy also requires a center account | Works. Still several separate requests (N10) | `create_center` in 11, and the grant is removed **(built)** |
| `saveCenter`, edit | 124 | Update on the profile columns | Works, after `supabase.ts` stops sending `id` | `save_center` in 11, and the grant is removed **(built)** |
| First capacity windows | 132 | Insert, own center | Works | `create_center` in 11 **(built)** |
| `setCenterBrands` | 139-140 | Insert and delete, own center | Works. Not all-or-nothing yet | `create_center` and `save_center` in 11, and the grants are removed **(built)** |
| `savePackage` | 154 | Insert, and update on the service columns | Works, after the "add or edit" call is split in two. That also stops a deleted service coming back | Stays direct |
| `deletePackage` | 157 | None since 05 | By function | Built in Batch 3: `archive_service`, and the grant is removed |
| `savePrice`, `deletePrice` | 159, 163 | Insert, update, delete, own center. Also on the key columns, as below | Works | Stays direct |
| `saveWindow` | 172 | Insert and update, own center. Also on the key columns, because "add or edit" writes those too | Works | Stays direct |
| `addBlock`, `removeBlock` | 183-184 | Insert and delete, own center | Works | Stays direct |
| `saveCar` | 193 | Insert, and update on the car columns | Works, after the call is split in two | Stays direct. 07 refuses a model change during an open booking |
| `deleteCar` | 196 | None since 05 | By function | Built in Batch 3: `archive_car`, and the grant is removed |
| `addManualRecord` | 202 | Insert on the record columns, unverified, no center | Works | Stays direct. 05 added `title_ar`, and refuses a removed car |
| `updateProfile` | 92 | Update on `full_name` and `phone` | Works | Stays direct. 06 checks the values |

- **Why calls are split:** an "add or edit" call (`upsert`) updates every column it sends, including `id` and `owner_id`. Column grants refuse that.
- **Removed at once in 04, because no page uses them:** admin writes to `profiles`, `brands` and `car_models`.
- **New columns need new grants:** 05 also grants reading and writing the Arabic columns it adds. Nobody may write `archived_at` or a saved name, and the policies refuse it too.
- **The admin's direct reads** (all centers, services, prices, and the totals) stay allowed by policy.

### F.2 Hiding plan, trial and fee between 04 and 12

The columns stayed in `centers` until 12, and row rules cannot hide a column. So 04 hid them like this:

1. 04 removes reading of the whole `centers` table and grants reading of the public columns only. `plan`, `trial_ends_at` and `monthly_fee_egp` are not granted to anyone.
2. `select *` then fails for everyone (tried on 2026-12-27). In the same batch, `supabase.ts` lists the columns by name in all six places: `listCenters` (twice), `getCenter`, `myCenter`, `allCenters`, and **`centers(*)` inside `BOOKING_SELECT`**, which customers use.
3. 04 adds `center_plans()`. It returns the three values for the caller's own center, or for all centers to an admin. `myCenter` and `allCenters` add them, so the Plan and Admin pages keep working.
4. 10 changes `center_plans()` to read `center_billing`, and adds the paid-until date, which is worked out from the payments.
5. 12 removes the columns, after it has compared both copies. On an empty project all files run together before launch.

**Built as planned.** Tests: signed out, customer and another center cannot read the three columns, directly or through a booking. The owner and the admin can.

### F.3 Suspended centers

**Built in Batch 5A.** Allowed changes: pending to approved or rejected, rejected to approved, approved to suspended, suspended to approved. Everything else is refused. Rejecting and suspending need a reason.

**The reason is not a column of `centers`,** because those columns are public, also through `centers(...)` in a booking. It is the note of the line in `admin_actions`, and `center_reasons()` gives it to the owner and the admin only.

| Moment | Rule | Migration |
|---|---|---|
| Center is suspended | All open requests close, **including those with a suggested time**, with the note "The center is no longer available" | 08 |
| Confirmed visit, car not arrived | The center can mark neither "arrived" nor "no-show" | 08 |
| Car already in the workshop | Start, extra work and completing still work | 08 |
| Customer with a blocked visit | Sees that the center is unavailable. Can cancel at any time, even after the visit window, and book elsewhere. Never counts as a missed visit | 08 |
| Nobody cancels a blocked visit | A daily job closes it once its day has passed, without a penalty | 14 |
| Center is approved again | Future visits continue. Visits whose window passed during the suspension are closed first, so the center cannot mark them as no-shows later | 08 |

The customer cancels first and then books, because one car can have only one open booking for the same day and window.

| Text | English | Arabic |
|---|---|---|
| Blocked visit | This center isn’t available on Sala7ny right now, so your visit can’t go ahead. Cancel it and book another center. It won’t count as a missed visit. | المركز ده مش متاح على صلّحني دلوقتي، وزيارتك مش هتتم. الغيها واحجز في مركز تاني، ومش هتتحسب عليك زيارة فايتة. |
| Closed request | This center is no longer available. Book another center. | المركز ده مبقاش متاح. احجز في مركز تاني. |

The question the admin sees before suspending says this.

### F.4 When a customer or car is hidden from a center (J6)

**Built in Batch 5A.** Nobody but the owner reads a row of `profiles` or `cars`. A center gets these facts, and only these, from `visit_details`, for each booking it may see:

- **Customer:** full name, mobile number, missed visits that still count
- **Car:** model, year, plate, mileage. Of a removed car only that it was removed

Everything else is refused: email, nickname of the car, other cars, account dates, when the last missed visit was. The rule is per booking: a completed visit does not open the details of a request that was declined. An overdue request counts as closed at once. The admin gets the same facts for blocked visits only.

The store says **why** a car is empty: `visit_details` came back empty means **hidden**, and `archived_at` means **removed**.

| Text | English | Arabic |
|---|---|---|
| Instead of the car | Car details hidden | بيانات العربية مخفية |
| Instead of the customer | Customer details hidden | بيانات العميل مخفية |
| Explanation on the booking page | You can see these only for open bookings, completed visits and missed visits. | بتظهر بس في الحجوزات المفتوحة والزيارات اللي تمت أو اللي العميل محضرهاش. |

The call and WhatsApp buttons disappear too. The demo has the same rule. **Limit:** a note in which the customer typed a phone number stays readable, because it is part of the booking.

### F.5 The files

Rules for all: never edit files `…0001` to `…0003`. Each file runs as one transaction. "Undo" means a file written with it and tested. It is kept in `supabase/undo/`, outside the migrations, so nobody runs it by mistake. File names start with the build date; the numbers below show the order. The undo of 04 always restores the older, open grants, because the older app needs them.

| # | Name | Purpose | Risk | Undo | Data loss? |
|---|---|---|---|---|---|
| 04 | `access` **(built)** | Revoke all, then grant what F.1 lists; close functions, now and for later ones; `private` schema; `security invoker` triggers; `make_admin`; simple `admin_set_center_status`; hide plan, trial and fee, with `center_plans` (F.2); fix the rating, fee and record holes | A missing grant breaks a page. Tested for every direct write in F.1 | Restore the old grants and policies | No |
| 05 | `keep_history` | Archive columns; cascades become `restrict`; Arabic and snapshot columns, filled from current data; `archive_car`, `archive_service`; removes the delete grants on cars and services | Deletes that worked now fail on purpose. **Built.** It also updates `create_booking`, `complete_booking`, `add_review` and `center_reviews`, with the same parameters | Restores the old links, functions and grants; keeps the new columns. Removed cars and deleted services come back, later visits have no saved names, and deleting erases history again | No. It stops data loss |
| 06 | `checks` **(built)** | Constraints and indexes, and a sign-up trigger that never fails because of what someone typed (it cannot wait for 13, because a new constraint would block sign-ups) | Stops and lists the rows when old rows break a rule. It never changes or deletes them | Drop them | No |
| 07 | `booking_rules` **(built)** | Cairo helper, slot rules, `free_spots`, every booking function rewritten. **Drops the old versions** (N1) | Highest. The live store must change in the same release | Recreate the old functions. Not advised, it brings the holes back | No |
| 08 | `center_status` **(built)** | The two holes of the review, suspension rules (F.3), no-show reset, hiding customers and cars (F.4), `admin_find_customer`, `admin_clear_no_shows`, `admin_hide_review`, `admin_actions`. Also `platform_stats`, moved forward from 11, because an admin can no longer count `profiles` | Suspending also closes open requests (J3), and so does running the file, for centers that are not approved. The live store must change in the same release | Restores the old functions and policies. Closed requests stay closed, `admin_actions` stays but nobody can read it, and hidden reviews are public again | No rows lost; statuses change |
| 09 | `agreed_times` **(built)** | Saves the end of the visit, the end of a suggested time, and when and by whom a booking was confirmed. Every rule about an existing booking reads those. The 2-hour rule | Existing bookings get the end from the hours of the day it runs. The live store must change in the same release | Restores the old functions and removes the columns. The hole is open again | The saved ends and confirmation times. Running 09 again works them out from the hours of that day |
| 10 | `billing_and_settings` **(built)** | `center_billing`, `center_payments`, `app_settings` and their functions. **Copies** plan, trial and fee. The first approval starts the trial | Two copies until 12. A trigger keeps them the same | Drops the new tables. **Refuses while there is any payment, also a voided one** | The support number, and which center was never approved |
| 11 | `reports` **(built)** | `center_customers`, `center_numbers`, `create_center`, `save_center`; removes the direct grants and policies they replace | The live store must change in the same release | Restores the grants and policies | No |
| 12 | `cleanup` **(built)** | Removes plan, trial and fee from `centers`, and changes `guard_center` first, which still named them | Compares both copies, and looks for the names in every function. Stops with a list on any difference, and changes nothing | Adds the columns back and copies from `center_billing` | No |
| 13 | `accounts` **(built)** | `delete_my_account`, `deleted_at`, `account_id`, a policy "only with an account" on every table, the profile lock in every function that starts something for a customer, the last admin stays, a safer sign-up trigger | An error in the sign-up trigger blocks all sign-ups. It never raises an error; bad input becomes empty. The live store must change in the same release | Restores the old functions, policies and links | Deleting an account is permanent, on purpose. The undo cannot bring anybody back, and the former customers stay |
| 14 | `google_support_closing` **(built)** | A customer from Google, the mobile number in `create_booking`, `signed_in_now` with Google, `support_phone`, `closed_at`, `closed_centers`, `admin_close_center`, a car added while the account is deleted | It changes the sign-up trigger, which never raises an error. `admin_set_support` has new parameters, so the live store must change in the same release | Restores the old functions. **Keeps `closed_centers` while it has rows**, and running 14 again uses them | The number for calls. A closed center stays closed: its owner cannot come back. After the undo nothing stops an admin from approving it, so don't |
| 15 | `jobs` **(built)** | Expire requests every 5 minutes. Once a day, from 3:30 in Cairo: close past blocked visits, clean the log of `pg_cron`. The number of a customer stays while a booking is open | Without `pg_cron` it runs, schedules nothing and says so | Takes the jobs away and restores the old check of the number | No |
| 16 | `messages` **(built)** | The outbox and its triggers, the reminders, `take_messages`, `message_to_send` and `message_done` for the function, `admin_messages`, the language of a person | A mistake in a trigger is caught, so a booking goes on. Publish the app of the same version with it | Drops all of it and gives the old reading rights back | Messages that wait, and the language of each person |
| 17 | `two_step` **(built)** | `private.is_admin()` also needs the 6 digits (`aal2`). `message_done` knows `held`: a try that failed because of us does not count | Without the app of the same version admins see an empty page. An admin without a phone sees nothing until the setup is done | Restores both functions, and removes the column `held` | How often a message was held back. Nothing else |

**What differs from the first plan (Batch 8):**

- The outbox is `private.messages`, not `public.notifications`. The API does not show that schema, so there is nothing to close and nothing to forget. The admin gets four numbers from `admin_messages`, and cannot read messages.
- No payload. Only ids are saved, and the words and the address are read in the moment of sending.
- Missed visits are not reset by a job. The rules already count 90 days by themselves.
- The function is not started with a secret key from Vault, as Supabase's page shows. That page warns that anybody who can sign in to the database can read the key while the request waits. The database makes a ticket for one use instead.
- 16 also takes the reading rights on seven tables away from the secret key, which 04 had given for this job. It needs three functions and no table.
- 15 also closes a hole from the review: the mobile number could be removed while a booking was open.

**What differs from the first plan (Batch 7B):**

- The whole batch is new. Jobs and messages moved to 15 and 16.
- A closed center has a table of its own for the phone and the address. Customers who were there may still read the row in `centers`, and a rule for rows cannot hide single columns from some of them.
- The function also asks for the name of the center, so the database itself refuses the wrong one.

**What differs from the first plan (Batch 7):**

- `deletion_requests` was not built. A customer deletes the account at once, and a center asks us, so nothing would ever be written in it.
- The sign-in is deleted by the database itself, not by an Edge Function with a secret key. Nothing can stop between two steps, and there is no key to lose.
- The former customer gets a new id. Keeping the old one would leave a link to the person in tokens, logs and copies.

**What differs from the first plan (Batch 5B):**

- The app cannot read `center_billing` or `center_payments` directly, also not its own row. `billing_payments` leaves out our note, the void reason and who recorded the payment. A row rule could not hide those columns from a center.
- `admin_set_plan` was not in the plan. It needs a reason and a real change.
- One payment covers a year at most, and can be recorded only after the first approval. An amount is at most 1,000,000.
- `10_undo` refuses to run while there is a payment, instead of warning about it.

Before running these on any project with real data, make a backup (section I). `complete_booking` stays able to finish old bookings that have no snapshot.

---

## G. Test plan for this laptop

**Checked on 2026-12-27:** Docker is not installed, and neither are WSL, `psql` and the Supabase CLI. Node is 24.14.1. The official local Supabase setup needs Docker, so it is not available here.

| Level | Tool | What it proves |
|---|---|---|
| 1. Rules and access | **PGlite 0.4.6** (Postgres 17.5 inside Node). Runs in `npm run test`. Newer PGlite versions use a newer Postgres (0.6.4 is Postgres 19), so do not upgrade it past Supabase's version | Every migration in order, constraints, grants, policies, functions, attacks |
| 2. Races | **`embedded-postgres` 17.12.0-beta.19** (a real Postgres 17.12 server). `npm run test:race` | Two real connections at once. PGlite cannot do this: its README says it is single connection |
| 2b. The API layer | **PostgREST 14.18**, the version Supabase ships, in front of the same server. `npm run test:api` | That the queries in `supabase.ts` itself are allowed and correct. The program is outside the project, in `%LOCALAPPDATA%\sala7ny-tools`; the test says how to get it |
| 2c. The browser in live mode | Playwright with the real app, PostgREST and a stand-in sign-in service. `npm run test:live` | That each page works in live mode, without a refused request, console error, endless loading or false zero. Address and key exist only in that process |
| 3. Existing tests | `test`, `test:e2e`, `check:split` | Demo mode and `dev:shared` still work |
| 4. Final check | A separate Supabase **test** project, with fake people only | What the laptop cannot prove |

`embedded-postgres` works on this laptop, also from a path with a space (checked on 2026-12-27). Its versions are marked beta. The portable Postgres ZIP was not needed.

**Setup.** The tests create stand-ins for Supabase: the roles `anon`, `authenticated` and `service_role`, a small `auth.users` table, and `auth.uid()` reading a test user. Everything runs **twice**: with the old default grants and with the new ones.

**Built in Batches 1 to 9** (`tests/db/`, and `tests/live/` for the browser):

| File | What it holds |
|---|---|
| `bench.ts`, `pglite.ts`, `server.ts` | The setup, the six people, and the real Postgres server |
| `safe.test.ts` | What is already safe, with both grants, and the proof that the database role really changes |
| `late.test.ts` | The two holes found in the review of Batch 4. The same in `tests/unit/late.test.ts` for the demo |
| `status.test.ts` | Batch 5A: status changes, suspending, approving again, missed visits, hidden reviews, `admin_actions`, and everyone else calling the admin functions |
| `privacy.test.ts` | Batch 5A: what each person can read about a customer and about a suspension, by every table, column and function |
| `hours.test.ts` | Batch 5B: changed hours, closed days, spots and every other setting against an agreed visit, and the 2-hour rule. The same in `tests/unit/hours.test.ts` for the demo |
| `billing.test.ts` | Batch 5B: trial, payments, voiding, plan and fee, support number, and everyone else trying to read or change them |
| `reports.test.ts` | Batch 5B: `center_customers` and `center_numbers` give the same answer as the demo, for the same data |
| `cleanup.test.ts` | Batch 5B: a database filled after 08 and an empty one end the same. The cleanup stops on every difference. Creating and editing a center still work after it |
| `race.ts`, `hours.race.ts`, `payments.race.ts` | Batch 5B: 7 more races, 50 rounds each, also with the protection removed |
| (was `holes.test.ts`) | All 50 known holes are closed. The last two were flipped into `status.test.ts`, so the file is gone |
| `accounts.test.ts` | Batch 7: deleting an account, a search for the person in every table, every function and table with the token of a deleted account, sign-up again, the last admin, the migration on a filled database |
| `accounts.race.ts` | Batch 7: 7 races of deleting against booking, accepting, completing and a second device, 50 rounds each, also with the protection removed |
| `google.test.ts` | Batch 7B: who comes with Google, the stranger who signed up first, the mobile number, the recent sign-in, a number to call |
| `closing.test.ts` | Batch 7B: closing a center, a search for the owner in every table, everybody else trying it, an error at every step, the migration on an empty and a filled database |
| `closing.race.ts` | Batch 7B: closing against booking, arriving, completing and a second admin, 50 rounds each, also with the protection removed |
| `jobs.test.ts` | Batch 8: the jobs with and without `pg_cron`, both clock-change days of 2027 in steps of 5 minutes, a job that was off for two days, and the number that stays while a booking is open |
| `messages.test.ts` | Batch 8: every message, to whom, when it is no longer true, deleting and closing, tries and waits, and everybody trying to reach the outbox |
| `send.test.ts`, `provider.ts`, `mail.ts` | Batch 8: the real function with the real SQL and a stand-in provider that is slow, refuses, is down or loses the answer. What the log says |
| `twostep.test.ts`, `totp.ts` | Batch 9: every admin function and every table with a password only, with seven wrong levels, with two steps, and as everybody else. It takes the list from the finished database, so a new admin function that is not in the test fails it. 17 on a filled database, undone and run again, twice |
| `selfcheck.test.ts` | Batch 9: the check file for the owner says OK for a right database, PROBLEM for 20 doors opened by mistake, changes nothing and shows no person |
| `messages.race.ts` | Batch 8: 6 races, 50 rounds each, also with the protection removed |
| `history.test.ts` | Batch 3: every link between tables, archiving, saved names, and rows from before 05 |
| `checks.test.ts` | Batch 4: every constraint, sign-up with bad input, and old rows that stop the migration |
| `rules.test.ts` | The shared list of cases, run against `logic.ts` and the SQL |
| `booking.test.ts` | Every booking function: deadlines, spots, limits, closing, messages |
| `traps.test.ts` | Fixes that look right and are not: N1, N2, a `security definer` guard, `in schema` |
| `permissions.test.ts` | The exact permissions after 17, the same with both grants. The migrations leave nothing behind when they fail, and their undo files work, also one after the other |
| `api.ts`, `store.apitest.ts` | The real live store through PostgREST, also when loads fail |
| `archive.race.ts` | Booking and archiving the same car or service at once, also without the locks, to prove that the tests can tell the difference |
| `booking.race.ts` | 24 races on a real server, 50 rounds each, also with their protection removed, and everything at once, to prove that the tests can tell the difference |

The migrations run as a role that is not a superuser, like `postgres` on Supabase. No hole counts as closed only because a table is out of reach: each test also lets the right person do the same thing.

Cannot be shown in SQL, so the browser and API tests have it, or there is none: 11, 12, 13, 14, N7, N13, N14, N16. (N6 is tested through the API.)

The attack, race and time tests below are the full list for all batches. Batches 1 to 9 cover all of them.

**Attack tests** (each must fail or return nothing):

| Attacker | Tries to |
|---|---|
| Signed out | Read profiles, cars, bookings, billing; call every function, including `log_event` |
| Customer B | Read, change or archive A's car; read, cancel, accept or review A's booking; answer A's extra work; book with A's car |
| Customer | Set own role, no-show count; create an admin; add a stamped record, or one naming a center; create a center; call center and admin functions |
| Center B | Read A's bookings and customers; answer, complete or mark A's bookings; change A's prices |
| Center | Set own rating, fee, plan or status, both when creating and editing; book itself; complete at 0, -500 or above the agreed total; mark a future no-show |
| Suspended center | Accept, decline or suggest; mark a blocked visit as arrived or no-show, also after being approved again; then finish a car already in the workshop (**must work**) |
| Customer of a suspended center | Cancel a blocked visit after its window and book elsewhere, with the missed visits unchanged (**must work**) |
| Anyone but the owner and the admin | Read plan, trial or fee, directly or through a booking |
| Former customer | Still sees the suspended center's name and stamp (**must work**) |

**The other half of every attack test:** each direct write in F.1 is also tested as the right person, and must work after every batch. The rating is tested both ways: a direct change is refused, and a review still updates it.

Three more tests stop future mistakes: a function created after the migrations cannot be called by `anon`; every table in `public` has row level security and exactly the grants in section D, and every function exists once with exactly the callers in section D.

**Race tests**, each repeated 50 times:

| Race | Must end with |
|---|---|
| Two customers, one spot left | One booking, one "That window is full" |
| 20 customers, 3 spots | Exactly 3 bookings |
| Same car, same window, two centers | One booking |
| Customer cancels while the center accepts | One clear result, never "cancelled, then confirmed" |
| Accepting a new time against a new booking for that spot | One of them |
| Suspending while the center accepts, suggests, marks a no-show or completes; while a customer books, cancels or accepts a new time | Never an open request, a new booking or a missed visit at a suspended center. Never two endings |
| Approving again while the customer cancels a visit that passed | Closed once |
| Two admins changing one center | Only allowed changes, one line each |
| Completing twice | One stamp |
| Extra work sent while completing | Never completed with extra work waiting |
| The same customer sends 10 requests at once | Exactly 5 waiting; with the daily limit, exactly 10 a day |
| A block while someone books | Never more than the spots there are |
| Removing a car, or changing its model, while booking it | One of them |
| New opening hours while the center accepts or marks a no-show, or the customer cancels | The agreed end decides |
| The same payment sent twice | One payment |
| Two payments for some of the same days; voiding one while two admins record the same days again | Never two that count for one day |
| Two admins changing the fee | One change, one line |
| Deleting an account while booking, writing a review or an own record, or while a center accepts or completes a visit | Never an open booking, a review or a record on a deleted account. A visit that counts keeps its stamp |
| Deleting one account from two devices | Deleted once |
| Adding a car while the account is deleted | The car goes too, or "Sign in first" |
| Closing a center while a customer books, a car is marked arrived or a visit is completed | Never an open booking at a closed center, and never a closed center with a car in it |
| Two admins closing one center | Closed once, one line |

Each race also runs once with the lock removed, to prove that the test can fail.

**Time tests:** 23:30 to 03:00 Cairo in winter and summer, both clock-change nights in 2027, a center closing at midnight. The helpers take the time as an input, so no clock has to change.

**What the laptop cannot prove:** real sign-up, passwords, emails and links; Supabase's own gateway and settings; real default grants; `pg_cron`; Edge Functions; rate limits and CAPTCHA; behavior under load; exact Postgres version differences. All of these are checked by hand on the test project, with `docs/REHEARSAL.md`. Its last table says which step proves what.

---

## H. Batches

Most dangerous first, after the tests that make the work safe. Batches end with all commands in the Definition of Done. No commit unless you ask. Files in Codex's area are marked **(Codex)**. Claude Code edits both sides from Batch 2 (J10).

| # | Batch | Files | Tests | Done means |
|---|---|---|---|---|
| 1 | **Test bench (built)** | `tests/db/*`, `package.json`, `vitest.config.ts` | Today's holes written as tests that show the hole | PGlite runs the 3 old migrations. A real race runs on this laptop, or the fallback is chosen. No app change |
| 2 | **Close the doors (built)** | Migration 04 and its undo file, `supabase.ts` (F.1 and F.2: split calls, list columns, status by function, check errors), `types.ts`, `README.md`. Types only: `logic.ts`, `visit.tsx`. Also `errors.ts`, `DB-FOLLOWUPS.md`, `package.json` | All attack tests on access; every direct write in F.1 still works; `make_admin` | An admin can be created. Nobody can forge events, ratings, fees or records. The same result with old and new default grants |
| 3 | **Never lose history (built)** | Migration 05 and its undo file, `supabase.ts`, `local.ts`, `seed.ts`, both `types.ts`, `History.tsx`, `Prices.tsx` **(Codex)**. Also `logic.ts` and the pages that show a service or reviewer name, the texts in `customer.ts` and `center.ts` **(Codex)**, `package.json`, `playwright.live.config.ts`, `README.md`, `DB-FOLLOWUPS.md` | Archive a car, service and center owner; stamp after suspension | Nothing a user does erases a booking, record or review |
| 4 | **Booking rules (built)** | Migrations 06 and 07 and their undo files, `supabase.ts`, `logic.ts`, `local.ts`, `seed.ts`, both `types.ts`, `i18n.tsx`, `errors.ts`, `common.ts`, `customer.ts`, `center.ts` **(Codex)**, `Book.tsx`, `BookingPage.tsx`, `Garage.tsx`, and `shared.tsx`, `Schedule.tsx`, `Today.tsx`, `CenterBooking.tsx` **(Codex)** | Shared rule cases, all races, time tests | Every "Broken" row about bookings in section B becomes "Works". The booking page asks for free spots once, not 42 times |
| 5A | **Suspended centers and privacy (built)** | Migration 08 and its undo file, `logic.ts`, both stores, `seed.ts` (same `KEY`: old data still opens), both `types.ts`, `errors.ts`, `common.ts`, `customer.ts`, `admin.ts`, `center.ts` **(Codex)**, `Garage.tsx`, `BookingPage.tsx`, `visit.tsx`, and `CenterBooking.tsx`, `CenterLayout.tsx`, `shared.tsx`, `Admin.tsx` **(Codex)** | The two holes of the review, suspension (F.3), hidden details (F.4), 90-day reset, reviews, `admin_actions`, races, attacks | A suspended center can only finish its cars, and a center sees no customer it does not need. The same in both modes |
| 5B | **Agreed times, payments and numbers (built)** | Migrations 09 to 12 and their undo files, `logic.ts`, both stores, `seed.ts` (same `KEY`: old data still opens), both `types.ts`, `errors.ts`, all four locales, `ContactUs.tsx` (new), `BookingPage.tsx`, `visit.tsx`, `Book.tsx`, and `Admin.tsx`, `Billing.tsx` (new), `ReasonModal.tsx` (moved out of `Admin.tsx`), `PaymentList.tsx` (new), `Plan.tsx`, `Insights.tsx`, `CenterLayout.tsx`, `CenterProfile.tsx`, `CenterBooking.tsx`, `shared.tsx` **(Codex)** | Changed hours, payments, support number, more than 1,000 bookings, cleanup | An agreed visit cannot be changed by a setting. Numbers are right for any number of bookings. "Contact us" is back, and hidden until a number is set |
| 6 | **Live sign-ins (built)** | `supabase.ts`, `store/index.ts`, `shell.tsx`, `product.ts` | Unit tests with a fake sign-in server; existing sign-in browser tests | Three areas stay signed in separately. Signing out affects one area on one device |
| 7 | **Accounts (built)** | Migration 13 and its undo file, `supabase/templates` (new), `live.ts`, `local.ts`, both `types.ts`, `logic.ts`, `errors.ts`, `product.ts`, `link.ts`, `LinkPage.tsx`, `Password.tsx`, `DeleteAccount.tsx` (all new), `SignIn.tsx`, `Account.tsx`, `CenterPage.tsx`, both entries and html files, all four locales, and `CenterProfile.tsx`, `Customers.tsx`, `Admin.tsx` **(Codex)** | Links of strangers, reset, confirm, deletion, races, wrong, used and expired links | A locked-out person can get back in. Deleting an account does not harm anyone else's history. No visual redesign |
| 7B | **Google, support and closing (built)** | Migration 14 and its undo file, `link.ts`, `live.ts`, `supabase.ts`, `local.ts`, `seed.ts` (same `KEY`), `store/index.ts`, both `types.ts`, `logic.ts`, `errors.ts`, `.env.example`, `ContactUs.tsx`, `SignIn.tsx`, `Password.tsx`, `ProviderButton.tsx`, `Mobile.tsx`, `CloseCenter.tsx` (new), `Book.tsx`, `BookingPage.tsx`, `CenterPage.tsx`, `Account.tsx`, `DeleteAccount.tsx`, `visit.tsx`, three locales, and `Admin.tsx`, `Billing.tsx`, `CenterBooking.tsx`, `Customers.tsx` **(Codex)** | Links of strangers with a code, old and used codes, a stranger's password, races, attacks on every new function | A customer can come in with Google, and nobody else can come in with a code. A center can be closed without harm to anyone's history. No visual redesign |
| 8 | **Jobs and messages (built)** | Migrations 15 and 16 with undo files, `supabase/functions/send-messages`, `supabase/config.toml`, `refresh.ts`, `query.ts`, `store/index.ts`, `supabase.ts`, `local.ts`, `logic.ts`, `errors.ts`, `ui.tsx`, `shell.tsx`, `PageHeading.tsx`, both entries, `Account.tsx`, the pages that refresh, `Admin.tsx` | Expiry twice gives one event; a failed email never stops a booking and is retried; a deleted person gets nothing | A center learns of a new request without refreshing the page |
| 9 | **Rehearsal and launch (code built, rehearsal open)** | `package.json` (react-router 7, alone), migration 17 and its undo file, `provider.ts`, `handler.ts`, `live.ts`, `types.ts`, `store/index.ts`, `captcha.ts`, `Check.tsx`, `CodeField.tsx`, `TwoStep.tsx`, `AdminBar.tsx` (new), `shell.tsx`, `SignIn.tsx`, `LinkPage.tsx`, `Password.tsx`, `DeleteAccount.tsx`, `CloseCenter.tsx`, `Admin.tsx`, `website.tsx`, two locales, `supabase/checks` (new), docs | Everything on the test project; phone check in both languages; an admin function with only a password is refused | Section I is complete, the "cannot prove" list is checked, and the docs match the code |

---

## I. What you must do by hand

**For the test project, use `docs/REHEARSAL.md`.** It has the same work as a checklist, in the order that works without a domain, with what you must see at each step. This section has the reasons and the details.

In this order. Menu names come from Supabase's docs and may move. **Never send me a password, secret key or `.env` value.** Do everything on `sala7ny-test` first.

**Create two projects**

1. At supabase.com, create a project named `sala7ny-test`. Choose the closest region (J8) and save the database password in a password manager. Create `sala7ny-live` only before launch.
2. Turn on two-step sign-in for your own **Supabase account**. It protects everything.

**Open the tables and run the migrations**

3. In **Integrations > Data API > Settings**, turn **off** "Automatically expose new tables". Our migrations grant exactly what is needed.
4. In **SQL Editor**, paste each file from `supabase/migrations/` in name order, `...0001` to `...0017`, and press Run. Turn on Cron and `pg_net` first (step 25a). Do not run the files in `supabase/undo/`. Stop at the first red error and send me its text. Do not skip a file. Then run `supabase/checks/after_migrations.sql`: it only reads, and answers OK or PROBLEM on 14 lines.

**Sign-in settings**

5. **Authentication > Sign In / Providers > Email** (the docs call it "Auth Providers"):

   | Setting | Value | Why |
   |---|---|---|
   | Email | On | |
   | Confirm email | **On, always** | Otherwise anybody can sign up with somebody else's email, and keeps that password when the real owner comes with Google later |
   | Minimum password length | **8** | The app says 8 |
   | Require current password when changing password | **On** | **Important.** Without it, a copied session can change the password. A reset by email is not affected |
   | Require reauthentication when changing password | Off or on, both work | The app always types the password a moment before |
   | Email OTP expiration | **3600** seconds | Both emails and the page for broken links say "1 hour". Change the texts if you change this |

6. **Authentication > URL Configuration:** set the Site URL to `https://YOUR-DOMAIN/index.html`. Add exactly these two Redirect URLs, without a `*`: `https://YOUR-DOMAIN/index.html` and `https://YOUR-DOMAIN/app.html`.
7. **Authentication > Emails > SMTP Settings:** add an email provider (J11). Without this, only your own team receives emails, 2 an hour, and a new free project cannot edit the templates. Turn off click and open tracking at the provider: it changes the links.
8. **Authentication > Emails > Templates:** paste the whole file each time, and the subject from its first line.

   | Template in Supabase | File | Subject |
   |---|---|---|
   | Confirm signup | `supabase/templates/confirm.html` | أكّد إيميلك في صلّحني \| Confirm your email for Sala7ny |
   | Reset password | `supabase/templates/reset.html` | كلمة سر جديدة في صلّحني \| Your new Sala7ny password |

9. **Authentication > Rate Limits:** check that the email limit is enough. Supabase's docs say it starts at 30 an hour with your own SMTP. Keep at least 60 seconds between two emails to one person, because our button waits 60 seconds.
10. **Authentication > Audit Logs:** turn **off** "Write audit logs to the database". Otherwise the email of a deleted account may stay there. Supabase keeps its own log outside the database.

**Connect the app**

11. In **Settings > API Keys**, copy the Project URL and the **publishable** key (`sb_publishable_...`). Put them in your host's settings as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Never use a **secret** or `service_role` key in the app.

**Create the first admin**

12. Sign up on the website with your admin email and confirm it. Use a separate email, not one used for a center.
13. In **SQL Editor**, run `select private.make_admin('your-admin-email');`. It must answer with that email and `admin`.

    **Then, without a break, open `/#/admin`, sign in and set up the 6-digit code.** Have the authenticator app ready before you run the line. Until the code is set up, the first person who has the password can set up *their* phone, and then you are the one who is locked out. Do the same with every new admin: they sit next to you, or on a call, while you run the line. If the page asks for a code that you never set up, somebody was faster: do "Lost phone" below and choose a new password.

**Lost phone: how you remove the old code of an admin**

The app has no way around the code, on purpose. Only you, as the owner of the Supabase project, can remove it.

1. **Be sure who asks.** Call the person back on a number that you already had, or meet them. Never do it because of an email or a message: this is exactly what somebody who stole the password would ask for.
2. Agree on a moment when the admin sits at the computer with the new phone and an authenticator app.
3. In Supabase, **Authentication > Users**, open that person and remove the MFA factors. If you can't find it, use the **SQL Editor**:
   ```sql
   delete from auth.sessions where user_id = (select id from auth.users where email = 'the-admins-email');
   delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'the-admins-email');
   ```
   The first line signs the person out everywhere. Run it also when you used the button.
4. **At once** the admin signs in with the password and scans the new QR code. Until then the password alone is enough to set up a phone.
5. If the phone was stolen, or you're not sure that nobody knows the password: the admin uses "Forgot password?" right after step 4. It asks for the new code too.
6. Delete the old Sala7ny code in the authenticator app, and look at the last lines of `admin_actions`: `select created_at, action, note from admin_actions order by id desc limit 20;`

If you're the only admin, you do all of this for yourself. So keep your Supabase account safe, with its own two-step sign-in and its recovery codes on paper. A second admin with an own phone is a good idea.

**Try the accounts, with your own emails** (only a real project can prove these)

14. Sign up as a customer and confirm on your phone. Open the same link again: it must say that it does not work.
15. Sign in on two devices. Use "Forgot password?" on one. The other must be signed out within an hour.
16. Delete that customer account. In **Authentication > Users** the email must be gone. Then sign up again with the same email.

**Google sign-in for customers** (you can do this later: until step 23 the button is hidden)

17. At console.cloud.google.com, sign in with a Google account that will belong to the business, with two-step sign-in on. Create a project named `sala7ny-test`. For the real app, make a second project later: Google asks for separate ones.
18. Open **Google Auth Platform**. Under **Branding**, fill in the app name, your support email, the address of the website, and the address of the privacy policy. That page has to exist. People see the name and logo only after Google has checked them, which "may take a few business days". Until then they see an address like `xxxx.supabase.co`.
19. Under **Audience**, choose users outside your organization. While it says "Testing", add your own email as a test user. Publish it before real customers use it.
20. Under **Data Access**, add only these three: `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`. Nothing else, or Google starts a longer check.
21. In a second tab, open Supabase: **Authentication > Sign In / Providers > Google**. Copy the "Callback URL". It looks like `https://xxxx.supabase.co/auth/v1/callback`. Back in Google, under **Clients**, create a client of the type **Web application**:

    | Field in Google | What to enter |
    |---|---|
    | Authorized JavaScript origins | `https://YOUR-DOMAIN` |
    | Authorized redirect URIs | The Callback URL from Supabase, exactly |

22. Google shows a Client ID and a Client Secret. Paste both into the Google page in Supabase yourself, turn Google on and save. **Never send me the secret.** Leave "Skip nonce check" and anything that allows users without a verified email **off**. Check once more that "Confirm email" (step 5) is on, and turn on no other provider.
23. Last: in your host's settings add `VITE_GOOGLE_SIGNIN` with the value `on`, and publish the app again. To hide the button again, remove it.
24. Try these, with your own Google accounts:
    - Sign in for the first time: the app asks for your mobile. Sign out and in again: it does not ask.
    - Press the button and cancel at Google: the form comes back with a message.
    - Sign up with an email and a password for a Gmail address of yours, and do **not** confirm. Then use Google with that address. Afterwards the password must **not** work. If it does, turn the button off and tell me.
    - Delete that account. It asks for Google again, and the email is then gone from **Authentication > Users**.

**Jobs and messages (Batch 8)**

25. In this order. Step a comes before the migrations (step 4), and b and c right after them. The rest needs an email provider.

    a. **Integrations > Cron:** turn it on. Then **Database > Extensions:** turn on `pg_net`. Neither is marked as paid in the docs.

    b. In **SQL Editor**, run `select private.schedule_jobs();`. It must say "Scheduled: ...". If it says "NOTHING IS SCHEDULED", step a is missing: do it, and run this line again. Running it twice is fine.

    c. Wait 15 minutes and run `select jobname, status, return_message, start_time from cron.job_run_details d join cron.job j using (jobid) order by start_time desc limit 20;`. All four names must be there with "succeeded".

    d. **Choose an email provider (J11)** and tell me which one. It must send through a web address (an "API"), because Supabase's functions cannot use the mail ports 25 and 587. The same company can also send the sign-up emails of step 7. Ask for: an API key that may only send, a sender address on your own domain, tracking of opens and clicks **off**, and "idempotency keys" if they have them. I then write one small module for it in `provider.ts`. Before that, the function refuses to start.

    e. **Edge Functions > Secrets** (`https://supabase.com/dashboard/project/_/functions/secrets`): add these four yourself. Never send me the key.

       | Name | Value |
       |---|---|
       | `APP_URL` | `https://YOUR-DOMAIN`, without anything after it |
       | `MAIL_PROVIDER` | The name that I give you with the module |
       | `MAIL_KEY` | The API key of the provider |
       | `MAIL_FROM` | `Sala7ny <hello@YOUR-DOMAIN>`, or the address that you verified there |

       The key for the database is given to the function by Supabase. There is nothing to copy.

    f. Put the function on Supabase, from the project folder: `npx supabase login`, then `npx supabase functions deploy send-messages --no-verify-jwt --project-ref YOUR-REF`. The last switch is right here: the function checks a ticket of its own. Then switch the sending on, in **SQL Editor**: `select private.set_sender('https://YOUR-REF.supabase.co/functions/v1/send-messages');`

26. Try it with two accounts of your own: book, accept, suggest a time, cancel. Each email must arrive within about 2 minutes, in the language of the app. The admin page shows how many emails wait and how many were not sent. To stop all emails at any moment: `select private.set_sender(null);`. Messages then wait, and old ones are dropped.

**What the free plan allows, and what needs the paid plan** (read on 2026-12-29, [prices](https://supabase.com/pricing), [billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [limits](https://supabase.com/docs/guides/functions/limits)):

| | Free | Pro, from $25 a month |
|---|---|---|
| Starts of functions in a month | 500,000. Ours starts once a minute at most, so 44,640 | 2 million, then $2 for each further million |
| How long one start may run | 150 seconds. Ours stops taking messages after 40 | 400 seconds |
| A week without use | **The project is paused.** Then no job runs and nothing is sent | Never paused |
| Backups | None that are made for you | Every day, kept for 7 days |
| Database | 500 MB | 8 GB included |

So the free plan is enough for `sala7ny-test`. `sala7ny-live` needs Pro (J9). The email provider has limits and prices of its own.

**Before launch (Batch 9)**

27. **CAPTCHA.** First the app: make a Turnstile widget at Cloudflare with your domain, put its **Site Key** at your host as `VITE_TURNSTILE_SITE_KEY`, publish, and look at the check on both sign-in pages. **Only then** turn it on in Supabase: **Authentication > Attack Protection** (the docs also call it "Bot and Abuse Protection"), "Enable CAPTCHA protection", Turnstile, and paste the **Secret Key** there yourself. The other way round nobody can sign in. If something goes wrong, turn it off in Supabase: that works at once. Read section L before the phone apps are published.
28. **Two-step sign-in for the admins of Sala7ny** (a code from an authenticator app after the password). An admin account can see every customer's number and every payment, so a stolen password alone should not be enough. Built in Batch 9: each admin scans a code once, right after step 13.
29. Move the live project to a paid plan (J9), check **Database > Backups**, and restore one backup into a test project to be sure that it works. The paid plan can also refuse passwords that are known from leaks: turn that on.
30. Do `docs/REHEARSAL.md` again on `sala7ny-live`, with the second Google project, real keys and no `localhost` addresses.
31. Enter the support numbers on the admin page: WhatsApp, calls, or both. Until then, the pages that say "contact us" show no button.

---

## J. Decisions

Answered by the owner on 2026-12-27.

| # | Topic | Decision |
|---|---|---|
| J1 | Existing Supabase project | **Not confirmed yet.** Assume a new, empty test project. If one already exists, nobody touches it |
| J2 | Suspended center, car not arrived | Block arrival. The admin gets a list with phone numbers. Also F.3 |
| J3 | Its waiting requests | Close them at once, including those with a suggested time, and tell the customer to choose another center |
| J4 | Unpaid center | Nothing automatic. Shown to the admin as overdue |
| J5 | Time to answer a suggested time | 24 hours, or until that time starts, whichever comes first. Both spots are held meanwhile |
| J6 | Customer's phone and car after a declined, expired or cancelled request | Hidden. Kept for open bookings, completed visits and no-shows. Also F.4 |
| J7 | Requests for each customer | 5 waiting at a time, 10 new ones a day |
| J8 | Where data is stored | European region for testing. A lawyer checks before launch |
| J9 | Paid Supabase plan | Yes, from launch |
| J10 | Who edits | Claude Code edits both sides, including `supabase/` and `supabase.ts`, from Batch 2. Codex is not working on this |
| J11 | Email domain, email provider, support WhatsApp number | **Still open.** Batch 7 was built without them. The domain and the email provider are needed before the first real person signs up. The support numbers can be set on the admin page at any time |
| J12 | After an account is deleted | Visits, prices and stamps stay without name, phone, plate or notes. Reviews stay as "Former customer" |
| J13 | "Mark as paid" form | Yes, with the existing buttons and dialogs only |
| J14 | Response time of a center | Only its opening hours count, in Cairo time. Closed weekdays and whole-day closures do not. Example: 2 hours, opens 09:00, request at 22:00: deadline 11:00 on the next open day. A request sent while open can continue into the next open day. It never lasts past the end of the requested window. If the center would have no time to answer, the booking is refused |
| J15 | Changing the opening hours later | Does not move a deadline that is already set |
| J16 | A suggested time (adds to J5) | 24 hours, or until that time can no longer be picked, whichever comes first. Both spots are held. When it ends, the text says that the customer did not answer. It never blames the center |
| J17 | Cancelling after the visit window | Refused. If the center has not marked the visit 3 full days after the visit day, the customer can close it, without a missed visit. The car can then be removed |
| J18 | Missed visits after deleting an account and signing up again | They start at 0 again. Kept on purpose, and on the lawyer's list |
| J19 | Who closes a center | Only an admin (12c). It cannot be undone |

**The lawyer's list, before launch:**

- Where the data is stored (J8).
- How long Supabase's logs, the email provider and backups may keep an email or a number after an account is deleted.
- Missed visits start at 0 after somebody deletes the account and signs up again (J18). Keeping them would mean keeping something about a person who asked to be deleted.
- After a center is closed, we keep its phone, WhatsApp and address for the admin, and the payments. How long?
- Google sign-in needs a public privacy policy. It has to name Google and Supabase.

---

## K. Messages (Batch 8)

How it works: something happens, and a trigger writes one row in the same transaction. Every minute the database starts the function, if something is due. The function takes up to 20 messages, and right before each one it asks the database again: is this person still here, and is this still true?

| To | Message | Written when | Not sent when | Useful until |
|---|---|---|---|---|
| Center | New request (urgent) | A customer books | Answered, cancelled or expired by then; the center is not approved | The deadline |
| Center | Booking cancelled | The customer cancels | The center never heard of the request; the visit is over | The end of the visit |
| Center | New time accepted | The customer accepts it | The visit changed since | The end of the visit |
| Center | Extra work answered | The customer decides | The visit is finished | 24 hours |
| Center | Approved, rejected, suspended | The admin does it. The email never says why | The status changed again, or it was closed for good | 3 days |
| Center | Trial or paid period ends | 7 days before, from 10:00. Later if the job was off | Free plan, a new payment, not approved. Once for each end date | The end of that day |
| Customer | Confirmed | The center accepts | Cancelled by then | The end of the visit |
| Customer | Declined | The center declines | | 24 hours |
| Customer | New time | The center suggests one. A newer one takes its place | Answered, or over | The deadline |
| Customer | Request closed | Nobody answered in time | | 24 hours after the deadline |
| Customer | Extra work (urgent) | The center asks | Answered by then | 24 hours |
| Customer | Visit tomorrow | 18:00 the day before | Moved, cancelled, or confirmed after 18:00 that day. Once for each day | Midnight |
| Customer | Booking can't go ahead | The center is suspended or closed | The visit was already over; the center is approved again | The end of the visit |
| Admin | New center waiting | A center signs up | Decided by then | 7 days |
| Admin | Summary | From 10:00, once a day at most | No overdue payment and nothing unsent | Midnight |

**Who may start the function.** Only the database. It makes a random ticket for one use, good for 2 minutes, and keeps only its fingerprint. Without it the function gives nothing, and the ticket is worth nothing without Supabase's own key, which only the function has.

**Tries.** What the provider answers decides (Batch 9):

| Answer | What happens | Counts as a try? |
|---|---|---|
| Sent | Done | |
| Clearly about the **receiver's address** | Final: "not sent" | |
| Clearly about **us**: the key (401, 403), the sender or the domain | The rest of the group waits. The admin page counts them as waiting | No. It tries again after 1, 5, 20, 20... minutes, until the message is no longer useful |
| 400 or 422 in words that we don't know | This message steps aside, and the next one is tried. After two of these in one group, when no email has left, the rest waits too | No, the same |
| Too many (429), or down (500 and above) | The group waits | Yes |
| No answer | Tried again | Yes |

Tries that count wait 1, 5, 20 and 60 minutes, or as long as the provider asks (an hour at most). After the fifth the message is "not sent", and the summary counts it. So a wrong sender on the first day loses nothing that is still useful. A provider that is down for more than about 85 minutes loses the messages that were tried five times. Which words mean "the address" and which mean "us" is decided in the small module of each provider, and unknown is never final.

**When a double email is possible.** The provider sent it, but its answer never came back, and the provider does not know idempotency keys. With such keys the second try is not a second email.

**Deleting.** A person who is gone has no messages. One case stays: an email that was already on its way in that same moment.

**The refresh.** Every 30 seconds while the page is visible, and at once on coming back. After errors 60, 120, 240 and then 300 seconds. While a dialog is open or somebody is in a field, the page only adds new requests and changes nothing else. After 3 minutes without an answer it says that it may be out of date. A hidden tab does not ask, so its number is from the last time it was visible.

---

## L. Two-step sign-in and CAPTCHA (Batch 9)

**Two steps for admins.** Free on every Supabase plan. The database asks `private.is_admin()` everywhere, and that now needs both: the role, and `aal2` in the token. Missing, empty or anything else is refused.

Every place that knows the word "admin", from the finished database:

| Place | Needs the second step? |
|---|---|
| `admin_clear_no_shows`, `admin_close_center`, `admin_find_customer`, `admin_hide_review`, `admin_messages`, `admin_record_payment`, `admin_set_center_status`, `admin_set_plan`, `admin_set_support`, `admin_void_payment`, `platform_stats` | **Yes.** They ask `is_admin()` |
| `billing_payments`, `center_plans`, `center_reasons`, `free_spots`, `visit_details`, `can_see_center`: an admin gets more there | **Yes**, for the "more". They ask `is_admin()` |
| The reading rules of `admin_actions`, `bookings`, `capacity_blocks`, `centers`, `closed_centers`, `reviews`, `service_packages`, `service_records`, and through them the tables below | **Yes.** They ask `is_admin()` |
| The own row in `profiles` | No, on purpose. It is the rule for everybody, and the app needs it to know which page to show |
| `keep_an_admin`, `forget_stranger`, `delete_my_account` | No. They protect an admin account from being removed or changed |
| `make_admin` | No. Only the SQL editor can run it |
| `close_requests`, `close_blocked_visits`, `close_past_blocked`, `expire_requests`, `ended_by_closing`, `event_message` | No. They write or read "done by an admin" in the history. Jobs run them without a person |
| `center_message`, `queue_timed`, `message_content` | No. They write emails **to** admins |

There are no views. Closing a center starts a new session with the password, so it asks for the 6 digits as well.

**What Supabase needs `aal2` for, once a phone is set up** (read in the docs and the source): a new password, also after a reset link, and adding or removing a phone. So the page of the reset link asks an admin for the code too. A sign-up, a sign-in and "Forgot password?" don't need it. When a phone is set up, sessions with only a password end.

**CAPTCHA.** Off until `VITE_TURNSTILE_SITE_KEY` is set. Then nothing changes for the demo, and nothing is loaded without it. Every place that sends a token:

| Place in the app | Call that Supabase protects |
|---|---|
| Sign in: customer, center, admin | Password sign-in |
| Create account: customer, center | Sign-up |
| "Forgot password?", and sending that email again | Password reset |
| Sending the confirmation email again: after the sign-up, and in the sign-in form | Send again |
| Change password: customer, center, admin | Password sign-in (the current password is checked) |
| Delete the account, with a password | Password sign-in |
| Close a center (admin) | Password sign-in |

Not protected by Supabase, so no token: Google (going there, coming back, and "continue with Google again" to delete an account), the links in our emails, saving a new password after a link, the 6 digits, signing out, and renewing a session.

A token works once and for 5 minutes. Supabase looks at it before the password, so a wrong password uses it up too. The app gets a new one after every try.

**Content security policy.** The site has none today, in no file and no host setting. If you add one, Turnstile needs `https://challenges.cloudflare.com` in `script-src` and in `frame-src`, and nothing else.

### CAPTCHA in the phone apps (Capacitor)

Read on 2026-12-29. Nothing of this is built or tried.

**The problem.** In Supabase the switch is for the whole project. When it is on, the iPhone and Android apps need a token too, or nobody can sign in there.

| Question | Answer |
|---|---|
| Does Turnstile have a kit for phone apps? | No. It needs a web page: a "WebView" with JavaScript and storage. A Capacitor app is one |
| Which address does the app have there? | With Capacitor's own settings `https://localhost` on Android and `capacitor://localhost` on iPhone. We worked this out from its settings; its docs don't write it as a sentence |
| Does Turnstile accept them? | **Android: perhaps.** It is an `https` page. The docs don't say whether `localhost` can be the hostname of a real widget. The hostname of the app can be changed to our own domain. **iPhone: no, not directly.** Turnstile works only on `http` and `https` pages, and Capacitor cannot use those two on iPhone |

| Option | Good | Not good |
|---|---|---|
| **1. A small page on our own domain that shows only the check (recommended)** | One way for both phones. The page has our real hostname. The app opens it, and gets the token back | Has to be built with care: the app may take a token only from our page. It has to be tried on real phones |
| 2. Load the whole app from our website | Turnstile works as on the web | Capacitor's docs say that this setting is "not intended for use in production" |
| 3. Leave CAPTCHA off, also on the web | Nothing to build | Only Supabase's rate limits protect the sign-up. Fine for a quiet start, not for later |
| 4. Only Google and Apple sign-in in the phone apps | Those calls need no token | Customers with a password can't use the app |

My advice: use CAPTCHA on the web from the start, and build option 1 together with the phone apps. **Don't publish a phone app without it while the switch is on.** In an emergency, option 3 is one click in Supabase.

---

## Not verified

- Anything on a real Supabase project: no project was contacted.
- How often two people overbook in real use. The races send both requests at the same moment; real requests arrive further apart.
- The real sign-in service, `auth.users`, gateway and default grants. The tests use stand-ins. That includes signing in with a `sb_publishable_` key, which Supabase's gateway has to accept.
- Batch 8 on a real project. The laptop has stand-ins for `pg_cron`, `pg_net`, the gateway and the email provider:
  - that the jobs start on time, and that the function starts in Deno. Its code runs in our tests in Node
  - that Supabase gives the function its key as `SUPABASE_SECRET_KEYS` with an entry `default`, and that the gateway takes that key in `apikey`. Read in the docs, not tried
  - that `supabase functions deploy` reads our small `config.toml` as it is
  - where the dashboard shows the log of a function, and for how long
  - how the emails look in Gmail, Outlook and Apple Mail, and whether they land in spam
  - every provider: its limits, whether it knows an idempotency key, and how it says that an address does not exist. A provider that takes an email first and returns it later (a bounce) looks like "sent" to us
  - the refresh on real phones. Safari may stop a page that is not in front
- Batch 9 on a real project. The laptop has a stand-in for the sign-in service, written after its docs and source code. The codes are real ones, worked out from the secret:
  - that a session keeps `aal2` when it is renewed after an hour. If not, an admin types the code more often. Nothing opens
  - whether setting up a phone, or typing a code, ends *all* other sessions of that admin or only those with a password only. The docs and the source differ a little. When an admin closes a center, the open page could be signed out
  - where the dashboard removes a phone, and whether the SQL Editor may delete from `auth.mfa_factors` and `auth.sessions`
  - that a real authenticator app reads the QR code. The picture on the laptop is a stand-in
  - the exact menu of the CAPTCHA switch, and that the sign-in service accepts Cloudflare's test secret
  - Turnstile with real keys. With Cloudflare's public test keys the real widget was shown in our page on 2026-12-29, at 320, 360 and 390 pixels, in both languages. Our tests use a made-up script
  - a screen reader with the widget. It is Cloudflare's, and their page says that it meets WCAG 2.2 AAA
  - whether a token survives a reset of the widget. The docs don't say, so the app resets it only after the answer
- That the 5-minute job runs. The rules do not depend on it: a request past its deadline counts as expired at once. The job only writes it down.
- How long the locks make people wait on a busy center.
- Batch 7 on a real project. These parts are stand-ins on this laptop, or were read only in Supabase's source code and docs:
  - that the `postgres` role may delete a row of `auth.users` from inside our function, and that the sessions go with it. The docs allow deleting from that table. If it is refused, nothing at all is deleted, and step 16 shows it
  - that the token says `password` in `amr`, with the time the password was typed, and that renewing keeps that time. If the word were different, nobody could delete an account, and nobody could do it wrongly either
  - what `/verify` answers when the type of a link is changed. The tests use the worst case
  - the code for a wrong current password. The app looks for `current_password` in it
  - that the wait between two emails is 60 seconds
  - how the sign-up and password emails look in Gmail, Outlook and Apple Mail
  - whether an email scanner that presses buttons could use up a link
  - what Supabase's logs, the email provider and backups keep after a deletion, and for how long
- Batch 7B on a real project and with the real Google. The laptop has a stand-in for both:
  - that Supabase removes the first password when the owner of an email comes with Google. Read in its source code on 2026-12-28, not tried. Step 24 shows it
  - that a session from Google says `oauth` in `amr`, with the time. If the word were different, those people could not delete their account in the app, and nobody could do it wrongly
  - in which field Google's name arrives. The database takes `full_name`, then `name`. If both are missing the name is empty, and the person can fill it in
  - that Supabase passes `prompt` and `login_hint` on to Google. Without them, Google may choose the account itself. The app still checks it
  - that the address without `skip_http_redirect` leads to Google
  - that `/settings` answers the same through Supabase's gateway
  - what Google shows on a phone with several accounts, and how the button looks with Google's own font, which we do not ship
- `tel:` and `wa.me` from inside the iPhone app frame, and what a computer without a phone app does with `tel:`. That is why the number is also on the button.
- What the Supabase dashboard shows when it refuses to delete an account that has a profile. The refusal itself is tested, with a stand-in for the sign-in service.
- Batch 6 on real phones (Safari and Android), with a real expired session, and with the real service's answers when it ends one. The tests use answers in the form that the installed library expects.
- Live mode across two web addresses. In `test:live` the app and the API share one, so the browser's cross-site rules are not tested.
- Whether a saved name on a row from before 05 is the name of that day. Nothing recorded earlier renames, except where a stamp still has the old service name.
- Legal requirements for personal data and app stores.
- The end of visits booked before 09. It is worked out once, from the opening hours on the day the migration runs. Earlier changes of hours were never recorded.
- `center_customers` and `center_numbers` on a real project with many centers. On this laptop they took under 30 ms for 2,500 bookings.

- A dashboard or app page that is already open when a center is suspended. It shows that within 30 seconds, or at once when somebody comes back to it. Any action before that is refused with the reason.
- Customers of a suspended or closed center get an email, once a provider is chosen. Until then the admin has to call. An email can also be missed, so a call is still right for a visit today or tomorrow.

## Sources

Supabase: [Securing your API](https://supabase.com/docs/guides/api/securing-your-api) · [Table exposure change](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically) · [Row level security](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Database functions](https://supabase.com/docs/guides/database/functions) · [API keys](https://supabase.com/docs/guides/getting-started/api-keys) · [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits) · [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Email templates](https://supabase.com/docs/guides/auth/auth-email-templates) · [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) · [Managing user data](https://supabase.com/docs/guides/auth/managing-user-data) · [Passwords and reset](https://supabase.com/docs/guides/auth/passwords) · [Password security](https://supabase.com/docs/guides/auth/password-security) · [Signing out](https://supabase.com/docs/guides/auth/signout) · [Audit logs](https://supabase.com/docs/guides/auth/audit-logs) · [Template variables](https://supabase.com/docs/guides/local-development/customizing-email-templates) · [Source of the sign-in service](https://github.com/supabase/auth) (`user.go`, `recover.go`, `sessions.go`, `amr.go`) · [CLI config, `api.max_rows`](https://supabase.com/docs/guides/local-development/cli/config) · [Cron](https://supabase.com/docs/guides/cron) · [Backups](https://supabase.com/docs/guides/platform/backups) · [Production checklist](https://supabase.com/docs/guides/deployment/going-into-prod)

Google and Apple (read on 2026-12-28): [Linking of identities](https://supabase.com/docs/guides/auth/auth-identity-linking) · [PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow) · [Google in Supabase](https://supabase.com/docs/guides/auth/social-login/auth-google) · [Apple in Supabase](https://supabase.com/docs/guides/auth/social-login/auth-apple) · [Google's rules for sign-in](https://developers.google.com/identity/protocols/oauth2/policies) · [Google's rules for the button](https://developers.google.com/identity/branding-guidelines) · [When Google checks an app](https://support.google.com/cloud/answer/13463073) · [Source of the sign-in service](https://github.com/supabase/auth/tree/master/internal) (`api/external.go`, `api/token.go`, `api/pkce.go`, `api/settings.go`, `models/linking.go`, `models/user.go`, `models/factor.go`)

Jobs and messages (read on 2026-12-29): [Cron](https://supabase.com/docs/guides/cron) · [Cron quickstart](https://supabase.com/docs/guides/cron/quickstart) · [pg_cron](https://github.com/citusdata/pg_cron) · [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net) · [Scheduling functions](https://supabase.com/docs/guides/functions/schedule-functions) · [Function secrets](https://supabase.com/docs/guides/functions/secrets) · [Function sign-in](https://supabase.com/docs/guides/functions/auth) · [Function limits](https://supabase.com/docs/guides/functions/limits) · [Prices](https://supabase.com/pricing) · [Billing](https://supabase.com/docs/guides/platform/billing-on-supabase)

Two steps, CAPTCHA and the router (read on 2026-12-29): [MFA](https://supabase.com/docs/guides/auth/auth-mfa) · [Authenticator apps](https://supabase.com/docs/guides/auth/auth-mfa/totp) · [Error codes](https://supabase.com/docs/guides/auth/debugging/error-codes) · [CAPTCHA in Supabase](https://supabase.com/docs/guides/auth/auth-captcha) · [Source of the sign-in service](https://github.com/supabase/auth/tree/master/internal) (`api/mfa.go`, `api/user.go`, `api/api.go`, `api/middleware.go`, `security/captcha.go`, `models/factor.go`) · [Turnstile in a page](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/) · [Its settings](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/) · [Checking a token](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) · [Test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) · [Content security policy](https://developers.cloudflare.com/turnstile/reference/content-security-policy/) · [Phone apps](https://developers.cloudflare.com/turnstile/get-started/mobile-implementation/) · [Languages](https://developers.cloudflare.com/turnstile/reference/supported-languages/) · [Capacitor settings](https://capacitorjs.com/docs/config) · [Changes in React Router](https://github.com/remix-run/react-router/blob/main/CHANGELOG.md)

Tests: [PGlite](https://www.npmjs.com/package/@electric-sql/pglite) · [embedded-postgres](https://www.npmjs.com/package/embedded-postgres)

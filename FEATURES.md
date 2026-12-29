# Sala7ny: what the app does today

**Updated 29 December 2026.** This first part is about the code of today. Everything from "The audit of 23 December" on is history: it says what was wrong then, with line numbers of that day.

- **Demo mode** works in both products, without any setup.
- **Live mode** is built and tested on a laptop with a real Postgres and stand-ins for Supabase's sign-in service, Google, Cloudflare and the email provider. **It has never run on a real Supabase project.** `docs/REHEARSAL.md` is the checklist for that.

| Found on 23 December | Today | Where |
|---|---|---|
| Nobody can become admin (A1) | Fixed. One line in the SQL editor, then a 6-digit code | Migrations 04 and 17 |
| Tables not readable on new projects (A2) | Fixed | Migration 04 |
| 1, 2: ratings and events could be forged | Fixed | Migration 04 |
| 3: price 0, low mileage, prices above the agreed total | Fixed | Migration 07 |
| 4, 5: deleting a car erased its history, a used service could not be deleted | Fixed. They are archived | Migration 05 |
| 6, 7, A4, A8: full or past windows, duplicates, early no-shows, booking yourself | Fixed, with the same rules in the demo | Migration 07 |
| 8: a center has to reload to see requests | Fixed. Pages refresh every 30 seconds | Batch 8 |
| 9, row 51: no message after sign-up, no forgotten password | Built, with changing the password, signing out everywhere and deleting the account | Migration 13 |
| 10, rows 43 and 44: reminders, and another center after no answer | Emails are built, but **nothing is sent until an email provider is chosen**. The app offers to find another center | Migration 16 |
| 10, row 45: paying for the plan | An admin records payments by hand. There is no online payment, on purpose | Migration 10 |
| A3, A6, A7: cars kept overnight, closed days, hidden errors | Fixed | UI phase |
| A5: stamps of a suspended center | Fixed | Migration 05 |

New since then: Google sign-in for customers (off until you turn it on), suspending and closing centers, an admin log, three separate sign-ins, two-step sign-in for admins, a security check against programs (CAPTCHA, off until you add the key), and support by phone and WhatsApp.

Not built: online payment, SMS and WhatsApp messages, the iPhone and Android apps, and CAPTCHA inside those apps.

---

# The audit of 23 December

Audit date: 23 December 2026. Commit audited: `4f5f847`. No source code was changed.

## Read this first

- **Demo mode works well.** Almost every screen and button does what it says.
- **Live mode cannot launch as it is.** Two setup problems stop it before the first booking:
  1. **Nobody can become admin.** The README's SQL runs without an error but changes nothing, because a database trigger undoes it. With no admin, no center can be approved, so customers never see any center.
  2. **The database files do not give the app permission to read its tables.** Supabase used to do this automatically. It stopped for new projects from 30 May 2026 and scheduled the same change for existing projects on 30 October 2026.
- **All 10 reported issues are confirmed**, two with a clarification (7 and 8).
- **Reminders, trial expiry and plan payment do not exist**, although the app advertises them.

### How each side was tested

| Side | What was run | What that proves |
|---|---|---|
| Demo | Real app (`npm run dev`) driven in Chromium, by role, in English and Arabic, at 1280px and 390px | Demo behavior, directly |
| Live | **Docker is not installed, so local Supabase could not run. Every live feature that has code is marked NOT TESTED.** | Nothing end to end |
| Live database rules | The three real migration files run in an embedded Postgres (PGlite), with stand-ins for Supabase's roles, login ID and older default permissions | What the SQL functions, triggers and access rules do. Shown as "DB check" |
| Live screens | The real live-mode build pointed at a fake local server | Only how the screens react to given answers. Shown as "Stub check" |

No production database was contacted. Not tested at all: real email delivery, two people booking the last spot at the same moment, and real phones.

`npm install` and `npm run build` succeed. `npm audit` reports 4 vulnerable packages (1 critical, 1 high, 2 moderate), including `vite`/`esbuild` and `react-router`. The offered fixes are breaking upgrades.

Path shorthand: `schema.sql` = `supabase/migrations/20261220000001_schema.sql`, `logic.sql` = `supabase/migrations/20261220000002_logic_and_security.sql`, `local.ts` and `supabase.ts` are in `src/lib/store/`, `customer/`, `center/` and `admin/` are in `src/pages/`.

---

## 1. Plain-language summary

**Car owner.** Adds cars from a fixed list of 13 brands and 44 models. Sees when the next service is due. Finds centers that service the brand and have a price for that exact model. Requests a day and a time window (morning, afternoon, drop-off). Then follows the booking, accepts a new time, approves or declines extra work, cancels, and reviews a completed visit. Each completed visit is stamped in the car's service book, and the owner can add older services by hand.

**Service center.** Creates a profile and waits for approval. Sets services, a price per car model, and how many cars fit in each window. Accepts, declines or suggests another time. Marks a car arrived, in service, completed or no-show, and asks for approval of extra work. Can block spots for phone customers, and see customers, results and plan.

**Admin.** One page: five platform totals and a list of centers to approve, reject or suspend. There is no view of bookings, customers, reviews, payments or disputes.

---

## 2. Feature table

WORKING = ran and did what it says. PARTIAL = runs, with a gap that matters. BROKEN = fails. MISSING = no code. NOT TESTED = not run in that mode.

| # | Feature | Role | Demo status | Live status | Evidence | Notes |
|---|---|---|---|---|---|---|
| 1 | Sign up | Customer, Center | WORKING | NOT TESTED | `src/pages/SignIn.tsx:25-32`, `local.ts:82`, `supabase.ts:79`. Ran: short password blocked, duplicate email gives "already exists" | A name of only spaces and the phone "abc" are accepted. Live: see issue 9 |
| 2 | Sign in, sign out, stay signed in | All | WORKING | NOT TESTED | `local.ts:77,88`. Ran: wrong password message, reload keeps session | No "forgot password" (row 51). Sign-out is hidden for centers on phones (row 48) |
| 3 | Demo accounts and reset | All | WORKING | NOT TESTED | `local.ts:89-101`. Ran | Demo only by design. Stub check: hidden in live mode |
| 4 | Role-protected pages | All | WORKING | NOT TESTED | `src/App.tsx:37-43`. Ran: customer and center sent back from others' pages | An admin opening `/center` gets the "Set up your center" form |
| 5 | Add and edit car, update mileage | Customer | WORKING | NOT TESTED | `src/components/CarForm.tsx:24`, `customer/Garage.tsx:54-66`. Ran: empty form gives message | The same car can be added twice. Mileage can be lowered |
| 6 | Delete car | Customer | WORKING | NOT TESTED | `local.ts:215-221`, `supabase.ts:196`. Ran: blocked while a booking is open | **DB check fails:** live has no such block and erases the history (issue 4) |
| 7 | Next-service status on screen | Customer | WORKING | NOT TESTED | `src/lib/logic.ts:69-80`. Ran: overdue and due-soon cards shown | On screen only. Nothing is sent (row 43) |
| 8 | Find centers by brand and price | Customer | WORKING | NOT TESTED | `customer/Centers.tsx:19-27`. Ran: Audi owner sees the 2 VW Group centers, not the French one or the pending one | |
| 9 | Filter by area, sort by nearest | Customer | WORKING | NOT TESTED | `customer/Centers.tsx:30-36`. Ran, including location refused | |
| 10 | Center page: prices, hours, reviews | Customer | PARTIAL | NOT TESTED | `customer/CenterPage.tsx:8-103`. Ran | Demo opens a pending center by direct link. Live reviews have no reviewer name (`supabase.ts:143-146`) |
| 11 | Maps, call and WhatsApp links | Customer, Center | WORKING | NOT TESTED | `src/lib/logic.ts:92-102`. Ran: link addresses checked, not opened | |
| 12 | Request a booking | Customer | PARTIAL | NOT TESTED | `customer/Book.tsx:55-59`, `local.ts:231`, `logic.sql:104`. Ran | Past windows and duplicates are allowed (issue 7). DB check: same |
| 13 | Stop bookings when a window is full | Customer | WORKING | NOT TESTED | `local.ts:187-194`. Ran: "Full", button disabled. DB check: "That window is full" | Bypassed by suggested times (issue 6). Live check takes no lock (`logic.sql:131-144`), so simultaneous bookings may overbook; not tested |
| 14 | Unanswered requests expire | Customer, Center | WORKING | NOT TESTED | `local.ts:48-56`. Ran | Live needs a manual scheduled job (`README.md:49-52`). DB check: without it, a request 5 hours late stayed open and was accepted |
| 15 | Cancel booking | Customer | WORKING | NOT TESTED | `customer/BookingPage.tsx:70-88`. Ran | One tap, no "are you sure". Center is not notified |
| 16 | Accept a suggested time | Customer | PARTIAL | NOT TESTED | `local.ts:287`, `logic.sql:168`. Ran | No capacity check (issue 6) |
| 17 | Confirm "I'm coming" | Customer | WORKING | NOT TESTED | `customer/BookingPage.tsx:81-91`. Ran | |
| 18 | Approve or decline extra work | Customer | WORKING | NOT TESTED | `customer/BookingPage.tsx:92-112`. Ran both. DB check: cannot answer twice | |
| 19 | Review a completed visit | Customer | WORKING | NOT TESTED | `local.ts:301-311`. Ran: average recalculated to 3.7. DB check: strangers refused | |
| 20 | Service book with center stamp | Customer | WORKING | NOT TESTED | `customer/History.tsx:116-128`. Ran | **Live risk:** suspending a center turns its stamps into "Added by owner" (finding A5) |
| 21 | Add an older service by hand | Customer | PARTIAL | NOT TESTED | `customer/History.tsx:11-40`. Ran | A date in 2099 is accepted. Mileage "abc" is dropped silently. The empty-form error only says "What was done" |
| 22 | Copy the service book | Customer | WORKING | NOT TESTED | `customer/History.tsx:64-68`. Ran, clipboard read back | Plain text a seller can edit. There is no link a buyer can check |
| 23 | Pause booking after 3 no-shows | Customer | WORKING | NOT TESTED | `local.ts:242`, `logic.sql:134-138`. Ran. DB check: works | Demo never ends the pause; live ends it after 90 days |
| 24 | Create center profile | Center | PARTIAL | NOT TESTED | `center/CenterProfile.tsx:31-44`. Ran: empty form and no brand blocked | Closing time before opening time is accepted. Latitude "abc" is saved as empty |
| 25 | Edit center profile | Center | PARTIAL | NOT TESTED | `local.ts:114-121`. Ran | If a closed day is opened later, its capacity stays 0 and the owner is not told |
| 26 | Today page | Center | PARTIAL | NOT TESTED | `center/Today.tsx:14-27`. Ran | **A car still in the workshop from yesterday disappears** (finding A3) |
| 27 | Schedule, 7 days | Center | PARTIAL | NOT TESTED | `center/Schedule.tsx:12-19`. Ran | Same gap: only today and later |
| 28 | Accept a request | Center | WORKING | NOT TESTED | `center/shared.tsx:65`. Ran. DB check: another center is refused | |
| 29 | Suggest another time | Center | PARTIAL | NOT TESTED | `center/shared.tsx:71-84`. Ran | Does not show full windows (issue 6) |
| 30 | Decline with a note | Center | WORKING | NOT TESTED | `center/shared.tsx:85-89`. Ran | |
| 31 | Arrived, then start service | Center | WORKING | NOT TESTED | `local.ts:339`, `logic.sql:226`. Ran. DB check: steps cannot be skipped | A booking for a later day can be marked arrived |
| 32 | Ask approval for extra work | Center | PARTIAL | NOT TESTED | `center/CenterBooking.tsx:113-120`. Ran | The error appears behind the dialog, so the button looks dead (finding A7). DB check: live accepts an empty description |
| 33 | Complete and stamp | Center | PARTIAL | NOT TESTED | `center/CenterBooking.tsx:122-146`. Ran. DB check: blocked while extra work is pending | Price 0 and wrong mileage accepted (issue 3) |
| 34 | Mark no-show | Center | PARTIAL | NOT TESTED | `center/CenterBooking.tsx:82`. Ran | Works **before** the visit day (finding A4) |
| 35 | Services and prices per model | Center | WORKING | NOT TESTED | `center/Prices.tsx:9-98`. Ran: add, edit, delete, price 0 refused, fill all 22 models | "Fill all" clears every "Includes" text (`center/Prices.tsx:58`) |
| 36 | Delete a service | Center | PARTIAL | NOT TESTED | `local.ts:156-162`. Ran | In demo, old bookings lose their title. Live fails silently (issue 5) |
| 37 | Capacity per window | Center | WORKING | NOT TESTED | `center/Capacity.tsx`, `local.ts:181`. Ran | "-3" is saved as 0, but the box still shows -3 |
| 38 | Block a spot, remove a block | Center | WORKING | NOT TESTED | `center/shared.tsx:95-130`. Ran | Allows 9 spots on a 4-spot window, and past dates |
| 39 | Close a whole day | Center | PARTIAL | NOT TESTED | `center/shared.tsx:109`, `center/Schedule.tsx:37`. Ran | **There is no way to reopen the day in the app** (finding A6) |
| 40 | Customer list | Center | WORKING | NOT TESTED | `center/Customers.tsx`. Ran: 3 customers, correct visits and totals | |
| 41 | Results page | Center | PARTIAL | NOT TESTED | `center/Insights.tsx:8-27`. Ran | "Came back" was 100% in the demo because it counts no-shows and unanswered requests |
| 42 | Plan page | Center | PARTIAL | NOT TESTED | `center/Plan.tsx`. Ran | Display only. Says customers returned "through reminders", which do not exist |
| 43 | Reminders sent to customers | Customer, Center | MISSING | MISSING | No email, SMS, push or WhatsApp sending in `src/` or `supabase/` | Issue 10 |
| 44 | Suggest another center after no reply | Customer | MISSING | MISSING | Promised at `src/lib/i18n.tsx:49`. Ran: expired page suggests nothing | Issue 10 |
| 45 | Pay for the plan, end the trial | Center | MISSING | MISSING | Ran: no button or link. A center whose trial ended in 2020 was still listed | Issue 10 |
| 46 | Admin: approve, reject, suspend | Admin | WORKING | NOT TESTED | `admin/Admin.tsx:51-53`. Ran all three | **DB check: works only once an admin exists, and none can be created (finding A1).** Reject and suspend take one tap, with no reason. A suspended center can still accept old requests |
| 47 | Admin: platform totals | Admin | WORKING | NOT TESTED | `admin/Admin.tsx:23-31`. Ran: 3 centers, 3 owners, 9 bookings | |
| 48 | Phone layout, 390px | All | PARTIAL | NOT TESTED | Ran 20 pages in each language. 19 fit; `/admin` overflows (474px English, 514px Arabic) | Centers cannot sign out or change language at 900px or less (`src/styles.css:267`) |
| 49 | Arabic and right-to-left | All | PARTIAL | NOT TESTED | `src/lib/i18n.tsx:104-187`. Ran all pages | Still English: every store error, area names, demo account text, parts of the admin table, and "Spots" (`center/shared.tsx:123`) |
| 50 | New requests appear by themselves | Center | MISSING | MISSING | No subscription or polling in `src/` | Issue 8 |
| 51 | Reset a forgotten password | All | MISSING | MISSING | No such method in `src/lib/store/types.ts:14-22` | A locked-out user needs help by hand |

**Count (51 features)**

| Mode | WORKING | PARTIAL | BROKEN | MISSING | NOT TESTED |
|---|---|---|---|---|---|
| Demo | 28 | 18 | 0 | 5 | 0 |
| Live | 0 | 0 | 0 | 5 | 46 |

---

## 3. Used vs unused

### Nothing uses these

| Type | Items |
|---|---|
| Store methods (1 of 47) | `updateProfile` (`src/lib/store/types.ts:21`, `local.ts:100`, `supabase.ts:90`). **So users cannot change their name or phone** |
| Exports | `brandName` (`local.ts:404`), `ACTIVE_STATUSES` (`src/lib/types.ts:11`). Another 10 are exported but used only in their own file: `listV`, `itemV`, `Lang`, `isoDay`, `DueState`, `Persona`, `SignUpInput`, `CenterPlan`, `ExtraStatus`, `Cover` |
| Components | None. The `defaultDay` option of `BlockSpot` (`center/shared.tsx:95`) and the `tile` option of `Mark` (`src/components/ui.tsx:10`) are never set |
| Icons | `bolt` (`src/components/ui.tsx:62`) |
| Translation keys (6 of 269) | `auth.title`, `history.verified`, `history.next`, `c.prices.updated`, `optional`, `egp.month`. `centers.noPrice` is used but can never show, because centers without a price are filtered out (`customer/Centers.tsx:26`) |
| CSS classes | `.divider` (`src/styles.css:87`), `.topbar-light` (`src/styles.css:218-220`). Found by text search, so a few more may exist |
| Packages | `@fontsource/ibm-plex-sans-arabic`. The README says it is the body font (`README.md:100`), but the app loads Alexandria (`src/styles.css:6-8`) |

### Database

| Item | Situation |
|---|---|
| `brands`, `car_models` tables | The app never reads them; it uses `src/lib/catalog.json`. The database uses `car_models` for links and a brand check (`logic.sql:119`). Both lists match today (44 of 44), but must be kept in step |
| `bookings.mileage_at_service`, `extra_work.decided_at`, `service_records.notes`, `booking_events.actor` | Saved, never shown |
| `service_packages.kind`, `service_packages.duration_min` | Asked for in the form (`center/Prices.tsx:77`), never used after that |
| `bookings.updated_at` | Used only inside `expire_requests()` (`logic.sql:97`) |
| `centers.plan` value `free` | Nothing sets it. The Plan page would call it "Pro" (`center/Plan.tsx:18-24`) |
| `centers.trial_ends_at` | Shown, never enforced |
| `expire_requests()` | Nothing calls it unless the README's scheduled job is set up |

---

## 4. Promised but not built

| Promise | Where it is said | Reality |
|---|---|---|
| "reminders when service is due" | `src/lib/i18n.tsx:15,22,23` | Only a message seen when the owner opens the app |
| "Automatic reminders that send your customers back to you" (a paid-plan benefit) | `center/Plan.tsx:34` | Nothing is sent |
| "came back more than once through reminders" | `center/Plan.tsx:28` | Shows a real count, credited to a feature that does not exist |
| "The no-show rate drops when customers confirm from the reminder" | `center/Insights.tsx:49` | No reminder is sent, and nothing measures this |
| "If they don't answer, we'll suggest another center" | `src/lib/i18n.tsx:49` | No code |
| "Pay by InstaPay, Vodafone Cash or Fawry" | `src/lib/i18n.tsx:88` | No payment code, details or button |
| "90-day free trial, then 800 EGP/month" | `README.md:23` | Nothing happens when the trial ends |
| "The price you see is the price you pay" | `src/lib/i18n.tsx:14` | A center can enter any final price. It sees a warning only (`center/CenterBooking.tsx:143`). DB check: 99,999 accepted on a 2,600 quote with no approved extra |
| "Extra work … must be approved by the customer" | `README.md:18` | True for extra-work requests, but skipped by typing a higher final price |
| "Triggers stop users from changing their own … rating" | `README.md:70` | False (issue 1) |
| "Make yourself admin" SQL | `README.md:60-63` | Does nothing (finding A1) |
| `local.ts` has the "same rules as the SQL" | `README.md:87`, `local.ts:1` | Several differ, see section 5 |
| "Our team reviews new centers within a day" | `src/lib/i18n.tsx:90` | A promise about people. The app does not alert the team |
| "phone us", "Contact Sala7ny", "Contact support" | `src/lib/i18n.tsx:96`, `logic.sql:137` | No phone number, email or link anywhere |

---

## 5. Demo vs live differences

| Topic | Demo | Live |
|---|---|---|
| Delete a car with an open booking | Refused (`local.ts:217`) | Allowed, and erases everything (`schema.sql:167`) |
| Delete a car with history | Bookings and records are kept | Bookings, records and reviews are erased (`schema.sql:211,228`) |
| Delete a service with bookings | Works | Refused by the database, with no message (`schema.sql:169`, `center/Prices.tsx:106`) |
| Expiring requests | Automatic (`local.ts:48`) | Needs a scheduled job set up by hand |
| No-show pause | Never ends (`local.ts:242`) | Ends 90 days after the last no-show (`logic.sql:136`) |
| Who can book | Customers (`local.ts:232`) | Anyone with a car, **including a center booking and reviewing itself** (`logic.sql:112`) |
| Extra work with no description | Refused (`local.ts:353`) | Accepted (`logic.sql:250-259`) |
| Cancel reason | Timeline only (`local.ts:280`) | Also replaces the center's note (`logic.sql:153`) |
| Reviewer's first name | Shown (`local.ts:140`) | Blank |
| Pending or suspended center | Page can still be opened | Hidden, so past visits lose the center name and stamp |
| "Today" | The device's date | The database's date (`logic.sql:129,283`). Usually UTC, so it can be a day behind just after midnight in Cairo |
| Two centers on one account | Uses the first | Database allows two (DB check). `myCenter` expects one at most (`supabase.ts:116`), so it would error |

---

## 6. Reported issues

| # | Issue | Result | Evidence |
|---|---|---|---|
| 1 | Center can edit its own rating | **CONFIRMED** | `logic.sql:28-34` leaves out the rating columns. DB check: owner set 5.0 with 999 reviews, and a customer saw it. The next real review recalculates it |
| 2 | Any user can call `log_event()` and `expire_requests()` | **CONFIRMED**, and worse: no sign-in needed | `logic.sql:380-381`. DB check: access list still has `=X` (everyone). A stranger and an anonymous visitor added "FORGED: pay 9999 cash" to a customer's timeline. They need the booking ID. Calling `expire_requests()` twice also duplicated an event |
| 3 | Completing with price 0 or low mileage | **CONFIRMED** in both | `logic.sql:261-287`, `local.ts:357`. DB check: price 0 and mileage 5 saved as a verified record on a 100,000 km car. Price -500 was accepted too. In demo, a blank price becomes 0 |
| 4 | Deleting a car in live erases bookings and records | **CONFIRMED** | `schema.sql:167,211`. DB check: 8 bookings and 4 records became 0, including open bookings. A review went too, moving the center's rating from 3.0 to 5.0 |
| 5 | Deleting a used service fails in live, works in demo | **CONFIRMED** | `schema.sql:169`. DB check: foreign key error. Stub check: the owner sees **no message**, because the page ignores the error (`center/Prices.tsx:106`) |
| 6 | Suggested times skip capacity and date checks | **CONFIRMED** | `logic.sql:168-176,216-220`, `local.ts:287,332`. DB check: a day 30 days ago was suggested and confirmed, and a full window went to 3 of 2. Demo: a window with 0 capacity was confirmed. The screen offers only today and later, so past days need a direct call |
| 7 | Past windows today, and duplicates | **CONFIRMED** in both | `logic.sql:129`, `local.ts:240`. Demo at 20:00: the 9:00–13:00 window showed "3 left" and was booked. Two identical bookings were accepted in demo and DB check. Clarification: earlier **days** are refused. The database also accepts a day 10 years ahead |
| 8 | No live updates for centers | **CONFIRMED** | No subscription in `supabase.ts`. Stub check: 0 requests and 0 open connections in 15 to 20 idle seconds. Clarification: returning to the browser tab, or acting in the app, does refresh |
| 9 | No message after sign-up when email confirmation is on | **CONFIRMED** (stub check) | `supabase.ts:79-86`, `src/pages/SignIn.tsx:21-31`. The user lands on an empty "Welcome back" form. Not checked against real Supabase login |
| 10 | Reminders, another center, payment not built | **CONFIRMED** | See section 4 |

### Additional findings

| # | Finding | Evidence |
|---|---|---|
| A1 | **No one can become admin in live mode.** The trigger puts the old role back unless an admin is already signed in. Approving a center by SQL is undone the same way | `logic.sql:5-16,18-39`. DB check: after the README SQL the role is still `customer`; after an SQL approval the center is still `pending` |
| A2 | **Missing table permissions.** Only functions are granted, not tables | `logic.sql:368-381`. DB check without the old defaults: "permission denied" on all 5 tables tried. Whether it affects you depends on your project's age and settings. [Supabase notice](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically) |
| A3 | **Cars kept overnight vanish** from Today and Schedule. They open only by direct link, so they are easily never completed | `center/Today.tsx:14,25`, `center/Schedule.tsx:15`. Ran in demo |
| A4 | A center can mark a **future** booking as a no-show. Three of these block the customer from every center | `logic.sql:235`. DB check: 3 no-shows on visits 20 to 22 days ahead, then booking was refused. Demo: same for tomorrow's booking |
| A5 | Suspending a center in live makes its verified visits read "Added by owner" | `customer/History.tsx:125`, `logic.sql:320`. DB check: customer cannot read the suspended center. Demo with that center removed showed the wrong label |
| A6 | A closed day cannot be reopened. The delete button is hidden on closed days | `center/Schedule.tsx:37-63`. Ran in demo |
| A7 | Errors in the "extra work" and "complete" dialogs show behind the dialog | `center/CenterBooking.tsx:91,113-146`. Ran for extra work; the complete dialog is built the same way |
| A8 | A center can book itself, complete the visit and give itself 5 stars | `logic.sql:112,188`. DB check: rating rose from 1.0 to 3.0 |

What held up in the DB check: users cannot give themselves the admin role, clear their no-shows, approve their own center, edit bookings directly, fake a verified record, or read strangers' cars, bookings and records.

---

## 7. Top 10 fixes, by risk

| # | Fix | Why it matters |
|---|---|---|
| 1 | Make it possible to create the first admin (A1) | Live mode cannot start without it |
| 2 | Add explicit table permissions to the migrations (A2) | Every live page may fail with "permission denied" |
| 3 | Close `log_event()` and `expire_requests()` to the public (issue 2) | Anyone can put false messages, including payment demands, in a booking |
| 4 | Stop car deletion from erasing bookings, records and reviews (issue 4) | One tap permanently destroys the service book you are selling |
| 5 | Check final price and mileage, and require approval above the agreed total (issue 3, section 4) | Protects the main promise and the value of the stamp |
| 6 | Protect ratings: lock the rating columns and block self-booking (issue 1, A8) | Customers choose centers by rating |
| 7 | Allow no-show only once the visit time has come (A4) | One center can lock a customer out of the whole platform |
| 8 | Check capacity, date, time and duplicates on booking and on suggested times (issues 6, 7) | Overbooking and customers arriving for impossible visits |
| 9 | Keep centers informed: live updates, overnight cars, reopening a closed day (issue 8, A3, A6) | Missed requests expire and unfinished jobs are forgotten |
| 10 | Remove or build the reminder, payment and "another center" promises, and show the missing messages (issues 5, 9, 10, A7) | Centers would pay for a benefit that does not exist, and new users get stuck at sign-up |

Suspended centers losing their stamps (A5) comes next, and matters before the first suspension.

---

## Appendix A. Pages, buttons, forms and links

| Page | Who | Actions |
|---|---|---|
| `/` | Everyone | Sign in or own name, "Find a center for my car", "I run a service center" (twice), language, reset demo (`src/pages/Landing.tsx`) |
| `/signin`, `/signin?as=center` | Everyone | Sign in and Create account tabs, role choice, form (name, phone, email, password), switch link, 6 demo accounts, logo link (`src/pages/SignIn.tsx`) |
| All `/app` pages | Customer | Logo, 4 menu links, language, sign out (`src/App.tsx:81-114`) |
| `/app` | Customer | Add car, edit, remove (with confirmation), update mileage, book service, service book, alert cards, open bookings (`customer/Garage.tsx`) |
| `/app/centers` | Customer | Car buttons, area list, nearest to me, center cards, "All areas" (`customer/Centers.tsx`) |
| `/app/centers/:id` | Customer | Back, Maps, call, WhatsApp, Book per service (`customer/CenterPage.tsx`) |
| `/app/book/:centerId/:packageId` | Customer | Back, 14 days, 3 windows, note, send; then Bookings and My garage links (`customer/Book.tsx`) |
| `/app/bookings` | Customer | Booking rows, "Find a center" when empty (`customer/Bookings.tsx`) |
| `/app/bookings/:id` | Customer | Accept new time, cancel, confirm coming, approve, decline, stars, comment, send review, Maps, call, WhatsApp (`customer/BookingPage.tsx`) |
| `/app/history` | Customer | Car buttons, copy, add older service (6 fields), book service (`customer/History.tsx`) |
| All `/center` pages | Center | 8 menu links, language, sign out (hidden at 900px or less). Setup form until a center exists (`center/CenterLayout.tsx`) |
| `/center` | Center | Block a spot; accept, suggest, decline; booking rows (`center/Today.tsx`, `center/shared.tsx`) |
| `/center/schedule` | Center | Block a spot, booking rows, delete block (`center/Schedule.tsx`) |
| `/center/bookings/:id` | Center | Back, call, WhatsApp, accept, suggest, decline, arrived, no-show, start, extra work, complete (`center/CenterBooking.tsx`) |
| `/center/prices` | Center | Add service, service tabs, delete service, fill all, set, save and delete price (`center/Prices.tsx`) |
| `/center/capacity` | Center | 21 number boxes, saved on leaving the box (`center/Capacity.tsx`) |
| `/center/customers` | Center | WhatsApp per customer (`center/Customers.tsx`) |
| `/center/insights`, `/center/plan` | Center | No actions (`center/Insights.tsx`, `center/Plan.tsx`) |
| `/center/profile` | Center | 11 fields, closed days, brands, save (`center/CenterProfile.tsx`) |
| `/admin` | Admin | Approve, reject, suspend, phone links, language, sign out (`admin/Admin.tsx`) |
| Any other address | Everyone | Goes to `/` (`src/App.tsx:146`) |

## Appendix B. Store methods

Numbers are line numbers in `local.ts` (demo) and `supabase.ts` (live).

| Method | Demo | Live | Called by |
|---|---|---|---|
| `currentUser` | 73 | 68 | `src/App.tsx:117`, `SignIn.tsx:22` |
| `signIn` | 77 | 74 | `SignIn.tsx:28` |
| `signUp` | 82 | 79 | `SignIn.tsx:29` |
| `signOut` | 88 | 87 | `src/App.tsx:101`, `admin/Admin.tsx:20`, `center/CenterLayout.tsx:32,75` |
| `personas` | 89 | 88 | `SignIn.tsx:33` |
| `signInAs` | 99 | 89 | `SignIn.tsx:103` |
| `updateProfile` | 100 | 90 | **Nothing** |
| `resetDemo` | 101 | 95 | `src/App.tsx:52` |
| `listCenters` | 104 | 98 | `customer/Centers.tsx:21` |
| `getCenter` | 109 | 109 | `customer/Book.tsx:15`, `customer/CenterPage.tsx:12`, `customer/History.tsx:54` |
| `myCenter` | 110 | 113 | `center/CenterLayout.tsx:19`, `center/CenterProfile.tsx:11` |
| `saveCenter` | 114 | 119 | `center/CenterProfile.tsx:35` |
| `setCenterBrands` | 137 | 138 | `center/CenterProfile.tsx:41` |
| `centerReviews` | 138 | 143 | `customer/CenterPage.tsx:15` |
| `listPackages` | 145 | 149 | `center/CenterBooking.tsx:15`, `center/Prices.tsx:103`, `customer/Book.tsx:16`, `customer/CenterPage.tsx:14`, `customer/Centers.tsx:23` |
| `savePackage` | 149 | 153 | `center/Prices.tsx:77` |
| `deletePackage` | 156 | 157 | `center/Prices.tsx:132` |
| `savePrice` | 163 | 158 | `center/Prices.tsx:15,58` |
| `deletePrice` | 172 | 162 | `center/Prices.tsx:31` |
| `listWindows` | 180 | 168 | `center/Capacity.tsx:10` |
| `saveWindow` | 181 | 171 | `center/Capacity.tsx:30` |
| `capacity` | 195 | 174 | `center/Schedule.tsx:17`, `center/Today.tsx:16`, `customer/Book.tsx:27` |
| `listBlocks` | 196 | 180 | `center/Schedule.tsx:15`, `center/Today.tsx:17` |
| `addBlock` | 199 | 183 | `center/shared.tsx:109` |
| `removeBlock` | 200 | 184 | `center/Schedule.tsx:54` |
| `myCars` | 206 | 187 | `customer/Book.tsx:17`, `customer/CenterPage.tsx:13`, `customer/Centers.tsx:14`, `customer/Garage.tsx:74`, `customer/History.tsx:48` |
| `saveCar` | 207 | 191 | `src/components/CarForm.tsx:26`, `customer/Garage.tsx:61` |
| `deleteCar` | 215 | 196 | `customer/Garage.tsx:149` |
| `carRecords` | 222 | 197 | `customer/Garage.tsx:75`, `customer/History.tsx:51` |
| `addManualRecord` | 223 | 201 | `customer/History.tsx:18` |
| `createBooking` | 231 | 206 | `customer/Book.tsx:57` |
| `myBookings` | 255 | 213 | `customer/Bookings.tsx:34`, `customer/Garage.tsx:76` |
| `getBooking` | 261 | 219 | `center/CenterBooking.tsx:14`, `customer/BookingPage.tsx:13` |
| `cancelBooking` | 276 | 223 | `customer/BookingPage.tsx:70,78,88` |
| `confirmAttendance` | 282 | 224 | `customer/BookingPage.tsx:87` |
| `acceptProposal` | 287 | 225 | `customer/BookingPage.tsx:69` |
| `decideExtra` | 294 | 226 | `customer/BookingPage.tsx:104,105` |
| `addReview` | 301 | 227 | `customer/BookingPage.tsx:118` |
| `centerBookings` | 314 | 230 | `center/CenterLayout.tsx:22`, `center/Insights.tsx:10`, `center/Schedule.tsx:15`, `center/Today.tsx:14` |
| `centerRespond` | 326 | 237 | `center/shared.tsx:65,73,87` |
| `advanceBooking` | 339 | 239 | `center/CenterBooking.tsx:81,82,84` |
| `requestExtra` | 350 | 241 | `center/CenterBooking.tsx:115` |
| `completeBooking` | 357 | 243 | `center/CenterBooking.tsx:125` |
| `centerCustomers` | 372 | 246 | `center/Customers.tsx:10` |
| `allCenters` | 385 | 262 | `admin/Admin.tsx:12` |
| `setCenterStatus` | 386 | 266 | `admin/Admin.tsx:51,52,53` |
| `platformStats` | 390 | 269 | `admin/Admin.tsx:13` |

## Appendix C. Database objects

**Tables (15).** All have row-level security switched on (`logic.sql:290-304`).

| Table | Defined | Who can read | Who can write directly | Used by |
|---|---|---|---|---|
| `brands`, `car_models` | `schema.sql:20,27` | Everyone | Admin | `create_booking`, foreign keys |
| `profiles` | `schema.sql:38` | Self, admin, centers with a booking from that person | Self (role and no-shows protected), admin | Sign-in, booking pages, customers, admin totals |
| `centers` | `schema.sql:71` | Everyone if approved; owner; admin | Owner (some columns protected), admin | Search, center pages, admin |
| `center_brands` | `schema.sql:101` | Everyone | Owner | Search, profile |
| `service_packages`, `package_prices` | `schema.sql:108,120` | Everyone, **including pending centers' prices** | Owner | Prices, booking |
| `capacity_windows` | `schema.sql:132` | Everyone | Owner | Capacity, booking |
| `capacity_blocks` | `schema.sql:141` | Owner, admin | Owner | Block a spot |
| `cars` | `schema.sql:152` | Owner, centers with a booking | Owner | Garage, booking |
| `bookings` | `schema.sql:164` | Customer, center, admin | Nobody; functions only | All booking pages |
| `booking_events` | `schema.sql:188` | Customer, center, admin | Nobody; functions only | Timeline |
| `extra_work` | `schema.sql:198` | Customer, center (**not admin**) | Nobody; functions only | Extra work |
| `service_records` | `schema.sql:209` | Car owner, center (**not admin**) | Car owner, unverified only | Service book |
| `reviews` | `schema.sql:226` | Everyone | Nobody; `add_review` only | Center page |

**Functions (20)**

| Function | Defined | Used by |
|---|---|---|
| `handle_new_user` | `schema.sql:49` | Trigger on sign-up |
| `is_admin`, `owns_center` | `schema.sql:65,96` | Access rules, triggers, center functions |
| `refresh_center_rating` | `schema.sql:236` | Trigger on reviews |
| `protect_profile_columns`, `protect_center_columns` | `logic.sql:5,18` | Triggers |
| `touch_updated_at` | `logic.sql:41` | Trigger on bookings |
| `window_capacity` | `logic.sql:48` | `capacity`, `create_booking` |
| `log_event` | `logic.sql:80` | The booking functions |
| `expire_requests` | `logic.sql:85` | Manual scheduled job only |
| `create_booking`, `cancel_booking`, `confirm_attendance`, `accept_proposal`, `decide_extra_work`, `add_review` | `logic.sql:104,150,160,168,178,188` | Customer store methods |
| `center_respond`, `advance_booking`, `request_extra_work`, `complete_booking` | `logic.sql:201,226,250,261` | Center store methods |

**Triggers (5):** `on_auth_user_created` (`schema.sql:62`), `reviews_rating` (`schema.sql:245`), `profiles_protect` (`logic.sql:15`), `centers_protect` (`logic.sql:38`), `bookings_touch` (`logic.sql:43`).

**Access rules (28):** `logic.sql:307-366`, summarized by table above.

# Working on Sala7ny

One repo, two products on the same origin:

| Product | Page | Entry | Who uses it |
|---|---|---|---|
| Customer app | `app.html` | `src/entries/customer.tsx` | Car owners. A phone app, to be packaged with Capacitor later. Don't install Capacitor yet |
| Website | `index.html` | `src/entries/website.tsx` | Landing page, service center dashboard, admin (us). Mostly desktop, but must work on phones |

Neither product may import the other's pages. Links between them come from `src/lib/product.ts`.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Both products: `/` and `/app.html`. Demo mode when there is no `.env` |
| `npm run dev:shared` | Development only. The same demo, with one set of data for every device on the Wi-Fi. See "Testing on a phone" |
| `npm run build` | Type check, then both products in `dist/` |
| `npm run build:demo` | Two self-contained files in `dist-demo/` |
| `npm run check:split` | After a build: proves neither product contains the other's pages, and that nothing from `dev:shared` is in a build |
| `npm run test` | Unit tests |
| `npm run test:e2e` | Browser tests of both products, also with two separate devices (`shared.spec.ts`). First time only: `npx playwright install chromium` |

### Ports

Both agents work at the same time, each in their own folder, so each uses their own ports:

| Agent | `npm run dev` | `npm run test:e2e` |
|---|---|---|
| Claude Code | 5173 (default) | 5199 (default) |
| Codex | 5174: `npm run dev -- --port 5174 --strictPort` | 5200: set `E2E_PORT=5200` |

Set the port in PowerShell with `$env:E2E_PORT=5200; npm run test:e2e`, or in bash with `E2E_PORT=5200 npm run test:e2e`. The tests start two servers, the second one 100 ports higher for `dev:shared` (5299 or 5300), and stop with an error if a port is busy. Don't stop the other agent's server; pick another port.

Demo password for every account: `demo`. Admin sign-in is `/#/admin`; keep it unlinked.

### Testing on a phone

1. Run `npm run dev:shared` on the laptop. Allow Node.js in the Windows firewall if it asks.
2. On a phone on the same Wi-Fi, open the "On your phone" address it prints, such as `http://192.168.1.13:5173/app.html`.
3. Stop it with Ctrl+C when you're done.

- The data is in `.demo-data/shared.json`, which git ignores. Each device keeps its own signed-in user and language.
- Everyone on the Wi-Fi can open it and read the data, so use a Wi-Fi you trust and never type a real password.
- "Near me" doesn't work on the phone, because browsers give the location only to https pages.
- A save names the revision it started from. If another device saved first, `src/lib/store/shared.ts` loads that data and runs the method again. The server side is `scripts/shared-demo.mjs`, and its text is in `src/locales/shared-demo.ts`.

## Who owns what

Edit only your own files. If you need a change in someone else's, add it to `SHARED-REQUESTS.md`.

| Owner | Files |
|---|---|
| Claude Code | `src/pages/customer`, `src/styles/customer.css`, `src/locales/customer.ts`, and everything shared: `src/entries`, `src/components`, `src/lib`, `src/styles.css`, `src/locales/common.ts`, `app.html`, `index.html`, configs, `scripts`, `tests` |
| Codex | `src/pages/center`, `src/pages/admin`, `src/pages/Landing.tsx`, `src/styles/dashboard.css`, `src/locales/center.ts` (includes landing text), `src/locales/admin.ts` |
| Nobody, until the owner says so | `supabase/`, `src/lib/store/supabase.ts`, `src/lib/store/live.ts`. Write what you need in `DB-FOLLOWUPS.md` |

## Brand

- Keep the logo, colors and fonts (Outfit for English, Alexandria for Arabic). Use the variables at the top of `src/styles.css`, never new hex values.
- Night indigo is the field, orange is for actions, white cards sit on top.
- **Button color rule:** text and icons on orange are always night indigo (`var(--night)`), never white, on both products and in every state. White on our orange is too hard to read. A disabled orange button is `--orange-soft` with `--muted` text.
- Every screen works in English and Arabic (right to left), at 390px and 1280px.
- Arabic is Egyptian dialect and always uses Western digits.

## Shared rules

The logic is in `src/lib/logic.ts` and is enforced in `src/lib/store/local.ts`, and in SQL for live mode (migration 07). Change both, and add a case to `tests/db/rules.test.ts`, which runs one list against both. Screens use the same functions to disable what isn't allowed. Don't write a second version in a page.

- All times are Africa/Cairo. Use `today()` and `cairoNow()`, never `new Date()` for "today".
- Morning is 9:00-13:00, afternoon 13:00-18:00, drop-off until the center closes. Morning and afternoon can be picked until they start, drop-off until closing.
- A booked, suggested or accepted time needs a free spot. When moving a booking, it doesn't count itself.
- One open booking per car, day and window, across all centers.
- The end of a visit is saved on the booking (`ends_at`), and the end of a suggested time in `proposed_ends_at`. Never work out the end of an existing booking from the center's hours. New hours, closed days or spots affect only new bookings and suggestions.
- A center that accepts less than 2 hours before the visit ends can't mark a no-show (`acceptedLate`). This doesn't apply when the customer accepted a suggested time.
- A center's response time counts only its opening hours (`answerBy`). A suggested time waits 24 hours for the customer. Show these with `fmtBy`, never as a number of hours.
- At most 30 days ahead, 5 requests waiting and 10 new ones a day.
- No-show only from the end of the window until the end of the 3rd full day after the visit day. The customer can cancel until the window ends, and can close a visit that was never marked after those 3 days. Never both at the same moment.
- The original time of a request can't be accepted after its window has ended, even when a suggested time is still waiting.
- After 90 days without a missed visit the count starts again at 0 (`noShowsNow`).
- A customer needs a mobile number to book (`needsMobile`), and cannot remove it while a booking is open.
- Closing a center (`closeCenter`) can't be undone. `closed_at` says it, not the status, so check `closed_at` before you offer anything. Its phone, WhatsApp and address are for the admin only. `endedByClosing` finds the visits it ended.
- Suspending or rejecting a center needs a reason and closes its open requests. A suspended center can only start, add extra work to and complete cars that already arrived. Its customers can cancel at any time, without a missed visit. Approving it again closes the visits that passed.
- The reason is only for the owner and the admin. Never put it on `PublicCenter`.
- A center sees the customer and the car only for open, completed and missed visits. Show them with `bookingCar` and `bookingCustomer`, never `carLabel`, on the center's pages.
- The 90-day trial starts at the first approval and never again. "Paid until" is worked out from the payments that aren't voided (`paidUntil`), never saved. Payments are never edited or deleted, only voided with a reason. An overdue center stays open (`billing`).
- A payment's note and void reason are only for the admin.
- Next to a text that says to contact us, show `ContactUs`. It hides itself when no support number is set. Never write a number in the code. Make every call and WhatsApp link with `telLink` and `waLink`: they give null for a number that doesn't work, and then no button shows.
- Every admin change adds one line to `admin_actions`.
- Completing needs a price above 0 and at most quote + approved extras, plus the mileage. A lower mileage needs a confirmation and then replaces the car's reading.
- Account phones and WhatsApp are Egyptian mobiles. A center's main phone may be a landline. A phone is checked only when new or changed.
- The demo's `02 0000` numbers are fictional on purpose. Don't replace them with real-looking mobiles.
- Names can't be blank.
- `saveCenter` always takes the whole form. `centerBookings` always takes a range of days; use `centerOpenBookings` for open visits and `centerNumbers` or `centerCustomers` for counts. Never count from a list of all bookings.

Text and formatting:

- Throw errors as English messages listed in `src/lib/errors.ts`. `useAction` and `useQuery` translate them. A test fails if one is missing.
- Format with `egp`, `km`, `num`, `fmtDay` and `fmtTime`. Show areas with `areaName` and centers with `centerName`.
- Each translation key lives in one file. Text used by both products goes in `common.ts`.

Sign-in: the customer app, the center dashboard and the admin page each keep their own user, in the demo and live (`areaNow` in `product.ts`). A page opened with another kind of account shows `WrongPage` and never redirects.

Live sign-ins are in `src/lib/store/live.ts`, and nowhere else:

- Only that file calls `createClient`. A data call in `supabase.ts` uses its own `sb`, so it stays in the area where it started.
- Sign out with `useAuth().signOut`, never `store.signOut`: it also says when the server could not be told.
- Load data with `useQuery`. It drops the previous user's data at once, and answers that come too late.
- Only a refusal by the sign-in service ends a session. A connection problem never does.
- No client reads a session from the address. `src/lib/link.ts` is the first import of both entries: it cleans the address and keeps our own email links. The one exception is a code from Google, only in the customer app and only when this browser wrote down the matching secret at most 10 minutes ago (`readBack`). Never let any other code in. A link does nothing before a button is pressed (`LinkPage`).
- Emails lead only to `emailHome()`, never to an address that came with something else.
- An answer about an email never says whether it has an account.
- Google sign-in needs `VITE_GOOGLE_SIGNIN=on` and shows only in the customer app, never in the demo. Whoever comes with it is a customer. The button follows Google's rules, so its colors are the only ones not from `styles.css`.
- Everything that changes a password, deletes an account or closes a center types the current password again (an account without one continues with Google again to delete it), and the server or the database checks it too.

Two steps for admins, live only (migration 17, `TwoStep.tsx`, section L of the plan):

- Every right of an admin asks `private.is_admin()`, which needs the role and `aal2`. Never check `role = 'admin'` for a right in SQL. `twostep.test.ts` finds a new admin function by itself: add it to its list.
- The app has no way around the code. A lost phone is removed on the Supabase side only.
- In tests, `b.as('admin')` has two steps. With `asUser` you give the claims yourself.

CAPTCHA (`captcha.ts`, `Check.tsx`), off without `VITE_TURNSTILE_SITE_KEY` and never in the demo:

- A call that Supabase protects (sign-in with a password, sign-up, reset, sending again) goes through `human(...)` in `live.ts`, and its form has a `<Check />`. A token is used once.
- Nothing of Cloudflare is loaded without the setting.

Deleting an account (`delete_my_account()` in migration 13, and `deleteAccount` in `local.ts`):

- A new column with text must be added to `TEXTS` in `tests/db/accounts.test.ts`, with what a deletion does to it.
- A new function that starts something for a customer locks the profile first (`private.lock_me()` or `lock_customer`), then the car, then the booking. A new table gets the policy "only with an account".
- Show the name of a customer on other people's pages with `personName` or `bookingCustomer`, never directly.

Messages and jobs (migrations 15 and 16, `supabase/functions/send-messages`, section K of the plan):

- A message holds ids only, never a name, number, address or text. A new kind needs four things: the list in `messages_kind`, when it is written, when it is still true (`message_content`), and its text in `emails.ts` in both languages. Tests fail if one is missing.
- Only a clear answer about the receiver's address is final (`outcomeOf`). A problem with our key, sender or domain, or words that we don't know, never uses up a try.
- Writing a message never stops a booking. Sending locks the profile first, then the message.
- Jobs run often and decide by the clock in Cairo. Running twice changes nothing.
- Never log an address, name, number, ticket or key. Escape every text from a person.
- `emails.ts` cannot import the app, so it has its own `fmtDay`, `fmtBy`, `egp` and `carLabel`. A test compares them.

Automatic refresh, live only: `useQuery(..., { refresh: true })`. It never shows loading, closes a dialog or moves the page. While somebody types it keeps the old data, and `whileBusy: addNew` adds what is new. Every dialog must be a `Modal`, because that is how the refresh knows about it.

A number is right from its first moment (`Figure`), never counted up from 0, and "—" until it is known. A form clears its error when a field changes.

Demo data: tabs share one copy in localStorage (with `dev:shared`, all devices share the laptop's copy). Every public method in `local.ts` starts with `sync()` and never awaits before `commit()`. Raise the version in `KEY` when the seed changes.

## Definition of Done

- `npm run build`, `build:demo`, `check:split`, `test` and `test:e2e` pass. Paste the real output.
- Screenshots at 390px and 1280px, in English and Arabic.
- No console errors.
- Conventional commits, one topic each. Don't push unless asked.
- Report what changed, what you couldn't verify, and open questions.

## Status

**The UI phase is finished (2026-12-23), for both products.** Don't redesign screens or add features unless the owner asks. The audits and what was decided are in `docs/`.

To run both products in demo mode: `npm install` the first time, then `npm run dev`. The website is at `http://localhost:5173/`, the customer app at `http://localhost:5173/app.html`, and admin at `http://localhost:5173/#/admin`. Codex uses port 5174.

**The database phase is built too (Batches 1 to 9 of `docs/DATABASE-PLAN.md`).** Next is the rehearsal on a real Supabase project, `docs/REHEARSAL.md`, which only the owner can do. Never edit a migration that exists: new work goes in a new file, with an undo file. After a new migration, update `supabase/checks/after_migrations.sql` with `permissions.test.ts`.

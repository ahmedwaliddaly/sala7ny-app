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
| `npm run build` | Type check, then both products in `dist/` |
| `npm run build:demo` | Two self-contained files in `dist-demo/` |
| `npm run check:split` | After a build: proves neither product contains the other's pages |
| `npm run test` | Unit tests |
| `npm run test:e2e` | Two-tab smoke test. First time only: `npx playwright install chromium` |

### Ports

Both agents work at the same time, each in their own folder, so each uses their own ports:

| Agent | `npm run dev` | `npm run test:e2e` |
|---|---|---|
| Claude Code | 5173 (default) | 5199 (default) |
| Codex | 5174: `npm run dev -- --port 5174 --strictPort` | 5200: set `E2E_PORT=5200` |

Set the port in PowerShell with `$env:E2E_PORT=5200; npm run test:e2e`, or in bash with `E2E_PORT=5200 npm run test:e2e`. The test always starts its own server and stops with an error if the port is busy. Don't stop the other agent's server; pick another port.

Demo password for every account: `demo`. Admin sign-in is `/#/admin`; keep it unlinked.

## Who owns what

Edit only your own files. If you need a change in someone else's, add it to `SHARED-REQUESTS.md`.

| Owner | Files |
|---|---|
| Claude Code | `src/pages/customer`, `src/styles/customer.css`, `src/locales/customer.ts`, and everything shared: `src/entries`, `src/components`, `src/lib`, `src/styles.css`, `src/locales/common.ts`, `app.html`, `index.html`, configs, `scripts`, `tests` |
| Codex | `src/pages/center`, `src/pages/admin`, `src/pages/Landing.tsx`, `src/styles/dashboard.css`, `src/locales/center.ts` (includes landing text), `src/locales/admin.ts` |
| Nobody, until the owner says so | `supabase/`, `src/lib/store/supabase.ts`. Write what you need in `DB-FOLLOWUPS.md` |

## Brand

- Keep the logo, colors and fonts (Outfit for English, Alexandria for Arabic). Use the variables at the top of `src/styles.css`, never new hex values.
- Night indigo is the field, orange is for actions, white cards sit on top.
- Every screen works in English and Arabic (right to left), at 390px and 1280px.
- Arabic is Egyptian dialect and always uses Western digits.

## Shared rules

The logic is in `src/lib/logic.ts` and is enforced in `src/lib/store/local.ts`. Screens use the same functions to disable what isn't allowed. Don't write a second version in a page.

- All times are Africa/Cairo. Use `today()` and `cairoNow()`, never `new Date()` for "today".
- Morning is 9:00-13:00, afternoon 13:00-18:00, drop-off until the center closes. Morning and afternoon can be picked until they start, drop-off until closing.
- A booked, suggested or accepted time needs a free spot. When moving a booking, it doesn't count itself.
- One open booking per car, day and window, across all centers.
- No-show only after the window has ended.
- Completing needs a price above 0 and at most quote + approved extras, plus the mileage. A lower mileage needs a confirmation and then replaces the car's reading.
- Account phones and WhatsApp are Egyptian mobiles. A center's main phone may be a landline. A phone is checked only when new or changed.
- The demo's `02 0000` numbers are fictional on purpose. Don't replace them with real-looking mobiles.
- Names can't be blank.

Text and formatting:

- Throw errors as English messages listed in `src/lib/errors.ts`. `useAction` and `useQuery` translate them. A test fails if one is missing.
- Format with `egp`, `km`, `num`, `fmtDay` and `fmtTime`. Show areas with `areaName` and centers with `centerName`.
- Each translation key lives in one file. Text used by both products goes in `common.ts`.

Demo data: tabs share one copy in localStorage. Every public method in `local.ts` starts with `sync()` and never awaits before `commit()`. Raise the version in `KEY` when the seed changes.

## Definition of Done

- `npm run build`, `build:demo`, `check:split`, `test` and `test:e2e` pass. Paste the real output.
- Screenshots at 390px and 1280px, in English and Arabic.
- No console errors.
- Conventional commits, one topic each. Don't push unless asked.
- Report what changed, what you couldn't verify, and open questions.

## Status

The foundation (split, tab sync, shared rules, language, tests) is done. Next: each owner improves their own screens. Known gaps are in `SHARED-REQUESTS.md` and `DB-FOLLOWUPS.md`.

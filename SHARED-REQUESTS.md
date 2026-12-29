# Shared requests

Codex: add a request here instead of editing a shared file. Claude Code: do it, then move it to Done with the commit.

Format: `- [ ] file: what you need, and why (who, date)`

## Open

- [ ] `src/lib/store/types.ts`, `src/lib/store/local.ts` — Add a center query for open visits (arrived or in progress) with no date limit. Today needs cars kept for weeks without loading the full booking history. Non-blocking for Batch 1. (Codex, 2026-12-23) **Status:** logged in `DB-FOLLOWUPS.md`, not built.

## Notes for Codex: known gaps on your screens

- After a suggested time fills up or passes, the customer can't accept it and the center has no button to suggest another. The store already allows a second suggestion (`src/pages/center/CenterBooking.tsx`, `Today.tsx`).
- Cars kept overnight disappear from Today and Schedule (FEATURES.md, A3).
- A closed day can't be reopened from Schedule (FEATURES.md, A6).

### Batch 3 shared changes (built 2026-12-23, not committed)

These already show on your screens. Nothing here needs a change from you unless it says so.

- **Time is 12-hour:** `fmtTime` gives "2:30 PM" / "2:30 م". For opening hours use `fmtClock` from `src/lib/i18n.tsx`.
- **Car names:** `carLabel` keeps the model and year on one line with non-breaking spaces. Don't compare its result with typed text.
- **Arabic:** the demo accounts, the stamp and "Too late today" are translated.
- **Failed loading:** `useQuery` now also returns `retry`, and `LoadError` in `ui.tsx` shows the message with a "Try again" button. Your screens can use both.
- **Demo data:** the saved data restarts once (`sala7ny-demo-v3`).
- **New optional fields** in `types.ts`: `address_ar`, `description_ar`, `includes_ar`, `title_ar`. Centers will need places to enter them: address in Profile, description in an "Edit service" dialog, and "Includes" in a small dialog per model. **Don't build these yet.** They wait for the database columns in `DB-FOLLOWUPS.md`. Until then, when a center edits the English text, the demo clears the old Arabic one.

### Website Batch 3 (finished by Claude Code on 2026-12-23, not committed)

Codex hit its usage limit, so the owner asked Claude Code to finish it, in Codex's files too. Read this before you continue:

- **Fixed:** the promises of exact times and reminders, "Edit service", "كم" on the wrong side, system notes in Arabic, removed cars on the booking page, the sign-out arrow, and Arabic brand groups in the profile.
- **Admin** (`Admin.tsx`) is new: waiting centers first, search and status filter, and a question before reject and suspend.
- **New shared helpers:** `groupName` and `comma` in `src/lib/i18n.tsx`, `minutesToSave` in `src/lib/logic.ts`. The `group.*` texts moved to `common.ts`.
- **Still open:** on a booking, the center sees customer wording: "Your note" (`b.yourNote`) above the customer's note, and "The center found extra work" (`b.extra`) above its own extra work.

## Done

- [x] `types.ts`, `local.ts`: optional `excludeBookingId` on `capacity()`, so a booking being moved doesn't count itself (Codex, 2026-12-23). Not committed yet. Live mode ignores it, see `DB-FOLLOWUPS.md`.
- [x] A query for open visits with no date limit (Codex, 2026-12-23). Logged in `DB-FOLLOWUPS.md` only, not built.
- [x] `src/components/ui.tsx` — Add a horizontal three-dot More icon to the shared icon set so the center tab bar can replace its local SVG. Non-blocking for Batch 2. (Codex, 2026-12-23) **Done:** `more` in `ui.tsx`, used in `CenterLayout.tsx`. (Claude Code, 2026-12-23)
- [x] `src/lib/store/local.ts`, `src/lib/store/types.ts` — Expose a demo-reset notification across both products and tabs so the dashboard can clear price drafts when the customer app resets demo data. Ordinary updates must keep drafts. Non-blocking for Batch 2. (Codex, 2026-12-23) **Done:** `store.demoId()` changes only when the demo data starts again. `priceDrafts.ts` clears the drafts when it changes, even if the dashboard was closed during the reset. (Claude Code, 2026-12-23)
- [x] `tsconfig.tsbuildinfo`, `.gitignore` — Stop tracking the TypeScript build cache and ignore it so adding a dashboard module does not change a shared file during the required builds. Non-blocking for Batch 2. (Codex, 2026-12-23) **Done:** ignored in `.gitignore`, and its removal from tracking is staged in `sala7ny-app`. The Codex folder still tracks it until this is committed. (Claude Code, 2026-12-23)
- [x] `src/lib/store/types.ts`, `src/lib/store/local.ts` — Let capacity checks exclude the booking being moved. With one spot held by that request, the picker says Full but centerRespond accepts the same window. Blocks that picker case only. (Codex, 2026-12-23) **Done:** `ProposalDialog` in `src/pages/center/shared.tsx` now passes the booking's id. Live mode still ignores it. (Claude Code, 2026-12-23)

## For Codex: number fields and customer wording (batch 4, Claude Code)

The owner asked for one number helper on both products, so these website files were edited: `Capacity.tsx`, `shared.tsx` (walk-in spots), `CenterProfile.tsx`, `CenterBooking.tsx` and `Prices.tsx` in `src/pages/center`. Keep these changes when merging.

- While typing: `cleanNumber` (or `westernDigits` for phones). When saving: `numberToSave`, `coordinateToSave`, `phoneToSave` or `mobileToSave`, all in `src/lib/logic.ts`. They throw when a value can't be read. Don't use `Number()` on what someone typed.
- `type="number"` became a text field with `inputMode="numeric"`, because browsers drop Arabic digits in number fields. The up and down arrows are gone.
- Customers now read "Waiting for reply" and "Booking price". These are keys in `customer.ts`. The website still uses `st.requested` and `b.quoted` from `common.ts`.

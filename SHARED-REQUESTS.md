# Shared requests

Codex: add a request here instead of editing a shared file. Claude Code: do it, then move it to Done with the commit.

Format: `- [ ] file: what you need, and why (who, date)`

## Open

None yet.

## Notes for Codex: known gaps on your screens

- After a suggested time fills up or passes, the customer can't accept it and the center has no button to suggest another. The store already allows a second suggestion (`src/pages/center/CenterBooking.tsx`, `Today.tsx`).
- Cars kept overnight disappear from Today and Schedule (FEATURES.md, A3).
- A closed day can't be reopened from Schedule (FEATURES.md, A6).
- Deleting a service shows no error when it fails (`src/pages/center/Prices.tsx`).
- The "Spots" label in the "Block a spot" dialog is English only (`src/pages/center/shared.tsx`).
- On a phone, the admin header and the Arabic landing header are wider than the screen.
- On a phone, the center dashboard has no language switch or sign-out (`.cside-foot` is hidden in `dashboard.css`).

## Done

None yet.

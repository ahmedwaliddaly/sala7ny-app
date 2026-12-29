# Database and live-mode follow-ups

The booking rules are the same in demo and live mode since migrations 06 to 09 (Batches 4 to 5B of `docs/DATABASE-PLAN.md`). What is still open:

- **Pages that are already open.** Closed in Batch 8: they refresh every 30 seconds while visible. Prices, opening hours, customers, results and the admin page do not: they load when they are opened.

## The next step: the rehearsal

Everything that the laptop can prove is done. `docs/REHEARSAL.md` is the checklist for a real, empty Supabase project.

## 5 npm vulnerabilities, all in development tools

From `npm audit` on 2026-12-29. `react-router` was upgraded to 7.18.8 in Batch 9, so nothing on this list reaches users: the built files don't contain any of these. Every fix is a new major version.

| Package | Installed | Severity | Fix |
|---|---|---|---|
| `vite` | 5.4.21 | Critical | 8.4.5 |
| `esbuild` | 0.21.5 | Moderate | Comes with `vite` 8.4.5 |
| `vitest` | 3.2.7 | Critical | 5.1.2 |
| `@vitest/mocker` | with `vitest` | Moderate | Comes with `vitest` 5.1.2 |
| `tinypool` | with `vitest` | Critical | Comes with `vitest` 5.1.2 |

`vite`'s dev server can be attacked by others on the same network when it's opened to the network, for example to test on a phone. Do that only on a Wi-Fi you trust.

## Before launch: set the support numbers

"Contact us" offers a call and WhatsApp, or the one that is set. It shows after 3 missed visits, to a rejected or suspended center, and on the Plan page. In live mode it stays hidden until an admin enters a real number at the bottom of the admin page. Also check `tel:` and `wa.me` inside the iPhone app when it exists.

## Payments

An overdue center is only shown as overdue. Nothing closes. The center gets an email 7 days before the end, and the admin a summary once a day at most (migration 16), as soon as an email provider is chosen.

## Suspended centers

Built in migration 08 (F.3 in `docs/DATABASE-PLAN.md`): open requests close at once, and the center can only finish the cars in its workshop. Customers get an email since migration 16, once a provider is chosen. Until then the admin calls those with a confirmed visit. The admin page lists them. A job closes blocked visits after their day (migration 15).

A center can be closed for good since migration 14 (12c in the plan). Its customers get an email too, once a provider is chosen. The admin page shows whom to call.

## Sign-in

Built in Batch 7 (migration 13, `live.ts`, `link.ts`): confirming an email, a forgotten password, signing out on all devices and deleting a customer account. Still open:

- **Settings and emails** are yours to do: section I of `docs/DATABASE-PLAN.md`, steps 5 to 10. "Require current password when changing password" must be on.
- **Deleting a center account:** the owner asks us, and an admin closes the center (migration 14).
- **Google sign-in** is built but off. Steps 17 to 24 of section I turn it on. "Confirm email" must stay on, or a stranger's password can go on working.
- **Google and Apple in the phone apps** need their own way in (12b in the plan). Not built.
- **CAPTCHA** is built but off. Step 27 of section I turns it on, first in the app and then in Supabase. **The iPhone and Android apps need a way of their own** before they are published: section L of the plan has the options.
- **Two-step sign-in for admins** is built (migration 17). Set up the code right after making an admin. A lost phone is removed by the owner of the Supabase project, never in the app.

Creating the first admin, table permissions and open functions were fixed by migration 04. The Arabic text columns, and removing a car without losing its bookings, were fixed by migration 05. The booking rules were fixed by migrations 06 and 07. Suspended centers, missed visits and what a center sees of a customer were fixed by migration 08. Changed opening hours, payments, reports over 1,000 bookings and saving a center in one step were done in migrations 09 to 12. The customer app, the center dashboard and the admin page have separate live sign-ins since Batch 6. `docs/DATABASE-PLAN.md` has what is still open.

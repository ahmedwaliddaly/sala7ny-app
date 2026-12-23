# Database and live-mode follow-ups

The shared rules are enforced in demo mode (`src/lib/store/local.ts`). In live mode only the screens block bad input, so a direct API call can still get past every rule below. Fixing them means changing `supabase/` or `src/lib/store/supabase.ts`.

`logic.sql` = `supabase/migrations/20261220000002_logic_and_security.sql`

## Rules the database doesn't enforce yet

| Rule | Where | What happens today |
|---|---|---|
| All times are Africa/Cairo | `create_booking`, `complete_booking` use `current_date` | The database's own date, usually UTC. Just after midnight in Cairo it is a day behind |
| No booking after the window starts, or after closing for drop-off | `create_booking` | Only past days are refused |
| One open booking per car, day and window | `create_booking`, `accept_proposal` | Duplicates are accepted. A partial unique index would also stop two requests at the same moment |
| A suggested time must be open and have a free spot | `center_respond` | Any day and window is accepted, including past and full ones |
| The same check again when the customer accepts, without counting the booking itself | `accept_proposal` | No check, so a window can be overbooked. `window_capacity` has no way to leave one booking out |
| No-show only after the window ended | `advance_booking` | A future visit can be marked. Three of these block the customer |
| Final price above 0 and at most quote + approved extras | `complete_booking` | Any price, including 0 and negative |
| Mileage required, and confirmed when lower than the last reading | `complete_booking` | Any value. `mileage_confirmed` isn't sent |
| Account phone and WhatsApp are Egyptian mobiles | `profiles`, `centers` | Any text |
| Names can't be blank | `profiles`, `centers`, `service_packages` | A blank name is accepted |

## Mileage works differently in live mode

When a center confirms a lower mileage, the demo sets the car to that value. `complete_booking` uses `greatest(current_mileage, p_mileage)`, so live mode keeps the higher one. A mistyped 684,000 then stays, and the car looks overdue forever. Send `mileage_confirmed` to the function and use the confirmed value.

## Sign-in

- **Email confirmation opens the wrong product.** `signUp` in `supabase.ts` sets no `emailRedirectTo`, so the link goes to the project's Site URL, whichever product the person signed up in. Send customers to `app.html` and centers to `index.html`, and add both to the allowed redirect URLs in Supabase.
- **Both products share one session.** They run on the same origin with the same storage key, so signing out of one signs out of both. Give `createClient` a separate `storageKey` per product (`src/lib/product.ts` knows which one is running).

Wider database problems, such as creating the first admin and missing table permissions, are in `FEATURES.md`, sections 6 and 7.

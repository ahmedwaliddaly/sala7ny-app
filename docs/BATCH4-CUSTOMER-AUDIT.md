# Batch 4: customer app audit

**Status: audited on 2026-12-23 and accepted by the owner. The "Decision" column says what was approved.**

Checked in demo mode at 360, 390 and 430px, in English and Arabic, on four journeys: new customer, returning customer, car in the workshop, and problems. Line numbers are from before the fixes.

At all three widths, the main screens had no sideways scrolling, tap targets under 44px or console errors.

Not covered: `emil:review-animations` (only the owner can start it), and a real phone.

| # | Screen | Problem | Suggested fix | Effort | Where | Decision |
|---|---|---|---|---|---|---|
| 1 | Sign up, car form, mileage, older service | Arabic digits fail. A valid mobile typed as ٠١٠... is rejected, so sign-up stops. Mileage fields ignore the digits. "Add an older service" silently drops ٢٥٠٠ and 60,000. | One shared helper that reads Arabic digits and separators, for phones and every number field | Medium | `logic.ts:173`, `CarForm.tsx:62`, `Garage.tsx:63`, `History.tsx:18` | Build, on the website too. Accept ٠-٩, ۰-۹, spaces, commas and ٬. Show an error when a number can't be read |
| 2 | Garage | A declined, unanswered or completed booking disappears from the first screen | Alert cards: declined and no reply until the visit day passes or the car has a new booking, completed until reviewed | Medium | `Garage.tsx:106` | Build. Completed shows "Rate your visit" for at most 7 days. Every alert says what to do next |
| 3 | Garage, update mileage | An empty field saves 0 km and hides an overdue service. The field can open with an old value. No Cancel | Disable Save when empty, open with the current value, add Cancel. Require the mileage in the car form | Small | `Garage.tsx:58`, `CarForm.tsx:26` | Build |
| 4 | Booking, extra work answered | "Declined" is squeezed into a column of about two letters per line | Don't let the label shrink or wrap | Small | `BookingPage.tsx:81` | Build |
| 5 | Book, times fail to load | The times show "…" forever, with the error and "Try again" off screen | Show the error and "Try again" in place of the times | Small | `Book.tsx:152` | Build |
| 6 | Booking, suggested time no longer free | Call and WhatsApp are off screen, and the largest button is a disabled "Accept new time" | Hide Accept and show the contact buttons inside the card | Small | `BookingPage.tsx:216` | Build |
| 7 | Booking, completed | Nothing leads to the new stamp in the service book | "Service book" button for this car, before and after the review | Small | `BookingPage.tsx:250` | Build |
| 8 | Garage, Booking, Request sent | Main buttons use two colors, and "Add a car" is stronger than "Book service" | Main actions are orange. The header's "Add a car" is quiet when there is a car and hidden when there is none | Small | `BookingPage.tsx:176`, `:219`, `:237`, `Book.tsx:69`, `Garage.tsx:122` | Build |
| 9 | Every orange button | White on orange is 2.85:1. The accessibility minimum is 4.5:1 | Night indigo text (6.1:1) | Small | `styles.css:108` | Not yet. Compare three styles in `screenshots/batch4/button-compare.png` first |
| 10 | Find a center and Service book, no car | "Add a car" only opens the garage, where it must be tapped again | Open the form on arrival | Small | `Centers.tsx:45`, `CenterPage.tsx:62`, `History.tsx:62` | Build |
| 11 | Garage at 360px | The "…" button drops to its own row. In Arabic the year splits into "202 / 2" | Use the narrow-phone rule up to 374px, with a smaller car name | Small | `customer.css:106`, `:37` | Build |
| 12 | Bookings | "1 open" / "1 مفتوحة", and "0 open" when there are none | A full phrase with correct plurals, hidden at 0 | Small | `Bookings.tsx:43`, `customer.ts:82`, `:257` | Build |
| 13 | Booking wording | One price has four names. "Bookings" opens one booking. A waiting customer sees "طلب جديد" | One price name, "View booking", and a customer status | Small | `common.ts:34`, `:167`, `Book.tsx:69` | Build with "Booking price" / "سعر الحجز", "New total" for extra work, "View booking" / "شوف الحجز" and "Waiting for reply" / "مستني الرد". Separate keys, so the website doesn't change |
| 14 | All pages, with a screen reader | Every page is titled "Sala7ny", focus is lost after a page change and after sending, and errors aren't linked to their field | A title per page, focus on the main heading, `aria-invalid` and `aria-describedby` | Medium | `CustomerLayout.tsx:14`, `Book.tsx:66`, `ui.tsx:80` | Build |
| 15 | Tabs and status labels | Each tab change slides the page and then its cards, about 450ms. Status dots blink forever | A 150ms fade, no card-by-card entrance, no blinking. Keep the stamp and the "Request sent" tick | Small | `motion.tsx:18`, `:29`, `styles.css:189`, `:192` | Build, customer app only |

Build order: 1, 3, 2, 4, 5, 6, 7, then the rest.

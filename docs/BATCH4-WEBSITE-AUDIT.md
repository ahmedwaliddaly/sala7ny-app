# Batch 4: website audit

**Status: audited on 2026-12-23 and accepted by the owner. The "Decision" column says what was approved.**

Checked in demo mode at 390 and 1280px, in English and Arabic: landing page, center dashboard and admin. Line numbers are from before the fixes.

| # | Problem | Suggested fix | Effort | Where | Decision |
|---|---|---|---|---|---|
| 1 | "Delete" on a blocked spot removes it at once. A wrong tap reopens the spot and can cause overbooking | Ask first: "Open this spot again? Customers will be able to book it." | Small | `Schedule.tsx:95` | Build. Arabic: "تفتح المكان ده تاني؟ العملاء هيقدروا يحجزوه." The button says "Open spot" / "افتح المكان", not Delete |
| 2 | On a phone, a new request's page repeats the car, customer, day, price and note. "Accept" ends 977px down (1055px in Arabic) on an 844px screen | On this page show only the time left and the buttons, right under the header | Medium | `CenterBooking.tsx:90`, `shared.tsx:68` | Build. Keep phone and WhatsApp easy to reach, and don't hide the customer's note |
| 3 | Profile errors don't say which field is wrong. With a bad WhatsApp number the message is at the bottom and the field is off the screen | Link each error to its field and move the focus there | Medium | `CenterProfile.tsx:102` | Build |
| 4 | "Answer within 1,410 min". Arabic always says "دقيقة" | From 60 minutes show "23 h 30 min" / "23 ساعة و30 دقيقة", with Arabic plurals | Small | `shared.tsx:79`, `center.ts:117`, `center.ts:314` | Build. ساعة واحدة، ساعتين، 3 ساعات, and correct minute plurals too |
| 5 | The decline window doesn't say which booking it is or what happens next. The note is only called "Center note" | Add the customer, car and day, one sentence and a clear label | Small | `shared.tsx:97` | Build, without saying the customer "will be told". "The customer will see this in the app and can book another center." / "العميل هيشوف ده في التطبيق ويقدر يحجز في مركز تاني." Label: "Reason (the customer sees it)" / "السبب (العميل هيشوفه)" |
| 6 | The center's timeline says "Requested" / "طلب جديد" again when the center suggests a time | Title it "The center suggested another time" and drop the repeated note | Small | `CenterBooking.tsx:117` | Build |
| 7 | Every website page has the same English browser tab title, and the focus doesn't move when the page changes | Share the customer app's `PageHeading` | Small | `website.tsx:52`, `index.html:7` | Build. Shared, so check the customer app too |
| 8 | Green text on pale green is 3.85:1 (Plan, saved messages, "Completed") | Dark text, same green background and dot | Small | `styles.css:146`, `styles.css:199` | Build. Shared, so check the customer app too |
| 9 | Small tap targets on phones: day and brand buttons 39px, Back 35px, car name on a request 27px | At least 44px high below 900px | Small | `CenterProfile.tsx:81`, `CenterProfile.tsx:91`, `styles.css:88`, `dashboard.css:89` | Build |
| 10 | A spot blocked without a reason reads "Block a spot (1)" / "اقفل مكان (1)" | "Blocked: 1 spot" / "مقفول: مكان واحد", with plurals | Small | `Schedule.tsx:94` | Build |

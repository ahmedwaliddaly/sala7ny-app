# Batch 3 plan: clarity and Arabic (customer app)

**Status: approved by the owner on 2026-12-23, and built the same day in the combined folder. Not committed.**

- Rules that apply: no commits, no pushes, never reset, stash or discard uncommitted work. No changes to `supabase/` or `src/lib/store/supabase.ts`.
- The wording in this file is approved. Use it exactly. Ask before changing any of it.
- Line numbers are from before the folders were combined. Recheck them first.
- After this batch: report and stop. Batch 4 (polish audit, report only) comes later.

## 1. Fixes

### Clarity

| # | Problem | Fix |
|---|---|---|
| 1 | An overdue car shows a second date that isn't the reason, like "or by 25 Aug 2027" (`src/components/Due.tsx:7`) | Show only what's overdue. If both date and km are, show both. A car that isn't overdue keeps both parts with "or". |
| 2 | The app promises another center and reminders that don't exist (`src/locales/customer.ts:72` and `:36`, and the Arabic lines) | New wording in section 2. In-app due and visit messages are real, so they stay. |
| 3 | When loading fails, the app says "No bookings yet", "Add a car first" or "removed". Garage and Service book can also show "no service" while still loading. | Show the real error with a "Try again" button on every page. `useQuery` gets a small `retry` (`src/lib/store/index.ts:19`). |
| 4 | Some empty states are wrong or have no next step | New texts and buttons, in section 2 |

### Owner's screenshot review

| # | Fix | Where |
|---|---|---|
| C1 | **Header:** Back sits near the top, with a smaller title and less space below. Applies to center, booking, booking details and Account (which has no Back). | `src/styles/customer.css` |
| C1 | **Date once:** remove it from the booking details header. Every status then needs the date and time in the "now" card, because today only "confirmed" and "new time" show it there. This includes the extra-work card. | `BookingPage.tsx:39`, `:133` |
| C2 | **12-hour time** in both languages: one shared formatter for opening hours, windows and the timeline. AM/PM and ص/م never separate from their time. | `src/lib/i18n.tsx:56`, `visit.tsx:8` |
| C3 | **Disabled days** show Closed, Full or Too late today, in readable text instead of 40% opacity | `Book.tsx:120` |
| C4 | **Booking bar:** full width, solid white, directly on the tabs, including at the end of the page. It still sits on the keyboard while typing. | `customer.css`, `.checkout` |
| C5 | **Car names:** model and year never split. Done in the shared `carLabel`, so the website gets it too. | `src/lib/logic.ts:15` |
| C5 | **Arabic comma:** fix the center list, which still uses ",", and add a test for the Arabic text files | `Centers.tsx:98` |
| C6 | **Garage menu:** a "..." button on each card opens a bottom sheet (the existing `Modal`) with Edit and Remove car. A failed removal shows its error there. | `Garage.tsx:148` |
| C7 | **Tabs:** "Find a center" stays highlighted during booking (`/app/book/...`) | `CustomerLayout.tsx:18`, `src/components/shell.tsx:54` |
| C8 | **Area** is shown only when the address doesn't already contain it | `CenterPage.tsx:45` |
| C9 | **Arabic center content** | Section 3 |

- **Full days:** this needs up to 42 `capacity()` calls per booking page (14 days, 3 windows). Fine in the demo. Live mode should use one query: log it in `DB-FOLLOWUPS.md` when building.
- **Already booked car:** if a day has a time this car already booked, the day stays open and the time row explains why.

### The four break-ui findings

| Finding | Fix |
|---|---|
| Large text (200%) | Contact buttons stack when they don't fit, and long names wrap |
| Midnight closing | Show "midnight" / "نص الليل" |
| Long center names | Smaller heading above 40 letters |
| Long note in the summary | Three lines, then "Show all" |

### Arabic and direction

- **Reversed units:** in the Garage, "68,400 كم" shows with "كم" on the wrong side, because `.num` forces left to right. Fix it there, in Bookings and in the Service book.
- **Sign-in:** phone and email fields read left to right.
- **Sign-out icon:** mirror the arrow.
- **Brand names:** center cards use the Arabic ones. Model names stay in English, like "Golf 7".
- **Arabic plurals:** `t()` supports four forms: 1, 2, 3 to 10, 11 and up. English keeps its two forms.

## 2. Exact wording

`…` marks a value. "Same" means no change.

### Removed promises and overdue

| Where | Old | New |
|---|---|---|
| Request sent, EN | {center} will answer within 2 hours. If they don’t answer, we’ll suggest another center. | {center} has 2 hours to answer. If they don’t, the request closes and you can book another center. |
| Request sent, AR | {center} هيرد عليك خلال 2 ساعات. لو مردوش، هنقترح عليك مركز تاني. | {center} قدامه ساعتين يرد عليك. لو مردش، الطلب هيتقفل وتقدر تحجز في مركز تاني. |
| No service on record, EN | Book a service here or add your last one so we can remind you. | Book a service here, or add your last one with its next date, to see when the next is due. |
| No service on record, AR | احجز صيانة من هنا أو سجّل آخر صيانة عشان نفكرك. | احجز صيانة من هنا، أو سجّل آخر صيانة وميعاد اللي بعدها، عشان تشوف الصيانة الجاية إمتى. |
| Overdue by date, EN | 12 days ago | 12 days late |
| Overdue by date, AR | من 12 يوم | فاتت من 12 يوم |
| Overdue by km, EN | 200 km over (due at 68,200 km) or by 25 Aug 2027 | 200 km over (due at 68,200 km) |
| Overdue by km, AR | متأخرة 200 كم (عند 68,200 كم) أو قبل 25 أغسطس 2027 | عدّيت الميعاد بـ {n} كم (كان عند {km} كم) |
| Both overdue, EN | …or… | …and… |
| Both overdue, AR | …أو… | …و… |
| Due today, EN | (0 days) | (today) |
| Due today, AR | (0 يوم) | (النهارده) |
| Booking paused, EN | Booking is paused after 3 missed visits. Contact us to continue. | Booking is paused after 3 missed visits. |
| Booking paused, AR | الحجز متوقف بعد 3 زيارات محضرتهاش. كلمنا عشان تكمل. | الحجز متوقف بعد 3 زيارات محضرتهاش. |

- **Request sent:** the hours follow the center's own setting (1 to 24), with correct plurals. English: 1 hour, 2 hours. Arabic: ساعة، ساعتين، 3 ساعات، 11 ساعة.
- **Overdue by km:** the `km()` formatter already adds "كم", so don't print it twice.
- **Booking paused:** the longer text comes back when a support contact exists (see `DB-FOLLOWUPS.md`).

### Times and days

| Where | Old EN | New EN | Old AR | New AR |
|---|---|---|---|---|
| Opening hours | Open 09:00–19:00 | Open 9:00 AM – 7:00 PM | مفتوح 09:00–19:00 | مفتوح 9:00 ص – 7:00 م |
| Morning | 9:00 – 13:00 | 9:00 AM – 1:00 PM | 9:00 ص – 1:00 م | Same |
| Afternoon | 13:00 – 18:00 | 1:00 PM – 6:00 PM | 1:00 م – 6:00 م | Same |
| Arrival | Arrive between 9:00 and 13:00. | Arrive between 9:00 AM and 1:00 PM. | تعالى بين 9:00 ص و 1:00 م. | Same |
| Timeline | 23 Dec, 14:15 | 23 Dec, 2:15 PM | 23 ديسمبر، 2:15 م | Same |
| Midnight | 0:00 | midnight | 12:00 ص | نص الليل |
| Day or time passed | Too late today | Same | فات وقتها النهارده | فات وقته النهارده |
| Full day | *(none)* | Full | *(none)* | كامل |

The stored window texts in `common.ts` (`win.morning.d`, `win.afternoon.d`) change to match. No screen uses them now.

### Arabic counts (English stays the same)

| Text | 1 | 2 | 3 to 10 | 11 and up |
|---|---|---|---|---|
| {n} يوم | يوم | يومين | 5 أيام | 12 يوم |
| {n} شهر | شهر | شهرين | 6 شهور | 12 شهر |
| {n} تقييم موثّق | تقييم واحد موثّق | تقييمين موثّقين | 5 تقييمات موثّقة | 12 تقييم موثّق |
| {n} خدمة لعربيتك | خدمة واحدة لعربيتك | خدمتين لعربيتك | 5 خدمات لعربيتك | 12 خدمة لعربيتك |

### Car circle

The large text is on the first line and the small text is below it. In Arabic, 1 and 2 days are words, with no number.

| Days left | EN large | EN small | AR large | AR small |
|---|---|---|---|---|
| 1 | 1 | day left | يوم | فاضل |
| 2 | 2 | days left | يومين | فاضلين |
| 3 to 10 | 5 | days left | 5 | أيام فاضلة |
| 11 and up | 12 | days left | 12 | يوم فاضل |

- Km left shows the full number, "9,900" instead of "9.9k", with "km left" / "كم فاضل" as today.
- Check that "يومين" and "9,900" fit inside the circle at 320px and with large text.

### Empty and error states

| Where | Old EN | New EN | Old AR | New AR |
|---|---|---|---|---|
| Any failed load, button | *(none)* | Try again | *(none)* | جرّب تاني |
| Center has no price for this car | No center services this brand in this area yet. | This center has no prices for your {car} yet. | لسه مفيش مركز بيصين الماركة دي في المنطقة دي. | المركز ده لسه محطش أسعار لـ {car}. |
| No centers, "All areas" chosen | No center services this brand in this area yet. | No center services this brand yet. | لسه مفيش مركز بيصين الماركة دي في المنطقة دي. | لسه مفيش مركز بيصين الماركة دي. |
| Service book, no car | Add your car to see centers that service it and prices for your model. | Add a car to start its service book. | ضيف عربيتك عشان تشوف المراكز اللي بتصينها وأسعار موديلك. | ضيف عربية عشان تبدأ دفتر صيانتها. |
| Copy failed | *(none)* | Couldn’t copy. Try again. | *(none)* | معرفناش ننسخه. جرّب تاني. |

Existing texts get buttons with existing labels: "Add a car", "Find a center" or "Bookings".

### Still in English, or unclear

| Where | Old EN | New EN | Old AR | New AR |
|---|---|---|---|---|
| WhatsApp button | WhatsApp | Same | WhatsApp | واتساب |
| Edit car title | Edit | Edit car | تعديل | تعديل العربية |
| "..." button, for screen readers | *(none)* | More options for {car} | *(none)* | خيارات تانية لـ {car} |
| Remove question | Remove this car? | Remove {car}? | تحذف العربية دي؟ | تحذف {car}؟ |
| Remove detail | *(none)* | You won’t be able to open its service book any more. This can’t be undone. | *(none)* | مش هتقدر تفتح دفتر صيانتها تاني، ومينفعش ترجع في الحذف. |
| Suggested time, Bookings list | suggested Thu, 24 Dec, Afternoon instead. | New time: Thu, 24 Dec, Afternoon | اقترح …، بعد الضهر بدل كده. | ميعاد جديد: …، بعد الضهر |
| Long note | *(none)* | Show all / Show less | *(none)* | عرض الكل / عرض أقل |
| Older service example | Oil change, brake pads… | Same | Oil change, brake pads… | مثلًا: تغيير زيت، تيل فرامل |
| Copied book, title | {car} — Service book (Sala7ny) | Same | {car} — دفتر الصيانة (Sala7ny) | {car} — دفتر الصيانة (صلّحني) |
| Copied book, stamped | Verified by {center} | Same | Verified by {center} | مختوم من {center} |
| Copied book, own record | Added by owner | Same | Added by owner | متسجل من المالك |
| Copied book, date and km | 2026-08-25, 58200 km | 25 Aug 2026, 58,200 km | 2026-08-25, 58200 km | 25 أغسطس 2026، 58,200 كم |
| Timeline: no answer | Center did not respond in time | The center didn’t answer in time | *(English)* | المركز مردش في الوقت |
| Timeline: accepted | Customer accepted the new time | You accepted the new time | *(English)* | وافقت على الميعاد الجديد |
| Timeline: suggested | Center suggested another time | The center suggested another time | *(English)* | المركز اقترح ميعاد تاني |
| Timeline: cancelled | New time did not work | The new time didn’t work for you | *(English)* | الميعاد الجديد مناسبكش |
| Stamp, for screen readers | Stamped by {center} on 2026-08-25 | Stamped by {center} on 25 Aug 2026 | *(English)* | مختوم من {center} يوم 25 أغسطس 2026 |
| Plate, for screen readers | Plate {plate} | Same | *(English)* | لوحة {plate} |

- The timeline texts are stored in English in both the demo and the database. Translate those four when showing them, and leave notes that people typed as they are.
- The date printed on the stamp also becomes Arabic in Arabic mode.

**Brand groups in the car form (English stays the same)**

| English | Arabic |
|---|---|
| VW Group | مجموعة فولكس فاجن |
| Stellantis | ستيلانتس |
| Renault Group | مجموعة رينو |
| Hyundai Group | مجموعة هيونداي |
| Toyota | تويوتا |
| Nissan | نيسان |

**Demo accounts on the sign-in page (English stays the same)**

| English | Arabic |
|---|---|
| Ahmed – car owner: Audi A3 + Skoda Octavia, one service overdue | أحمد – صاحب عربية: أودي A3 وسكودا Octavia، صيانة واحدة متأخرة |
| Omar – car owner: Golf in service now, extra work waiting for approval | عمر – صاحب عربية: Golf في الصيانة دلوقتي، وشغل زيادة مستني الموافقة |
| Sara – car owner: Tiguan + Peugeot 3008, two open requests | سارة – صاحبة عربية: Tiguan وبيجو 3008، وطلبين مفتوحين |
| Elite VAG Service – center: Nasr City, VW Group specialist | إيليت لصيانة فولكس فاجن – مركز: مدينة نصر، متخصص في مجموعة فولكس فاجن |
| Franco Mecano – center: Nasr City, French cars | فرانكو ميكانو – مركز: مدينة نصر، عربيات فرنساوي |
| Sala7ny team – admin: Approve centers, platform numbers | فريق صلّحني – إدارة: الموافقة على المراكز وأرقام المنصة |

The part before the colon is the account's name line, and the part after it is the line below.

## 3. Arabic center content

### Demo text (English stays the same)

| Text | English | Arabic |
|---|---|---|
| Elite address | 12 Mostafa El Nahhas St, 8th District, Nasr City | 12 شارع مصطفى النحاس، الحي الثامن، مدينة نصر |
| Kraft address | Plot 140, Industrial Zone, New Cairo | قطعة 140، المنطقة الصناعية، القاهرة الجديدة |
| Franco address | 7 Abbas El Akkad St, 1st District, Nasr City | 7 شارع عباس العقاد، الحي الأول، مدينة نصر |
| Garage Seven address | South 90th St, Fifth Settlement, New Cairo | شارع التسعين الجنوبي، التجمع الخامس، القاهرة الجديدة |
| Scheduled, German: description | Engine oil to VW 504/507 spec, oil filter, 40-point inspection and service reminder reset. | زيت موتور بمواصفات VW 504/507، وفلتر زيت، وفحص 40 نقطة، وتصفير عداد الصيانة. |
| Scheduled, German: includes | Oil 5W-30 (VW 504/507) + oil filter + inspection | زيت 5W-30 (VW 504/507) + فلتر زيت + فحص |
| Oil, German: description | Fully synthetic oil and a genuine-spec filter. | زيت تخليقي بالكامل وفلتر بمواصفات الأصلي. |
| Oil, German: includes | Oil 5W-30 + oil filter | زيت 5W-30 + فلتر زيت |
| Brakes, German: description | Pads, cleaning and a road test. Discs are measured and reported before any extra work. | تيل وتنضيف وتجربة على الطريق. بنقيس الطنابير ونبلغك قبل أي شغل زيادة. |
| Brakes, German: includes | Front pads (OEM spec) + labour | تيل أمامي (بمواصفات المصنع) + المصنعية |
| Filters: description | Engine air filter and cabin pollen filter. | فلتر هواء الموتور وفلتر التكييف. |
| Filters: includes | Air filter + cabin filter | فلتر هواء + فلتر تكييف |
| Diagnostics, German: description | Full fault scan with a written report. | كشف أعطال كامل بتقرير مكتوب. |
| Diagnostics, German: includes | ODIS/VCDS scan + report | كشف ODIS/VCDS + تقرير |
| Scheduled, French: description | Oil to manufacturer spec, oil filter, inspection and reset. | زيت بمواصفات المصنع، وفلتر زيت، وفحص، وتصفير العداد. |
| Scheduled, French: includes | Oil 5W-30 + oil filter + inspection | زيت 5W-30 + فلتر زيت + فحص |
| Oil, French: description | Synthetic oil and filter. | زيت تخليقي وفلتر. |
| Oil, French: includes | Oil + oil filter | زيت + فلتر زيت |
| Brakes, French: description | Pads, cleaning and road test. | تيل وتنضيف وتجربة على الطريق. |
| Brakes, French: includes | Front pads + labour | تيل أمامي + المصنعية |
| Diagnostics, French: description | Fault scan with report. | كشف أعطال بتقرير. |
| Diagnostics, French: includes | Diagbox scan + report | كشف Diagbox + تقرير |
| Service book record | Oil change at a local workshop | تغيير زيت في ورشة قريبة |

- **Fields:** four optional ones in `types.ts`: `Center.address_ar`, `ServicePackage.description_ar`, `PackagePrice.includes_ar`, `ServiceRecord.title_ar`. When the Arabic is missing, show the English.
- **Service book titles:** booked services use the Arabic service name they already have.
- **Stays as written:** reviews, customer notes, center notes and extra-work requests, because people type those themselves.
- **Demo reset:** raise the version in `KEY` (`src/lib/store/local.ts`). Saved demo data restarts once in both products.

### How centers would add Arabic (Codex's screens)

1. **Profile:** an optional "Address in Arabic" field, next to Address.
2. **Services:** an "Edit service" dialog with the description in both languages. Today a service can only be added or deleted.
3. **Prices:** "Includes" in both languages in a small dialog per model, not another table column.
4. **Missing Arabic:** customers see the English text.

**Live mode** needs the columns `centers.address_ar`, `service_packages.description_ar`, `package_prices.includes_ar` and `service_records.title_ar`. Log them in `DB-FOLLOWUPS.md` when building. The new center fields must wait for these columns, or saving would fail in live mode.

## 4. Website

- **What changes there:** the booking timeline, car names, demo accounts, stamp, and the Arabic "Too late today" text. Check these at 390 and 1280px in both languages.
- **Can't force:** the opening-hours fields in the center profile follow the browser's own 12 or 24-hour setting.
- **Notes for Codex** are in `SHARED-REQUESTS.md`.

## 5. Proof

- `npm run build`, `build:demo`, `check:split`, `test` and `test:e2e` pass. Paste the real output. Two existing booking tests expect 24-hour text and need the new wording.
- New tests: overdue reasons, 12-hour time and midnight, Arabic plurals including the car circle for 1 and 2 days, day reasons, Arabic comma, area not repeated, failed loading.
- Before and after screenshots at 390px in English and Arabic, plus 1280px.
- Keyboard only with visible focus, no sideways scrolling, no console errors, and large text at 320 and 390px.
- Say clearly what wasn't tested, then stop.

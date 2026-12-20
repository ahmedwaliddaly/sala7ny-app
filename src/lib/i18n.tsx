import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { BookingStatus, Win } from './types';

export type Lang = 'en' | 'ar';

const en = {
  // shell
  'nav.garage': 'My garage', 'nav.centers': 'Find a center', 'nav.bookings': 'Bookings', 'nav.history': 'Service book',
  'nav.today': 'Today', 'nav.schedule': 'Schedule', 'nav.prices': 'Price list', 'nav.capacity': 'Capacity',
  'nav.customers': 'Customers', 'nav.insights': 'Results', 'nav.plan': 'Plan', 'nav.profile': 'Center profile',
  'nav.admin': 'Admin', 'signout': 'Sign out', 'signin': 'Sign in', 'demo.banner': 'Demo mode: data stays in this browser. Connect Supabase to go live.',
  'demo.reset': 'Reset demo data', 'lang.switch': 'العربية',
  // landing
  'home.title': 'The price you see is the price you pay.',
  'home.sub': 'Book trusted service centers for your car in Nasr City and New Cairo. Fixed prices for your exact model, reminders when service is due, and a verified service book that helps when you sell.',
  'home.cta': 'Find a center for my car', 'home.center': 'I run a service center',
  'home.p1.t': 'Priced for your model', 'home.p1.d': 'An Audi A3 and a Cupra Leon share parts, not prices. You see the price for your car before you book.',
  'home.p2.t': 'Nothing extra without your OK', 'home.p2.d': 'If the center finds more work, you get the details and the price in the app and decide.',
  'home.p3.t': 'A service book buyers trust', 'home.p3.d': 'Every visit booked here is stamped by the center. Show it when you sell the car.',
  'home.how': 'How a booking works',
  'home.s1': 'Add your car once: brand, model, year.', 'home.s2': 'Pick a center that services your brand and a service with its price.',
  'home.s3': 'Choose morning, afternoon or drop-off. The center confirms the exact time.', 'home.s4': 'After the visit, it is stamped in your service book and your next reminder is set.',
  'home.centers.t': 'For service centers', 'home.centers.d': 'Keep your customers coming back. Requests, reminders, prices and history in one dashboard, from 800 EGP a month after a free 3-month trial.',
  // auth
  'auth.title': 'Sign in to Sala7ny', 'auth.email': 'Email', 'auth.password': 'Password', 'auth.name': 'Full name', 'auth.phone': 'Mobile number',
  'auth.create': 'Create account', 'auth.have': 'I already have an account', 'auth.new': 'New here? Create an account',
  'auth.as.customer': 'I own a car', 'auth.as.center': 'I run a service center', 'auth.demo': 'Try a demo account',
  'auth.demo.d': 'Pick who you want to be. Everything works and stays in this browser.',
  // garage
  'garage.title': 'My garage', 'garage.add': 'Add a car', 'garage.empty': 'Add your car to see centers that service it and prices for your model.',
  'car.brand': 'Brand', 'car.model': 'Model', 'car.year': 'Year', 'car.plate': 'Plate (optional)', 'car.mileage': 'Current mileage (km)',
  'car.nickname': 'Nickname (optional)', 'car.save': 'Save car', 'car.delete': 'Remove car', 'car.mileage.update': 'Update mileage',
  'due.overdue': 'Service overdue', 'due.soon': 'Service due soon', 'due.ok': 'Next service', 'due.unknown': 'No service on record',
  'due.unknown.d': 'Book a service here or add your last one so we can remind you.',
  'due.days': '{n} days', 'due.daysAgo': '{n} days ago', 'due.kmLeft': '{n} km left', 'due.kmOver': '{n} km over',
  'garage.book': 'Book service', 'garage.history': 'Service book',
  // centers
  'centers.title': 'Centers for your {car}', 'centers.pick': 'Choose a car', 'centers.area': 'Area', 'centers.any': 'All areas',
  'centers.none': 'No center services this brand in this area yet.', 'centers.from': 'from {price}', 'centers.reviews': '{n} verified {{n}|review|reviews}',
  'centers.noReviews': 'No reviews yet', 'centers.open': 'Open {from}–{to}', 'centers.closed': 'Closed on {days}', 'centers.km': '{n} km away',
  'centers.maps': 'Open in Google Maps', 'centers.call': 'Call', 'centers.services': 'Services and prices for your {car}',
  'centers.updated': 'Prices updated {date}', 'centers.book': 'Book', 'centers.noPrice': 'Price on request',
  'centers.reviewsTitle': 'Reviews from completed visits', 'centers.addCar': 'Add a car first to see centers and prices.',
  'pkg.includes': 'Includes', 'pkg.interval': 'Next service after {km} or {days}',
  // booking
  'book.title': 'Book {pkg}', 'book.day': 'Day', 'book.window': 'Time', 'book.notes': 'Anything the center should know? (optional)',
  'book.notes.ph': 'e.g. noise when braking, warning light on', 'book.price': 'Your price', 'book.priceNote': 'Fixed for this service on your {car}. Any extra work needs your approval first.',
  'book.send': 'Send request', 'book.sent': 'Request sent', 'book.full': 'Full', 'book.closed': 'Closed', 'book.left': '{n} left',
  'book.reply': '{center} will confirm the exact time within {h} hours. If they don’t answer, we’ll suggest another center.',
  'win.morning': 'Morning', 'win.afternoon': 'Afternoon', 'win.dropoff': 'Drop-off',
  'win.morning.d': '9:00 – 13:00', 'win.afternoon.d': '13:00 – 18:00', 'win.dropoff.d': 'Leave it, pick up when ready',
  // bookings
  'bookings.title': 'Bookings', 'bookings.upcoming': 'Open', 'bookings.past': 'Past', 'bookings.empty': 'No bookings yet. Find a center for your car to book your first service.',
  'b.cancel': 'Cancel booking', 'b.confirm': 'Confirm I’m coming', 'b.confirmed': 'You confirmed you’re coming',
  'b.reminder': 'Reminder: your visit is {when}. Confirm, or cancel to free the spot.', 'b.tomorrow': 'tomorrow', 'b.today': 'today',
  'b.newTime': '{center} suggested {day}, {win} instead.', 'b.accept': 'Accept new time', 'b.waiting': 'Waiting for the center to confirm',
  'b.expiresIn': 'Center answers within {m} min', 'b.extra': 'The center found extra work', 'b.approve': 'Approve {price}', 'b.decline': 'Decline',
  'b.extra.approved': 'Approved', 'b.extra.declined': 'Declined', 'b.extra.waiting': 'Waiting for your answer',
  'due.or': 'or', 'due.by': 'by {date}', 'due.at': 'due at {km}', 'b.review': 'Rate your visit', 'b.review.send': 'Send review',
  'b.review.thanks': 'Thanks. Your review is on the center’s page.', 'b.final': 'Final price', 'b.quoted': 'Quoted price', 'b.timeline': 'Timeline',
  'b.whatsapp': 'Message on WhatsApp', 'b.yourNote': 'Your note', 'b.centerNote': 'Center note',
  'st.requested': 'Requested', 'st.confirmed': 'Confirmed', 'st.rejected': 'Declined by center', 'st.expired': 'No reply in time',
  'st.arrived': 'Car arrived', 'st.in_progress': 'In service', 'st.completed': 'Completed', 'st.cancelled': 'Cancelled', 'st.no_show': 'Missed visit',
  // history
  'history.title': 'Service book', 'history.verified': 'Stamped by center', 'history.manual': 'Added by owner',
  'history.verified.d': 'Visits booked on Sala7ny are stamped by the center that did the work. Records you add yourself are shown separately.',
  'history.add': 'Add an older service', 'history.empty': 'No services recorded for this car yet.', 'history.next': 'Next: {date} or {km}',
  'history.share': 'Copy service book', 'history.copied': 'Copied. Paste it in a chat with a buyer.',
  'rec.title': 'What was done', 'rec.date': 'Date', 'rec.mileage': 'Mileage (km)', 'rec.price': 'Price paid (EGP)', 'rec.nextDate': 'Next service date', 'rec.nextKm': 'Next service at (km)',
  // center
  'c.requests': 'Requests to answer', 'c.requests.none': 'No requests waiting.', 'c.accept': 'Accept', 'c.reject': 'Decline', 'c.propose': 'Suggest another time',
  'c.today': 'Today, {date}', 'c.inService': 'In the workshop', 'c.upcoming': 'Coming up', 'c.notConfirmed': 'Not confirmed by customer',
  'c.confirmedByCustomer': 'Customer confirmed', 'c.arrived': 'Mark arrived', 'c.start': 'Start service', 'c.noshow': 'Mark no-show',
  'c.complete': 'Complete', 'c.extra': 'Ask approval for extra work', 'c.extra.desc': 'What did you find?', 'c.extra.price': 'Extra price (EGP)',
  'c.extra.send': 'Send to customer', 'c.extra.pending': 'Waiting for customer: {price}', 'c.final': 'Final price (EGP)',
  'c.mileage': 'Mileage today (km)', 'c.nextDate': 'Next service date', 'c.nextKm': 'Next service at (km)', 'c.prefill': 'Filled from this model’s interval. Adjust if you used different oil.',
  'c.completeSave': 'Complete and stamp service book', 'c.noshows': '{n} missed {{n}|visit|visits}', 'c.respondIn': 'Answer within {m} min',
  'c.walkin': 'Block a spot', 'c.walkin.d': 'Phone or walk-in booking, so the app doesn’t overbook.', 'c.walkin.reason': 'Who / why',
  'c.closeDay': 'Close whole day', 'c.capacityToday': 'Spots today', 'c.used': '{used} of {total} used',
  'c.schedule.title': 'Schedule', 'c.week': 'Next 7 days',
  'c.prices.title': 'Price list', 'c.prices.d': 'One price per service per car model. Customers only see services priced for their model.',
  'c.prices.addPkg': 'Add a service', 'c.prices.model': 'Model', 'c.prices.price': 'Price (EGP)', 'c.prices.km': 'Next (km)', 'c.prices.days': 'Next (days)',
  'c.prices.set': 'Set price', 'c.prices.updated': 'updated {date}', 'c.prices.stale': 'Prices older than 30 days. Check them, since parts prices change fast.',
  'c.capacity.title': 'Capacity', 'c.capacity.d': 'How many cars you can take in each window. Bookings stop when a window is full.',
  'c.customers.title': 'Customers', 'c.visits': 'Visits', 'c.spent': 'Spent', 'c.last': 'Last visit',
  'c.insights.title': 'What Sala7ny brought you', 'c.insights.work': 'Work booked', 'c.insights.completed': 'Completed visits',
  'c.insights.repeat': 'Came back through the app', 'c.insights.noshow': 'No-show rate', 'c.insights.rating': 'Rating',
  'c.plan.title': 'Your plan', 'c.plan.trial': 'Free trial until {date}', 'c.plan.then': 'Then {fee} a month. Pay by InstaPay, Vodafone Cash or Fawry.',
  'c.plan.pro': 'Pro plan, {fee} a month', 'c.plan.value': 'Work booked through Sala7ny this month: {work}. Your plan costs {fee}.',
  'c.setup.title': 'Set up your center', 'c.setup.d': 'Tell customers where you are and which brands you service. Our team reviews new centers within a day.',
  'c.pending': 'Your center is waiting for approval. You can set prices and capacity now; customers will see you once approved.',
  'c.f.name': 'Center name', 'c.f.nameAr': 'Name in Arabic', 'c.f.area': 'Area', 'c.f.address': 'Address', 'c.f.phone': 'Phone', 'c.f.whatsapp': 'WhatsApp',
  'c.f.opens': 'Opens', 'c.f.closes': 'Closes', 'c.f.closed': 'Closed on', 'c.f.brands': 'Brands you service', 'c.f.response': 'Answer requests within (hours)',
  'c.f.lat': 'Latitude', 'c.f.lng': 'Longitude', 'c.f.save': 'Save', 'c.f.saved': 'Saved',
  // admin
  'a.title': 'Platform', 'a.centers': 'Centers', 'a.approve': 'Approve', 'a.reject': 'Reject', 'a.suspend': 'Suspend', 'a.status': 'Status', 'a.contact': 'Contact', 'a.st.pending': 'Waiting', 'a.st.approved': 'Live', 'a.st.rejected': 'Rejected', 'a.st.suspended': 'Suspended', 'c.rejected': 'Sala7ny could not approve your center. Check your details and phone us so we can review it again.', 'c.suspended': 'Your center is paused and hidden from customers. Contact Sala7ny to turn it back on.', 'a.pending': 'Waiting for approval',
  // generic
  'save': 'Save', 'cancel': 'Cancel', 'close': 'Close', 'back': 'Back', 'loading': 'Loading…', 'optional': 'optional', 'edit': 'Edit', 'delete': 'Delete',
  'egp.month': '{fee} / month',
} as const;

type Key = keyof typeof en;

const ar: Record<Key, string> = {
  'nav.garage': 'عربياتي', 'nav.centers': 'ابحث عن مركز', 'nav.bookings': 'الحجوزات', 'nav.history': 'دفتر الصيانة',
  'nav.today': 'النهارده', 'nav.schedule': 'الجدول', 'nav.prices': 'قائمة الأسعار', 'nav.capacity': 'الطاقة الاستيعابية',
  'nav.customers': 'العملاء', 'nav.insights': 'النتائج', 'nav.plan': 'الاشتراك', 'nav.profile': 'بيانات المركز',
  'nav.admin': 'الإدارة', 'signout': 'تسجيل الخروج', 'signin': 'تسجيل الدخول', 'demo.banner': 'وضع تجريبي: البيانات محفوظة في المتصفح ده بس. اربط Supabase للتشغيل الفعلي.',
  'demo.reset': 'إعادة البيانات التجريبية', 'lang.switch': 'English',
  'home.title': 'السعر اللي تشوفه هو اللي تدفعه.',
  'home.sub': 'احجز صيانة عربيتك في مراكز موثوقة في مدينة نصر والتجمع. أسعار ثابتة لموديل عربيتك بالظبط، تذكير لما ميعاد الصيانة يقرب، ودفتر صيانة موثّق يفيدك لما تبيع.',
  'home.cta': 'لاقي مركز لعربيتي', 'home.center': 'عندي مركز صيانة',
  'home.p1.t': 'سعر لموديل عربيتك', 'home.p1.d': 'أودي A3 وكوبرا ليون بيشتركوا في قطع غيار، مش في الأسعار. هتشوف سعر عربيتك قبل ما تحجز.',
  'home.p2.t': 'مفيش أي شغل زيادة من غير موافقتك', 'home.p2.d': 'لو المركز لقى شغل زيادة، هيوصلك التفاصيل والسعر في التطبيق وانت اللي تقرر.',
  'home.p3.t': 'دفتر صيانة يثق فيه المشتري', 'home.p3.d': 'كل زيارة محجوزة هنا بيختمها المركز. وريها للمشتري لما تبيع العربية.',
  'home.how': 'الحجز بيمشي إزاي',
  'home.s1': 'ضيف عربيتك مرة واحدة: الماركة، الموديل، السنة.', 'home.s2': 'اختار مركز بيصين ماركتك، وخدمة بسعرها.',
  'home.s3': 'اختار الصبح أو بعد الضهر أو تسيب العربية. المركز يأكد الميعاد بالظبط.', 'home.s4': 'بعد الزيارة بتتختم في دفتر الصيانة وبيتحدد ميعاد التذكير الجاي.',
  'home.centers.t': 'لمراكز الصيانة', 'home.centers.d': 'خلي عملاءك يرجعولك. الطلبات والتذكيرات والأسعار والسجل في لوحة واحدة، بـ 800 جنيه في الشهر بعد 3 شهور مجانًا.',
  'auth.title': 'ادخل على صلّحني', 'auth.email': 'الإيميل', 'auth.password': 'كلمة السر', 'auth.name': 'الاسم بالكامل', 'auth.phone': 'رقم الموبايل',
  'auth.create': 'إنشاء حساب', 'auth.have': 'عندي حساب بالفعل', 'auth.new': 'جديد؟ اعمل حساب',
  'auth.as.customer': 'عندي عربية', 'auth.as.center': 'عندي مركز صيانة', 'auth.demo': 'جرّب حساب تجريبي',
  'auth.demo.d': 'اختار تدخل بأنهي حساب. كل حاجة شغالة ومحفوظة في المتصفح ده.',
  'garage.title': 'عربياتي', 'garage.add': 'ضيف عربية', 'garage.empty': 'ضيف عربيتك عشان تشوف المراكز اللي بتصينها وأسعار موديلك.',
  'car.brand': 'الماركة', 'car.model': 'الموديل', 'car.year': 'سنة الصنع', 'car.plate': 'رقم اللوحة (اختياري)', 'car.mileage': 'العداد الحالي (كم)',
  'car.nickname': 'اسم مميز (اختياري)', 'car.save': 'حفظ العربية', 'car.delete': 'حذف العربية', 'car.mileage.update': 'تحديث العداد',
  'due.overdue': 'الصيانة متأخرة', 'due.soon': 'الصيانة قربت', 'due.ok': 'الصيانة الجاية', 'due.unknown': 'مفيش صيانة متسجلة',
  'due.unknown.d': 'احجز صيانة من هنا أو سجّل آخر صيانة عشان نفكرك.',
  'due.days': '{n} يوم', 'due.daysAgo': 'من {n} يوم', 'due.kmLeft': 'فاضل {n} كم', 'due.kmOver': 'متأخرة {n} كم',
  'garage.book': 'احجز صيانة', 'garage.history': 'دفتر الصيانة',
  'centers.title': 'مراكز لـ {car}', 'centers.pick': 'اختار عربية', 'centers.area': 'المنطقة', 'centers.any': 'كل المناطق',
  'centers.none': 'لسه مفيش مركز بيصين الماركة دي في المنطقة دي.', 'centers.from': 'من {price}', 'centers.reviews': '{n} تقييم موثّق',
  'centers.noReviews': 'لسه مفيش تقييمات', 'centers.open': 'مفتوح {from}–{to}', 'centers.closed': 'مقفول يوم {days}', 'centers.km': 'على بعد {n} كم',
  'centers.maps': 'افتح في خرائط جوجل', 'centers.call': 'اتصل', 'centers.services': 'الخدمات والأسعار لـ {car}',
  'centers.updated': 'الأسعار اتحدثت {date}', 'centers.book': 'احجز', 'centers.noPrice': 'السعر عند الطلب',
  'centers.reviewsTitle': 'تقييمات من زيارات مكتملة', 'centers.addCar': 'ضيف عربية الأول عشان تشوف المراكز والأسعار.',
  'pkg.includes': 'بتشمل', 'pkg.interval': 'الصيانة الجاية بعد {km} أو {days}',
  'book.title': 'احجز {pkg}', 'book.day': 'اليوم', 'book.window': 'الوقت', 'book.notes': 'في حاجة المركز لازم يعرفها؟ (اختياري)',
  'book.notes.ph': 'مثلًا: صوت وانا بفرمل، لمبة منورة', 'book.price': 'سعرك', 'book.priceNote': 'سعر ثابت للخدمة دي على {car}. أي شغل زيادة محتاج موافقتك الأول.',
  'book.send': 'ابعت الطلب', 'book.sent': 'الطلب اتبعت', 'book.full': 'كامل', 'book.closed': 'مقفول', 'book.left': 'فاضل {n}',
  'book.reply': '{center} هيأكد الميعاد بالظبط خلال {h} ساعات. لو مردوش، هنقترح عليك مركز تاني.',
  'win.morning': 'الصبح', 'win.afternoon': 'بعد الضهر', 'win.dropoff': 'تسيب العربية',
  'win.morning.d': '9:00 – 1:00', 'win.afternoon.d': '1:00 – 6:00', 'win.dropoff.d': 'سيبها واستلمها لما تخلص',
  'bookings.title': 'الحجوزات', 'bookings.upcoming': 'مفتوحة', 'bookings.past': 'سابقة', 'bookings.empty': 'لسه مفيش حجوزات. دوّر على مركز لعربيتك واحجز أول صيانة.',
  'b.cancel': 'إلغاء الحجز', 'b.confirm': 'أكّد إني جاي', 'b.confirmed': 'أكدت إنك جاي',
  'b.reminder': 'تذكير: زيارتك {when}. أكّد، أو ألغي عشان المكان يفضى لحد تاني.', 'b.tomorrow': 'بكرة', 'b.today': 'النهارده',
  'b.newTime': '{center} اقترح {day}، {win} بدل كده.', 'b.accept': 'موافق على الميعاد الجديد', 'b.waiting': 'مستني المركز يأكد',
  'b.expiresIn': 'المركز هيرد خلال {m} دقيقة', 'b.extra': 'المركز لقى شغل زيادة', 'b.approve': 'موافق على {price}', 'b.decline': 'مش موافق',
  'b.extra.approved': 'موافق', 'b.extra.declined': 'مرفوض', 'b.extra.waiting': 'مستني ردك',
  'due.or': 'أو', 'due.by': 'قبل {date}', 'due.at': 'عند {km}', 'b.review': 'قيّم زيارتك', 'b.review.send': 'ابعت التقييم',
  'b.review.thanks': 'شكرًا. تقييمك ظاهر في صفحة المركز.', 'b.final': 'السعر النهائي', 'b.quoted': 'السعر المتفق عليه', 'b.timeline': 'مراحل الحجز',
  'b.whatsapp': 'راسل على واتساب', 'b.yourNote': 'ملاحظتك', 'b.centerNote': 'ملاحظة المركز',
  'st.requested': 'طلب جديد', 'st.confirmed': 'متأكد', 'st.rejected': 'المركز اعتذر', 'st.expired': 'مفيش رد في الوقت',
  'st.arrived': 'العربية وصلت', 'st.in_progress': 'في الصيانة', 'st.completed': 'خلصت', 'st.cancelled': 'اتلغى', 'st.no_show': 'محضرش',
  'history.title': 'دفتر الصيانة', 'history.verified': 'مختوم من المركز', 'history.manual': 'متسجل من المالك',
  'history.verified.d': 'الزيارات المحجوزة على صلّحني بيختمها المركز اللي عمل الشغل. اللي بتسجله بنفسك بيظهر لوحده.',
  'history.add': 'سجّل صيانة قديمة', 'history.empty': 'لسه مفيش صيانات متسجلة للعربية دي.', 'history.next': 'الجاية: {date} أو {km}',
  'history.share': 'انسخ دفتر الصيانة', 'history.copied': 'اتنسخ. ابعته للمشتري في الشات.',
  'rec.title': 'إيه اللي اتعمل', 'rec.date': 'التاريخ', 'rec.mileage': 'العداد (كم)', 'rec.price': 'المبلغ المدفوع (جنيه)', 'rec.nextDate': 'ميعاد الصيانة الجاية', 'rec.nextKm': 'الصيانة الجاية عند (كم)',
  'c.requests': 'طلبات محتاجة رد', 'c.requests.none': 'مفيش طلبات مستنية.', 'c.accept': 'قبول', 'c.reject': 'اعتذار', 'c.propose': 'اقترح ميعاد تاني',
  'c.today': 'النهارده، {date}', 'c.inService': 'في الورشة', 'c.upcoming': 'جاي', 'c.notConfirmed': 'العميل لسه مأكدش',
  'c.confirmedByCustomer': 'العميل أكد', 'c.arrived': 'العربية وصلت', 'c.start': 'ابدأ الصيانة', 'c.noshow': 'محضرش',
  'c.complete': 'إنهاء', 'c.extra': 'اطلب موافقة على شغل زيادة', 'c.extra.desc': 'لقيت إيه؟', 'c.extra.price': 'السعر الزيادة (جنيه)',
  'c.extra.send': 'ابعت للعميل', 'c.extra.pending': 'مستني العميل: {price}', 'c.final': 'السعر النهائي (جنيه)',
  'c.mileage': 'العداد النهارده (كم)', 'c.nextDate': 'ميعاد الصيانة الجاية', 'c.nextKm': 'الصيانة الجاية عند (كم)', 'c.prefill': 'متحسبة من فترة الصيانة للموديل ده. عدّلها لو استخدمت زيت مختلف.',
  'c.completeSave': 'إنهاء وختم دفتر الصيانة', 'c.noshows': 'غاب {n} مرة', 'c.respondIn': 'رد خلال {m} دقيقة',
  'c.walkin': 'احجز مكان', 'c.walkin.d': 'حجز بالتليفون أو عميل جه مباشرة، عشان التطبيق ميحجزش زيادة.', 'c.walkin.reason': 'مين / ليه',
  'c.closeDay': 'اقفل اليوم كله', 'c.capacityToday': 'الأماكن النهارده', 'c.used': '{used} من {total} محجوز',
  'c.schedule.title': 'الجدول', 'c.week': 'الـ 7 أيام الجاية',
  'c.prices.title': 'قائمة الأسعار', 'c.prices.d': 'سعر لكل خدمة لكل موديل. العميل بيشوف بس الخدمات اللي ليها سعر لموديله.',
  'c.prices.addPkg': 'ضيف خدمة', 'c.prices.model': 'الموديل', 'c.prices.price': 'السعر (جنيه)', 'c.prices.km': 'الجاية (كم)', 'c.prices.days': 'الجاية (يوم)',
  'c.prices.set': 'حدد السعر', 'c.prices.updated': 'اتحدث {date}', 'c.prices.stale': 'أسعار عدى عليها أكتر من 30 يوم. راجعها، أسعار القطع بتتغير بسرعة.',
  'c.capacity.title': 'الطاقة الاستيعابية', 'c.capacity.d': 'كام عربية تقدر تستقبل في كل فترة. الحجز بيقف لما الفترة تتملي.',
  'c.customers.title': 'العملاء', 'c.visits': 'زيارات', 'c.spent': 'دفع', 'c.last': 'آخر زيارة',
  'c.insights.title': 'صلّحني جابلك إيه', 'c.insights.work': 'شغل محجوز', 'c.insights.completed': 'زيارات خلصت',
  'c.insights.repeat': 'رجعوا عن طريق التطبيق', 'c.insights.noshow': 'نسبة الغياب', 'c.insights.rating': 'التقييم',
  'c.plan.title': 'اشتراكك', 'c.plan.trial': 'فترة مجانية لحد {date}', 'c.plan.then': 'بعدها {fee} في الشهر. الدفع بإنستاباي أو فودافون كاش أو فوري.',
  'c.plan.pro': 'باقة برو، {fee} في الشهر', 'c.plan.value': 'الشغل اللي اتحجز عن طريق صلّحني الشهر ده: {work}. اشتراكك {fee}.',
  'c.setup.title': 'جهّز مركزك', 'c.setup.d': 'قول للعملاء انت فين وبتصين أنهي ماركات. فريقنا بيراجع المراكز الجديدة خلال يوم.',
  'c.pending': 'مركزك مستني الموافقة. تقدر تحدد الأسعار والطاقة دلوقتي، والعملاء هيشوفوك أول ما يتوافق عليك.',
  'c.f.name': 'اسم المركز', 'c.f.nameAr': 'الاسم بالعربي', 'c.f.area': 'المنطقة', 'c.f.address': 'العنوان', 'c.f.phone': 'التليفون', 'c.f.whatsapp': 'واتساب',
  'c.f.opens': 'بيفتح', 'c.f.closes': 'بيقفل', 'c.f.closed': 'مقفول يوم', 'c.f.brands': 'الماركات اللي بتصينها', 'c.f.response': 'الرد على الطلبات خلال (ساعات)',
  'c.f.lat': 'خط العرض', 'c.f.lng': 'خط الطول', 'c.f.save': 'حفظ', 'c.f.saved': 'اتحفظ',
  'a.title': 'المنصة', 'a.centers': 'المراكز', 'a.approve': 'موافقة', 'a.reject': 'رفض', 'a.suspend': 'إيقاف', 'a.status': 'الحالة', 'a.contact': 'التواصل', 'a.st.pending': 'مستني', 'a.st.approved': 'شغال', 'a.st.rejected': 'مرفوض', 'a.st.suspended': 'موقوف', 'c.rejected': 'صلّحني مقدرش يوافق على مركزك. راجع بياناتك وكلمنا علشان نراجعها تاني.', 'c.suspended': 'مركزك متوقف ومش ظاهر للعملاء. كلّم صلّحني علشان نرجّعه.', 'a.pending': 'مستني الموافقة',
  'save': 'حفظ', 'cancel': 'إلغاء', 'close': 'قفل', 'back': 'رجوع', 'loading': 'جاري التحميل…', 'optional': 'اختياري', 'edit': 'تعديل', 'delete': 'حذف',
  'egp.month': '{fee} / شهر',
};

const dict = { en, ar };

interface Ctx { lang: Lang; setLang(l: Lang): void; t(k: Key, vars?: Record<string, string | number>): string }
const I18n = createContext<Ctx>(null as unknown as Ctx);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => {
    try { return (localStorage.getItem('sala7ny-lang') as Lang) || 'en'; } catch { return 'en'; }
  });
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try { localStorage.setItem('sala7ny-lang', lang); } catch { /* ignore */ }
  }, [lang]);
  const t = (k: Key, vars?: Record<string, string | number>) => {
    let s: string = dict[lang][k] ?? en[k] ?? k;
    if (vars) for (const [name, v] of Object.entries(vars)) s = s.replaceAll(`{${name}}`, String(v));
    // English plurals: "{1|visit|visits}" -> "visit"
    return s.replace(/\{(-?[\d,.]+)\|([^|}]*)\|([^}]*)\}/g, (_m, n, one, many) => (n === '1' ? one : many));
  };
  return <I18n.Provider value={{ lang, setLang, t }}>{children}</I18n.Provider>;
}

export const useI18n = () => useContext(I18n);
export const statusKey = (s: BookingStatus) => `st.${s}` as Key;
export const winKey = (w: Win) => `win.${w}` as Key;
export const winDescKey = (w: Win) => `win.${w}.d` as Key;
export type { Key as I18nKey };

const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_AR = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
export const dayName = (d: number, lang: Lang) => (lang === 'ar' ? DAYS_AR : DAYS_EN)[d];

export function fmtDay(day: string, lang: Lang, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', opts).format(new Date(y, m - 1, d));
}

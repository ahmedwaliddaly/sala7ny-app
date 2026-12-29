// Every email of Sala7ny, in both languages: short, one button, no pictures and no tracking. The same look as supabase/templates.
// The button has no token in it: it opens a page, and that page asks for the normal sign-in.
// Dates, times, prices and cars look as in the app (src/lib/i18n.tsx and logic.ts). This file cannot import them, so tests/unit/emails.test.ts compares the two.

type Lang = 'en' | 'ar';
interface Name { name: string; name_ar: string | null }
/** What message_to_send() in migration 16 gives. */
export interface Message {
  kind: string; lang: Lang; to: string; key: string;
  data: Partial<{
    booking: string; center: Name; service: Name; car: { brand: string; brand_ar: string | null; model: string; year: number } | null;
    day: string; win: string; new_day: string; new_win: string; deadline: string; customer_late: boolean; open: boolean;
    work: string; price: number; yes: boolean; trial: boolean; overdue: number; not_sent: number;
  }>;
}

// ---------- Writing ----------
/** Text from a person, on one line: nobody can start a new line, or turn the direction of what comes after it. */
export const oneLine = (s: string) => s.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/ {2,}/g, ' ').trim();
export const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cut = (s: string, max: number) => ([...s].length > max ? `${[...s].slice(0, max - 1).join('')}…` : s);

const locale = (lang: Lang) => (lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
export function fmtDay(day: string, lang: Lang) {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(locale(lang), { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(y, m - 1, d));
}
/** With the day, never "today": the email may be read tomorrow. Midnight belongs to the day that ends. */
export function fmtBy(iso: string, lang: Lang) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  const h = Number(p.hour), min = Number(p.minute), midnight = !h && !min;
  const day = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) - (midnight ? 1 : 0))).toISOString().slice(0, 10), ar = lang === 'ar';
  const clock = midnight ? (ar ? 'نص الليل' : 'midnight') : `${h % 12 || 12}:${String(min).padStart(2, '0')}\u00a0${h < 12 ? (ar ? 'ص' : 'AM') : ar ? 'م' : 'PM'}`;
  return `${fmtDay(day, lang)}${ar ? '، ' : ', '}${clock}`;
}
export function egp(n: number, lang: Lang) { const s = new Intl.NumberFormat(lang === 'ar' ? locale(lang) : 'en-EG').format(n); return lang === 'ar' ? `${s} ج.م` : `EGP ${s}`; }
export const carLabel = (c: { brand: string; brand_ar: string | null; model: string; year: number }, lang: Lang) => `${(lang === 'ar' && c.brand_ar) || c.brand} ${`${c.model} ${c.year}`.replace(/ /g, '\u00a0')}`;
export const WINDOWS: Record<Lang, Record<string, string>> = {
  en: { morning: 'Morning (9:00 AM – 1:00 PM)', afternoon: 'Afternoon (1:00 PM – 6:00 PM)', dropoff: 'Drop-off' },
  ar: { morning: 'الصبح (9:00 ص – 1:00 م)', afternoon: 'بعد الضهر (1:00 م – 6:00 م)', dropoff: 'تسيب العربية' },
};

// ---------- The texts ----------
const LABELS = {
  en: { center: 'Center', car: 'Car', service: 'Service', time: 'Time', new: 'New time', asked: 'You asked for', by: 'Answer before', work: 'Extra work', price: 'Price', overdue: 'Overdue payments', not_sent: 'Messages that could not be sent',
    foot: 'This email was sent automatically, because you have a Sala7ny account. We never ask for your password.' },
  ar: { center: 'المركز', car: 'العربية', service: 'الخدمة', time: 'الميعاد', new: 'الميعاد الجديد', asked: 'الميعاد اللي طلبته', by: 'الرد قبل', work: 'الشغل الزيادة', price: 'السعر', overdue: 'مدفوعات متأخرة', not_sent: 'رسايل متبعتتش',
    foot: 'الإيميل ده اتبعت لوحده علشان عندك حساب في صلّحني. عمرنا ما هنطلب منك الباسورد.' },
};
type Row = keyof typeof LABELS.en;
interface Text { subject: string; title: string; body: string; rows: Row[]; button: string; /** After the address of the app. */ page: string }

function text(m: Message, center: string, car: string): Text {
  const ar = m.lang === 'ar', say = (en: string, arabic: string) => (ar ? arabic : en), d = m.data;
  const day = d.day ? fmtDay(d.day, m.lang) : '', comma = say(', ', '، ');
  const app = `/app.html#/app/bookings/${d.booking}`, desk = `/index.html#/center/bookings/${d.booking}`, home = '/index.html#/center';
  const about = [car, day].filter(Boolean).join(comma);
  const booking = say('Open the booking', 'افتح الحجز'), dashboard = say('Open the dashboard', 'افتح لوحة التحكم');
  const same = (title: string) => ({ subject: title, title });
  switch (m.kind) {
    // To a center
    case 'new_request': return { subject: `${say('New booking request', 'طلب حجز جديد')}: ${about}`, title: say('You have a new booking request', 'عندك طلب حجز جديد'), body: say('If nobody answers in time, the request closes.', 'لو محدش رد في الوقت، الطلب هيتقفل.'), rows: ['car', 'service', 'time', 'by'], button: say('Answer the request', 'رد على الطلب'), page: desk };
    case 'customer_cancelled': return { subject: `${say('Booking cancelled', 'حجز اتلغى')}: ${about}`, title: say('The customer cancelled this booking', 'العميل لغى الحجز ده'), body: say('You don’t have to do anything. This spot is free again.', 'مش محتاج تعمل حاجة. المكان ده فضي تاني.'), rows: ['car', 'service', 'time'], button: booking, page: desk };
    case 'new_time_accepted': return { subject: `${say('New time accepted', 'الميعاد الجديد اتوافق عليه')}: ${about}`, title: say('The customer accepted your new time', 'العميل وافق على الميعاد الجديد'), body: say('The booking is confirmed.', 'الحجز اتأكد.'), rows: ['car', 'service', 'time'], button: booking, page: desk };
    case 'extra_answered': return { ...(d.yes ? same(say('The customer approved the extra work', 'العميل وافق على الشغل الزيادة')) : same(say('The customer declined the extra work', 'العميل رفض الشغل الزيادة'))), body: d.yes ? say('You can start this work now.', 'تقدر تبدأ الشغل ده دلوقتي.') : say('Please don’t do this work.', 'متعملش الشغل ده.'), rows: ['car', 'work', 'price'], button: booking, page: desk };
    case 'center_approved': return { ...same(say('Your center is approved on Sala7ny', 'مركزك اتوافق عليه في صلّحني')), body: say('Customers can see it and book now.', 'العملاء يقدروا يشوفوه ويحجزوا دلوقتي.'), rows: ['center'], button: dashboard, page: home };
    case 'center_rejected': return { ...same(say('Your center was not approved', 'مركزك متوافقش عليه')), body: say('Open the dashboard to see the reason.', 'افتح لوحة التحكم علشان تعرف السبب.'), rows: ['center'], button: dashboard, page: home };
    case 'center_suspended': return { ...same(say('Your center is suspended', 'مركزك موقوف')), body: say('Customers can’t see it or book now. Open the dashboard to see the reason.', 'العملاء مش شايفينه ومش هيقدروا يحجزوا دلوقتي. افتح لوحة التحكم علشان تعرف السبب.'), rows: ['center'], button: dashboard, page: home };
    case 'period_ends': return { ...same(d.trial ? say(`Your free trial ends on ${day}`, `فترتك المجانية هتخلص ${day}`) : say(`Your paid period ends on ${day}`, `الفترة المدفوعة هتخلص ${day}`)), body: say('Open your plan to see how to continue.', 'افتح اشتراكك علشان تعرف تكمّل إزاي.'), rows: ['center'], button: say('Open my plan', 'افتح اشتراكي'), page: `${home}/plan` };
    // To a customer
    case 'accepted': return { subject: say(`Booking confirmed: ${center}, ${day}`, `حجزك اتأكد: ${center}، ${day}`), title: say('Your booking is confirmed', 'حجزك اتأكد'), body: say('If you can’t go, cancel it in the app.', 'لو مش هتقدر تروح، الغي الحجز من التطبيق.'), rows: ['center', 'service', 'time'], button: booking, page: app };
    case 'declined': return { ...same(say(`${center} couldn’t take this booking`, `${center} مقدرش ياخد الحجز ده`)), body: say('You can book another center in the app.', 'تقدر تحجز في مركز تاني من التطبيق.'), rows: ['service', 'time'], button: booking, page: app };
    case 'new_time': return { ...same(say(`${center} suggested a new time`, `${center} اقترح ميعاد جديد`)), body: say('Accept it, or cancel the request. If you don’t answer in time, the request closes.', 'وافق عليه، أو الغي الطلب. لو مردتش في الوقت، الطلب هيتقفل.'), rows: ['new', 'asked', 'service', 'by'], button: say('See the new time', 'شوف الميعاد الجديد'), page: app };
    case 'request_expired': return { ...same(say('Your booking request is closed', 'طلب الحجز بتاعك اتقفل')), body: d.customer_late ? say(`The new time from ${center} ran out before you answered.`, `مردتش على الميعاد الجديد من ${center} في الوقت.`) : say(`${center} didn’t answer in time. You can book another center in the app.`, `${center} مردش في الوقت. تقدر تحجز في مركز تاني من التطبيق.`), rows: ['center', 'service', 'time'], button: booking, page: app };
    case 'extra_waiting': return { ...same(say(`${center} found extra work on your car`, `${center} لقى شغل زيادة في عربيتك`)), body: say('Nothing extra is done before you approve it.', 'مفيش أي شغل زيادة هيتعمل قبل موافقتك.'), rows: ['work', 'price'], button: say('Approve or decline', 'وافق أو ارفض'), page: app };
    case 'visit_tomorrow': return { subject: say(`Your visit is tomorrow: ${center}`, `زيارتك بكرة: ${center}`), title: say('Your visit is tomorrow', 'زيارتك بكرة'), body: say('If you can’t go, cancel it in the app.', 'لو مش هتقدر تروح، الغي الحجز من التطبيق.'), rows: ['center', 'service', 'time'], button: booking, page: app };
    case 'center_gone': return { ...same(say(`Your booking at ${center} can’t go ahead`, `حجزك في ${center} مش هيتم`)), body: d.open ? say('This center isn’t available on Sala7ny now. Cancel the visit and book another center. It doesn’t count as a missed visit.', 'المركز ده مش متاح على صلّحني دلوقتي. الغي الزيارة واحجز في مركز تاني، ومش هتتحسب عليك زيارة فايتة.')
      : say('This center isn’t available on Sala7ny now, so we closed the booking. You can book another center in the app.', 'المركز ده مش متاح على صلّحني دلوقتي، فالحجز اتقفل. تقدر تحجز في مركز تاني من التطبيق.'), rows: ['service', 'time'], button: booking, page: app };
    // To us
    case 'center_waiting': return { ...same(say('A new center is waiting for approval', 'مركز جديد مستني الموافقة')), body: say('Check it, then approve or reject it.', 'راجعه، وبعدين وافق عليه أو ارفضه.'), rows: ['center'], button: say('Open the admin page', 'افتح صفحة الإدارة'), page: '/index.html#/admin' };
    case 'admin_summary': return { ...same(say('Sala7ny: what needs you today', 'صلّحني: اللي محتاجك النهارده')), body: say('You get this at most once a day.', 'بيوصلك مرة واحدة في اليوم بالكتير.'), rows: ['overdue', 'not_sent'], button: say('Open the admin page', 'افتح صفحة الإدارة'), page: '/index.html#/admin' };
  }
  throw new Error('unknown kind');
}

export function compose(m: Message, address: string) {
  const { lang, data: d } = m, ar = lang === 'ar', L = LABELS[lang];
  const name = (n?: Name) => (n ? oneLine((ar && n.name_ar) || n.name) : '');
  const at = (day?: string, win?: string) => (day && win ? `${fmtDay(day, lang)}${ar ? '، ' : ', '}${WINDOWS[lang][win]}` : '');
  const center = name(d.center), car = d.car ? oneLine(carLabel(d.car, lang)) : '';
  const values: Record<Row, string> = { center, car, service: name(d.service), time: at(d.day, d.win), new: at(d.new_day, d.new_win), asked: at(d.day, d.win), by: d.deadline ? fmtBy(d.deadline, lang) : '',
    work: cut(oneLine(d.work ?? ''), 300), price: d.price ? egp(d.price, lang) : '', overdue: String(d.overdue ?? 0), not_sent: String(d.not_sent ?? 0) };
  const t = text(m, center, car), rows = t.rows.filter((r) => values[r]).map((r) => [L[r], values[r]]), link = address + t.page;
  const html = `<!doctype html>
<html lang="${lang}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(t.title)}</title></head><body style="margin:0;background:#ffffff">
<div dir="${ar ? 'rtl' : 'ltr'}" lang="${lang}" style="margin:0 auto;max-width:480px;padding:24px;font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#17143F;background:#ffffff;text-align:${ar ? 'right' : 'left'};overflow-wrap:anywhere">
  <h1 style="margin:0 0 8px;font-size:22px;line-height:1.4">${escape(t.title)}</h1>
  <p style="margin:0">${escape(t.body)}</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:16px;font-size:16px;line-height:1.6;color:#17143F">
${rows.map(([k, v]) => `    <tr><td style="padding:4px 0;vertical-align:top;white-space:nowrap">${escape(k)}</td><td style="padding:4px 12px;font-weight:bold"><bdi>${escape(v)}</bdi></td></tr>`).join('\n')}
  </table>
  <p style="margin:24px 0;text-align:center"><a href="${escape(link)}" style="display:inline-block;padding:14px 28px;border-radius:14px;background:#FF6B1A;color:#17143F;font-weight:bold;text-decoration:none">${escape(t.button)}</a></p>
  <p style="margin:0;font-size:14px">${escape(L.foot)}</p>
</div></body></html>`;
  return { subject: cut(oneLine(t.subject), 150), html, text: [t.title, '', t.body, '', ...rows.map(([k, v]) => `${k}: ${v}`), '', `${t.button}: ${link}`, '', L.foot].join('\n') };
}

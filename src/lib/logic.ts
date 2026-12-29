import catalog from './catalog.json';
import type { BookingCar, BookingFull, Booking, BookingStatus, Brand, Car, CarModel, Center, CenterBilling, CenterStatus, NewPayment, PackagePrice, Payment, PaymentMethod, Profile, PublicCenter, ServicePackage, ServiceRecord, Win } from './types';

export const BRANDS: Brand[] = catalog.brands;
export const MODELS: CarModel[] = catalog.models;
export const AREAS = ['Nasr City', 'New Cairo', 'Heliopolis', 'Nozha', 'Maadi', 'Sheikh Zayed'];

export const brandById = (id: number) => BRANDS.find((b) => b.id === id);
export const modelById = (id: number) => MODELS.find((m) => m.id === id);
export const modelsForBrand = (brandId: number) => MODELS.filter((m) => m.brand === brandId);

/** The center's name in the reader's language. */
export const centerName = (c: Pick<Center, 'name' | 'name_ar'> | null | undefined, lang: 'en' | 'ar') => (lang === 'ar' && c?.name_ar ? c.name_ar : c?.name ?? '');

/** Text a center or the demo wrote in both languages. English shows until the Arabic exists. */
const inLang = (en: string | null | undefined, ar: string | null | undefined, lang: 'en' | 'ar') => (lang === 'ar' && ar ? ar : en ?? '');
export const pkgName = (p: Pick<ServicePackage, 'name' | 'name_ar'> | null | undefined, lang: 'en' | 'ar') => inLang(p?.name, p?.name_ar, lang);
export const pkgDescription = (p: Pick<ServicePackage, 'description' | 'description_ar'>, lang: 'en' | 'ar') => inLang(p.description, p.description_ar, lang);
export const priceIncludes = (p: Pick<PackagePrice, 'includes' | 'includes_ar'>, lang: 'en' | 'ar') => inLang(p.includes, p.includes_ar, lang);
/** The service of a booking, as it was called when it was booked. Older bookings have no saved name and show the current one. */
export const serviceName = (b: Pick<BookingFull, 'service_name' | 'service_name_ar' | 'pkg'>, lang: 'en' | 'ar') => (b.service_name
  ? inLang(b.service_name, b.service_name_ar, lang) : pkgName(b.pkg, lang) || (lang === 'ar' ? 'خدمة محذوفة' : 'Removed service'));
/** The center of a service record, as it was called on the day. now: the center today, for older records without a saved name. */
export const recordCenter = (r: Pick<ServiceRecord, 'center_name' | 'center_name_ar'>, now: Pick<Center, 'name' | 'name_ar'> | null | undefined, lang: 'en' | 'ar') =>
  (r.center_name ? inLang(r.center_name, r.center_name_ar, lang) : centerName(now, lang));
/** What the app shows of a booking's car: nothing once its owner removed it, so every screen says "Removed car". */
export const shownCar = <T extends BookingCar>(car: (T & { archived_at?: string | null }) | null | undefined): T | null => (car && !car.archived_at ? car : null);
/** The only part of a person's name that a review shows. */
/** The name that a deleted account leaves behind, as in delete_my_account(). Shown with personName() in i18n. */
export const FORMER = 'Former customer';
/** What a review keeps: everything but the person. The same as private.without_person() in migration 13. */
export function withoutPerson(text: string | null, words: (string | null | undefined)[], mobile: string | null) {
  if (text === null) return null;
  const letter = String.raw`[\p{L}\p{N}\p{M}]`, gap = String.raw`[\s\u00A0().-]*`;
  for (const w of words.map((x) => x?.trim() ?? '')) {
    if (w.length < 2) continue;
    const typed = w.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/\s+/g, '\\s+');
    text = text.replace(new RegExp(`(?<!${letter})${typed}(?!${letter})`, 'giu'), '…');
  }
  if (!mobile) return text;
  const digit = (d: string) => `[${d}${String.fromCharCode(1632 + Number(d), 1776 + Number(d))}]`;
  return text.replace(new RegExp(`((?:[+]|${digit('0')}{2})?${gap}${digit('2')}${gap})?(${digit('0')}${gap})?${[...mobile.slice(-10)].map(digit).join(gap)}`, 'g'), '…');
}
export const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;
export const recordTitle = (r: Pick<ServiceRecord, 'title' | 'title_ar'>, lang: 'en' | 'ar') => inLang(r.title, r.title_ar, lang);
/** The address, with the area first unless the address already says it. areaText is the area in the reader's language. */
export function placeLine(c: Pick<Center, 'area' | 'address' | 'address_ar'>, areaText: string, lang: 'en' | 'ar') {
  const address = inLang(c.address, c.address_ar, lang);
  const said = [c.area, areaText].some((a) => address.toLowerCase().includes(a.toLowerCase()));
  return { area: said ? null : areaText, address };
}

/** A booking keeps its place after the owner removes the car, so a missing car has a name too. */
export function carLabel(car: Pick<Car, 'car_model_id' | 'year'> | null | undefined, lang: 'en' | 'ar' = 'en') {
  if (!car) return lang === 'ar' ? 'عربية محذوفة' : 'Removed car';
  const m = modelById(car.car_model_id);
  const b = m ? brandById(m.brand) : undefined;
  const brand = lang === 'ar' ? b?.name_ar : b?.name;
  // Model and year stay on one line.
  return `${brand ?? ''} ${`${m?.name ?? ''} ${car.year}`.trim().replace(/ /g, '\u00a0')}`.trim();
}
/** The car of a booking. A center does not see it after a request that came to nothing, and that is not the same as a removed car. */
export const bookingCar = (b: Pick<BookingFull, 'car' | 'hidden'>, lang: 'en' | 'ar') => (b.hidden ? (lang === 'ar' ? 'بيانات العربية مخفية' : 'Car details hidden') : carLabel(b.car, lang));
/** A name on the pages of centers, admins and other customers. What a deleted account leaves behind is in the language of the page. */
export const FORMER_OWNER = 'Former owner';
export const personName = (name: string | null | undefined, lang: 'en' | 'ar') => (name === FORMER && lang === 'ar' ? 'عميل سابق' : name ?? '');
export const bookingCustomer = (b: Pick<BookingFull, 'customer' | 'hidden'>, lang: 'en' | 'ar') => (b.hidden ? (lang === 'ar' ? 'بيانات العميل مخفية' : 'Customer details hidden') : personName(b.customer?.full_name, lang));
export const carBrandId = (car: Car) => modelById(car.car_model_id)?.brand ?? -1;

// ---------- Dates (calendar days in Cairo, YYYY-MM-DD) ----------
export function isoDay(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
/** The calendar day and minutes since midnight in Cairo, wherever the device is. */
export function cairoNow(at: Date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
export const today = (at?: Date) => cairoNow(at).day;
/** How far Cairo is ahead of UTC at that moment, in milliseconds. */
const cairoOffset = (at: number) => {
  const { day, minutes } = cairoNow(new Date(at));
  return Date.parse(`${day}T00:00:00Z`) + minutes * 60000 - Math.floor(at / 60000) * 60000;
};
/** The moment it is that many minutes after midnight in Cairo (24 * 60: the end of the day).
    A time that a clock change skips or repeats becomes one moment, the same as private.cairo_moment() in the database. */
export function cairoMoment(day: string, minutes: number) {
  const wall = Date.parse(`${day}T00:00:00Z`) + minutes * 60000;
  const [winter, summer] = [cairoOffset(wall - 86400000), cairoOffset(wall + 86400000)].sort((a, b) => a - b);
  return new Date(wall - (cairoOffset(wall - winter) === winter || cairoOffset(wall - summer) !== summer ? winter : summer));
}
export function addDays(day: string, n: number) {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  return isoDay(dt);
}
export function weekday(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}
export function daysBetween(a: string, b: string) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((new Date(y2, m2 - 1, d2).getTime() - new Date(y1, m1 - 1, d1).getTime()) / 86400000);
}

export const isClosed = (center: PublicCenter, day: string) => center.closed_days.includes(weekday(day));

// ---------- Prices ----------
export function priceFor(prices: PackagePrice[], modelId: number) {
  return prices.find((p) => p.car_model_id === modelId) ?? null;
}

/** Arabic text with Western digits (0-9). Use this for every Arabic formatter. */
export const locale = (lang: 'en' | 'ar', en = 'en-GB') => (lang === 'ar' ? 'ar-EG-u-nu-latn' : en);
export const num = (n: number, lang: 'en' | 'ar' = 'en') => new Intl.NumberFormat(locale(lang, 'en-EG')).format(n);

export function egp(n: number | null | undefined, lang: 'en' | 'ar' = 'en') {
  if (n == null) return '—';
  const s = num(n, lang);
  return lang === 'ar' ? `${s} ج.م` : `EGP ${s}`;
}
export const km = (n: number | null | undefined, lang: 'en' | 'ar' = 'en') =>
  n == null ? '—' : `${num(n, lang)} ${lang === 'ar' ? 'كم' : 'km'}`;

// ---------- Reminders: time first, mileage only when the owner updates it ----------
export type DueState = 'overdue' | 'soon' | 'ok' | 'unknown';
export interface Due {
  state: DueState;
  record: ServiceRecord | null;
  daysLeft: number | null;
  kmLeft: number | null;
}

export function nextDue(car: Car, records: ServiceRecord[]): Due {
  const last = [...records]
    .filter((r) => r.car_id === car.id && (r.next_service_date || r.next_service_km))
    .sort((a, b) => b.service_date.localeCompare(a.service_date))[0];
  if (!last) return { state: 'unknown', record: null, daysLeft: null, kmLeft: null };
  const daysLeft = last.next_service_date ? daysBetween(today(), last.next_service_date) : null;
  const kmLeft = last.next_service_km != null && car.current_mileage > 0 ? last.next_service_km - car.current_mileage : null;
  let state: DueState = 'ok';
  if ((daysLeft != null && daysLeft < 0) || (kmLeft != null && kmLeft < 0)) state = 'overdue';
  else if ((daysLeft != null && daysLeft <= 30) || (kmLeft != null && kmLeft <= 1000)) state = 'soon';
  return { state, record: last, daysLeft, kmLeft };
}

// ---------- Booking helpers ----------
export const WINDOWS: Win[] = ['morning', 'afternoon', 'dropoff'];
export const isActive = (s: BookingStatus) => ['requested', 'confirmed', 'arrived', 'in_progress'].includes(s);
export const needsCenterReply = (b: Booking) => b.status === 'requested' && !b.proposed_day;

export type Attention = 'extra' | 'newTime' | 'blocked' | 'confirm' | 'declined' | 'closed' | 'noReply' | 'rate';
/** Days a finished visit keeps asking for a rating, counting the day it was finished. */
export const RATE_DAYS = 7;
/** What the customer should do about a booking now, or null. all: every booking of this customer. */
export function attention(b: BookingFull, all: BookingFull[], at?: Date): Attention | null {
  const now = today(at);
  if (isActive(b.status) && b.extras.some((x) => x.status === 'pending')) return 'extra';
  if (b.status === 'requested') return b.proposed_day ? 'newTime' : null;
  if (b.center && isBlocked(b, b.center)) return 'blocked';
  if (b.status === 'confirmed') return !b.customer_confirmed && daysBetween(now, b.day) <= 1 && !visitEnded(b, at) ? 'confirm' : null;
  if (b.status === 'rejected' || b.status === 'expired' || endedByClosing(b)) {
    const replaced = all.some((x) => x.car_id === b.car_id && x.status !== 'cancelled' && x.created_at > b.created_at);
    if (!b.car || b.day < now || replaced) return null;
    return closedByUs(b) ? 'closed' : b.status === 'rejected' ? 'declined' : 'noReply';
  }
  if (b.status === 'completed' && !b.reviewed) {
    // A car can stay for weeks, so the visit day doesn't say when the work was finished.
    const done = b.completed_at ?? b.events.filter((e) => e.status === 'completed').pop()?.created_at;
    return daysBetween(done ? today(new Date(done)) : b.day, now) < RATE_DAYS ? 'rate' : null;
  }
  return null;
}

// ---------- Shared booking rules: enforced in store/local.ts, and used by screens to disable what isn't allowed ----------
// The live database has the same rules in SQL (migrations 07 to 09). tests/db/rules.test.ts runs one list of cases against both.
// Functions named ...Error return a message from lib/errors.ts, or null when everything is fine.
export const MAX_DAYS_AHEAD = 30;
export const MAX_WAITING = 5;
export const MAX_A_DAY = 10;
export const MAX_PRICE = 1_000_000;
export const MAX_MILEAGE = 2_000_000;
const HOUR = 3600000;
type Hours = Pick<Center, 'opens_at' | 'closes_at'>;
type Slot = { day: string; win: Win };
const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

/** Minutes since midnight. Drop-off runs until closing; a center that closes at or after midnight counts as 24:00. */
export function windowTimes(win: Win, c: Hours) {
  if (win === 'morning') return { start: 9 * 60, end: 13 * 60 };
  if (win === 'afternoon') return { start: 13 * 60, end: 18 * 60 };
  const closes = toMinutes(c.closes_at);
  return { start: 0, end: closes <= toMinutes(c.opens_at) ? 24 * 60 : closes };
}

export const windowEnd = ({ day, win }: Slot, c: Hours) => cairoMoment(day, windowTimes(win, c).end);
/** Morning and afternoon can be picked until they start, drop-off until the center closes. */
const pickUntil = ({ day, win }: Slot, c: Hours) => cairoMoment(day, windowTimes(win, c)[win === 'dropoff' ? 'end' : 'start']);
export const windowStillOpen = (slot: Slot, c: Hours, at: Date = new Date()) => at < pickUntil(slot, c);

/**
 * When the center has to have answered a request. Only its opening hours count: not a closed weekday, and not a day in closures.
 * At the latest the end of the requested window. Null: it would have no time to answer at all.
 */
export function answerBy(slot: Slot, c: Hours & Pick<Center, 'closed_days' | 'response_hours'>, closures: string[], at: Date = new Date()) {
  const end = windowEnd(slot, c).getTime();
  const [opens, closes] = [toMinutes(c.opens_at), toMinutes(c.closes_at)];
  let left = c.response_hours * HOUR;
  let any = false;
  for (let day = addDays(today(at), -1); day <= slot.day; day = addDays(day, 1)) { // yesterday's hours can go on after midnight
    if (c.closed_days.includes(weekday(day)) || closures.includes(day)) continue;
    const from = Math.max(at.getTime(), cairoMoment(day, opens).getTime());
    const to = Math.min(end, cairoMoment(closes <= opens ? addDays(day, 1) : day, closes).getTime());
    if (to <= from) continue;
    if (to - from >= left) return new Date(from + left);
    left -= to - from; any = true;
  }
  return any ? new Date(end) : null;
}
/** A suggested time waits 24 hours for the customer, or until it can no longer be picked. */
export const suggestionUntil = (slot: Slot, c: Hours, at: Date = new Date()) => new Date(Math.min(at.getTime() + 24 * HOUR, pickUntil(slot, c).getTime()));

type Deadline = Pick<Booking, 'status' | 'expires_at'>;
/** Nobody answered in time. Counts from that moment, also before anything writes it down. */
export const isOverdue = (b: Deadline, at: Date = new Date()) => b.status === 'requested' && !!b.expires_at && new Date(b.expires_at) <= at;
/** Holds its spot, and its car. */
export const isOpen = (b: Deadline, at?: Date) => isActive(b.status) && !isOverdue(b, at);
/** Missed visits that still count. 90 days after the last one it is 0 again. */
export const noShowsNow = (count: number, last: string | null | undefined, at: Date = new Date()) => (last && at.getTime() - new Date(last).getTime() < 2160 * HOUR ? count : 0);
/** 3 missed visits, the last one less than 90 days ago. */
export const isPaused = (count: number, last: string | null | undefined, at?: Date) => noShowsNow(count, last, at) >= 3;
export const canAdvance = (from: BookingStatus, to: BookingStatus) =>
  (from === 'confirmed' && (to === 'arrived' || to === 'no_show')) || (from === 'arrived' && to === 'in_progress');
/** 3 full days after the visit day, the customer can close a visit that the center never marked. */
export const neverMarked = (b: Pick<Booking, 'status' | 'day'>, at?: Date) => b.status === 'confirmed' && today(at) > addDays(b.day, 3);
/** A confirmed visit at a center that is not approved now. It cannot go ahead, and the customer can cancel it at any time. */
export const isBlocked = (b: Pick<Booking, 'status'>, c: Pick<Center, 'status'>) => b.status === 'confirmed' && c.status !== 'approved';
/** Closed because we suspended the center. The center itself did not decline it. */
export const closedByUs = (b: Pick<BookingFull, 'status' | 'events'>) => endedByClosing(b) || (b.status === 'rejected' && b.events.some((e) => e.status === 'rejected' && e.actor === 'admin'));
/** The note on every visit that ended because its center closed for good. The same text as in migration 14. */
export const CENTER_CLOSED = 'The center closed for good';
export const endedByClosing = (b: Pick<BookingFull, 'status' | 'events'>) => ['rejected', 'cancelled'].includes(b.status) && b.events.some((e) => e.status === b.status && e.actor === 'admin' && e.note === CENTER_CLOSED);
export const canChangeCenter = (from: CenterStatus, to: CenterStatus) =>
  (from === 'pending' && (to === 'approved' || to === 'rejected')) || ((from === 'rejected' || from === 'suspended') && to === 'approved') || (from === 'approved' && to === 'suspended');
/** When a center may see the customer and the car: open bookings, completed and missed visits. */
export const detailsShown = (b: Deadline, at?: Date) => b.status === 'completed' || b.status === 'no_show' || isOpen(b, at);
type Agreed = Pick<Booking, 'ends_at'>;
/** The visit is over. By the end that was agreed, not by the hours the center has today. */
export const visitEnded = (b: Agreed, at: Date = new Date()) => at >= new Date(b.ends_at);
/** Accepting means the time the customer asked for. A suggested time has a later deadline, so that alone does not say whether the original time is over. */
export const acceptError = (b: Agreed, at?: Date) => (visitEnded(b, at) ? 'The requested time has ended. Suggest a new time or decline' : null);
/** A center that accepts this close to the end cannot mark a no-show: the customer had almost no time to hear that the visit goes on. */
export const tooCloseToEnd = (b: Agreed, at: Date = new Date()) => new Date(b.ends_at).getTime() - at.getTime() < 2 * HOUR;
/** Not when the customer accepted a suggested time. */
export const acceptedLate = (b: Agreed & Pick<Booking, 'confirmed_at' | 'confirmed_by'>) => b.confirmed_by === 'center' && !!b.confirmed_at && tooCloseToEnd(b, new Date(b.confirmed_at));
/** From the end of the visit until the end of the third full day after it. From then on only the customer can close it. */
export function noShowError(b: Agreed & Pick<Booking, 'day' | 'confirmed_at' | 'confirmed_by'>, at?: Date) {
  if (acceptedLate(b)) return 'You accepted this booking less than 2 hours before the visit ended, so it cannot be marked as a no-show';
  if (!visitEnded(b, at)) return 'You can mark a no-show after the visit time has ended';
  return neverMarked({ status: 'confirmed', day: b.day }, at) ? 'The time to mark this visit has ended. Only the customer can close it now' : null;
}
export function cancelError(b: Deadline & Agreed & Pick<Booking, 'day'>, c: Pick<Center, 'status'>, at?: Date) {
  if (!['requested', 'confirmed'].includes(b.status) || isOverdue(b, at)) return 'This booking can no longer be cancelled';
  if (b.status === 'confirmed' && !isBlocked(b, c) && visitEnded(b, at) && !neverMarked(b, at)) return 'The visit time has ended. If the center does not mark the visit, you can close it 3 days later';
  return null;
}
export const textError = (text: string | null | undefined, max = 1000) => ((text?.length ?? 0) > max ? 'This text is too long. Shorten it' : null);

/** Why a whole day can't be picked, or null when it can. spots is missing while it loads. */
export function dayBlocked(center: PublicCenter, day: string, spots?: Record<Win, { free: number; total: number }>, at?: Date): 'closed' | 'over' | 'full' | null {
  if (isClosed(center, day) || (spots && WINDOWS.every((w) => spots[w].total === 0))) return 'closed';
  const left = WINDOWS.filter((w) => windowStillOpen({ day, win: w }, center, at));
  if (!left.length) return 'over';
  return spots && left.every((w) => spots[w].free <= 0) ? 'full' : null;
}

export function timeError(slot: Slot, c: Hours, at?: Date) {
  if (slot.day < today(at)) return 'Pick today or a later day';
  if (slot.day > addDays(today(at), MAX_DAYS_AHEAD)) return 'Pick a day within the next 30 days';
  if (!windowStillOpen(slot, c, at)) return 'That time has already started. Pick another time';
  return null;
}
/** free must not count the booking being moved. */
export const slotError = (slot: Slot, c: Hours, free: number, at?: Date) =>
  timeError(slot, c, at) ?? (free <= 0 ? 'That window is full. Pick another time' : null);

/** One open booking per car, day and window, at any center. */
export const hasOpenBooking = (bookings: Booking[], carId: string, slot: Slot, exceptId?: string) =>
  bookings.some((b) => b.id !== exceptId && b.car_id === carId && b.day === slot.day && b.win === slot.win && isOpen(b));

/** agreed = quote + approved extras. */
export function completionError(i: { final_price: number; mileage: number; mileage_confirmed?: boolean }, agreed: number, currentMileage: number) {
  if (!(i.final_price > 0)) return 'Enter a price above 0';
  if (i.final_price > agreed) return 'The final price is above the agreed total. Ask the customer to approve extra work first';
  if (!(i.mileage > 0)) return 'Enter the mileage';
  if (i.mileage > MAX_MILEAGE) return 'Enter a mileage up to 2,000,000';
  if (i.mileage < currentMileage && !i.mileage_confirmed) return 'This mileage is lower than the last reading. Confirm it is correct';
  return null;
}
// ---------- What a center pays us (migration 10) ----------
export const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'instapay', 'bank_transfer', 'wallet', 'other'];
export const TRIAL_DAYS = 90;
export function paymentError(p: Omit<NewPayment, 'id' | 'center_id'>, day = today()) {
  if (!(p.amount_egp > 0)) return 'Enter an amount above 0';
  if (p.amount_egp > MAX_PRICE) return 'Enter an amount up to 1,000,000';
  if (!p.paid_on) return 'Pick the payment date';
  if (p.paid_on > day) return 'The payment date cannot be in the future';
  if (!p.covers_from || !p.covers_to) return 'Pick the first and the last day it covers';
  if (p.covers_to < p.covers_from) return 'The last day cannot be before the first day';
  if (daysBetween(p.covers_from, p.covers_to) > 366) return 'One payment covers a year at most';
  if (!PAYMENT_METHODS.includes(p.method)) return 'Pick how it was paid';
  return textError(p.reference, 100) ?? textError(p.note);
}
type Period = Pick<Payment, 'covers_from' | 'covers_to'>;
export const overlaps = (a: Period, b: Period) => a.covers_from <= b.covers_to && a.covers_to >= b.covers_from;
/**
 * The last day that is paid for. Give it only payments that are not voided. Days that follow each other count as one, also right after the free trial.
 * A gap ends it: with January and March paid, it is 31 January until February is paid too. Null: nothing was paid for days until now.
 */
export function paidUntil(trial: string | null, periods: Period[], day = today()) {
  const start = trial && trial >= day ? trial : addDays(day, -1);
  const last = (days: string[]) => days.sort().pop() ?? null;
  let end = start;
  for (let next: string | null = start; next; next = last(periods.filter((p) => p.covers_from <= addDays(end, 1) && p.covers_to > end).map((p) => p.covers_to))) end = next;
  return end > start ? end : last(periods.map((p) => p.covers_to).filter((d) => d < day));
}
export type BillingState = 'free' | 'new' | 'trial' | 'paid' | 'due_soon' | 'overdue';
/** What the admin and the center see. new: never approved. Nothing happens by itself to a center that is overdue. until: the last free or paid day. */
export function billing(c: Omit<CenterBilling, 'monthly_fee_egp'>, day = today()): { state: BillingState; until: string | null; paid: boolean } {
  if (c.plan === 'free') return { state: 'free', until: null, paid: false };
  if (!c.trial_ends_on) return { state: 'new', until: null, paid: false };
  const paid = !!c.paid_until && c.paid_until > c.trial_ends_on, until = paid ? c.paid_until! : c.trial_ends_on;
  return { state: until < day ? 'overdue' : daysBetween(day, until) <= 7 ? 'due_soon' : paid ? 'paid' : 'trial', until, paid };
}
/** The last day of one month that starts on this day: 15 January to 14 February, 31 January to 28 February. */
export function monthFrom(day: string) {
  const [y, m, d] = day.split('-').map(Number), last = new Date(y, m + 1, 0).getDate();
  return d > last ? isoDay(new Date(y, m, last)) : addDays(isoDay(new Date(y, m, d)), -1);
}
export const nextServiceKm = (mileage: number, intervalKm: number | null | undefined) => (mileage > 0 && intervalKm ? mileage + intervalKm : null);

// ---------- Numbers people type ----------
/** ٠-٩ and ۰-۹ become 0-9. Everything else stays. */
export const westernDigits = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15));
/** For a number field while typing: Western digits, without spaces, commas or ٬. Anything else stays visible, so saving can refuse it. */
export const cleanNumber = (s: string) => westernDigits(s).replace(/[\s,،٬\p{Cf}]/gu, '');
/** The whole number in a field, or null when it is empty or can't be read. */
export function readNumber(s: string) {
  const n = cleanNumber(s);
  return /^\d+$/.test(n) && Number.isSafeInteger(Number(n)) ? Number(n) : null;
}
/** The number to save: null when the field is empty. Throws when something was typed that isn't a whole number. */
export function numberToSave(s: string) {
  const n = readNumber(s);
  if (n === null && s.trim()) throw new Error('Enter a whole number, like 68400');
  return n;
}
/** Latitude or longitude. ٫ is the Arabic decimal point. */
export function coordinateToSave(s: string) {
  const n = westernDigits(s).replace(/٫/g, '.').replace(/[\s\p{Cf}]/gu, '');
  if (!n) return null;
  if (!/^-?\d+(\.\d+)?$/.test(n)) throw new Error('Enter a number like 30.0561');
  return Number(n);
}

/** "+20 100 123 4567" and "0100 123 4567" -> "01001234567". Null when it isn't an Egyptian mobile. */
export function normalizeMobile(raw: string) {
  const p = cleanNumber(raw).replace(/^\+200?/, '0');
  return /^01[0125]\d{8}$/.test(p) ? p : null;
}
/** A number to call our support: a mobile, a landline with its area code, or a short number such as 19xxx. Null when it is none of them. */
export function normalizeCall(raw: string) {
  const p = cleanNumber(raw).replace(/[()-]/g, '').replace(/^\+200?/, '0');
  return normalizeMobile(p) ?? (/^(0(2\d{8}|3\d{7}|(1[35]|[4-9]\d)\d{7})|1[5-9]\d{3})$/.test(p) ? p : null);
}
export function callToSave(next: string, current?: string | null) {
  if (current != null && next.trim() === current.trim()) return current;
  const p = normalizeCall(next);
  if (!p) throw new Error('Enter a mobile, a landline with its area code, or a short number like 19xxx');
  return p;
}
/** The made-up numbers of the demo start with 02 0000, which no real phone has. */
const madeUp = (digits: string) => /^020000\d{4}$/.test(digits);
/** A center has to be able to call the customer, so nobody books without a number. The numbers of the demo people count too. */
export const needsMobile = (p: Pick<Profile, 'phone'>) => !p.phone || !(normalizeMobile(p.phone) || madeUp(cleanNumber(p.phone)));
/** A customer can change the number while a booking is open, but not remove it: the center has to be able to call. */
export const NUMBER_NEEDED = 'You have an open booking, so the center needs your number. You can change it, but not remove it';
/** The number to save. An unchanged number is kept as it is, so older accounts can still edit everything else. */
export function mobileToSave(next: string, current?: string | null) {
  if (current != null && next.trim() === current.trim()) return current;
  const p = normalizeMobile(next);
  if (!p) throw new Error('Enter an Egyptian mobile number, like 010 1234 5678');
  return p;
}
/** A center's main phone may be a landline or a short number, so only its characters are checked. */
export function phoneToSave(next: string, current?: string | null) {
  if (current != null && next.trim() === current.trim()) return current;
  const p = westernDigits(next).replace(/\p{Cf}/gu, '').trim();
  if (!/^\+?[\d\s()-]{3,}$/.test(p)) throw new Error('Enter the phone number using digits');
  return p;
}
/** How long a service takes, in minutes. */
export function minutesToSave(value: string | number) {
  const n = readNumber(String(value));
  if (!n) throw new Error('Enter a duration above 0');
  return n;
}
export function nameToSave(name: string, max = 80) {
  if (!name.trim()) throw new Error('Enter a name');
  if (textError(name.trim(), max)) throw new Error('This text is too long. Shorten it');
  return name.trim();
}
/** What to save from the account page: only what changed, checked. Empty when nothing did. */
export function profileChanges(user: Pick<Profile, 'full_name' | 'phone'>, name: string, phone: string) {
  const patch: { full_name?: string; phone?: string } = {};
  if (name.trim() !== user.full_name) patch.full_name = nameToSave(name);
  if (phone.trim() !== (user.phone ?? '')) patch.phone = mobileToSave(phone, user.phone);
  return patch;
}

/** Whole minutes until a deadline. */
export function minutesLeft(iso: string | null) {
  if (!iso) return null;
  return Math.round((new Date(iso).getTime() - Date.now()) / 60000);
}

export function mapsLink(c: Pick<Center, 'lat' | 'lng' | 'name' | 'address'>) {
  const q = c.lat != null && c.lng != null ? `${c.lat},${c.lng}` : `${c.name} ${c.address}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

/** Opens the phone with this number. Null, so no button, when there is nothing to call. */
export function telLink(phone: string | null | undefined) {
  const p = westernDigits(phone ?? '').replace(/[^\d+]/g, '');
  return /^\+?\d{3,15}$/.test(p) ? `tel:${p}` : null;
}
/** Opens WhatsApp, always with the country code. Null when the number is not a mobile, because WhatsApp could not find it. */
export function waLink(phone: string | null | undefined, text: string) {
  const p = normalizeMobile(phone ?? '') ?? cleanNumber(phone ?? '');
  return /^01\d{9}$/.test(p) || madeUp(p) ? `https://wa.me/2${p}?text=${encodeURIComponent(text)}` : null;
}

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export const uid = () =>
  (globalThis.crypto && 'randomUUID' in globalThis.crypto)
    ? globalThis.crypto.randomUUID()
    : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);

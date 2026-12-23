import catalog from './catalog.json';
import type { Booking, BookingStatus, Brand, Car, CarModel, Center, PackagePrice, ServiceRecord, Win } from './types';

export const BRANDS: Brand[] = catalog.brands;
export const MODELS: CarModel[] = catalog.models;
export const AREAS = ['Nasr City', 'New Cairo', 'Heliopolis', 'Nozha', 'Maadi', 'Sheikh Zayed'];

export const brandById = (id: number) => BRANDS.find((b) => b.id === id);
export const modelById = (id: number) => MODELS.find((m) => m.id === id);
export const modelsForBrand = (brandId: number) => MODELS.filter((m) => m.brand === brandId);

/** The center's name in the reader's language. */
export const centerName = (c: Pick<Center, 'name' | 'name_ar'> | null | undefined, lang: 'en' | 'ar') => (lang === 'ar' && c?.name_ar ? c.name_ar : c?.name ?? '');

export function carLabel(car: Car | null | undefined, lang: 'en' | 'ar' = 'en') {
  if (!car) return '';
  const m = modelById(car.car_model_id);
  const b = m ? brandById(m.brand) : undefined;
  const brand = lang === 'ar' ? b?.name_ar : b?.name;
  return `${brand ?? ''} ${m?.name ?? ''} ${car.year}`.trim();
}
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

export const isClosed = (center: Center, day: string) => center.closed_days.includes(weekday(day));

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

// ---------- Shared booking rules: enforced in store/local.ts, and used by screens to disable what isn't allowed ----------
// Functions named ...Error return a message from lib/errors.ts, or null when everything is fine.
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

/** Morning and afternoon can be picked until they start, drop-off until the center closes. */
export function windowStillOpen({ day, win }: Slot, c: Hours, at?: Date) {
  const now = cairoNow(at);
  if (day !== now.day) return day > now.day;
  const w = windowTimes(win, c);
  return now.minutes < (win === 'dropoff' ? w.end : w.start);
}
export function windowEnded({ day, win }: Slot, c: Hours, at?: Date) {
  const now = cairoNow(at);
  return day !== now.day ? day < now.day : now.minutes >= windowTimes(win, c).end;
}

/** free must not count the booking being moved. */
export function slotError(slot: Slot, c: Hours, free: number, at?: Date) {
  if (slot.day < today(at)) return 'Pick today or a later day';
  if (!windowStillOpen(slot, c, at)) return 'That time has already started. Pick another time';
  if (free <= 0) return 'That window is full. Pick another time';
  return null;
}

/** One open booking per car, day and window, at any center. */
export const hasOpenBooking = (bookings: Booking[], carId: string, slot: Slot, exceptId?: string) =>
  bookings.some((b) => b.id !== exceptId && b.car_id === carId && b.day === slot.day && b.win === slot.win && isActive(b.status));

/** agreed = quote + approved extras. */
export function completionError(i: { final_price: number; mileage: number; mileage_confirmed?: boolean }, agreed: number, currentMileage: number) {
  if (!(i.final_price > 0)) return 'Enter a price above 0';
  if (i.final_price > agreed) return 'The final price is above the agreed total. Ask the customer to approve extra work first';
  if (!(i.mileage > 0)) return 'Enter the mileage';
  if (i.mileage < currentMileage && !i.mileage_confirmed) return 'This mileage is lower than the last reading. Confirm it is correct';
  return null;
}
export const nextServiceKm = (mileage: number, intervalKm: number | null | undefined) => (mileage > 0 && intervalKm ? mileage + intervalKm : null);

/** "+20 100 123 4567" and "0100 123 4567" -> "01001234567". Null when it isn't an Egyptian mobile. */
export function normalizeMobile(raw: string) {
  const p = raw.replace(/\s/g, '').replace(/^\+200?/, '0');
  return /^01[0125]\d{8}$/.test(p) ? p : null;
}
/** The number to save. An unchanged number is kept as it is, so older accounts can still edit everything else. */
export function mobileToSave(next: string, current?: string | null) {
  if (current != null && next.trim() === current.trim()) return current;
  const p = normalizeMobile(next);
  if (!p) throw new Error('Enter an Egyptian mobile number, like 010 1234 5678');
  return p;
}
export function nameToSave(name: string) {
  if (!name.trim()) throw new Error('Enter a name');
  return name.trim();
}

export function minutesLeft(iso: string | null) {
  if (!iso) return null;
  return Math.round((new Date(iso).getTime() - Date.now()) / 60000);
}

export function mapsLink(c: Pick<Center, 'lat' | 'lng' | 'name' | 'address'>) {
  const q = c.lat != null && c.lng != null ? `${c.lat},${c.lng}` : `${c.name} ${c.address}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function waLink(phone: string | null | undefined, text: string) {
  if (!phone) return null;
  let p = phone.replace(/[^\d]/g, '');
  if (p.startsWith('0')) p = '2' + p; // Egyptian local → +20
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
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

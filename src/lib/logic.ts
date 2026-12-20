import catalog from './catalog.json';
import type { Booking, BookingStatus, Brand, Car, CarModel, Center, PackagePrice, ServiceRecord, Win } from './types';

export const BRANDS: Brand[] = catalog.brands;
export const MODELS: CarModel[] = catalog.models;
export const AREAS = ['Nasr City', 'New Cairo', 'Heliopolis', 'Nozha', 'Maadi', 'Sheikh Zayed'];

export const brandById = (id: number) => BRANDS.find((b) => b.id === id);
export const modelById = (id: number) => MODELS.find((m) => m.id === id);
export const modelsForBrand = (brandId: number) => MODELS.filter((m) => m.brand === brandId);

export function carLabel(car: Car | null | undefined, lang: 'en' | 'ar' = 'en') {
  if (!car) return '';
  const m = modelById(car.car_model_id);
  const b = m ? brandById(m.brand) : undefined;
  const brand = lang === 'ar' ? b?.name_ar : b?.name;
  return `${brand ?? ''} ${m?.name ?? ''} ${car.year}`.trim();
}
export const carBrandId = (car: Car) => modelById(car.car_model_id)?.brand ?? -1;

// ---------- Dates (all local calendar days, YYYY-MM-DD) ----------
export function isoDay(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export const today = () => isoDay(new Date());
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

export function egp(n: number | null | undefined, lang: 'en' | 'ar' = 'en') {
  if (n == null) return '—';
  const s = new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-EG').format(n);
  return lang === 'ar' ? `${s} ج.م` : `EGP ${s}`;
}
export const km = (n: number | null | undefined, lang: 'en' | 'ar' = 'en') =>
  n == null ? '—' : `${new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-EG').format(n)} ${lang === 'ar' ? 'كم' : 'km'}`;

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

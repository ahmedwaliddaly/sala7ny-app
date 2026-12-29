// Real backend: Supabase (Postgres + Auth). Booking rules run in SQL functions (see supabase/migrations). live.ts picks the sign-in and makes these calls.
import { isAuthApiError, isAuthSessionMissingError, type AuthError, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminReview, Booking, BookingCar, BookingCustomer, BookingFull, Capacity, Car, Center, CenterBilling, CenterForm, CenterNumbers, CenterPlan, DaySpots, FoundCustomer, NewPayment, Payment, Profile, PublicCenter, PublicReview, ServicePackage, Support, Win,
} from '../types';
import { ACTIVE_STATUSES } from '../types';
import { endedByClosing, isActive, isBlocked, isOverdue, shownCar } from '../logic';
import type { Store } from './types';

type Row = Record<string, unknown>;

// By name, because the plan, trial date and fee are not readable here: "*" would be refused. They come from center_plans().
const CENTER_SELECT = `id, owner_id, name, name_ar, area, address, address_ar, lat, lng, phone, whatsapp, opens_at, closes_at, closed_days,
  response_hours, status, rating_avg, rating_count, created_at, closed_at, center_brands(brand_id)`;
// car: only the customer's own, because the policy gives it to nobody else. A center gets the customer and the car from visit_details (migration 08), when it may.
const BOOKING_SELECT = `*, visit_details, events:booking_events(*), extras:extra_work(*), car:cars(car_model_id, year, plate, current_mileage, archived_at),
  center:centers(${CENTER_SELECT}), pkg:service_packages(*), review:reviews(id, hidden_at)`;

function toCenter(r: Row): PublicCenter {
  const brands = (r.center_brands as { brand_id: number }[] | undefined) ?? [];
  const { center_brands: _cb, ...rest } = r;
  return {
    ...(rest as unknown as PublicCenter),
    opens_at: String(r.opens_at ?? '09:00').slice(0, 5),
    closes_at: String(r.closes_at ?? '19:00').slice(0, 5),
    rating_avg: Number(r.rating_avg ?? 0),
    brand_ids: brands.map((b) => b.brand_id),
  };
}

type DbError = { message: string; code?: string };
const TOO_LONG = 'This text is too long. Shorten it';
/** What the checks of migration 06 mean to a person. The screens and the functions check most of this first. */
const RULES: Record<string, string> = {
  profiles_name: TOO_LONG, centers_name: TOO_LONG, centers_text: TOO_LONG, service_packages_name: TOO_LONG, service_packages_text: TOO_LONG, package_prices_text: TOO_LONG,
  capacity_blocks_text: TOO_LONG, cars_text: TOO_LONG, bookings_text: TOO_LONG, booking_events_text: TOO_LONG, extra_work_description: TOO_LONG, service_records_text: TOO_LONG, reviews_text: TOO_LONG,
  centers_response_hours: 'Enter a whole number from 1 to 24', centers_place: 'Enter a number like 30.0561', centers_one_per_owner: 'This account already has a center',
  service_packages_duration: 'Enter a duration above 0', package_prices_price_egp_check: 'Enter a price above 0', package_prices_price_max: 'Enter a price up to 1,000,000', extra_work_price_max: 'Enter a price up to 1,000,000',
  capacity_windows_slots_check: 'Enter from 0 to 100 spots', capacity_windows_slots_max: 'Enter from 0 to 100 spots', capacity_blocks_spots: 'Enter how many spots, 1 or more',
  cars_owner_id_fkey: 'Sign in first', cars_mileage: 'Enter a mileage up to 2,000,000', bookings_one_open: 'This car already has an open booking at that time',
};
/** The message to show. Only P0001 is a text of ours: a grant, a policy, a check or a wrong type answers in database language. */
export const fail = (e: DbError) => {
  if (e.code === '42501') return new Error('Not allowed');
  if (/^2[23]/.test(e.code ?? '') && e.code!.length === 5) return new Error(RULES[/constraint "(\w+)"/.exec(e.message)?.[1] ?? ''] ?? 'Some details are not right');
  return new Error(e.message);
};

function toBooking(r: Row): BookingFull {
  type SeenCar = BookingCar & { archived_at?: string | null };
  type OwnReview = { id: string; hidden_at: string | null };
  const { events, extras, car, center, pkg, visit_details: seen, review, ...b } = r as Row & {
    events: BookingFull['events']; extras: BookingFull['extras']; car: SeenCar | null; center: Row | null;
    pkg: ServicePackage | null; visit_details: { customer: BookingCustomer; car: SeenCar } | null; review: OwnReview[] | OwnReview | null;
  };
  const written = Array.isArray(review) ? review[0] : review;
  const booking = b as unknown as Booking;
  const log = [...(events ?? [])].sort((x, y) => x.created_at.localeCompare(y.created_at));
  // Its time ran out, and the database already treats it as expired. The job that writes it down comes later.
  if (isOverdue(booking)) {
    booking.status = 'expired';
    log.push({ id: 'expired', booking_id: booking.id, status: 'expired', actor: 'admin', created_at: booking.expires_at!, note: booking.proposed_day ? 'Customer did not answer in time' : 'Center did not respond in time' });
  }
  return {
    ...booking,
    events: log,
    extras: extras ?? [],
    car: shownCar(car ?? seen?.car), pkg, customer: seen?.customer ?? null,
    hidden: !car && !seen,
    center: center ? toCenter(center) : null,
    reviewed: !!written,
    review_hidden: !!written?.hidden_at,
  };
}

/** The sign-in service said no to this session. Without a code, the answer came from something else. */
const refused = (e: AuthError | null) => isAuthApiError(e) && [400, 401, 403].includes(e.status) && !!e.code; // 400: the renewal was refused
/** renew: false when the session is over. leave: forget it on this device. */
interface SignInOf { renew(): Promise<boolean>; leave(): void }

/** The data calls of one sign-in. */
export class SupabaseStore implements Omit<Store, 'mode' | 'who' | 'signedInElsewhere' | 'signIn' | 'signUp' | 'signOut' | 'personas' | 'signInAs' | 'resetDemo' | 'deleteAccount' | 'closeCenter'> {
  constructor(private sb: SupabaseClient, private session: SignInOf, private emit: () => void) {}
  /** Null only when nobody is signed in, or the server ended the session. Failing to ask is an error, not an answer. */
  private async authUser() {
    let { data, error } = await this.sb.auth.getUser();
    // The token can be refused while the session is fine, such as on a device whose clock is wrong.
    if (refused(error) && await this.session.renew()) ({ data, error } = await this.sb.auth.getUser());
    if (refused(error)) { this.session.leave(); return null; }
    if (error && !isAuthSessionMissingError(error)) throw new Error(error.message);
    return data.user;
  }
  private async uidOrThrow() {
    const user = await this.authUser();
    if (!user) throw new Error('Sign in first');
    return user.id;
  }
  /** refused: what to say when the database refuses, if "Not allowed" would not explain it. */
  private check<T>(res: { data: T; error: DbError | null }, refused?: string): T {
    if (res.error) throw refused && res.error.code === '42501' ? new Error(refused) : fail(res.error);
    return res.data;
  }
  private async rpc(fn: string, args: Row) {
    this.check(await this.sb.rpc(fn, args));
    this.emit();
  }

  // ---------- Session ----------
  async currentUser() {
    const user = await this.authUser();
    if (!user) return null;
    const p = this.check(await this.sb.from('profiles').select('*').eq('id', user.id).maybeSingle()) as Profile | null;
    if (!p) throw new Error('Your profile did not load'); // signed in, so never answer "nobody"
    const ways = user.app_metadata?.providers as string[] | undefined;
    return { ...p, email: user.email, no_password: !!ways?.length && !ways.includes('email') };
  }
  async updateProfile(patch: Partial<Pick<Profile, 'full_name' | 'phone'>>) {
    const id = await this.uidOrThrow();
    this.check(await this.sb.from('profiles').update(patch).eq('id', id));
    this.emit();
  }

  async saveLanguage(lang: 'en' | 'ar') { this.check(await this.sb.from('profiles').update({ lang }).eq('id', await this.uidOrThrow())); }

  // ---------- Centers ----------
  async listCenters(f?: { brandId?: number; area?: string }) {
    let q = this.sb.from('centers').select('id, center_brands!inner(brand_id)').eq('status', 'approved');
    if (f?.area) q = q.eq('area', f.area);
    if (f?.brandId) q = q.eq('center_brands.brand_id', f.brandId);
    const rows = this.check(await q) as Row[];
    // !inner + filter returns only the matched brand; reload full brand lists
    const ids = rows.map((r) => r.id as string);
    if (!ids.length) return [];
    const all = this.check(await this.sb.from('centers').select(CENTER_SELECT).in('id', ids)) as Row[];
    return all.map(toCenter);
  }
  async getCenter(id: string) {
    const r = this.check(await this.sb.from('centers').select(CENTER_SELECT).eq('id', id).maybeSingle()) as Row | null;
    return r ? toCenter(r) : null;
  }
  async myCenter() {
    const user = await this.authUser();
    if (!user) return null;
    const r = this.check(await this.sb.from('centers').select(CENTER_SELECT).eq('owner_id', user.id).maybeSingle()) as Row | null;
    return r ? (await this.withPrivate([toCenter(r)]))[0] : null;
  }
  /** Adds the plan, the fee and the two dates, and why it is rejected or suspended. The database gives them only to the owner of the center and to the admin. */
  private async withPrivate(centers: PublicCenter[]): Promise<Center[]> {
    if (!centers.length) return [];
    const paused = centers.some((c) => c.status === 'rejected' || c.status === 'suspended');
    const [billed, why] = await Promise.all([this.sb.rpc('center_plans'), paused ? this.sb.rpc('center_reasons') : null]);
    const plans = this.check(billed) as (CenterBilling & { center_id: string })[];
    const reasons = why ? this.check(why) as { center_id: string; reason: string | null }[] : [];
    const byCenter = new Map(plans.map(({ center_id, ...billing }) => [center_id, billing]));
    return centers.map((c) => {
      const billing = byCenter.get(c.id);
      if (!billing) throw new Error('The plan did not load');
      return { ...c, ...billing, status_reason: reasons.find((r) => r.center_id === c.id)?.reason ?? null };
    });
  }
  /** One call that does everything or nothing (migration 11). The database fills a new center's spots. */
  async saveCenter(c: CenterForm) {
    const form = {
      p_name: c.name, p_name_ar: c.name_ar, p_area: c.area, p_address: c.address, p_lat: c.lat, p_lng: c.lng, p_phone: c.phone, p_whatsapp: c.whatsapp,
      p_opens_at: c.opens_at, p_closes_at: c.closes_at, p_closed_days: c.closed_days, p_response_hours: c.response_hours, p_brands: c.brand_ids,
    };
    const made = this.check(await (c.id ? this.sb.rpc('save_center', { p_center: c.id, ...form }) : this.sb.rpc('create_center', form))) as string | null;
    this.emit();
    return (await this.getCenter(c.id ?? made!))!;
  }
  async support(): Promise<Support> {
    return this.check(await this.sb.from('app_settings').select('whatsapp:support_whatsapp, phone:support_phone').maybeSingle()) as Support | null ?? { whatsapp: null, phone: null };
  }
  async payments(centerId: string) { return this.check(await this.sb.rpc('billing_payments', { p_center: centerId })) as Payment[]; }
  async centerReviews(centerId: string) {
    return this.check(await this.sb.rpc('center_reviews', { p_center: centerId })) as PublicReview[];
  }

  // ---------- Packages ----------
  async listPackages(centerId: string, withArchived = false) {
    const all = this.sb.from('service_packages').select('*, prices:package_prices(*)').eq('center_id', centerId);
    const rows = this.check(await (withArchived ? all : all.is('archived_at', null))) as Row[];
    return rows.map((r) => ({ ...(r as unknown as ServicePackage), prices: (r.prices as never[]) ?? [] }));
  }
  async savePackage(p: Parameters<Store['savePackage']>[0]) {
    const fields = { name: p.name, name_ar: p.name_ar, kind: p.kind, description: p.description, description_ar: p.description_ar, duration_min: p.duration_min, active: p.active };
    const table = this.sb.from('service_packages');
    const r = this.check(await (p.id
      ? table.update(fields).eq('id', p.id).eq('center_id', p.center_id)
      : table.insert({ ...fields, center_id: p.center_id })).select('*').maybeSingle()) as ServicePackage | null;
    if (!r) throw new Error('Service not found');
    this.emit(); return r;
  }
  /** Archives it: nobody can book it any more, and the bookings that have it go on as agreed. */
  deletePackage = (id: string) => this.rpc('archive_service', { p_service: id });
  async savePrice(p: Parameters<Store['savePrice']>[0]) {
    this.check(await this.sb.from('package_prices').upsert({ ...p, updated_at: new Date().toISOString() }), 'Service not found');
    this.emit();
  }
  async deletePrice(packageId: string, modelId: number) {
    this.check(await this.sb.from('package_prices').delete().eq('package_id', packageId).eq('car_model_id', modelId));
    this.emit();
  }

  // ---------- Capacity ----------
  async listWindows(centerId: string) {
    return this.check(await this.sb.from('capacity_windows').select('*').eq('center_id', centerId)) as never[];
  }
  async saveWindow(w: Parameters<Store['saveWindow']>[0]) {
    this.check(await this.sb.from('capacity_windows').upsert(w)); this.emit();
  }
  async freeSpots(centerId: string, from: string, to: string, exceptId?: string) {
    const rows = this.check(await this.sb.rpc('free_spots', { p_center: centerId, p_from: from, p_to: to, p_except: exceptId ?? null })) as (Capacity & { day: string; win: Win })[];
    if (!rows.length) throw new Error('The free spots did not load'); // it answers for every day, also a closed one, unless this person may not see the center
    const days: Record<string, DaySpots> = {};
    for (const { day, win, ...spots } of rows) (days[day] ??= {} as DaySpots)[win] = spots;
    return days;
  }
  async listBlocks(centerId: string, from: string, to: string) {
    return this.check(await this.sb.from('capacity_blocks').select('*').eq('center_id', centerId).gte('day', from).lte('day', to)) as never[];
  }
  async addBlock(b: Parameters<Store['addBlock']>[0]) { this.check(await this.sb.from('capacity_blocks').insert(b)); this.emit(); }
  async removeBlock(id: string) { this.check(await this.sb.from('capacity_blocks').delete().eq('id', id)); this.emit(); }

  // ---------- Cars ----------
  async myCars() {
    const id = await this.uidOrThrow();
    return this.check(await this.sb.from('cars').select('*').eq('owner_id', id).is('archived_at', null).order('created_at')) as Car[];
  }
  async saveCar(c: Parameters<Store['saveCar']>[0]) {
    const owner_id = await this.uidOrThrow();
    const fields = { car_model_id: c.car_model_id, year: c.year, plate: c.plate, current_mileage: c.current_mileage, nickname: c.nickname };
    const table = this.sb.from('cars');
    const r = this.check(await (c.id
      ? table.update(fields).eq('id', c.id).eq('owner_id', owner_id)
      : table.insert({ ...fields, owner_id })).select('*').maybeSingle()) as Car | null;
    if (!r) throw new Error('This car is not in your garage');
    this.emit(); return r;
  }
  /** Archives it: it leaves the garage, and its bookings, stamps and reviews stay. */
  deleteCar = (id: string) => this.rpc('archive_car', { p_car: id });
  async carRecords(ids: string[]) {
    if (!ids.length) return [];
    return this.check(await this.sb.from('service_records').select('*').in('car_id', ids)) as never[];
  }
  async addManualRecord(r: Parameters<Store['addManualRecord']>[0]) {
    this.check(await this.sb.from('service_records').insert({
      car_id: r.car_id, title: r.title, title_ar: r.title_ar, service_date: r.service_date, mileage: r.mileage, price_egp: r.price_egp,
      next_service_date: r.next_service_date, next_service_km: r.next_service_km, notes: r.notes,
    }), 'Not your car');
    this.emit();
  }

  // ---------- Bookings ----------
  async createBooking(b: Parameters<Store['createBooking']>[0]) {
    const id = this.check(await this.sb.rpc('create_booking', {
      p_car: b.car_id, p_center: b.center_id, p_package: b.package_id, p_day: b.day, p_win: b.win, p_expected_price: b.expected_price_egp, p_notes: b.notes ?? null,
    })) as string;
    this.emit(); return id;
  }
  /** Every booking that matches, also past the 1,000 rows that the API gives at once. By id, so a booking that changes in between cannot shift the pages. */
  private async bookings(match: Row, o: { from?: string; to?: string; open?: boolean } = {}) {
    const rows: Row[] = [];
    for (;;) {
      let q = this.sb.from('bookings').select(BOOKING_SELECT, { count: 'exact' }).match(match);
      if (o.from) q = q.gte('day', o.from);
      if (o.to) q = q.lte('day', o.to);
      if (o.open) q = q.in('status', ACTIVE_STATUSES);
      if (rows.length) q = q.gt('id', rows[rows.length - 1].id as string);
      const res = await q.order('id').limit(1000), page = this.check(res) as Row[];
      rows.push(...page);
      if (!page.length || page.length >= (res.count ?? 0)) break; // count: how many were left, this page included
    }
    return rows.map(toBooking).sort((a, b) => a.day.localeCompare(b.day) || a.created_at.localeCompare(b.created_at));
  }
  async myBookings() { return (await this.bookings({ customer_id: await this.uidOrThrow() })).reverse(); }
  async getBooking(id: string) {
    const r = this.check(await this.sb.from('bookings').select(BOOKING_SELECT).eq('id', id).maybeSingle()) as Row | null;
    return r ? toBooking(r) : null;
  }
  cancelBooking = (id: string, reason?: string) => this.rpc('cancel_booking', { p_booking: id, p_reason: reason ?? null });
  confirmAttendance = (id: string) => this.rpc('confirm_attendance', { p_booking: id });
  acceptProposal = (id: string) => this.rpc('accept_proposal', { p_booking: id });
  decideExtra = (extraId: string, approve: boolean) => this.rpc('decide_extra_work', { p_extra: extraId, p_approve: approve });
  addReview = (bookingId: string, rating: number, comment?: string) =>
    this.rpc('add_review', { p_booking: bookingId, p_rating: rating, p_comment: comment ?? null });

  centerBookings = (centerId: string, from: string, to: string) => this.bookings({ center_id: centerId }, { from, to });
  async centerOpenBookings(centerId: string) { return (await this.bookings({ center_id: centerId }, { open: true })).filter((b) => isActive(b.status)); }
  async centerNumbers(centerId: string) {
    const [n] = this.check(await this.sb.rpc('center_numbers', { p_center: centerId })) as CenterNumbers[];
    if (!n) throw new Error('The numbers did not load');
    return n;
  }
  centerRespond = (id: string, action: 'accept' | 'reject' | 'propose', day?: string, win?: Win, note?: string) =>
    this.rpc('center_respond', { p_booking: id, p_action: action, p_day: day ?? null, p_win: win ?? null, p_note: note ?? null });
  advanceBooking = (id: string, status: 'arrived' | 'in_progress' | 'no_show', note?: string) =>
    this.rpc('advance_booking', { p_booking: id, p_status: status, p_note: note ?? null });
  requestExtra = (bookingId: string, description: string, price: number) =>
    this.rpc('request_extra_work', { p_booking: bookingId, p_description: description, p_price: price });
  completeBooking = (id: string, i: Parameters<Store['completeBooking']>[1]) =>
    this.rpc('complete_booking', { p_booking: id, p_final_price: i.final_price, p_mileage: i.mileage, p_mileage_confirmed: i.mileage_confirmed ?? false, p_next_date: i.next_date, p_next_km: i.next_km, p_note: i.note ?? null });

  async centerCustomers(centerId: string) {
    return this.check(await this.sb.rpc('center_customers', { p_center: centerId })) as (BookingCustomer & { id: string; visits: number; spent: number; last_visit: string | null })[];
  }

  // ---------- Admin ----------
  async allCenters() {
    const [found, closed] = await Promise.all([this.sb.from('centers').select(CENTER_SELECT).order('status').order('created_at', { ascending: false }),
      this.sb.from('closed_centers').select('center_id, phone, whatsapp, address, address_ar, lat, lng')]); // how to reach the closed ones, for the admin only
    const contact = new Map((this.check(closed) as ({ center_id: string } & Partial<Center>)[]).map(({ center_id, ...c }) => [center_id, c]));
    return this.withPrivate((this.check(found) as Row[]).map((r) => ({ ...toCenter(r), ...contact.get(r.id as string) })));
  }
  setCenterStatus = (id: string, status: Center['status'], reason?: string) => this.rpc('admin_set_center_status', { p_center: id, p_status: status, p_reason: reason ?? null });
  async blockedVisits(centerId: string) {
    const closed = (this.check(await this.sb.from('centers').select('closed_at').eq('id', centerId).maybeSingle()) as { closed_at: string | null } | null)?.closed_at;
    const lists = await Promise.all((closed ? ['cancelled', 'rejected'] as const : ['confirmed'] as const).map((status) => this.bookings({ center_id: centerId, status })));
    return lists.flat().filter((b) => !b.hidden && !!b.center && (isBlocked(b, b.center) || endedByClosing(b))).sort((a, b) => a.day.localeCompare(b.day));
  }
  async findCustomer(mobile: string) { return this.check(await this.sb.rpc('admin_find_customer', { p_mobile: mobile })) as FoundCustomer[]; }
  clearNoShows = (customerId: string, reason: string) => this.rpc('admin_clear_no_shows', { p_customer: customerId, p_reason: reason });
  async allReviews(centerId: string) {
    return this.check(await this.sb.from('reviews').select('id, center_id, rating, comment, created_at, reviewer_name, hidden_at').eq('center_id', centerId).order('created_at', { ascending: false })) as AdminReview[];
  }
  hideReview = (id: string, hidden: boolean, reason?: string) => this.rpc('admin_hide_review', { p_review: id, p_hidden: hidden, p_reason: reason ?? null });
  recordPayment = (p: NewPayment) => this.rpc('admin_record_payment', {
    p_id: p.id, p_center: p.center_id, p_amount: p.amount_egp, p_paid_on: p.paid_on || null, p_from: p.covers_from || null, p_to: p.covers_to || null, p_method: p.method, p_reference: p.reference, p_note: p.note });
  voidPayment = (id: string, reason: string) => this.rpc('admin_void_payment', { p_payment: id, p_reason: reason });
  setPlan = (centerId: string, plan: CenterPlan, fee: number, reason: string) => this.rpc('admin_set_plan', { p_center: centerId, p_plan: plan, p_fee: fee, p_reason: reason });
  setSupport = (s: { whatsapp: string; phone: string }) => this.rpc('admin_set_support', { p_whatsapp: s.whatsapp, p_phone: s.phone });
  async platformStats() {
    const [n] = this.check(await this.sb.rpc('platform_stats')) as { centers: number; customers: number; bookings: number; completed: number; no_shows: number }[];
    if (!n) throw new Error('The numbers did not load');
    return { centers: n.centers, customers: n.customers, bookings: n.bookings, completed: n.completed, noShows: n.no_shows };
  }
  async messages() {
    const [n] = this.check(await this.sb.rpc('admin_messages')) as { waiting: number; oldest: string | null; not_sent: number; last_sent: string | null }[];
    if (!n) throw new Error('The numbers did not load');
    return n;
  }
}

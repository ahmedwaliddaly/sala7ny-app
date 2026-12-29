// Demo store: same rules as the Supabase functions, kept in the browser.
import {
  MAX_A_DAY, MAX_DAYS_AHEAD, MAX_MILEAGE, MAX_PRICE, MAX_WAITING, TRIAL_DAYS, WINDOWS, acceptError, addDays, answerBy, brandById, cairoMoment, canAdvance, canChangeCenter, cancelError, carBrandId, completionError, daysBetween, detailsShown, firstName, hasOpenBooking,
  CENTER_CLOSED, NUMBER_NEEDED, FORMER, FORMER_OWNER, callToSave, cleanNumber, endedByClosing, isBlocked, isClosed, isOpen, isOverdue, isPaused, minutesToSave, mobileToSave, modelById, nameToSave, needsMobile, neverMarked, noShowError, noShowsNow, normalizeMobile, overlaps, paidUntil, paymentError, phoneToSave, shownCar, slotError, suggestionUntil, textError, timeError, today, uid, visitEnded, weekday, windowEnd, withoutPerson,
} from '../logic';
import type {
  AdminAction, Booking, BookingFull, BookingStatus, Capacity, Center, CenterForm, CenterPlan, DaySpots, NewPayment, Profile, PublicCenter, Role, Win,
} from '../types';
import { buildSeed, fillBilling, fillNames, fillRules, type DB, type StoredCenter } from './seed';
import { areaNow, type Area, type Product } from '../product';
import type { Store } from './types';

/** Raise the version when the seed or its shape changes: browsers with older data start again from the seed. */
export const KEY = 'sala7ny-demo-v3';
type Listener = () => void;

/**
 * Tabs share one copy of the data in localStorage, so every public method starts with sync().
 * No method awaits between sync() and commit(), so read, change and save happen in one step.
 */
export class LocalStore implements Store {
  mode = 'demo' as const;
  private db!: DB;
  private seats: Partial<Record<Area, string | null>> = {};
  private memoryOnly = false; // storage is blocked or full: keep working in this tab
  private listeners = new Set<Listener>();

  /** The customer app, the center dashboard and the admin page each keep their own signed-in user, so all three can stay open side by side. */
  constructor(private product: Product) {
    this.sync();
    if (typeof window !== 'undefined') {
      // Fires only for changes made by other tabs. key is null when storage was cleared.
      window.addEventListener('storage', (e) => { if (e.key === null || e.key === KEY || this.areas.some((a) => e.key === seatKey(a))) this.emit(); });
    }
  }

  subscribe(fn: Listener) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private get areas(): Area[] { return this.product === 'customer' ? ['customer'] : ['center', 'admin']; }
  private get area() { return areaNow(this.product); }
  private get session() { return this.seats[this.area] ?? null; }
  // Where the data lives. shared.ts keeps it on the laptop instead.
  protected readDb() { return localStorage.getItem(KEY); }
  protected writeDb(json: string) { localStorage.setItem(KEY, json); }
  protected readSession(key: string) { return localStorage.getItem(key); }
  protected writeSession(key: string, id: string | null) { if (id) localStorage.setItem(key, id); else localStorage.removeItem(key); }
  protected emit() { this.listeners.forEach((l) => l()); }

  /** Loads the latest data. The first tab to open saves the seed so every tab starts from the same one. */
  private sync() {
    if (!this.memoryOnly) {
      let raw: string | null = null;
      try {
        raw = this.readDb();
        for (const a of this.areas) this.seats[a] = this.readSession(seatKey(a));
      } catch { this.memoryOnly = true; }
      try { this.db = raw ? fillBilling(fillRules(fillNames(JSON.parse(raw) as DB))) : buildSeed(); } catch { this.db = buildSeed(); raw = null; }
      if (!raw) this.autosave();
    }
    const expired = this.expire();
    if (expired) this.autosave();
    return expired;
  }
  /** Saves what sync() changed by itself. */
  protected autosave() { this.save(); }
  protected hasExpired() { return this.sync(); }
  protected saveExpired() { if (this.sync()) this.commit(); }
  protected freshDb() { return JSON.stringify(buildSeed()); }
  private save() {
    if (this.memoryOnly) return;
    try { this.writeDb(JSON.stringify(this.db)); } catch { this.memoryOnly = true; }
  }
  private commit() { this.save(); this.emit(); }
  private setSession(id: string | null, area = this.area) {
    this.seats[area] = id;
    if (!this.memoryOnly) {
      try { this.writeSession(seatKey(area), id); } catch { this.memoryOnly = true; }
    }
  }
  /** Centers and admins always sign in to their own side of the website, whichever form they used. */
  private seatOf(role: Role): Area { return this.product === 'website' && role !== 'customer' ? role : this.area; }
  private me() {
    const p = this.db.profiles.find((x) => x.id === this.session);
    if (!p) throw new Error('Sign in first');
    return p;
  }
  private need(role: Role) {
    const p = this.me();
    if (p.role !== role && p.role !== 'admin') throw new Error('Not allowed');
    return p;
  }
  private ownCenter(centerId: string) {
    const c = this.db.centers.find((x) => x.id === centerId);
    if (!c || c.owner_id !== this.me().id) throw new Error('Not your center');
    return c;
  }
  private log(bookingId: string, status: BookingStatus, note: string | null, actor: Role, at = new Date().toISOString()) {
    this.db.events.push({ id: uid(), booking_id: bookingId, status, note, actor, created_at: at });
  }
  /** Returns true only if something expired, so tabs don't keep waking each other. */
  private expire() {
    let changed = false;
    for (const b of this.db.bookings) {
      if (isOverdue(b)) {
        b.status = 'expired'; // the suggested time stays, so the texts can say who did not answer
        this.log(b.id, 'expired', b.proposed_day ? 'Customer did not answer in time' : 'Center did not respond in time', 'admin', b.expires_at!);
        changed = true;
      }
    }
    return changed;
  }
  /** What this person may see of a booking. The same as visit_details() in migration 08. */
  private full(b: Booking): BookingFull {
    const d = this.db, me = this.me();
    const center = d.centers.find((c) => c.id === b.center_id) ?? null;
    const cust = d.profiles.find((p) => p.id === b.customer_id), car = d.cars.find((c) => c.id === b.car_id), review = d.reviews.find((r) => r.booking_id === b.id);
    const mine = b.customer_id === me.id;
    const shown = !!cust && !!center && !mine && (center.owner_id === me.id ? detailsShown(b) : me.role === 'admin' && (isBlocked(b, center) || endedByClosing({ status: b.status, events: d.events.filter((e) => e.booking_id === b.id) })));
    return {
      ...b,
      events: d.events.filter((e) => e.booking_id === b.id).sort((x, y) => x.created_at.localeCompare(y.created_at)),
      extras: d.extras.filter((e) => e.booking_id === b.id),
      car: mine || shown ? shownCar(car && { car_model_id: car.car_model_id, year: car.year, plate: car.plate, current_mileage: car.current_mileage, archived_at: car.archived_at }) : null,
      center: center && open(center),
      pkg: d.packages.find((p) => p.id === b.package_id) ?? null,
      customer: shown ? { full_name: cust.full_name, phone: cust.phone, no_show_count: noShowsNow(cust.no_show_count, cust.last_no_show_at) } : null,
      hidden: !mine && !shown,
      reviewed: !!review,
      review_hidden: !!review?.hidden_at,
    };
  }

  // ---------- Session ----------
  async currentUser() {
    this.sync();
    const p = this.db.profiles.find((x) => x.id === this.session);
    return p ? strip(p) : null;
  }
  async signedInElsewhere() {
    this.sync();
    const other = this.areas.find((a) => a !== this.area);
    const p = other && this.db.profiles.find((x) => x.id === this.seats[other]);
    return p ? strip(p) : null;
  }
  async signIn(email: string, password: string) {
    this.sync();
    const p = this.db.profiles.find((x) => !x.deleted_at && x.email.toLowerCase() === email.trim().toLowerCase());
    if (!p || p.password !== password) throw new Error('Email or password is wrong');
    this.setSession(p.id, this.seatOf(p.role)); this.commit();
  }
  async signUp(i: { email: string; password: string; full_name: string; phone: string; role: 'customer' | 'center' }) {
    this.sync();
    if (this.db.profiles.some((x) => x.email.toLowerCase() === i.email.toLowerCase())) throw new Error('An account with this email already exists');
    const full_name = nameToSave(i.full_name), phone = mobileToSave(i.phone);
    const id = uid();
    this.db.profiles.push({ id, email: i.email, password: i.password, full_name, phone, role: i.role, no_show_count: 0 });
    this.setSession(id, this.seatOf(i.role)); this.commit();
  }
  async signOut() { this.sync(); this.setSession(null); this.commit(); }
  /** The same as delete_my_account() in migration 13. The demo has no recent sign-in to ask for, so it asks for the password here. */
  async deleteAccount(password: string | null) {
    this.sync();
    const d = this.db, me = this.me() as DB['profiles'][number], now = new Date().toISOString(), former = uid();
    if (me.role === 'center') throw new Error('A center account cannot be deleted here. Ask us to delete it');
    if (me.role !== 'customer') throw new Error('An admin account cannot be deleted here');
    if (me.password !== password) throw new Error('The password is wrong');
    const mine = d.bookings.filter((b) => b.customer_id === me.id), cars = d.cars.filter((c) => c.owner_id === me.id), has = (id: string) => mine.some((b) => b.id === id);
    if (mine.some((b) => isOpen(b))) throw new Error('You still have an open booking. Cancel it, or wait until the visit is finished');
    const words = [me.full_name, me.phone, me.email, ...cars.map((c) => c.plate)], mobile = normalizeMobile(me.phone ?? '');
    for (const b of mine) { b.customer_id = former; b.customer_notes = null; }
    for (const e of d.events) if (e.actor === 'customer' && has(e.booking_id) && !['Customer accepted the new time', 'Closed: the center did not mark this visit'].includes(e.note ?? '')) e.note = null;
    for (const r of d.reviews) if (r.customer_id === me.id) Object.assign(r, { customer_id: former, reviewer_name: FORMER, comment: withoutPerson(r.comment, words, mobile) });
    d.records = d.records.filter((r) => r.verified || !cars.some((c) => c.id === r.car_id));
    for (const c of cars) Object.assign(c, { owner_id: former, plate: null, nickname: null, archived_at: c.archived_at ?? now });
    for (const a of d.actions ?? []) if (a.target_id === me.id) a.target_id = former;
    // No email and no password: nobody can sign in to what is left.
    d.profiles = [...d.profiles.filter((p) => p.id !== me.id), { id: former, email: '', password: '', full_name: FORMER, phone: null, role: 'customer', no_show_count: me.no_show_count, last_no_show_at: me.last_no_show_at, deleted_at: now }];
    this.setSession(null); this.commit();
  }
  personas() {
    return [
      { id: 'u-ahmed', label: 'Ahmed – car owner', label_ar: 'أحمد – صاحب عربية', detail: 'Audi A3 + Skoda Octavia, one service overdue', detail_ar: 'أودي A3 وسكودا Octavia، صيانة واحدة متأخرة', role: 'customer' as const },
      { id: 'u-omar', label: 'Omar – car owner', label_ar: 'عمر – صاحب عربية', detail: 'Golf in service now, extra work waiting for approval', detail_ar: 'Golf في الصيانة دلوقتي، وشغل زيادة مستني الموافقة', role: 'customer' as const },
      { id: 'u-sara', label: 'Sara – car owner', label_ar: 'سارة – صاحبة عربية', detail: 'Tiguan + Peugeot 3008, two open requests', detail_ar: 'Tiguan وبيجو 3008، وطلبين مفتوحين', role: 'customer' as const },
      { id: 'u-elite', label: 'Elite VAG Service – center', label_ar: 'إيليت لصيانة فولكس فاجن – مركز', detail: 'Nasr City, VW Group specialist', detail_ar: 'مدينة نصر، متخصص في مجموعة فولكس فاجن', role: 'center' as const },
      { id: 'u-franco', label: 'Franco Mecano – center', label_ar: 'فرانكو ميكانو – مركز', detail: 'Nasr City, French cars', detail_ar: 'مدينة نصر، عربيات فرنساوي', role: 'center' as const },
      { id: 'u-admin', label: 'Sala7ny team – admin', label_ar: 'فريق صلّحني – إدارة', detail: 'Approve centers, platform numbers', detail_ar: 'الموافقة على المراكز وأرقام المنصة', role: 'admin' as const },
    ].filter((x) => this.db.profiles.some((p) => p.id === x.id)); // one of them may have deleted the account
  }
  async signInAs(id: string) {
    this.sync();
    const p = this.db.profiles.find((x) => x.id === id);
    this.setSession(id, p && this.seatOf(p.role)); this.commit();
  }
  async updateProfile(patch: Partial<Pick<Profile, 'full_name' | 'phone'>>) {
    this.sync();
    const me = this.me();
    if (patch.full_name !== undefined) me.full_name = nameToSave(patch.full_name);
    if (patch.phone !== undefined) {
      // The same as check_profile() in migration 15
      if (!patch.phone?.trim() && this.db.bookings.some((b) => b.customer_id === me.id && isOpen(b))) throw new Error(NUMBER_NEEDED);
      me.phone = patch.phone === null ? null : mobileToSave(patch.phone, me.phone);
    }
    this.commit();
  }
  async resetDemo() { this.sync(); this.db = buildSeed(); this.commit(); }
  demoId() { this.sync(); return this.db.seed_id; }

  // ---------- Centers ----------
  async listCenters(f?: { brandId?: number; area?: string }) {
    this.sync();
    return this.db.centers.filter((c) => c.status === 'approved'
      && (!f?.brandId || c.brand_ids.includes(f.brandId))
      && (!f?.area || c.area === f.area)).map(open);
  }
  async getCenter(id: string) { this.sync(); const c = this.db.centers.find((x) => x.id === id); return c ? open(c) : null; }
  async myCenter() {
    this.sync();
    const me = this.db.profiles.find((x) => x.id === this.session);
    const c = me && this.db.centers.find((x) => x.owner_id === me.id);
    return c ? this.withPrivate(c) : null;
  }
  /** Until when it is paid, and why it is rejected or suspended. Kept apart from the center, which everyone can read. */
  private withPrivate(c: StoredCenter): Center {
    const last = ['rejected', 'suspended'].includes(c.status) ? this.db.actions?.filter((a) => a.target_id === c.id && a.action === `center_${c.status}`).pop() : undefined;
    const paid = this.db.payments!.filter((p) => p.center_id === c.id && !p.voided_at);
    return { ...c, paid_until: paidUntil(c.trial_ends_on, paid), status_reason: last?.note ?? null };
  }
  /** The same as create_center() and save_center() in migration 11. */
  async saveCenter(form: CenterForm) {
    this.sync();
    const me = this.need('center');
    // Only what an owner may write, whatever else the caller has.
    const { id, name, name_ar, area, address, lat, lng, phone, whatsapp, opens_at, closes_at, closed_days, response_hours, brand_ids } = form;
    const c = { id, name, name_ar, area, address, lat, lng, phone, whatsapp, opens_at, closes_at, closed_days, response_hours, brand_ids };
    const existing = c.id ? this.ownCenter(c.id) : null;
    if (!existing && this.db.centers.some((x) => x.owner_id === me.id)) throw new Error('This account already has a center');
    c.name = nameToSave(c.name, 120); c.phone = phoneToSave(c.phone, existing?.phone);
    tooLong(c.address, 300); tooLong(c.name_ar, 120);
    if (!(c.response_hours >= 1 && c.response_hours <= 24)) throw new Error('Enter a whole number from 1 to 24');
    if (Math.abs(c.lat ?? 0) > 90 || Math.abs(c.lng ?? 0) > 180) throw new Error('Enter a number like 30.0561');
    // The main phone may be a landline. WhatsApp has to be a mobile.
    if (c.whatsapp) c.whatsapp = mobileToSave(c.whatsapp, existing?.whatsapp);
    if (!c.brand_ids.length) throw new Error('Pick at least one brand');
    if (existing) {
      if (c.address !== existing.address) existing.address_ar = null; // it translated the old address
      Object.assign(existing, c);
      this.commit(); return open(existing);
    }
    // Its free trial starts when it is approved.
    const created: StoredCenter = {
      ...c, id: uid(), owner_id: me.id, status: 'pending', plan: 'trial', trial_ends_on: null, monthly_fee_egp: 800, rating_avg: 0, rating_count: 0, created_at: new Date().toISOString(),
    };
    this.db.centers.push(created);
    for (let d = 0; d < 7; d++) for (const w of ['morning', 'afternoon', 'dropoff'] as Win[]) {
      this.db.windows.push({ center_id: created.id, weekday: d, win: w, slots: created.closed_days.includes(d) ? 0 : w === 'dropoff' ? 2 : 3 });
    }
    this.commit(); return open(created);
  }
  async support() { this.sync(); const s = this.db.settings!; return { whatsapp: s.support_whatsapp, phone: s.support_phone ?? null }; }
  async payments(centerId: string) {
    this.sync();
    const me = this.me(), team = me.role === 'admin';
    if (!team && !this.db.centers.some((c) => c.id === centerId && c.owner_id === me.id)) return [];
    // Our note, and why it was voided, are for our team.
    return this.db.payments!.filter((p) => p.center_id === centerId).map(({ recorded_by: _r, voided_by: _v, ...p }) => (team ? p : { ...p, note: null, void_reason: null }))
      .sort((a, b) => b.covers_from.localeCompare(a.covers_from) || b.created_at.localeCompare(a.created_at));
  }
  async centerReviews(centerId: string) {
    this.sync();
    return this.db.reviews.filter((r) => r.center_id === centerId && !r.hidden_at)
      .map(({ customer_id: _c, booking_id: _b, hidden_at: _h, ...shown }) => shown)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  // ---------- Packages ----------
  async listPackages(centerId: string, withArchived = false) {
    this.sync();
    return this.db.packages.filter((p) => p.center_id === centerId && (withArchived || !p.archived_at))
      .map((p) => ({ ...p, prices: this.db.prices.filter((x) => x.package_id === p.id) }));
  }
  async savePackage(p: Parameters<Store['savePackage']>[0]) {
    this.sync();
    this.ownCenter(p.center_id);
    p = { ...p, name: nameToSave(p.name, 120) };
    tooLong(p.name_ar, 120); tooLong(p.description);
    if (p.duration_min !== undefined) p.duration_min = minutesToSave(p.duration_min);
    const ex = p.id ? this.db.packages.find((x) => x.id === p.id && x.center_id === p.center_id && !x.archived_at) : null;
    if (p.id && !ex) throw new Error('Service not found');
    if (ex) {
      if (p.description !== undefined && p.description !== ex.description) ex.description_ar = null; // it translated the old text
      Object.assign(ex, p); this.commit(); return ex;
    }
    const n = { name_ar: null, kind: 'other' as const, description: null, duration_min: 60, active: true, ...p, id: uid() };
    this.db.packages.push(n); this.commit(); return n;
  }
  /** Archives it: nobody can book it any more, and the bookings that have it go on as agreed. */
  async deletePackage(id: string) {
    this.sync();
    const p = this.db.packages.find((x) => x.id === id && !x.archived_at); if (!p) throw new Error('Service not found');
    this.ownCenter(p.center_id);
    p.archived_at = new Date().toISOString();
    this.commit();
  }
  async savePrice(pr: Parameters<Store['savePrice']>[0]) {
    this.sync();
    const p = this.db.packages.find((x) => x.id === pr.package_id && !x.archived_at); if (!p) throw new Error('Service not found');
    this.ownCenter(p.center_id);
    if (pr.price_egp <= 0) throw new Error('Enter a price above 0');
    if (pr.price_egp > MAX_PRICE) throw new Error('Enter a price up to 1,000,000');
    tooLong(pr.includes);
    const ex = this.db.prices.find((x) => x.package_id === pr.package_id && x.car_model_id === pr.car_model_id);
    const updated_at = new Date().toISOString();
    if (ex && pr.includes !== ex.includes) ex.includes_ar = null; // it translated the old text
    if (ex) Object.assign(ex, pr, { updated_at }); else this.db.prices.push({ ...pr, updated_at });
    this.commit();
  }
  async deletePrice(packageId: string, modelId: number) {
    this.sync();
    const p = this.db.packages.find((x) => x.id === packageId && !x.archived_at); if (!p) return;
    this.ownCenter(p.center_id);
    this.db.prices = this.db.prices.filter((x) => !(x.package_id === packageId && x.car_model_id === modelId));
    this.commit();
  }

  // ---------- Capacity ----------
  async listWindows(centerId: string) { this.sync(); return this.db.windows.filter((w) => w.center_id === centerId); }
  async saveWindow(w: Parameters<Store['saveWindow']>[0]) {
    this.sync();
    this.ownCenter(w.center_id);
    const ex = this.db.windows.find((x) => x.center_id === w.center_id && x.weekday === w.weekday && x.win === w.win);
    if (!(w.slots >= 0 && w.slots <= 100)) throw new Error('Enter from 0 to 100 spots');
    if (ex) ex.slots = w.slots; else this.db.windows.push(w);
    this.commit();
  }
  /** Zeros on a closed day. exceptId: the booking being moved, which must not count itself. */
  private spots(centerId: string, day: string, win: Win, exceptId?: string): Capacity {
    const c = this.db.centers.find((x) => x.id === centerId);
    if (!c || isClosed(c, day) || this.db.blocks.some((b) => b.center_id === centerId && b.day === day && b.win === null)) return { total: 0, used: 0, free: 0 };
    const total = this.db.windows.find((w) => w.center_id === centerId && w.weekday === weekday(day) && w.win === win)?.slots ?? 0;
    // A booking with a suggested time holds both, and counts once in each.
    const holds = (b: Booking) => (b.day === day && b.win === win) || (b.status === 'requested' && b.proposed_day === day && b.proposed_win === win);
    const used = this.db.bookings.filter((b) => b.center_id === centerId && b.id !== exceptId && isOpen(b) && holds(b)).length
      + this.db.blocks.filter((b) => b.center_id === centerId && b.day === day && b.win === win).reduce((s, b) => s + b.slots, 0);
    return total ? { total, used, free: Math.max(total - used, 0) } : { total: 0, used: 0, free: 0 };
  }
  async freeSpots(centerId: string, from: string, to: string, exceptId?: string) {
    this.sync();
    const days = daysBetween(from, to);
    if (!(days >= 0 && days <= MAX_DAYS_AHEAD)) throw new Error('Ask for 31 days at most');
    const me = this.db.profiles.find((p) => p.id === this.session), c = this.db.centers.find((x) => x.id === centerId);
    const all = !!c && (c.owner_id === me?.id || me?.role === 'admin');
    if (!c || !(all || c.status === 'approved' || this.db.bookings.some((b) => b.center_id === centerId && b.customer_id === me?.id))) throw new Error('The free spots did not load');
    const except = this.db.bookings.find((b) => b.id === exceptId && b.center_id === centerId && (b.customer_id === me?.id || c.owner_id === me?.id))?.id;
    const T = today(), none = { total: 0, used: 0, free: 0 };
    return Object.fromEntries(Array.from({ length: days + 1 }, (_, i) => addDays(from, i)).map((day) => {
      const shown = all || (day >= T && day <= addDays(T, MAX_DAYS_AHEAD));
      return [day, Object.fromEntries(WINDOWS.map((w) => [w, shown ? this.spots(centerId, day, w, except) : none])) as DaySpots];
    }));
  }
  async listBlocks(centerId: string, from: string, to: string) {
    this.sync();
    return this.db.blocks.filter((b) => b.center_id === centerId && b.day >= from && b.day <= to);
  }
  /** A block takes spots that are free. Closing a whole day is always possible: the bookings of that day stay. */
  async addBlock(b: Parameters<Store['addBlock']>[0]) {
    this.sync(); this.ownCenter(b.center_id);
    if (b.day < today()) throw new Error('Pick today or a later day');
    if (b.win && !(b.slots >= 1)) throw new Error('Enter how many spots, 1 or more');
    if (b.win && b.slots > this.spots(b.center_id, b.day, b.win).free) throw new Error('There are not that many free spots to block');
    tooLong(b.reason, 200);
    this.db.blocks.push({ ...b, slots: b.win ? b.slots : 0, id: uid() }); this.commit();
  }
  async removeBlock(id: string) {
    this.sync();
    const b = this.db.blocks.find((x) => x.id === id); if (!b) return;
    this.ownCenter(b.center_id); this.db.blocks = this.db.blocks.filter((x) => x.id !== id); this.commit();
  }

  // ---------- Cars ----------
  async myCars() { this.sync(); const me = this.me(); return this.db.cars.filter((c) => c.owner_id === me.id && !c.archived_at); }
  async saveCar(c: Parameters<Store['saveCar']>[0]) {
    this.sync();
    const me = this.me();
    if (!modelById(c.car_model_id)) throw new Error('Pick a model from the list');
    const ex = c.id ? this.myCar(c.id, me.id) : null;
    if (c.year !== ex?.year && !(c.year >= 1980 && c.year <= Number(today().slice(0, 4)) + 1)) throw new Error('Pick the model and year');
    if (ex && c.car_model_id !== ex.car_model_id && this.db.bookings.some((b) => b.car_id === ex.id && isOpen(b))) throw new Error('This car has an open booking, so its model cannot change now');
    if (!((c.current_mileage ?? 0) >= 0 && (c.current_mileage ?? 0) <= MAX_MILEAGE)) throw new Error('Enter a mileage up to 2,000,000');
    tooLong(c.plate, 30); tooLong(c.nickname, 60);
    if (ex) { Object.assign(ex, c); this.commit(); return ex; }
    const n = { plate: null, current_mileage: 0, nickname: null, ...c, id: uid(), owner_id: me.id };
    this.db.cars.push(n); this.commit(); return n;
  }
  private myCar(id: string, me: string) {
    const car = this.db.cars.find((c) => c.id === id && c.owner_id === me && !c.archived_at);
    if (!car) throw new Error('This car is not in your garage');
    return car;
  }
  /** Archives it: it leaves the garage, and its bookings, stamps and reviews stay. */
  async deleteCar(id: string) {
    this.sync();
    const car = this.myCar(id, this.me().id);
    if (this.db.bookings.some((b) => b.car_id === id && isOpen(b))) {
      throw new Error('This car has an open booking. Cancel it first');
    }
    car.archived_at = new Date().toISOString(); this.commit();
  }
  async carRecords(ids: string[]) { this.sync(); return this.db.records.filter((r) => ids.includes(r.car_id)); }
  async addManualRecord(r: Parameters<Store['addManualRecord']>[0]) {
    this.sync();
    const me = this.me();
    if (!this.db.cars.some((c) => c.id === r.car_id && c.owner_id === me.id && !c.archived_at)) throw new Error('Not your car');
    if (!((r.mileage ?? 0) >= 0 && (r.mileage ?? 0) <= MAX_MILEAGE)) throw new Error('Enter a mileage up to 2,000,000');
    tooLong(r.title, 200); tooLong(r.notes);
    this.db.records.push({ ...r, id: uid(), verified: false, booking_id: null, center_id: null });
    this.commit();
  }

  // ---------- Bookings: customer ----------
  async createBooking(nb: Parameters<Store['createBooking']>[0]) {
    this.sync();
    const me = this.me(), now = new Date();
    if (me.role !== 'customer') throw new Error('Not allowed');
    if (needsMobile(me)) throw new Error('Add your mobile number before you book');
    // The same checks, in the same order, as create_booking() in migration 14.
    const car = this.myCar(nb.car_id, me.id);
    const center = this.db.centers.find((c) => c.id === nb.center_id && c.status === 'approved');
    if (!center) throw new Error('This center is not taking bookings');
    const phone = normalizeMobile(me.phone ?? '');
    if (phone && phone === normalizeMobile(this.db.profiles.find((p) => p.id === center.owner_id)?.phone ?? '')) throw new Error('You cannot book your own center');
    if (!center.brand_ids.includes(carBrandId(car))) throw new Error('This center does not service your car brand');
    const pkg = this.db.packages.find((p) => p.id === nb.package_id && p.center_id === center.id && !p.archived_at);
    if (!pkg) throw new Error('Service not found');
    const price = pkg.active && this.db.prices.find((p) => p.package_id === pkg.id && p.car_model_id === car.car_model_id);
    if (!price) throw new Error('No price for this service on your car model yet');
    if (nb.expected_price_egp !== price.price_egp) throw new Error('The price changed. Check the new price before sending');
    if (isPaused(me.no_show_count, me.last_no_show_at, now)) throw new Error('Booking is paused after 3 missed visits. Contact support to continue');
    const sent = this.db.bookings.filter((b) => b.customer_id === me.id);
    if (sent.filter((b) => b.status === 'requested').length >= MAX_WAITING) throw new Error('You have 5 requests waiting for an answer. Wait for one, or cancel one');
    if (sent.filter((b) => new Date(b.created_at) >= cairoMoment(today(now), 0)).length >= MAX_A_DAY) throw new Error('You sent 10 requests today. Try again tomorrow');
    const late = timeError(nb, center);
    if (late) throw new Error(late);
    if (hasOpenBooking(this.db.bookings, car.id, nb)) throw new Error('This car already has an open booking at that time');
    this.checkSlot(center, nb);
    const closures = this.db.blocks.filter((b) => b.center_id === center.id && b.win === null).map((b) => b.day);
    const until = answerBy(nb, center, closures, now);
    if (!until) throw new Error('The center is closed until then, so it cannot answer in time. Pick a later time');
    tooLong(nb.notes);
    const id = 'b-' + uid().slice(0, 8);
    this.db.bookings.push({
      id, customer_id: me.id, car_id: car.id, center_id: center.id, package_id: nb.package_id, day: nb.day, win: nb.win,
      status: 'requested', quoted_price_egp: price.price_egp, final_price_egp: null, customer_notes: nb.notes?.trim() || null,
      center_note: null, proposed_day: null, proposed_win: null, ends_at: windowEnd(nb, center).toISOString(), proposed_ends_at: null, confirmed_at: null, confirmed_by: null,
      expires_at: until.toISOString(),
      customer_confirmed: false, mileage_at_service: null, service_name: pkg.name, service_name_ar: pkg.name_ar, created_at: now.toISOString(), updated_at: now.toISOString(),
    });
    this.log(id, 'requested', null, 'customer');
    this.commit(); return id;
  }
  async myBookings() {
    this.sync();
    const me = this.me();
    return this.db.bookings.filter((b) => b.customer_id === me.id).map((b) => this.full(b))
      .sort((a, b) => b.day.localeCompare(a.day) || b.created_at.localeCompare(a.created_at));
  }
  async getBooking(id: string) {
    this.sync();
    const me = this.me();
    const b = this.db.bookings.find((x) => x.id === id);
    if (!b) return null;
    const center = this.db.centers.find((c) => c.id === b.center_id);
    if (b.customer_id !== me.id && center?.owner_id !== me.id && me.role !== 'admin') return null;
    return this.full(b);
  }
  private checkSlot(center: StoredCenter, slot: { day: string; win: Win }, exceptId?: string) {
    const err = slotError(slot, center, this.spots(center.id, slot.day, slot.win, exceptId).free);
    if (err) throw new Error(err);
  }
  private mine(id: string) {
    const me = this.me();
    const b = this.db.bookings.find((x) => x.id === id && x.customer_id === me.id);
    if (!b) throw new Error('Booking not found');
    return b;
  }
  async cancelBooking(id: string, reason?: string) {
    this.sync();
    const b = this.mine(id);
    const center = this.db.centers.find((c) => c.id === b.center_id)!;
    const err = cancelError(b, center);
    if (err) throw new Error(err);
    tooLong(reason);
    const closing = neverMarked(b) && !isBlocked(b, center);
    b.status = 'cancelled'; b.updated_at = new Date().toISOString();
    this.log(id, 'cancelled', closing ? 'Closed: the center did not mark this visit' : reason ?? null, 'customer'); this.commit();
  }
  async confirmAttendance(id: string) {
    this.sync();
    const b = this.mine(id);
    if (b.status !== 'confirmed') throw new Error('Only confirmed bookings can be confirmed');
    b.customer_confirmed = true; this.commit();
  }
  async acceptProposal(id: string) {
    this.sync();
    const b = this.mine(id);
    if (b.status !== 'requested' || !b.proposed_day || !b.proposed_win) throw new Error('There is no new time to accept');
    const slot = { day: b.proposed_day, win: b.proposed_win };
    const center = this.db.centers.find((c) => c.id === b.center_id)!;
    if (center.status !== 'approved') throw new Error('This center is not taking bookings');
    // Not asked again: the hours, the closed days and the spots of today. The suggestion has held its spot since it was made, and its time to answer never ends after its start.
    if (hasOpenBooking(this.db.bookings, b.car_id, slot, b.id)) throw new Error('This car already has an open booking at that time');
    b.day = slot.day; b.win = slot.win; b.ends_at = b.proposed_ends_at!; b.proposed_day = null; b.proposed_win = null; b.proposed_ends_at = null;
    b.status = 'confirmed'; b.expires_at = null; b.confirmed_at = new Date().toISOString(); b.confirmed_by = 'customer';
    this.log(id, 'confirmed', 'Customer accepted the new time', 'customer'); this.commit();
  }
  async decideExtra(extraId: string, approve: boolean) {
    this.sync();
    const x = this.db.extras.find((e) => e.id === extraId);
    if (!x || !this.db.bookings.some((b) => b.id === x.booking_id && b.customer_id === this.me().id)) throw new Error('Request not found');
    if (x.status !== 'pending') throw new Error('This request was already answered');
    x.status = approve ? 'approved' : 'declined'; x.decided_at = new Date().toISOString(); this.commit();
  }
  async addReview(bookingId: string, rating: number, comment?: string) {
    this.sync();
    const b = this.mine(bookingId);
    if (b.status !== 'completed') throw new Error('You can review a center after a completed visit');
    if (!(rating >= 1 && rating <= 5)) throw new Error('Pick 1 to 5 stars');
    tooLong(comment);
    const ex = this.db.reviews.find((r) => r.booking_id === bookingId);
    if (ex) { ex.rating = rating; ex.comment = comment ?? null; }
    else this.db.reviews.push({ id: uid(), booking_id: bookingId, center_id: b.center_id, customer_id: b.customer_id, rating, comment: comment ?? null, created_at: new Date().toISOString(),
      reviewer_name: firstName(this.db.profiles.find((p) => p.id === b.customer_id)?.full_name) });
    this.rate(b.center_id); this.commit();
  }
  private rate(centerId: string) {
    const c = this.db.centers.find((x) => x.id === centerId)!, rs = this.db.reviews.filter((r) => r.center_id === centerId && !r.hidden_at);
    c.rating_count = rs.length; c.rating_avg = rs.length ? Math.round((rs.reduce((s, r) => s + r.rating, 0) / rs.length) * 10) / 10 : 0;
  }

  // ---------- Bookings: center ----------
  private atCenter(centerId: string, which: (b: Booking) => boolean) {
    this.sync();
    this.ownCenter(centerId);
    return this.db.bookings.filter((b) => b.center_id === centerId && which(b)).map((b) => this.full(b)).sort((a, b) => a.day.localeCompare(b.day) || a.created_at.localeCompare(b.created_at));
  }
  async centerBookings(centerId: string, from: string, to: string) { return this.atCenter(centerId, (b) => b.day >= from && b.day <= to); }
  async centerOpenBookings(centerId: string) { return this.atCenter(centerId, (b) => isOpen(b)); }
  /** The same as center_numbers() in migration 11. */
  async centerNumbers(centerId: string) {
    this.sync();
    this.ownCenter(centerId);
    const all = this.db.bookings.filter((b) => b.center_id === centerId), month = cairoMoment(`${today().slice(0, 7)}-01`, 0);
    const counts = all.filter((b) => !['cancelled', 'rejected', 'expired'].includes(b.status)), booked = counts.filter((b) => new Date(b.created_at) >= month);
    const completed = all.filter((b) => b.status === 'completed'), ids = new Set(all.map((b) => b.id)), visits = new Map<string, number>();
    for (const b of counts) visits.set(b.customer_id, (visits.get(b.customer_id) ?? 0) + 1);
    const sum = (list: number[]) => list.reduce((s, n) => s + n, 0);
    return {
      work: sum(booked.map((b) => b.final_price_egp ?? b.quoted_price_egp)), booked: booked.length, completed: completed.length, revenue: sum(completed.map((b) => b.final_price_egp ?? 0)),
      customers: visits.size, repeat_customers: [...visits.values()].filter((n) => n >= 2).length, no_shows: all.filter((b) => b.status === 'no_show').length,
      extras: sum(this.db.extras.filter((x) => x.status === 'approved' && ids.has(x.booking_id)).map((x) => x.price_egp)),
    };
  }
  private theirs(id: string, missing = 'Booking not found') {
    const me = this.me();
    const b = this.db.bookings.find((x) => x.id === id && this.db.centers.some((c) => c.id === x.center_id && c.owner_id === me.id));
    if (!b) throw new Error(missing);
    return b;
  }
  async centerRespond(id: string, action: 'accept' | 'reject' | 'propose', day?: string, win?: Win, note?: string) {
    this.sync();
    const b = this.theirs(id, 'Request not found');
    if (action === 'propose' && (!day || !win)) throw new Error('Pick the new day and window');
    const center = this.ownCenter(b.center_id);
    if (center.status !== 'approved') throw new Error('Your center is not active now. You can only finish the cars that are already in the workshop');
    if (b.status !== 'requested') throw new Error('This request was already answered or expired');
    tooLong(note);
    const late = action === 'accept' && acceptError(b);
    if (late) throw new Error(late);
    // Accepting uses the spot that the request already holds.
    if (action === 'accept') { b.status = 'confirmed'; b.expires_at = null; b.proposed_day = null; b.proposed_win = null; b.proposed_ends_at = null; b.confirmed_at = new Date().toISOString(); b.confirmed_by = 'center'; b.center_note = note ?? null; this.log(id, 'confirmed', note ?? null, 'center'); }
    else if (action === 'reject') { b.status = 'rejected'; b.expires_at = null; b.center_note = note ?? null; this.log(id, 'rejected', note ?? null, 'center'); }
    else {
      const slot = { day: day!, win: win! };
      this.checkSlot(center, slot, b.id);
      b.proposed_day = slot.day; b.proposed_win = slot.win; b.proposed_ends_at = windowEnd(slot, center).toISOString(); b.center_note = note ?? null; b.expires_at = suggestionUntil(slot, center).toISOString();
      this.log(id, 'requested', note || 'Center suggested another time', 'center');
    }
    b.updated_at = new Date().toISOString(); this.commit();
  }
  async advanceBooking(id: string, status: 'arrived' | 'in_progress' | 'no_show', note?: string) {
    this.sync();
    const b = this.theirs(id);
    if (!canAdvance(b.status, status)) throw new Error(`Cannot move a ${b.status} booking to ${status}`);
    const center = this.ownCenter(b.center_id);
    if (isBlocked(b, center)) throw new Error('Your center is not active now. You can only finish the cars that are already in the workshop');
    const err = status === 'no_show' && noShowError(b);
    if (err) throw new Error(err);
    tooLong(note);
    b.status = status; b.updated_at = new Date().toISOString();
    this.log(id, status, note ?? null, 'center');
    if (status === 'no_show') {
      const p = this.db.profiles.find((x) => x.id === b.customer_id); if (p) { p.no_show_count = noShowsNow(p.no_show_count, p.last_no_show_at) + 1; p.last_no_show_at = b.updated_at; }
    }
    this.commit();
  }
  async requestExtra(bookingId: string, description: string, price: number) {
    this.sync();
    const b = this.theirs(bookingId);
    if (!['arrived', 'in_progress'].includes(b.status)) throw new Error('Booking not in service');
    if (!description.trim() || !(price > 0)) throw new Error('Describe the work and enter a price');
    if (price > MAX_PRICE) throw new Error('Enter a price up to 1,000,000');
    tooLong(description);
    this.db.extras.push({ id: uid(), booking_id: bookingId, description: description.trim(), price_egp: price, status: 'pending', created_at: new Date().toISOString(), decided_at: null });
    this.commit();
  }
  async completeBooking(id: string, i: Parameters<Store['completeBooking']>[1]) {
    this.sync();
    const b = this.theirs(id);
    if (!['arrived', 'in_progress'].includes(b.status)) throw new Error('Start the service before completing it');
    if (this.db.extras.some((x) => x.booking_id === id && x.status === 'pending')) throw new Error('Wait for the customer to answer the extra-work request');
    const car = this.db.cars.find((c) => c.id === b.car_id);
    const agreed = b.quoted_price_egp + this.db.extras.filter((x) => x.booking_id === id && x.status === 'approved').reduce((s, x) => s + x.price_egp, 0);
    const err = completionError(i, agreed, car?.current_mileage ?? 0);
    if (err) throw new Error(err);
    tooLong(i.note);
    b.status = 'completed'; b.completed_at = new Date().toISOString(); b.final_price_egp = i.final_price; b.mileage_at_service = i.mileage; b.center_note = i.note ?? b.center_note;
    b.updated_at = new Date().toISOString();
    this.log(id, 'completed', i.note ?? null, 'center');
    const center = this.db.centers.find((c) => c.id === b.center_id);
    // The service as the customer booked it, and the center as it is called today.
    this.db.records.push({ id: uid(), car_id: b.car_id, booking_id: b.id, center_id: b.center_id, title: b.service_name ?? 'Service', title_ar: b.service_name_ar ?? null,
      center_name: center?.name ?? null, center_name_ar: center?.name_ar ?? null,
      service_date: today(), mileage: i.mileage, price_egp: i.final_price, next_service_date: i.next_date, next_service_km: i.next_km || null,
      verified: true, notes: i.note ?? null });
    // A lower reading only gets here once the center confirmed it, so it replaces a mistyped higher one.
    if (car) car.current_mileage = i.mileage;
    this.commit();
  }
  async centerCustomers(centerId: string) {
    this.sync();
    this.ownCenter(centerId);
    const bs = this.db.bookings.filter((b) => b.center_id === centerId && detailsShown(b));
    const ids = [...new Set(bs.map((b) => b.customer_id))];
    return ids.map((id) => {
      const p = this.db.profiles.find((x) => x.id === id)!;
      const mine = bs.filter((b) => b.customer_id === id && b.status === 'completed');
      return { id, full_name: p.full_name, phone: p.phone, no_show_count: noShowsNow(p.no_show_count, p.last_no_show_at), visits: mine.length, spent: mine.reduce((s, b) => s + (b.final_price_egp ?? 0), 0),
        last_visit: mine.map((b) => b.day).sort().pop() ?? null };
    }).sort((a, b) => (b.last_visit ?? '').localeCompare(a.last_visit ?? '') || a.id.localeCompare(b.id));
  }

  // ---------- Admin ----------
  private admin(action: AdminAction['action'], target_id: string, note: string | null) {
    (this.db.actions ??= []).push({ id: uid(), admin_id: this.need('admin').id, action, target_id, note, created_at: new Date().toISOString() });
  }
  async allCenters() {
    this.sync(); this.need('admin');
    const o = { pending: 0, approved: 1, suspended: 2, rejected: 3 };
    return this.db.centers.map((c) => ({ ...this.withPrivate(c), ...this.reach(c.id) })).sort((a, b) => o[a.status] - o[b.status] || b.created_at.localeCompare(a.created_at));
  }
  /** How to reach a closed center. */
  private reach(id: string) { const { center_id: _c, ...how } = this.db.closed?.find((x) => x.center_id === id) ?? { center_id: id }; return how; }
  /** The same as admin_close_center() in migration 14. The demo has no recent sign-in to ask for, so it asks for the password here. */
  async closeCenter(id: string, name: string, password: string) {
    this.sync();
    const d = this.db, me = this.need('admin') as DB['profiles'][number], c = d.centers.find((x) => x.id === id), now = new Date().toISOString(), former = uid();
    if (me.password !== password) throw new Error('The password is wrong');
    if (!c) throw new Error('Center not found');
    if (c.closed_at) throw new Error('This center is closed for good');
    if (c.status === 'approved') throw new Error('Suspend the center before you close it');
    if (![c.name, c.name_ar].some((n) => n && n.trim().toLowerCase() === name.trim().toLowerCase())) throw new Error('Type the name of the center as it is written here');
    const owner = d.profiles.find((p) => p.id === c.owner_id)!, visits = d.bookings.filter((b) => b.center_id === id);
    if (owner.role !== 'center' || d.bookings.some((b) => b.customer_id === owner.id)) throw new Error('The account of this owner has other records, so it cannot be deleted');
    if (visits.some((b) => ['arrived', 'in_progress'].includes(b.status))) throw new Error('A car is still in the workshop of this center. That visit has to be completed first');
    for (const b of visits.filter((x) => x.status === 'requested' || x.status === 'confirmed')) {
      b.status = b.status === 'requested' ? 'rejected' : 'cancelled'; b.updated_at = now;
      this.log(b.id, b.status, CENTER_CLOSED, 'admin', now);
    }
    (d.closed ??= []).push({ center_id: id, phone: c.phone, whatsapp: c.whatsapp, address: c.address, address_ar: c.address_ar, lat: c.lat, lng: c.lng });
    Object.assign(c, { owner_id: former, closed_at: now, phone: '', whatsapp: null, address: '', address_ar: null, lat: null, lng: null });
    const cars = d.cars.filter((x) => x.owner_id === owner.id).map((x) => x.id);
    d.records = d.records.filter((r) => !cars.includes(r.car_id)); d.cars = d.cars.filter((x) => !cars.includes(x.id));
    d.profiles = [...d.profiles.filter((p) => p.id !== owner.id), { id: former, email: '', password: '', full_name: FORMER_OWNER, phone: null, role: 'center', no_show_count: 0, deleted_at: now }];
    this.admin('center_closed', id, null); this.commit();
  }
  /** The same as admin_set_center_status() in migration 14. */
  async setCenterStatus(id: string, status: Center['status'], reason?: string) {
    this.sync();
    this.need('admin');
    const c = this.db.centers.find((x) => x.id === id);
    if (!c) throw new Error('Center not found');
    if (c.closed_at) throw new Error('This center is closed for good');
    if (!canChangeCenter(c.status, status)) throw new Error(`Cannot change a ${c.status} center to ${status}`);
    const note = reasonToSave(reason, status !== 'approved'), now = new Date();
    for (const b of this.db.bookings.filter((x) => x.center_id === id)) {
      if (status !== 'approved' && b.status === 'requested') { b.status = 'rejected'; this.log(b.id, 'rejected', 'The center is no longer available', 'admin'); }
      else if (status === 'approved' && b.status === 'confirmed' && visitEnded(b, now)) { b.status = 'cancelled'; this.log(b.id, 'cancelled', 'Closed: the center was not available', 'admin'); }
      else continue;
      b.updated_at = now.toISOString();
    }
    c.status = status;
    // The free trial starts with the first approval. Suspending and approving again never restarts it.
    if (status === 'approved') c.trial_ends_on ??= addDays(today(now), TRIAL_DAYS);
    this.admin(`center_${status}`, id, note); this.commit();
  }
  /** The same as admin_record_payment() in migration 10. */
  async recordPayment(p: NewPayment) {
    this.sync(); this.need('admin');
    const c = this.db.centers.find((x) => x.id === p.center_id), old = this.db.payments!.find((x) => x.id === p.id);
    if (!c) throw new Error('Center not found');
    if (old) {
      // The same form sent twice is one payment.
      if (!old.voided_at && (['center_id', 'amount_egp', 'paid_on', 'covers_from', 'covers_to', 'method'] as const).every((k) => old[k] === p[k])) return;
      throw new Error('This payment was already recorded');
    }
    if (!c.trial_ends_on) throw new Error('Approve the center before you record a payment');
    const clean = { ...p, reference: p.reference?.trim() || null, note: p.note?.trim() || null }, err = paymentError(clean);
    if (err) throw new Error(err);
    if (this.db.payments!.some((x) => x.center_id === c.id && !x.voided_at && overlaps(x, p))) throw new Error('Some of these days are already paid for');
    this.db.payments!.push({ ...clean, recorded_by: this.me().id, created_at: new Date().toISOString(), voided_at: null, voided_by: null, void_reason: null });
    this.admin('payment_recorded', p.id, `EGP ${p.amount_egp} for ${p.covers_from} to ${p.covers_to}`); this.commit();
  }
  async voidPayment(id: string, reason: string) {
    this.sync(); this.need('admin');
    const p = this.db.payments!.find((x) => x.id === id);
    if (!p) throw new Error('Payment not found');
    const note = reasonToSave(reason, true);
    if (p.voided_at) throw new Error('This payment was already voided');
    p.voided_at = new Date().toISOString(); p.voided_by = this.me().id; p.void_reason = note;
    this.admin('payment_voided', id, note); this.commit();
  }
  async setPlan(centerId: string, plan: CenterPlan, fee: number, reason: string) {
    this.sync(); this.need('admin');
    const c = this.db.centers.find((x) => x.id === centerId);
    if (!c) throw new Error('Center not found');
    if (!(fee >= 0 && fee <= MAX_PRICE)) throw new Error('Enter a fee from 0 to 1,000,000');
    if (c.plan === plan && c.monthly_fee_egp === fee) throw new Error('Pick another plan or fee');
    const note = `${c.plan} ${c.monthly_fee_egp} to ${plan} ${fee}: ${reasonToSave(reason, true)}`;
    c.plan = plan; c.monthly_fee_egp = fee; this.admin('plan_changed', c.id, note); this.commit();
  }
  async setSupport({ whatsapp, phone }: { whatsapp: string; phone: string }) {
    this.sync(); this.need('admin');
    const s = this.db.settings!, old = { whatsapp: s.support_whatsapp, phone: s.support_phone ?? null };
    const next = { whatsapp: whatsapp.trim() ? mobileToSave(whatsapp, old.whatsapp) : null, phone: phone.trim() ? callToSave(phone, old.phone) : null };
    const note = ([['WhatsApp', 'whatsapp'], ['calls', 'phone']] as const).filter(([, k]) => old[k] !== next[k]).map(([word, k]) => `${word} ${old[k] ?? 'none'} to ${next[k] ?? 'none'}`).join(', ');
    if (!note) return;
    this.db.settings = { support_whatsapp: next.whatsapp, support_phone: next.phone }; this.admin('support_changed', '00000000-0000-0000-0000-000000000000', note); this.commit();
  }
  async blockedVisits(centerId: string) {
    this.sync(); this.need('admin');
    return this.db.bookings.filter((b) => b.center_id === centerId && this.db.centers.some((c) => c.id === centerId && (isBlocked(b, c) || c.closed_at))).map((b) => this.full(b)).filter((b) => !b.hidden).sort((a, b) => a.day.localeCompare(b.day));
  }
  async findCustomer(mobile: string) {
    this.sync(); this.need('admin');
    const typed = normalizeMobile(mobile);
    // The 02 0000 numbers of the demo people are not mobiles, so here their whole number is fine too. In live mode only a mobile is.
    const same = (phone: string | null) => !!phone && (typed ? normalizeMobile(phone) === typed : cleanNumber(phone) === cleanNumber(mobile));
    const found = this.db.profiles.filter((p) => p.role === 'customer' && same(p.phone));
    if (!typed && !found.length) throw new Error('Enter an Egyptian mobile number, like 010 1234 5678');
    return found.map((p) => ({ id: p.id, full_name: p.full_name, phone: p.phone, no_show_count: noShowsNow(p.no_show_count, p.last_no_show_at), last_no_show_at: p.last_no_show_at ?? null }));
  }
  async clearNoShows(customerId: string, reason: string) {
    this.sync(); this.need('admin');
    const p = this.db.profiles.find((x) => x.id === customerId && x.role === 'customer');
    if (!p) throw new Error('Customer not found');
    if (!noShowsNow(p.no_show_count, p.last_no_show_at)) throw new Error('This customer has no missed visits');
    const note = reasonToSave(reason, true);
    p.no_show_count = 0; p.last_no_show_at = null; this.admin('no_shows_cleared', p.id, note); this.commit();
  }
  async allReviews(centerId: string) {
    this.sync(); this.need('admin');
    return this.db.reviews.filter((r) => r.center_id === centerId).map(({ customer_id: _c, booking_id: _b, ...shown }) => shown).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async hideReview(id: string, hidden: boolean, reason?: string) {
    this.sync(); this.need('admin');
    const r = this.db.reviews.find((x) => x.id === id);
    if (!r) throw new Error('Review not found');
    const note = reasonToSave(reason, hidden);
    if (!!r.hidden_at === hidden) throw new Error('This review was already changed');
    r.hidden_at = hidden ? new Date().toISOString() : null;
    this.rate(r.center_id); this.admin(hidden ? 'review_hidden' : 'review_shown', id, note); this.commit();
  }
  async platformStats() {
    this.sync();
    this.need('admin');
    const b = this.db.bookings;
    return { centers: this.db.centers.filter((c) => c.status === 'approved').length,
      customers: this.db.profiles.filter((p) => p.role === 'customer').length, bookings: b.length,
      completed: b.filter((x) => x.status === 'completed').length, noShows: b.filter((x) => x.status === 'no_show').length };
  }
}

const tooLong = (text: string | null | undefined, max?: number) => { const err = textError(text, max); if (err) throw new Error(err); };

/** Null only when none is needed. */
function reasonToSave(text: string | undefined, needed: boolean) {
  const reason = text?.trim() || null;
  if (needed && !reason) throw new Error('Write a reason');
  tooLong(reason);
  return reason;
}
/** What everyone may read of a center. */
const open = ({ plan: _p, trial_ends_on: _t, monthly_fee_egp: _f, ...c }: StoredCenter): PublicCenter => c;

const seatKey = (area: Area) => `sala7ny-demo-session-${area}`;

function strip(p: DB['profiles'][number]): Profile {
  const { password: _pw, ...rest } = p;
  return rest;
}

export const brandName = (id: number) => brandById(id)?.name ?? '';

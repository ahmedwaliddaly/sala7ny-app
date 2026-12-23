// Demo store: same rules as the Supabase functions, kept in the browser.
import {
  addDays, brandById, carBrandId, completionError, hasOpenBooking, isActive, isClosed, mobileToSave, modelById, nameToSave, slotError, today, uid, weekday, windowEnded, normalizeMobile,
} from '../logic';
import type {
  Booking, BookingFull, BookingStatus, Capacity, Center, Profile, Role, Win,
} from '../types';
import { buildSeed, type DB } from './seed';
import type { Product } from '../product';
import type { Store } from './types';

/** Raise the version when the seed or its shape changes: browsers with older data start again from the seed. */
const KEY = 'sala7ny-demo-v2';
type Listener = () => void;

/**
 * Tabs share one copy of the data in localStorage, so every public method starts with sync().
 * No method awaits between sync() and commit(), so read, change and save happen in one step.
 */
export class LocalStore implements Store {
  mode = 'demo' as const;
  private db!: DB;
  private session: string | null = null;
  private memoryOnly = false; // storage is blocked or full: keep working in this tab
  private sessionKey: string;
  private listeners = new Set<Listener>();

  /** Each product keeps its own signed-in user, so both can stay open side by side. */
  constructor(product: Product) {
    this.sessionKey = `sala7ny-demo-session-${product}`;
    this.sync();
    if (typeof window !== 'undefined') {
      // Fires only for changes made by other tabs. key is null when storage was cleared.
      window.addEventListener('storage', (e) => { if (e.key === null || e.key === KEY || e.key === this.sessionKey) this.emit(); });
    }
  }

  subscribe(fn: Listener) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { this.listeners.forEach((l) => l()); }

  /** Loads the latest data. The first tab to open saves the seed so every tab starts from the same one. */
  private sync() {
    if (!this.memoryOnly) {
      let raw: string | null = null;
      try {
        raw = localStorage.getItem(KEY);
        this.session = localStorage.getItem(this.sessionKey);
      } catch { this.memoryOnly = true; }
      try { this.db = raw ? JSON.parse(raw) as DB : buildSeed(); } catch { this.db = buildSeed(); raw = null; }
      if (!raw) this.save();
    }
    if (this.expire()) this.save();
  }
  private save() {
    if (this.memoryOnly) return;
    try { localStorage.setItem(KEY, JSON.stringify(this.db)); } catch { this.memoryOnly = true; }
  }
  private commit() { this.save(); this.emit(); }
  private setSession(id: string | null) {
    this.session = id;
    if (!this.memoryOnly) {
      try { if (id) localStorage.setItem(this.sessionKey, id); else localStorage.removeItem(this.sessionKey); } catch { this.memoryOnly = true; }
    }
  }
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
  private log(bookingId: string, status: BookingStatus, note: string | null, actor: Role) {
    this.db.events.push({ id: uid(), booking_id: bookingId, status, note, actor, created_at: new Date().toISOString() });
  }
  /** Returns true only if something expired, so tabs don't keep waking each other. */
  private expire() {
    const now = Date.now();
    let changed = false;
    for (const b of this.db.bookings) {
      if (b.status === 'requested' && !b.proposed_day && b.expires_at && new Date(b.expires_at).getTime() < now) {
        b.status = 'expired';
        this.log(b.id, 'expired', 'Center did not respond in time', 'admin');
        changed = true;
      }
    }
    return changed;
  }
  private full(b: Booking): BookingFull {
    const d = this.db;
    const cust = d.profiles.find((p) => p.id === b.customer_id) ?? null;
    return {
      ...b,
      events: d.events.filter((e) => e.booking_id === b.id).sort((x, y) => x.created_at.localeCompare(y.created_at)),
      extras: d.extras.filter((e) => e.booking_id === b.id),
      car: d.cars.find((c) => c.id === b.car_id) ?? null,
      center: d.centers.find((c) => c.id === b.center_id) ?? null,
      pkg: d.packages.find((p) => p.id === b.package_id) ?? null,
      customer: cust ? strip(cust) : null,
      reviewed: d.reviews.some((r) => r.booking_id === b.id),
    };
  }

  // ---------- Session ----------
  async currentUser() {
    this.sync();
    const p = this.db.profiles.find((x) => x.id === this.session);
    return p ? strip(p) : null;
  }
  async signIn(email: string, password: string) {
    this.sync();
    const p = this.db.profiles.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
    if (!p || p.password !== password) throw new Error('Email or password is wrong');
    this.setSession(p.id); this.commit();
  }
  async signUp(i: { email: string; password: string; full_name: string; phone: string; role: 'customer' | 'center' }) {
    this.sync();
    if (this.db.profiles.some((x) => x.email.toLowerCase() === i.email.toLowerCase())) throw new Error('An account with this email already exists');
    const full_name = nameToSave(i.full_name), phone = mobileToSave(i.phone);
    const id = uid();
    this.db.profiles.push({ id, email: i.email, password: i.password, full_name, phone, role: i.role, no_show_count: 0 });
    this.setSession(id); this.commit();
  }
  async signOut() { this.sync(); this.setSession(null); this.commit(); }
  personas() {
    return [
      { id: 'u-ahmed', label: 'Ahmed – car owner', detail: 'Audi A3 + Skoda Octavia, one service overdue', role: 'customer' as const },
      { id: 'u-omar', label: 'Omar – car owner', detail: 'Golf in service now, extra work waiting for approval', role: 'customer' as const },
      { id: 'u-sara', label: 'Sara – car owner', detail: 'Tiguan + Peugeot 3008, two open requests', role: 'customer' as const },
      { id: 'u-elite', label: 'Elite VAG Service – center', detail: 'Nasr City, VW Group specialist', role: 'center' as const },
      { id: 'u-franco', label: 'Franco Mecano – center', detail: 'Nasr City, French cars', role: 'center' as const },
      { id: 'u-admin', label: 'Sala7ny team – admin', detail: 'Approve centers, platform numbers', role: 'admin' as const },
    ];
  }
  async signInAs(id: string) { this.sync(); this.setSession(id); this.commit(); }
  async updateProfile(patch: Partial<Pick<Profile, 'full_name' | 'phone'>>) {
    this.sync();
    const me = this.me();
    if (patch.full_name !== undefined) me.full_name = nameToSave(patch.full_name);
    if (patch.phone != null) me.phone = mobileToSave(patch.phone, me.phone);
    this.commit();
  }
  async resetDemo() { this.sync(); this.db = buildSeed(); this.commit(); }

  // ---------- Centers ----------
  async listCenters(f?: { brandId?: number; area?: string }) {
    this.sync();
    return this.db.centers.filter((c) => c.status === 'approved'
      && (!f?.brandId || c.brand_ids.includes(f.brandId))
      && (!f?.area || c.area === f.area));
  }
  async getCenter(id: string) { this.sync(); return this.db.centers.find((c) => c.id === id) ?? null; }
  async myCenter() {
    this.sync();
    const me = this.db.profiles.find((x) => x.id === this.session);
    return me ? this.db.centers.find((c) => c.owner_id === me.id) ?? null : null;
  }
  async saveCenter(c: Partial<Center> & { name: string; area: string; address: string; phone: string }) {
    this.sync();
    const me = this.need('center');
    const existing = c.id ? this.ownCenter(c.id) : null;
    c = { ...c, name: nameToSave(c.name) };
    // The main phone may be a landline. WhatsApp has to be a mobile.
    if (c.whatsapp) c.whatsapp = mobileToSave(c.whatsapp, existing?.whatsapp);
    if (existing) {
      const { status: _s, plan: _p, trial_ends_at: _t, owner_id: _o, rating_avg: _r, rating_count: _rc, ...safe } = c;
      Object.assign(existing, safe);
      this.commit(); return existing;
    }
    const T = today();
    const created: Center = {
      id: uid(), owner_id: me.id, name: c.name, name_ar: c.name_ar ?? null, area: c.area, address: c.address,
      lat: c.lat ?? null, lng: c.lng ?? null, phone: c.phone, whatsapp: c.whatsapp ?? normalizeMobile(c.phone),
      opens_at: c.opens_at ?? '09:00', closes_at: c.closes_at ?? '19:00', closed_days: c.closed_days ?? [5],
      response_hours: c.response_hours ?? 2, status: 'pending', plan: 'trial',
      trial_ends_at: addDays(T, 90),
      monthly_fee_egp: 800, rating_avg: 0, rating_count: 0, brand_ids: c.brand_ids ?? [], created_at: new Date().toISOString(),
    };
    this.db.centers.push(created);
    for (let d = 0; d < 7; d++) for (const w of ['morning', 'afternoon', 'dropoff'] as Win[]) {
      this.db.windows.push({ center_id: created.id, weekday: d, win: w, slots: created.closed_days.includes(d) ? 0 : w === 'dropoff' ? 2 : 3 });
    }
    this.commit(); return created;
  }
  async setCenterBrands(centerId: string, ids: number[]) { this.sync(); this.ownCenter(centerId).brand_ids = ids; this.commit(); }
  async centerReviews(centerId: string) {
    this.sync();
    return this.db.reviews.filter((r) => r.center_id === centerId)
      .map((r) => ({ ...r, customer_name: this.db.profiles.find((p) => p.id === r.customer_id)?.full_name.split(' ')[0] }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  // ---------- Packages ----------
  async listPackages(centerId: string) {
    this.sync();
    return this.db.packages.filter((p) => p.center_id === centerId)
      .map((p) => ({ ...p, prices: this.db.prices.filter((x) => x.package_id === p.id) }));
  }
  async savePackage(p: Parameters<Store['savePackage']>[0]) {
    this.sync();
    this.ownCenter(p.center_id);
    p = { ...p, name: nameToSave(p.name) };
    const ex = p.id ? this.db.packages.find((x) => x.id === p.id) : null;
    if (ex) { Object.assign(ex, p); this.commit(); return ex; }
    const n = { name_ar: null, kind: 'other' as const, description: null, duration_min: 60, active: true, ...p, id: uid() };
    this.db.packages.push(n); this.commit(); return n;
  }
  async deletePackage(id: string) {
    this.sync();
    const p = this.db.packages.find((x) => x.id === id); if (!p) return;
    this.ownCenter(p.center_id);
    this.db.packages = this.db.packages.filter((x) => x.id !== id);
    this.db.prices = this.db.prices.filter((x) => x.package_id !== id);
    this.commit();
  }
  async savePrice(pr: Parameters<Store['savePrice']>[0]) {
    this.sync();
    const p = this.db.packages.find((x) => x.id === pr.package_id); if (!p) throw new Error('Service not found');
    this.ownCenter(p.center_id);
    if (pr.price_egp <= 0) throw new Error('Enter a price above 0');
    const ex = this.db.prices.find((x) => x.package_id === pr.package_id && x.car_model_id === pr.car_model_id);
    const updated_at = new Date().toISOString();
    if (ex) Object.assign(ex, pr, { updated_at }); else this.db.prices.push({ ...pr, updated_at });
    this.commit();
  }
  async deletePrice(packageId: string, modelId: number) {
    this.sync();
    const p = this.db.packages.find((x) => x.id === packageId); if (!p) return;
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
    if (ex) ex.slots = Math.max(0, w.slots); else this.db.windows.push(w);
    this.commit();
  }
  /** exceptId: the booking being moved, which must not count itself. */
  capacitySync(centerId: string, day: string, win: Win, exceptId?: string): Capacity {
    const c = this.db.centers.find((x) => x.id === centerId);
    if (!c || isClosed(c, day) || this.db.blocks.some((b) => b.center_id === centerId && b.day === day && b.win === null)) return { total: 0, used: 0, free: 0 };
    const total = this.db.windows.find((w) => w.center_id === centerId && w.weekday === weekday(day) && w.win === win)?.slots ?? 0;
    const used = this.db.bookings.filter((b) => b.center_id === centerId && b.day === day && b.win === win && b.id !== exceptId && isActive(b.status)).length
      + this.db.blocks.filter((b) => b.center_id === centerId && b.day === day && b.win === win).reduce((s, b) => s + b.slots, 0);
    return { total, used, free: Math.max(total - used, 0) };
  }
  async capacity(centerId: string, day: string, win: Win) { this.sync(); return this.capacitySync(centerId, day, win); }
  async listBlocks(centerId: string, from: string, to: string) {
    this.sync();
    return this.db.blocks.filter((b) => b.center_id === centerId && b.day >= from && b.day <= to);
  }
  async addBlock(b: Parameters<Store['addBlock']>[0]) { this.sync(); this.ownCenter(b.center_id); this.db.blocks.push({ ...b, id: uid() }); this.commit(); }
  async removeBlock(id: string) {
    this.sync();
    const b = this.db.blocks.find((x) => x.id === id); if (!b) return;
    this.ownCenter(b.center_id); this.db.blocks = this.db.blocks.filter((x) => x.id !== id); this.commit();
  }

  // ---------- Cars ----------
  async myCars() { this.sync(); const me = this.me(); return this.db.cars.filter((c) => c.owner_id === me.id); }
  async saveCar(c: Parameters<Store['saveCar']>[0]) {
    this.sync();
    const me = this.me();
    if (!modelById(c.car_model_id)) throw new Error('Pick a model from the list');
    const ex = c.id ? this.db.cars.find((x) => x.id === c.id && x.owner_id === me.id) : null;
    if (ex) { Object.assign(ex, c); this.commit(); return ex; }
    const n = { plate: null, current_mileage: 0, nickname: null, ...c, id: uid(), owner_id: me.id };
    this.db.cars.push(n); this.commit(); return n;
  }
  async deleteCar(id: string) {
    this.sync();
    const me = this.me();
    if (this.db.bookings.some((b) => b.car_id === id && isActive(b.status))) {
      throw new Error('This car has an open booking. Cancel it first');
    }
    this.db.cars = this.db.cars.filter((c) => !(c.id === id && c.owner_id === me.id)); this.commit();
  }
  async carRecords(ids: string[]) { this.sync(); return this.db.records.filter((r) => ids.includes(r.car_id)); }
  async addManualRecord(r: Parameters<Store['addManualRecord']>[0]) {
    this.sync();
    const me = this.me();
    if (!this.db.cars.some((c) => c.id === r.car_id && c.owner_id === me.id)) throw new Error('Not your car');
    this.db.records.push({ ...r, id: uid(), verified: false, booking_id: null, center_id: null });
    this.commit();
  }

  // ---------- Bookings: customer ----------
  async createBooking(nb: Parameters<Store['createBooking']>[0]) {
    this.sync();
    const me = this.need('customer');
    const car = this.db.cars.find((c) => c.id === nb.car_id && c.owner_id === me.id);
    if (!car) throw new Error('This car is not in your garage');
    const center = this.db.centers.find((c) => c.id === nb.center_id && c.status === 'approved');
    if (!center) throw new Error('This center is not taking bookings');
    if (!center.brand_ids.includes(carBrandId(car))) throw new Error('This center does not service your car brand');
    const price = this.db.prices.find((p) => p.package_id === nb.package_id && p.car_model_id === car.car_model_id);
    if (!price) throw new Error('No price for this service on your car model yet');
    this.checkSlot(center, nb);
    if (hasOpenBooking(this.db.bookings, car.id, nb)) throw new Error('This car already has an open booking at that time');
    if (me.no_show_count >= 3) throw new Error('Booking is paused after 3 missed visits. Contact support to continue');
    const id = 'b-' + uid().slice(0, 8);
    const now = new Date();
    this.db.bookings.push({
      id, customer_id: me.id, car_id: car.id, center_id: center.id, package_id: nb.package_id, day: nb.day, win: nb.win,
      status: 'requested', quoted_price_egp: price.price_egp, final_price_egp: null, customer_notes: nb.notes || null,
      center_note: null, proposed_day: null, proposed_win: null,
      expires_at: new Date(now.getTime() + center.response_hours * 3600000).toISOString(),
      customer_confirmed: false, mileage_at_service: null, created_at: now.toISOString(), updated_at: now.toISOString(),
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
  private checkSlot(center: Center, slot: { day: string; win: Win }, exceptId?: string) {
    const err = slotError(slot, center, this.capacitySync(center.id, slot.day, slot.win, exceptId).free);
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
    if (!['requested', 'confirmed'].includes(b.status)) throw new Error('This booking can no longer be cancelled');
    b.status = 'cancelled'; b.updated_at = new Date().toISOString();
    this.log(id, 'cancelled', reason ?? null, 'customer'); this.commit();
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
    this.checkSlot(this.db.centers.find((c) => c.id === b.center_id)!, slot, b.id);
    if (hasOpenBooking(this.db.bookings, b.car_id, slot, b.id)) throw new Error('This car already has an open booking at that time');
    b.day = b.proposed_day; b.win = b.proposed_win; b.proposed_day = null; b.proposed_win = null;
    b.status = 'confirmed'; b.expires_at = null;
    this.log(id, 'confirmed', 'Customer accepted the new time', 'customer'); this.commit();
  }
  async decideExtra(extraId: string, approve: boolean) {
    this.sync();
    const x = this.db.extras.find((e) => e.id === extraId);
    if (!x) throw new Error('Request not found');
    this.mine(x.booking_id);
    if (x.status !== 'pending') throw new Error('This request was already answered');
    x.status = approve ? 'approved' : 'declined'; x.decided_at = new Date().toISOString(); this.commit();
  }
  async addReview(bookingId: string, rating: number, comment?: string) {
    this.sync();
    const b = this.mine(bookingId);
    if (b.status !== 'completed') throw new Error('You can review a center after a completed visit');
    const ex = this.db.reviews.find((r) => r.booking_id === bookingId);
    if (ex) { ex.rating = rating; ex.comment = comment ?? null; }
    else this.db.reviews.push({ id: uid(), booking_id: bookingId, center_id: b.center_id, customer_id: b.customer_id, rating, comment: comment ?? null, created_at: new Date().toISOString() });
    const c = this.db.centers.find((x) => x.id === b.center_id)!;
    const rs = this.db.reviews.filter((r) => r.center_id === c.id);
    c.rating_count = rs.length; c.rating_avg = Math.round((rs.reduce((s, r) => s + r.rating, 0) / rs.length) * 10) / 10;
    this.commit();
  }

  // ---------- Bookings: center ----------
  async centerBookings(centerId: string, from?: string, to?: string) {
    this.sync();
    this.ownCenter(centerId);
    return this.db.bookings.filter((b) => b.center_id === centerId && (!from || b.day >= from) && (!to || b.day <= to))
      .map((b) => this.full(b)).sort((a, b) => a.day.localeCompare(b.day));
  }
  private theirs(id: string) {
    const b = this.db.bookings.find((x) => x.id === id);
    if (!b) throw new Error('Booking not found');
    this.ownCenter(b.center_id);
    return b;
  }
  async centerRespond(id: string, action: 'accept' | 'reject' | 'propose', day?: string, win?: Win, note?: string) {
    this.sync();
    const b = this.theirs(id);
    if (b.status !== 'requested') throw new Error('This request was already answered or expired');
    if (action === 'accept') { b.status = 'confirmed'; b.expires_at = null; b.center_note = note ?? null; this.log(id, 'confirmed', note ?? null, 'center'); }
    else if (action === 'reject') { b.status = 'rejected'; b.center_note = note ?? null; this.log(id, 'rejected', note ?? null, 'center'); }
    else {
      if (!day || !win) throw new Error('Pick the new day and window');
      this.checkSlot(this.ownCenter(b.center_id), { day, win }, b.id);
      b.proposed_day = day; b.proposed_win = win; b.center_note = note ?? null; b.expires_at = null;
      this.log(id, 'requested', note || 'Center suggested another time', 'center');
    }
    b.updated_at = new Date().toISOString(); this.commit();
  }
  async advanceBooking(id: string, status: 'arrived' | 'in_progress' | 'no_show', note?: string) {
    this.sync();
    const b = this.theirs(id);
    const ok = (b.status === 'confirmed' && (status === 'arrived' || status === 'no_show')) || (b.status === 'arrived' && status === 'in_progress');
    if (!ok) throw new Error(`Cannot move a ${b.status} booking to ${status}`);
    if (status === 'no_show' && !windowEnded(b, this.ownCenter(b.center_id))) throw new Error('You can mark a no-show after the visit time has ended');
    b.status = status; b.updated_at = new Date().toISOString();
    this.log(id, status, note ?? null, 'center');
    if (status === 'no_show') {
      const p = this.db.profiles.find((x) => x.id === b.customer_id); if (p) p.no_show_count += 1;
    }
    this.commit();
  }
  async requestExtra(bookingId: string, description: string, price: number) {
    this.sync();
    const b = this.theirs(bookingId);
    if (!['arrived', 'in_progress'].includes(b.status)) throw new Error('Booking not in service');
    if (!description.trim() || price <= 0) throw new Error('Describe the work and enter a price');
    this.db.extras.push({ id: uid(), booking_id: bookingId, description, price_egp: price, status: 'pending', created_at: new Date().toISOString(), decided_at: null });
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
    b.status = 'completed'; b.final_price_egp = i.final_price; b.mileage_at_service = i.mileage; b.center_note = i.note ?? b.center_note;
    b.updated_at = new Date().toISOString();
    this.log(id, 'completed', i.note ?? null, 'center');
    const pkg = this.db.packages.find((p) => p.id === b.package_id);
    this.db.records.push({ id: uid(), car_id: b.car_id, booking_id: b.id, center_id: b.center_id, title: pkg?.name ?? 'Service',
      service_date: today(), mileage: i.mileage, price_egp: i.final_price, next_service_date: i.next_date, next_service_km: i.next_km,
      verified: true, notes: i.note ?? null });
    // A lower reading only gets here once the center confirmed it, so it replaces a mistyped higher one.
    if (car) car.current_mileage = i.mileage;
    this.commit();
  }
  async centerCustomers(centerId: string) {
    this.sync();
    this.ownCenter(centerId);
    const bs = this.db.bookings.filter((b) => b.center_id === centerId);
    const ids = [...new Set(bs.map((b) => b.customer_id))];
    return ids.map((id) => {
      const p = strip(this.db.profiles.find((x) => x.id === id)!);
      const mine = bs.filter((b) => b.customer_id === id && b.status === 'completed');
      return { ...p, visits: mine.length, spent: mine.reduce((s, b) => s + (b.final_price_egp ?? 0), 0),
        last_visit: mine.map((b) => b.day).sort().pop() ?? null };
    });
  }

  // ---------- Admin ----------
  async allCenters() { this.sync(); this.need('admin'); const o = { pending: 0, approved: 1, suspended: 2, rejected: 3 }; return [...this.db.centers].sort((a, b) => o[a.status] - o[b.status] || b.created_at.localeCompare(a.created_at)); }
  async setCenterStatus(id: string, status: Center['status']) {
    this.sync();
    this.need('admin');
    const c = this.db.centers.find((x) => x.id === id); if (c) c.status = status; this.commit();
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

function strip(p: DB['profiles'][number]): Profile {
  const { password: _pw, ...rest } = p;
  return rest;
}

export const brandName = (id: number) => brandById(id)?.name ?? '';

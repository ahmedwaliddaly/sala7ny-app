// Real backend: Supabase (Postgres + Auth). Booking rules run in SQL functions (see supabase/migrations).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  Booking, BookingFull, Capacity, Car, Center, Profile, Review, ServicePackage, Win,
} from '../types';
import type { Store } from './types';

type Listener = () => void;
type Row = Record<string, unknown>;

const BOOKING_SELECT = `*, events:booking_events(*), extras:extra_work(*), car:cars(*),
  center:centers(*, center_brands(brand_id)), pkg:service_packages(*), customer:profiles(*), review:reviews(id)`;

function toCenter(r: Row): Center {
  const brands = (r.center_brands as { brand_id: number }[] | undefined) ?? [];
  const { center_brands: _cb, ...rest } = r;
  return {
    ...(rest as unknown as Center),
    opens_at: String(r.opens_at ?? '09:00').slice(0, 5),
    closes_at: String(r.closes_at ?? '19:00').slice(0, 5),
    rating_avg: Number(r.rating_avg ?? 0),
    brand_ids: brands.map((b) => b.brand_id),
  };
}

function toBooking(r: Row): BookingFull {
  const { events, extras, car, center, pkg, customer, review, ...b } = r as Row & {
    events: BookingFull['events']; extras: BookingFull['extras']; car: Car | null; center: Row | null;
    pkg: ServicePackage | null; customer: Profile | null; review: { id: string }[] | { id: string } | null;
  };
  return {
    ...(b as unknown as Booking),
    events: [...(events ?? [])].sort((x, y) => x.created_at.localeCompare(y.created_at)),
    extras: extras ?? [],
    car, pkg, customer,
    center: center ? toCenter(center) : null,
    reviewed: Array.isArray(review) ? review.length > 0 : !!review,
  };
}

export class SupabaseStore implements Store {
  mode = 'supabase' as const;
  private sb: SupabaseClient;
  private listeners = new Set<Listener>();

  constructor(url: string, key: string) {
    this.sb = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
    this.sb.auth.onAuthStateChange(() => this.emit());
  }
  subscribe(fn: Listener) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { this.listeners.forEach((l) => l()); }
  private async uidOrThrow() {
    const { data } = await this.sb.auth.getUser();
    if (!data.user) throw new Error('Sign in first');
    return data.user.id;
  }
  private check<T>(res: { data: T; error: { message: string } | null }): T {
    if (res.error) throw new Error(res.error.message);
    return res.data;
  }
  private async rpc(fn: string, args: Row) {
    const { error } = await this.sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    this.emit();
  }

  // ---------- Session ----------
  async currentUser() {
    const { data } = await this.sb.auth.getUser();
    if (!data.user) return null;
    const { data: p } = await this.sb.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
    return p ? ({ ...(p as Profile), email: data.user.email }) : null;
  }
  async signIn(email: string, password: string) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Email or password is wrong' : error.message);
    this.emit();
  }
  async signUp(i: { email: string; password: string; full_name: string; phone: string; role: 'customer' | 'center' }) {
    const { error } = await this.sb.auth.signUp({
      email: i.email, password: i.password,
      options: { data: { full_name: i.full_name, phone: i.phone, role: i.role } },
    });
    if (error) throw new Error(error.message);
    this.emit();
  }
  async signOut() { await this.sb.auth.signOut(); this.emit(); }
  personas() { return []; }
  async signInAs() { throw new Error('Demo accounts are only available in demo mode'); }
  async updateProfile(patch: Partial<Pick<Profile, 'full_name' | 'phone'>>) {
    const id = await this.uidOrThrow();
    this.check(await this.sb.from('profiles').update(patch).eq('id', id));
    this.emit();
  }
  async resetDemo() { /* not available on a real database */ }

  // ---------- Centers ----------
  async listCenters(f?: { brandId?: number; area?: string }) {
    let q = this.sb.from('centers').select('*, center_brands!inner(brand_id)').eq('status', 'approved');
    if (f?.area) q = q.eq('area', f.area);
    if (f?.brandId) q = q.eq('center_brands.brand_id', f.brandId);
    const rows = this.check(await q) as Row[];
    // !inner + filter returns only the matched brand; reload full brand lists
    const ids = rows.map((r) => r.id as string);
    if (!ids.length) return [];
    const all = this.check(await this.sb.from('centers').select('*, center_brands(brand_id)').in('id', ids)) as Row[];
    return all.map(toCenter);
  }
  async getCenter(id: string) {
    const r = this.check(await this.sb.from('centers').select('*, center_brands(brand_id)').eq('id', id).maybeSingle()) as Row | null;
    return r ? toCenter(r) : null;
  }
  async myCenter() {
    const { data } = await this.sb.auth.getUser();
    if (!data.user) return null;
    const r = this.check(await this.sb.from('centers').select('*, center_brands(brand_id)').eq('owner_id', data.user.id).maybeSingle()) as Row | null;
    return r ? toCenter(r) : null;
  }
  async saveCenter(c: Partial<Center> & { name: string; area: string; address: string; phone: string }) {
    const owner = await this.uidOrThrow();
    const { brand_ids, rating_avg: _a, rating_count: _b, status: _s, plan: _p, trial_ends_at: _t, created_at: _c, ...fields } = c;
    let id = c.id;
    if (id) {
      this.check(await this.sb.from('centers').update(fields).eq('id', id));
    } else {
      const r = this.check(await this.sb.from('centers').insert({ ...fields, owner_id: owner }).select('id').single()) as { id: string };
      id = r.id;
      const rows = [];
      for (let d = 0; d < 7; d++) for (const w of ['morning', 'afternoon', 'dropoff']) {
        rows.push({ center_id: id, weekday: d, win: w, slots: (c.closed_days ?? [5]).includes(d) ? 0 : w === 'dropoff' ? 2 : 3 });
      }
      this.check(await this.sb.from('capacity_windows').insert(rows));
    }
    if (brand_ids) await this.setCenterBrands(id!, brand_ids);
    this.emit();
    return (await this.getCenter(id!))!;
  }
  async setCenterBrands(centerId: string, ids: number[]) {
    this.check(await this.sb.from('center_brands').delete().eq('center_id', centerId));
    if (ids.length) this.check(await this.sb.from('center_brands').insert(ids.map((brand_id) => ({ center_id: centerId, brand_id }))));
    this.emit();
  }
  async centerReviews(centerId: string) {
    const rows = this.check(await this.sb.from('reviews').select('*').eq('center_id', centerId).order('created_at', { ascending: false })) as Review[];
    return rows;
  }

  // ---------- Packages ----------
  async listPackages(centerId: string) {
    const rows = this.check(await this.sb.from('service_packages').select('*, prices:package_prices(*)').eq('center_id', centerId)) as Row[];
    return rows.map((r) => ({ ...(r as unknown as ServicePackage), prices: (r.prices as never[]) ?? [] }));
  }
  async savePackage(p: Parameters<Store['savePackage']>[0]) {
    const r = this.check(await this.sb.from('service_packages').upsert(p).select('*').single()) as ServicePackage;
    this.emit(); return r;
  }
  async deletePackage(id: string) { this.check(await this.sb.from('service_packages').delete().eq('id', id)); this.emit(); }
  async savePrice(p: Parameters<Store['savePrice']>[0]) {
    this.check(await this.sb.from('package_prices').upsert({ ...p, updated_at: new Date().toISOString() }));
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
  async capacity(centerId: string, day: string, win: Win): Promise<Capacity> {
    const { data, error } = await this.sb.rpc('window_capacity', { p_center: centerId, p_day: day, p_win: win });
    if (error) throw new Error(error.message);
    const r = (Array.isArray(data) ? data[0] : data) as Capacity | undefined;
    return r ?? { total: 0, used: 0, free: 0 };
  }
  async listBlocks(centerId: string, from: string, to: string) {
    return this.check(await this.sb.from('capacity_blocks').select('*').eq('center_id', centerId).gte('day', from).lte('day', to)) as never[];
  }
  async addBlock(b: Parameters<Store['addBlock']>[0]) { this.check(await this.sb.from('capacity_blocks').insert(b)); this.emit(); }
  async removeBlock(id: string) { this.check(await this.sb.from('capacity_blocks').delete().eq('id', id)); this.emit(); }

  // ---------- Cars ----------
  async myCars() {
    const id = await this.uidOrThrow();
    return this.check(await this.sb.from('cars').select('*').eq('owner_id', id).order('created_at')) as Car[];
  }
  async saveCar(c: Parameters<Store['saveCar']>[0]) {
    const owner_id = await this.uidOrThrow();
    const r = this.check(await this.sb.from('cars').upsert({ ...c, owner_id }).select('*').single()) as Car;
    this.emit(); return r;
  }
  async deleteCar(id: string) { this.check(await this.sb.from('cars').delete().eq('id', id)); this.emit(); }
  async carRecords(ids: string[]) {
    if (!ids.length) return [];
    return this.check(await this.sb.from('service_records').select('*').in('car_id', ids)) as never[];
  }
  async addManualRecord(r: Parameters<Store['addManualRecord']>[0]) {
    this.check(await this.sb.from('service_records').insert({ ...r, verified: false })); this.emit();
  }

  // ---------- Bookings ----------
  async createBooking(b: Parameters<Store['createBooking']>[0]) {
    const { data, error } = await this.sb.rpc('create_booking', {
      p_car: b.car_id, p_center: b.center_id, p_package: b.package_id, p_day: b.day, p_win: b.win, p_notes: b.notes ?? null,
    });
    if (error) throw new Error(error.message);
    this.emit(); return data as string;
  }
  async myBookings() {
    const id = await this.uidOrThrow();
    const rows = this.check(await this.sb.from('bookings').select(BOOKING_SELECT).eq('customer_id', id)
      .order('day', { ascending: false })) as Row[];
    return rows.map(toBooking);
  }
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

  async centerBookings(centerId: string, from?: string, to?: string) {
    let q = this.sb.from('bookings').select(BOOKING_SELECT).eq('center_id', centerId);
    if (from) q = q.gte('day', from);
    if (to) q = q.lte('day', to);
    const rows = this.check(await q.order('day')) as Row[];
    return rows.map(toBooking);
  }
  centerRespond = (id: string, action: 'accept' | 'reject' | 'propose', day?: string, win?: Win, note?: string) =>
    this.rpc('center_respond', { p_booking: id, p_action: action, p_day: day ?? null, p_win: win ?? null, p_note: note ?? null });
  advanceBooking = (id: string, status: 'arrived' | 'in_progress' | 'no_show', note?: string) =>
    this.rpc('advance_booking', { p_booking: id, p_status: status, p_note: note ?? null });
  requestExtra = (bookingId: string, description: string, price: number) =>
    this.rpc('request_extra_work', { p_booking: bookingId, p_description: description, p_price: price });
  completeBooking = (id: string, i: Parameters<Store['completeBooking']>[1]) =>
    this.rpc('complete_booking', { p_booking: id, p_final_price: i.final_price, p_mileage: i.mileage, p_next_date: i.next_date, p_next_km: i.next_km, p_note: i.note ?? null });

  async centerCustomers(centerId: string) {
    const bookings = await this.centerBookings(centerId);
    const map = new Map<string, Profile & { visits: number; spent: number; last_visit: string | null }>();
    for (const b of bookings) {
      if (!b.customer) continue;
      const e = map.get(b.customer_id) ?? { ...b.customer, visits: 0, spent: 0, last_visit: null };
      if (b.status === 'completed') {
        e.visits += 1; e.spent += b.final_price_egp ?? 0;
        if (!e.last_visit || b.day > e.last_visit) e.last_visit = b.day;
      }
      map.set(b.customer_id, e);
    }
    return [...map.values()];
  }

  // ---------- Admin ----------
  async allCenters() {
    const rows = this.check(await this.sb.from('centers').select('*, center_brands(brand_id)').order('status').order('created_at', { ascending: false })) as Row[];
    return rows.map(toCenter);
  }
  async setCenterStatus(id: string, status: Center['status']) {
    this.check(await this.sb.from('centers').update({ status }).eq('id', id)); this.emit();
  }
  async platformStats() {
    const head = { count: 'exact' as const, head: true };
    const [c, cu, b, co, ns] = await Promise.all([
      this.sb.from('centers').select('*', head).eq('status', 'approved'),
      this.sb.from('profiles').select('*', head).eq('role', 'customer'),
      this.sb.from('bookings').select('*', head),
      this.sb.from('bookings').select('*', head).eq('status', 'completed'),
      this.sb.from('bookings').select('*', head).eq('status', 'no_show'),
    ]);
    return { centers: c.count ?? 0, customers: cu.count ?? 0, bookings: b.count ?? 0, completed: co.count ?? 0, noShows: ns.count ?? 0 };
  }
}

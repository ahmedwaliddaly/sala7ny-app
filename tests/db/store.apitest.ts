// The live store itself (src/lib/store/supabase.ts), unchanged, against the real API layer.
// PGlite proves the rules. This proves that the store's own requests are allowed and mean what we think.
import fs from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { errorKey } from '../../src/lib/errors';
import { LEFT, readBack, readLink, type EmailLink } from '../../src/lib/link';
import type { Area } from '../../src/lib/product';
import { authKey, createLiveStore } from '../../src/lib/store/live';
import { SupabaseStore } from '../../src/lib/store/supabase';
import type { Store } from '../../src/lib/store/types';
import type { Win } from '../../src/lib/types';
import { PUBLIC_KEY, SECRET_KEY, startApi } from './api';
import { ADDRESS, NET } from './mail';
import { newSecret, totp, wrongCode } from './totp';
import { StandIn } from './provider';
import { handle } from '../../supabase/functions/send-messages/handler.ts';
import { CARS, CENTERS, GRANTS, PASSWORD, MODELS, PRICE, SERVICES, USERS } from './bench';

const DEMO_ONLY = ['mode', 'personas', 'signInAs', 'resetDemo', 'subscribe', 'who', 'providers'];
const EMAIL = { customerA: 'customer-a@test.local', customerB: 'customer-b@test.local', centerA: 'center-a@test.local', centerB: 'center-b@test.local', pendingCenter: 'pending@test.local', admin: 'admin@test.local' };

describe.each(GRANTS)('with the %s default grants', (grants) => {
  let api: Awaited<ReturnType<typeof startApi>>;
  let day: string;
  /** Every store function that gave a real answer at least once. */
  const worked = new Set<string>();
  const newStore = (area: Area = 'customer') => new Proxy(createLiveStore(api.url, PUBLIC_KEY, area === 'customer' ? 'customer' : 'website', () => area, ['google']), {
    get(target, key) {
      const value = Reflect.get(target, key) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const r = value(...args) as unknown;
        if (r instanceof Promise) return r.then((x) => { worked.add(String(key)); return x; });
        worked.add(String(key));
        return r;
      };
    },
  }) as Store;
  const as = async (who: keyof typeof EMAIL) => { const s = newStore(who === 'admin' ? 'admin' : who.startsWith('customer') ? 'customer' : 'center'); await s.signIn(EMAIL[who], PASSWORD); if (who === 'admin') await s.finishSecondStep!(totp(SECRET)); return s; };
  /** The phone of the admin. */
  const SECRET = newSecret();
  const free = async (s: Store, center: string, win: Win) => (await s.freeSpots(center, day, day))[day][win];
  let customer: Store, other: Store, center: Store, centerB: Store, admin: Store, visitor: Store;
  const row = async (sql: string, params: unknown[] = []) => (await api.owner.query(sql, params)).rows[0];

  beforeAll(async () => {
    api = await startApi(grants); await fetch(`${api.url}/auth/v1/_phone`, { method: 'POST', body: JSON.stringify({ email: EMAIL.admin, secret: SECRET }) });
    [customer, other, center, centerB, admin] = await Promise.all((['customerA', 'customerB', 'centerA', 'centerB', 'admin'] as const).map(as));
    visitor = newStore();
    ({ d: day } = await row(`select ((now() at time zone 'Africa/Cairo')::date + 7)::text d`));
  });
  afterAll(async () => { await api?.stop(); });
  afterEach(() => { if (api) { api.fault = null; api.lose = null; api.confirm = false; api.google = true; api.ago = 0; api.slow = false; } });

  it('the check file for the owner says OK on a real server, except for the two extensions', async () => {
    await api.owner.exec('set role owner');
    try { expect((await api.owner.query(fs.readFileSync('supabase/checks/after_migrations.sql', 'utf8'))).rows.filter((l) => l.Answer !== 'OK').map((l) => l['#'])).toEqual([13, 14]); } finally { await api.owner.exec('reset role'); }
  });

  it('sign up, sign in, profile, sign out', async () => {
    const s = newStore();
    expect(await s.currentUser()).toBeNull();
    await s.signUp({ email: 'new@test.local', password: PASSWORD, full_name: 'New person', phone: '01000000050', role: 'customer' });
    expect(await s.currentUser()).toMatchObject({ full_name: 'New person', phone: '01000000050', role: 'customer', no_show_count: 0, email: 'new@test.local' });
    await s.updateProfile({ full_name: 'Newer name' });
    expect(await s.currentUser()).toMatchObject({ full_name: 'Newer name', phone: '01000000050' });
    await s.signOut();
    expect(await s.currentUser()).toBeNull();
    await expect(s.signIn('new@test.local', 'wrong')).rejects.toThrow('Email or password is wrong');
    await expect(s.signUp({ email: 'new@test.local', password: PASSWORD, full_name: 'x', phone: 'x', role: 'customer' })).rejects.toThrow('User already registered');
  });

  it('a new center: create, edit, brands, services, prices, windows, blocks', async () => {
    const s = newStore();
    await s.signUp({ email: 'fresh@test.local', password: PASSWORD, full_name: 'Fresh owner', phone: '01000000051', role: 'center' });
    expect(await s.myCenter()).toBeNull();
    const made = await s.saveCenter({ name: 'Fresh', name_ar: null, area: 'Nozha', address: '1 St', lat: null, lng: null, phone: '01000000051', whatsapp: null, closed_days: [5], brand_ids: [1, 2], opens_at: '08:00', closes_at: '20:00', response_hours: 3 });
    expect(made).toMatchObject({ name: 'Fresh', status: 'pending', opens_at: '08:00', closed_days: [5], brand_ids: [1, 2], rating_count: 0 });
    expect(made).not.toHaveProperty('plan');
    const mine = (await s.myCenter())!;
    expect(mine).toMatchObject({ id: made.id, plan: 'trial', monthly_fee_egp: 800, trial_ends_on: null, paid_until: null }); // the trial starts at the approval

    // The whole object back, as a form could send it: the protected fields are left out, not refused.
    expect(await s.saveCenter({ ...mine, name: 'Fresher', brand_ids: [2] })).toMatchObject({ id: made.id, name: 'Fresher', brand_ids: [2], address: '1 St' });
    await s.saveCenter({ ...mine, name: 'Fresher', brand_ids: [1, 3] });
    expect((await s.getCenter(made.id))!.brand_ids.sort()).toEqual([1, 3]);

    const pkg = await s.savePackage({ center_id: made.id, name: 'Oil', kind: 'oil', duration_min: 45 });
    expect(pkg).toMatchObject({ name: 'Oil', active: true, duration_min: 45 });
    expect(await s.savePackage({ ...pkg, name: 'Oil and filter' })).toMatchObject({ id: pkg.id, name: 'Oil and filter', kind: 'oil' });
    const price = { package_id: pkg.id, car_model_id: MODELS.a, price_egp: 900, includes: null, interval_km: 10000, interval_days: null };
    await s.savePrice(price); await s.savePrice({ ...price, price_egp: 950 }); await s.savePrice({ ...price, car_model_id: MODELS.b });
    expect((await s.listPackages(made.id))[0].prices.map((p) => p.price_egp).sort()).toEqual([900, 950]);
    await s.deletePrice(pkg.id, MODELS.b);
    expect((await s.listPackages(made.id))[0].prices).toHaveLength(1);

    expect(await s.listWindows(made.id)).toHaveLength(21);
    await s.saveWindow({ center_id: made.id, weekday: 1, win: 'morning', slots: 7 });
    expect((await s.listWindows(made.id)).find((w) => w.weekday === 1 && w.win === 'morning')!.slots).toBe(7);
    await s.addBlock({ center_id: made.id, day, win: null, slots: 0, reason: 'Holiday' });
    const blocks = await s.listBlocks(made.id, day, day);
    expect(blocks).toMatchObject([{ day, win: null, reason: 'Holiday' }]);
    expect(await free(s, made.id, 'morning')).toEqual({ total: 0, used: 0, free: 0 });
    await s.removeBlock(blocks[0].id);
    expect(await s.listBlocks(made.id, day, day)).toEqual([]);

    // The Arabic texts are saved, read and dropped when the English changes, as in the demo
    await row(`update centers set address = '2 St', address_ar = 'شارع ٢' where id = $1`, [made.id]); // for now only in the SQL editor: the form has no field for it
    expect(await s.saveCenter({ ...mine, address: '2 St' })).toMatchObject({ address_ar: 'شارع ٢' });
    expect(await s.savePackage({ ...pkg, description: 'Oil', description_ar: 'زيت' })).toMatchObject({ description_ar: 'زيت' });
    await s.savePrice({ ...price, includes: 'Filter', includes_ar: 'فلتر' });
    expect(await s.listPackages(made.id)).toMatchObject([{ description_ar: 'زيت', prices: [{ includes_ar: 'فلتر' }] }]);
    expect(await s.saveCenter({ ...mine, name: 'Fresher', address: '3 St' })).toMatchObject({ address: '3 St', address_ar: null });
    expect(await s.savePackage({ id: pkg.id, center_id: made.id, name: 'Oil', description: 'New oil' })).toMatchObject({ description_ar: null });
    await s.savePrice({ ...price, includes: 'New filter' });
    expect((await s.listPackages(made.id))[0].prices[0]).toMatchObject({ includes: 'New filter', includes_ar: null });

    await s.deletePackage(pkg.id);
    expect(await s.listPackages(made.id)).toEqual([]);
    expect(await s.listPackages(made.id, true)).toMatchObject([{ id: pkg.id, prices: [{ car_model_id: MODELS.a }] }]); // for the visits that have it
    await expect(s.deletePackage(pkg.id)).rejects.toThrow('Service not found');
    await expect(s.savePrice(price)).rejects.toThrow('Service not found');
    await expect(s.savePackage({ ...pkg, name: 'Back again' })).rejects.toThrow('Service not found'); // it does not come back
    expect(await s.listPackages(made.id)).toEqual([]);
  });

  it('cars and records', async () => {
    const car = await customer.saveCar({ car_model_id: MODELS.b, year: 2018, plate: 'N 1', current_mileage: 100, nickname: null });
    // As the mileage form does it: the whole car, with the owner and the date in it.
    expect(await customer.saveCar({ ...car, current_mileage: 200 })).toMatchObject({ id: car.id, owner_id: USERS.customerA, current_mileage: 200, plate: 'N 1' });
    expect((await customer.myCars()).map((c) => c.id).sort()).toEqual([CARS.a, car.id].sort());
    await customer.addManualRecord({ car_id: car.id, title: 'Old service', title_ar: 'صيانة قديمة', service_date: '2026-01-01', mileage: 50, price_egp: null, next_service_date: null, next_service_km: null, notes: null });
    expect(await customer.carRecords([car.id])).toMatchObject([{ title: 'Old service', title_ar: 'صيانة قديمة', verified: false, center_id: null }]);
    expect(await other.carRecords([car.id])).toEqual([]);
    await expect(other.saveCar({ ...car, plate: 'STOLEN' })).rejects.toThrow('This car is not in your garage');
    await expect(other.deleteCar(car.id)).rejects.toThrow('This car is not in your garage');
    expect(await customer.myCars()).toHaveLength(2);
    await customer.deleteCar(car.id);
    expect(await customer.myCars()).toHaveLength(1);
    // Archived, not deleted: the record is still there, and nothing can be added or changed
    expect(await row('select (select count(*)::int from service_records where car_id = $1) records, archived_at is not null as archived from cars where id = $1', [car.id])).toEqual({ records: 1, archived: true });
    await expect(customer.deleteCar(car.id)).rejects.toThrow('This car is not in your garage');
    await expect(customer.saveCar({ ...car, plate: 'BACK' })).rejects.toThrow('This car is not in your garage');
    await expect(customer.addManualRecord({ car_id: car.id, title: 'x', service_date: '2026-01-01', mileage: null, price_egp: null, next_service_date: null, next_service_km: null, notes: null })).rejects.toThrow('Not your car');
    await expect(customer.createBooking({ car_id: car.id, center_id: CENTERS.a, package_id: SERVICES.a, day, win: 'morning', expected_price_egp: PRICE.a })).rejects.toThrow('This car is not in your garage');
  });

  it('finding a center, signed in and signed out', async () => {
    for (const s of [customer, visitor]) {
      const all = await s.listCenters();
      expect(all.map((c) => c.name).sort()).toEqual(['Center A', 'Center B']);
      for (const c of all) for (const hidden of ['plan', 'trial_ends_on', 'monthly_fee_egp', 'paid_until']) expect(c).not.toHaveProperty(hidden);
      expect(await s.listCenters({ brandId: 2, area: 'Maadi' })).toMatchObject([{ name: 'Center B', brand_ids: [1, 2, 3] }]); // all its brands, not only the one asked for
      expect(await s.listCenters({ area: 'Nowhere' })).toEqual([]);
      expect(await s.getCenter(CENTERS.pending)).toBeNull();
      expect(await s.listPackages(CENTERS.pending)).toEqual([]);
      expect((await s.listPackages(CENTERS.a))[0].prices).toHaveLength(3);
    }
    await expect(visitor.myCars()).rejects.toThrow('Sign in first');
    await expect(visitor.freeSpots(CENTERS.a, day, day)).rejects.toThrow('Not allowed');
  });

  it('a full visit, seen by both sides', async () => {
    let told = 0; const off = (center as Store & { subscribe(f: () => void): () => void }).subscribe(() => { told++; });
    expect(await free(customer, CENTERS.a, 'morning')).toEqual({ total: 2, used: 0, free: 2 });
    const id = await customer.createBooking({ car_id: CARS.a, center_id: CENTERS.a, package_id: SERVICES.a, day, win: 'morning', notes: 'Noise', expected_price_egp: PRICE.a });
    expect((await free(customer, CENTERS.a, 'morning')).free).toBe(1);
    await center.centerRespond(id, 'propose', day, 'afternoon', 'Busy morning');
    await customer.acceptProposal(id);
    await customer.confirmAttendance(id);
    await center.advanceBooking(id, 'arrived'); await center.advanceBooking(id, 'in_progress');
    await center.requestExtra(id, 'Brake pads', 500);
    const [extra] = (await customer.getBooking(id))!.extras;
    await customer.decideExtra(extra.id, true);
    await center.completeBooking(id, { final_price: PRICE.a + 500, mileage: 61000, next_date: '2027-06-01', next_km: 71000, note: 'Done' });
    expect((await customer.getBooking(id))!.reviewed).toBe(false);
    await customer.addReview(id, 4, 'Good');
    off(); expect(told).toBe(5); // every action refreshes the pages

    // BOOKING_SELECT, with all its joined tables, for the customer, the center and the admin
    const car = { car_model_id: MODELS.a, year: 2019, plate: 'A 1', current_mileage: 61000 };
    for (const [s, seen] of [[customer, { car: { ...car, archived_at: null }, customer: null, hidden: false }], [center, { car, customer: { full_name: 'Customer A', phone: '01000000001', no_show_count: 0 }, hidden: false }], [admin, { car: null, customer: null, hidden: true }]] as const) {
      const b = (await s.getBooking(id))!;
      expect({ car: b.car, customer: b.customer, hidden: b.hidden }).toEqual(seen); // exactly these facts

      expect(b).toMatchObject({ status: 'completed', win: 'afternoon', final_price_egp: PRICE.a + 500, customer_notes: 'Noise', reviewed: true,
        center: { name: 'Center A', brand_ids: [1, 2, 3], rating_avg: 4 }, pkg: { name: 'Oil change' }, extras: [{ status: 'approved' }] });
      expect(b.events.map((e) => e.status)).toEqual(['requested', 'requested', 'confirmed', 'arrived', 'in_progress', 'completed']);
      expect(b.center).not.toHaveProperty('plan');
    }
    expect((await customer.myBookings()).map((b) => b.id)).toEqual([id]);
    expect((await center.centerBookings(CENTERS.a, day, day)).map((b) => b.id)).toEqual([id]);
    expect(await center.centerBookings(CENTERS.a, '2020-01-01', '2020-01-02')).toEqual([]);
    expect(await center.centerCustomers(CENTERS.a)).toMatchObject([{ full_name: 'Customer A', visits: 1, spent: PRICE.a + 500, last_visit: day }]);
    expect(await customer.carRecords([CARS.a])).toMatchObject([{ verified: true, center_id: CENTERS.a, mileage: 61000, title: 'Oil change', title_ar: 'تغيير زيت', center_name: 'Center A' }]);

    for (const s of [customer, other, visitor]) {
      const [r] = await s.centerReviews(CENTERS.a);
      expect(r).toMatchObject({ rating: 4, comment: 'Good', reviewer_name: 'Customer' });
      expect(r).not.toHaveProperty('customer_id'); expect(r).not.toHaveProperty('booking_id');
    }
    // Other people get nothing
    for (const s of [other, centerB, visitor]) expect(await s.getBooking(id).catch((e) => e.message)).toEqual(s === visitor ? 'Not allowed' : null);
    expect(await other.myBookings()).toEqual([]);
    expect(await centerB.centerBookings(CENTERS.a, day, day)).toEqual([]);
  });

  it('cancelling, declining and no-show', async () => {
    const book = () => other.createBooking({ car_id: CARS.b, center_id: CENTERS.b, package_id: SERVICES.b, day, win: 'dropoff', expected_price_egp: PRICE.b });
    const a = await book(); await other.cancelBooking(a, 'Busy'); expect((await other.getBooking(a))!.status).toBe('cancelled');
    const b = await book(); await centerB.centerRespond(b, 'reject'); expect((await other.getBooking(b))!.status).toBe('rejected');
    for (const gone of [a, b]) expect(await centerB.getBooking(gone)).toMatchObject({ customer: null, car: null, hidden: true });
    const c = await book(); await centerB.centerRespond(c, 'accept');
    await expect(centerB.advanceBooking(c, 'no_show')).rejects.toThrow('You can mark a no-show after the visit time has ended');
    await row(`update bookings set day = day - 8, ends_at = ends_at - interval '8 days', confirmed_at = confirmed_at - interval '8 days' where id = $1`, [c]);
    await centerB.advanceBooking(c, 'no_show');
    expect((await other.currentUser())!.no_show_count).toBe(1);
  });

  it('the admin: centers with their plans, status, numbers', async () => {
    const all = await admin.allCenters();
    expect(all.length).toBe(4);
    for (const c of all) expect(c).toMatchObject({ plan: 'trial', monthly_fee_egp: 800 });
    expect((await center.myCenter())!.status_reason).toBeNull();
    const blocked = await other.createBooking({ car_id: CARS.b, center_id: CENTERS.a, package_id: SERVICES.a, day, win: 'dropoff', expected_price_egp: PRICE.b });
    const asked = await other.createBooking({ car_id: CARS.b, center_id: CENTERS.a, package_id: SERVICES.a, day, win: 'morning', expected_price_egp: PRICE.b });
    await center.centerRespond(blocked, 'accept');
    await expect(admin.setCenterStatus(CENTERS.a, 'suspended')).rejects.toThrow('Write a reason');
    await admin.setCenterStatus(CENTERS.a, 'suspended', 'Kept secret');
    try {
      expect((await visitor.listCenters()).map((c) => c.name)).toEqual(['Center B']);
      expect(await visitor.getCenter(CENTERS.a)).toBeNull(); expect(await centerB.getCenter(CENTERS.a)).toBeNull();
      expect(await customer.getCenter(CENTERS.a)).toMatchObject({ name: 'Center A', status: 'suspended' }); // the service book keeps its name
      expect((await customer.myBookings())[0].center!.name).toBe('Center A');
      // The reason: the owner and the admin
      expect((await center.myCenter())!.status_reason).toBe('Kept secret');
      expect((await admin.allCenters()).filter((c) => c.status_reason).map((c) => [c.id, c.status_reason])).toEqual([[CENTERS.a, 'Kept secret']]);
      expect(JSON.stringify([await other.myBookings(), await other.getCenter(CENTERS.a), await customer.myBookings(), await centerB.myCenter()])).not.toContain('Kept secret');
      // The open request is closed, and the admin has a name and a number for the visit that cannot go on
      expect((await other.getBooking(asked))!.status).toBe('rejected');
      expect((await admin.blockedVisits(CENTERS.a)).map((b) => [b.id, b.customer])).toEqual([[blocked, { full_name: 'Customer B', phone: '01000000002', no_show_count: 1 }]]);
      await expect(center.advanceBooking(blocked, 'arrived')).rejects.toThrow('Your center is not active now');
      await other.cancelBooking(blocked);
      expect(await admin.blockedVisits(CENTERS.a)).toEqual([]);
      api.fault = (url) => (url.includes('center_reasons') ? 500 : undefined);
      await Promise.all([center.myCenter(), admin.allCenters()].map((p) => expect(p).rejects.toThrow()));
      api.fault = null;
    } finally { await admin.setCenterStatus(CENTERS.a, 'approved'); }
    const real = await row(`select (select count(*)::int from centers where status = 'approved') centers, (select count(*)::int from profiles where role = 'customer') customers,
      (select count(*)::int from bookings) bookings, (select count(*)::int from bookings where status = 'completed') completed, (select count(*)::int from bookings where status = 'no_show') "noShows"`);
    expect(await admin.platformStats()).toEqual(real);
    expect(real.completed).toBe(1);
  });

  it('support: a customer by the whole number, missed visits, and a hidden review', async () => {
    expect(await admin.findCustomer('+20 100 000 0002')).toEqual([{ id: USERS.customerB, full_name: 'Customer B', phone: '01000000002', no_show_count: 1, last_no_show_at: expect.any(String) }]);
    expect(await admin.findCustomer('01099999999')).toEqual([]);
    await expect(admin.findCustomer('0100000')).rejects.toThrow('Enter an Egyptian mobile number, like 010 1234 5678');
    await expect(admin.clearNoShows(USERS.customerB, ' ')).rejects.toThrow('Write a reason');
    await admin.clearNoShows(USERS.customerB, 'Was in hospital');
    expect((await other.currentUser())!.no_show_count).toBe(0);

    const [review] = await admin.allReviews(CENTERS.a);
    expect(review).toMatchObject({ rating: 4, comment: 'Good', hidden_at: null }); expect(review).not.toHaveProperty('customer_id');
    await admin.hideReview(review.id, true, 'Insults');
    expect(await visitor.centerReviews(CENTERS.a)).toEqual([]);
    expect(await visitor.getCenter(CENTERS.a)).toMatchObject({ rating_avg: 0, rating_count: 0 });
    expect((await customer.myBookings()).find((b) => b.reviewed)!.review_hidden).toBe(true);
    await admin.hideReview(review.id, false);
    expect(await visitor.centerReviews(CENTERS.a)).toHaveLength(1);
    expect((await row(`select string_agg(action || ' ' || coalesce(note, '-'), ', ' order by id) a from admin_actions`)).a)
      .toBe('center_suspended Kept secret, center_approved -, no_shows_cleared Was in hospital, review_hidden Insults, review_shown -');
  });

  it('the wrong person is refused, with a message that has a translation', async () => {
    const id = await customer.createBooking({ car_id: CARS.a, center_id: CENTERS.a, package_id: SERVICES.a, day, win: 'dropoff', expected_price_egp: PRICE.a });
    const mine = (await center.myCenter())!;
    const before = JSON.stringify([await row('select * from centers where id = $1', [CENTERS.a]), await row('select * from bookings where id = $1', [id]), await row('select count(*) from package_prices')]);
    const tries: [string, () => Promise<unknown>, string][] = [
      ['customer changes a status', () => customer.setCenterStatus(CENTERS.pending, 'approved'), 'Not allowed'],
      ['center approves itself', () => center.setCenterStatus(CENTERS.a, 'approved'), 'Not allowed'],
      ['visitor changes a status', () => visitor.setCenterStatus(CENTERS.a, 'suspended', 'x'), 'Not allowed'],
      ['a center looks for a customer', () => center.findCustomer('01000000001'), 'Not allowed'],
      ['a customer clears the missed visits', () => customer.clearNoShows(USERS.customerA, 'x'), 'Not allowed'],
      ['a center hides a review', async () => center.hideReview((await admin.allReviews(CENTERS.a))[0].id, true, 'x'), 'Not allowed'],
      ['a customer asks for the numbers', () => customer.platformStats(), 'Not allowed'],
      ['another center edits it', () => centerB.saveCenter({ ...mine, name: 'Stolen' }), 'Not your center'],
      ['a customer creates a center', () => customer.saveCenter({ ...mine, id: undefined, name: 'x' }), 'Not allowed'],
      ['another center adds a service', () => centerB.savePackage({ center_id: CENTERS.a, name: 'x' }), 'Not allowed'],
      ['another center edits a service', () => centerB.savePackage({ id: SERVICES.a, center_id: CENTERS.a, name: 'x' }), 'Service not found'],
      ['another center sets a price', () => centerB.savePrice({ package_id: SERVICES.a, car_model_id: MODELS.a, price_egp: 1, includes: null, interval_km: null, interval_days: null }), 'Service not found'],
      ['another center deletes a service', () => centerB.deletePackage(SERVICES.a), 'Service not found'],
      ['another customer removes the car', () => other.deleteCar(CARS.a), 'This car is not in your garage'],
      ['the owner removes a car with an open booking', () => customer.deleteCar(CARS.a), 'This car has an open booking. Cancel it first'],
      ['another center changes spots', () => centerB.saveWindow({ center_id: CENTERS.a, weekday: 1, win: 'morning', slots: 0 }), 'Not allowed'],
      ['another center blocks a day', () => centerB.addBlock({ center_id: CENTERS.a, day, win: null, slots: 0, reason: null }), 'Not allowed'],
      ['another center saves the profile', async () => centerB.saveCenter({ ...(await centerB.myCenter())!, id: CENTERS.a, brand_ids: [5] }), 'Not your center'],
      ['another center answers', () => centerB.centerRespond(id, 'accept'), 'Request not found'],
      ['another center moves it on', () => centerB.advanceBooking(id, 'arrived'), 'Booking not found'],
      ['another center completes it', () => centerB.completeBooking(id, { final_price: 1, mileage: 1, next_date: null, next_km: null }), 'Booking not found'],
      ['another center asks for extra work', () => centerB.requestExtra(id, 'x', 1), 'Booking not found'],
      ['another customer cancels', () => other.cancelBooking(id), 'Booking not found'],
      ['another customer confirms', () => other.confirmAttendance(id), 'Booking not found'],
      ['another customer accepts a time', () => other.acceptProposal(id), 'Booking not found'],
      ['another customer reviews', () => other.addReview(id, 1), 'Booking not found'],
      ['another customer uses the car', () => other.createBooking({ car_id: CARS.a, center_id: CENTERS.a, package_id: SERVICES.a, day, win: 'dropoff', expected_price_egp: PRICE.a }), 'This car is not in your garage'],
      ['another customer adds a record', () => other.addManualRecord({ car_id: CARS.a, title: 'x', service_date: day, mileage: null, price_egp: null, next_service_date: null, next_service_km: null, notes: null }), 'Not your car'],
      ['a visitor edits a profile', () => visitor.updateProfile({ full_name: 'x' }), 'Sign in first'],
    ];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const [what, act, message] of tries) {
      await expect(act(), what).rejects.toThrow(message);
      errorKey(message);
    }
    expect(warn).not.toHaveBeenCalled(); warn.mockRestore();
    await centerB.deletePrice(SERVICES.a, MODELS.a); // this changes nothing
    expect(JSON.stringify([await row('select * from centers where id = $1', [CENTERS.a]), await row('select * from bookings where id = $1', [id]), await row('select count(*) from package_prices')])).toBe(before);
  });

  it('the booking rules reach the person in our own words', async () => {
    const nb = { car_id: CARS.b, center_id: CENTERS.b, package_id: SERVICES.b, day, win: 'morning' as Win, expected_price_egp: PRICE.b };
    const at = async (days: number) => (await row('select ($1::date + $2::int)::text d', [day, days])).d as string;
    await expect(other.createBooking({ ...nb, expected_price_egp: PRICE.b - 1 })).rejects.toThrow('The price changed. Check the new price before sending');
    await expect(other.createBooking({ ...nb, day: await at(24) })).rejects.toThrow('Pick a day within the next 30 days');
    await expect(other.createBooking({ ...nb, notes: 'x'.repeat(1001) })).rejects.toThrow('This text is too long. Shorten it');
    const id = await other.createBooking(nb);
    await expect(other.createBooking({ ...nb, center_id: CENTERS.a, package_id: SERVICES.a })).rejects.toThrow('This car already has an open booking at that time');
    const { free: left } = await free(centerB, CENTERS.b, 'morning');
    await expect(centerB.addBlock({ center_id: CENTERS.b, day, win: 'morning', slots: left + 1, reason: null })).rejects.toThrow('There are not that many free spots to block');
    await centerB.addBlock({ center_id: CENTERS.b, day, win: 'morning', slots: left, reason: 'Phone' });
    expect(await free(other, CENTERS.b, 'morning')).toMatchObject({ free: 0 });
    expect((await other.freeSpots(CENTERS.b, day, day, id))[day].morning.free).toBe(1); // the booking being moved
    await expect(customer.createBooking({ ...nb, car_id: CARS.a, expected_price_egp: PRICE.a })).rejects.toThrow('That window is full. Pick another time');
    await expect(other.freeSpots(CENTERS.b, day, await at(31))).rejects.toThrow('Ask for 31 days at most');
    await expect(other.freeSpots(CENTERS.pending, day, day)).rejects.toThrow('The free spots did not load');
    // The suggested time holds its spot too, and shows when the answer is due
    await centerB.centerRespond(id, 'propose', day, 'afternoon');
    expect((await free(other, CENTERS.b, 'afternoon')).used).toBe(1);
    expect(new Date((await other.getBooking(id))!.expires_at!).getTime() - Date.now()).toBeGreaterThan(23 * 3600000);
    // Out of time: both sides see it at once, although no job has written it down
    await row(`update bookings set expires_at = now() - interval '1 minute' where id = $1`, [id]);
    expect(await row('select status from bookings where id = $1', [id])).toEqual({ status: 'requested' });
    for (const s of [other, centerB]) {
      const b = (await s.getBooking(id))!;
      expect([b.status, b.events.at(-1)!.note]).toEqual(['expired', 'Customer did not answer in time']);
    }
    expect((await free(other, CENTERS.b, 'afternoon')).used).toBe(0);
    await expect(other.acceptProposal(id)).rejects.toThrow('There is no new time to accept');
    for (const b of await centerB.listBlocks(CENTERS.b, day, day)) await centerB.removeBlock(b.id);
  });

  it('what the checks of the database refuse has a message of ours too', async () => {
    const mine = (await centerB.myCenter())!; const long = 'x'.repeat(1001);
    const car = (await other.myCars())[0]; const [pkg] = await centerB.listPackages(CENTERS.b);
    const price = { package_id: pkg.id, car_model_id: MODELS.a, includes: null, interval_km: null, interval_days: null };
    const tries: [string, () => Promise<unknown>, string][] = [
      ['a long address', () => centerB.saveCenter({ ...mine, address: long }), 'This text is too long. Shorten it'],
      ['25 hours', () => centerB.saveCenter({ ...mine, response_hours: 25 }), 'Enter a whole number from 1 to 24'],
      ['a place outside the world', () => centerB.saveCenter({ ...mine, lat: 91, lng: 0 }), 'Enter a number like 30.0561'],
      ['a second center', () => centerB.saveCenter({ ...mine, id: undefined, name: 'Two' }), 'This account already has a center'],
      ['a long service text', () => centerB.savePackage({ ...pkg, description: long }), 'This text is too long. Shorten it'],
      ['no duration', () => centerB.savePackage({ ...pkg, duration_min: 0 }), 'Enter a duration above 0'],
      ['a price of 0', () => centerB.savePrice({ ...price, price_egp: 0 }), 'Enter a price above 0'],
      ['a price above the maximum', () => centerB.savePrice({ ...price, price_egp: 1_000_001 }), 'Enter a price up to 1,000,000'],
      ['a price that is no number for the database', () => centerB.savePrice({ ...price, price_egp: 9e12 }), 'Some details are not right'],
      ['too many spots', () => centerB.saveWindow({ center_id: CENTERS.b, weekday: 1, win: 'morning', slots: 101 }), 'Enter from 0 to 100 spots'],
      ['a long reason', () => centerB.addBlock({ center_id: CENTERS.b, day, win: null, slots: 0, reason: long }), 'This text is too long. Shorten it'],
      ['a mileage above the maximum', () => other.saveCar({ ...car, current_mileage: 2_000_001 }), 'Enter a mileage up to 2,000,000'],
      ['a long plate', () => other.saveCar({ ...car, plate: long }), 'This text is too long. Shorten it'],
      ['a long name', () => other.updateProfile({ full_name: long }), 'This text is too long. Shorten it'],
      ['a blank name', () => other.updateProfile({ full_name: '  ' }), 'Enter a name'],
      ['a long record', () => other.addManualRecord({ car_id: CARS.b, title: long, service_date: '2026-01-01', mileage: null, price_egp: null, next_service_date: null, next_service_km: null, notes: null }), 'This text is too long. Shorten it'],
    ];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrong: string[] = [];
    for (const [what, act, message] of tries) {
      const got = await act().then(() => 'no error', (e: Error) => e.message);
      if (got !== message) wrong.push(`${what}: ${got}`);
      errorKey(got);
    }
    expect(wrong).toEqual([]);
    expect(warn).not.toHaveBeenCalled(); warn.mockRestore();
  });

  it('a removed car and a deleted service keep their bookings, on both sides', async () => {
    const visit = (await customer.myBookings()).find((b) => b.status === 'completed')!;
    const open = (await customer.myBookings()).filter((b) => b.status === 'requested');
    await center.centerRespond(open[0].id, 'accept');
    await center.deletePackage(SERVICES.a);
    for (const s of [customer, visitor, center]) expect((await s.listPackages(CENTERS.a)).map((p) => p.id)).toEqual([]);
    await expect(other.createBooking({ car_id: CARS.b, center_id: CENTERS.a, package_id: SERVICES.a, day, win: 'dropoff', expected_price_egp: PRICE.a })).rejects.toThrow('Service not found');
    await center.advanceBooking(open[0].id, 'arrived');
    await center.completeBooking(open[0].id, { final_price: PRICE.a, mileage: 62000, next_date: null, next_km: null });
    for (const b of open.slice(1)) await customer.cancelBooking(b.id);

    await customer.deleteCar(CARS.a);
    expect(await customer.myCars()).toEqual([]);
    for (const s of [customer, center, admin]) {
      expect(await s.getBooking(visit.id)).toMatchObject({ car: null, car_id: CARS.a, service_name: 'Oil change', service_name_ar: 'تغيير زيت', reviewed: true });
    }
    expect((await customer.myBookings()).map((b) => b.id)).toContain(open[0].id);
    expect(await center.centerCustomers(CENTERS.a)).toMatchObject([{ visits: 2 }]);
    expect(await center.centerReviews(CENTERS.a)).toHaveLength(1);
    expect(await customer.carRecords([CARS.a])).toHaveLength(2);
  });

  it('a failed load is an error, never "signed out", empty or zero', async () => {
    const loads: [string, () => Promise<unknown>][] = [
      ['currentUser', () => center.currentUser()], ['myCenter', () => center.myCenter()], ['centerBookings', () => center.centerBookings(CENTERS.a, day, day)], ['centerOpenBookings', () => center.centerOpenBookings(CENTERS.a)], ['centerNumbers', () => center.centerNumbers(CENTERS.a)], ['payments', () => center.payments(CENTERS.a)], ['support', () => customer.support()], ['centerCustomers', () => center.centerCustomers(CENTERS.a)],
      ['listCenters', () => customer.listCenters()], ['getCenter', () => customer.getCenter(CENTERS.a)], ['centerReviews', () => customer.centerReviews(CENTERS.a)], ['listPackages', () => customer.listPackages(CENTERS.a)],
      ['listWindows', () => center.listWindows(CENTERS.a)], ['freeSpots', () => customer.freeSpots(CENTERS.a, day, day)], ['listBlocks', () => center.listBlocks(CENTERS.a, day, day)],
      ['myCars', () => customer.myCars()], ['carRecords', () => customer.carRecords([CARS.a])], ['myBookings', () => customer.myBookings()], ['getBooking', () => customer.getBooking(CARS.a)],
      ['allCenters', () => admin.allCenters()], ['platformStats', () => admin.platformStats()],
      ['blockedVisits', () => admin.blockedVisits(CENTERS.a)], ['allReviews', () => admin.allReviews(CENTERS.a)], ['findCustomer', () => admin.findCustomer('01000000001')],
    ];
    for (const fault of [500, 'drop'] as const) {
      // Side by side, because the library tries a failed load again for several seconds before it gives up.
      api.fault = (url) => (url.startsWith('/rest') ? fault : undefined);
      const answers = await Promise.all(loads.map(([what, load]) => load().then((x) => `${what}: ${JSON.stringify(x)}`, () => 'error')));
      expect(answers.filter((a) => a !== 'error'), String(fault)).toEqual([]);
      // The sign-in service itself does not answer
      api.fault = (url) => (url.startsWith('/auth') ? fault : undefined);
      await Promise.all(loads.filter(([w]) => ['currentUser', 'myCenter', 'myCars', 'myBookings'].includes(w)).map(async ([what, load]) => {
        const e = await load().then(() => null, (x) => x as Error);
        expect(e, `${what}, sign-in ${fault}`).toBeInstanceOf(Error);
        expect(e!.message).not.toBe('Sign in first');
      }));
    }
    api.fault = (url) => (url.includes('center_plans') ? 500 : undefined);
    await Promise.all([center.myCenter(), admin.allCenters()].map((p) => expect(p).rejects.toThrow()));
    api.fault = (url) => (url.includes('platform_stats') ? 500 : undefined);
    await expect(admin.platformStats()).rejects.toThrow();
    api.fault = null;
    expect((await customer.currentUser())!.id).toBe(USERS.customerA); // and nobody was signed out by it
  }, 120_000);

  it('payments, the plan and the support numbers, for the admin, the center and everyone else', async () => {
    const T = (await row(`select (now() at time zone 'Africa/Cairo')::date::text d`)).d, plus = (n: number) => new Date(Date.parse(T) + n * 86_400_000).toISOString().slice(0, 10);
    const mine = async () => (await center.myCenter())!, trial = (await mine()).trial_ends_on!;
    expect(trial).toBe(plus(90));
    const p = { id: '00000000-0000-4000-8000-000000000901', center_id: CENTERS.a, amount_egp: 800, paid_on: T, covers_from: plus(91), covers_to: plus(120), method: 'instapay' as const, reference: 'R 1', note: 'Ours' };
    await Promise.all([admin.recordPayment(p), admin.recordPayment(p)]); // a double click
    expect(await admin.payments(CENTERS.a)).toMatchObject([{ ...p, voided_at: null, void_reason: null }]);
    await expect(admin.recordPayment({ ...p, id: '00000000-0000-4000-8000-000000000902' })).rejects.toThrow('Some of these days are already paid for');
    await expect(admin.recordPayment({ ...p, id: '00000000-0000-4000-8000-000000000904', paid_on: '' })).rejects.toThrow('Pick the payment date');
    await admin.setPlan(CENTERS.a, 'pro', 900, 'Agreed');
    expect(await mine()).toMatchObject({ plan: 'pro', monthly_fee_egp: 900, paid_until: plus(120) });
    expect((await admin.allCenters()).find((c) => c.id === CENTERS.a)).toMatchObject({ paid_until: plus(120) });
    await admin.voidPayment(p.id, 'Not ours');
    expect(await center.payments(CENTERS.a)).toMatchObject([{ amount_egp: 800, reference: 'R 1', note: null, void_reason: null }]);
    expect((await center.payments(CENTERS.a))[0].voided_at).toBeTruthy(); expect((await mine()).paid_until).toBeNull();
    for (const s of [centerB, customer]) expect(await s.payments(CENTERS.a)).toEqual([]);
    for (const s of [center, customer, visitor]) await expect(s.recordPayment({ ...p, id: '00000000-0000-4000-8000-000000000903' })).rejects.toThrow('Not allowed');

    expect(await visitor.support()).toEqual({ whatsapp: null, phone: null });
    await expect(centerB.setSupport({ whatsapp: '01001234567', phone: '' })).rejects.toThrow('Not allowed');
    await expect(admin.setSupport({ whatsapp: '02 2345 6789', phone: '' })).rejects.toThrow('Enter an Egyptian mobile number, like 010 1234 5678');
    await expect(admin.setSupport({ whatsapp: '', phone: '123' })).rejects.toThrow('Enter a mobile, a landline with its area code, or a short number like 19xxx');
    await admin.setSupport({ whatsapp: '+20 100 123 4567', phone: '19555' });
    for (const s of [visitor, customer, center]) expect(await s.support()).toEqual({ whatsapp: '01001234567', phone: '19555' });
    await admin.setSupport({ whatsapp: '01001234567', phone: '01001234567' }); expect(await visitor.support()).toEqual({ whatsapp: '01001234567', phone: '01001234567' }); // the same number twice
    await admin.setSupport({ whatsapp: '', phone: '' }); expect(await customer.support()).toEqual({ whatsapp: null, phone: null });
  });

  it('2,500 bookings of one center, with the API limit of 1,000 rows on', async () => {
    // 1,250 customers. Each has an open visit in the next 7 days, and one that was completed (or missed, every 10th) 2 months ago. One of them also has 1,100 cancelled bookings.
    await row(`update centers set status = 'approved' where id = $1`, [CENTERS.pending]);
    const uuid = (kind: number, n: string) => `('00000000-0000-4000-9000-${kind}' || lpad((${n})::text, 11, '0'))::uuid`;
    await api.owner.exec(`
      insert into auth.users (id, email, raw_user_meta_data) select ${uuid(1, 'i')}, 'many-' || i || '@test.local', jsonb_build_object('full_name', 'Many ' || i, 'role', 'customer') from generate_series(0, 1249) i;
      insert into cars (id, owner_id, car_model_id, year) select ${uuid(2, 'i')}, ${uuid(1, 'i')}, ${MODELS.a}, 2020 from generate_series(0, 1249) i;
      set session_replication_role = replica;
      insert into bookings (id, customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, created_at, expires_at, ends_at, confirmed_at, confirmed_by)
        select ${uuid(3, 'i')}, ${uuid(1, 'i')}, ${uuid(2, 'i')}, '${CENTERS.pending}', '${SERVICES.pending}', d, 'morning', (case when q then 'requested' else 'confirmed' end)::booking_status, 1000, now(), case when q then now() + interval '1 hour' end, d + interval '30 hours', case when not q then now() end, case when not q then 'center'::user_role end
          from (select i, i % 25 = 0 q, (now() at time zone 'Africa/Cairo')::date + i % 7 d from generate_series(0, 1249) i) x;
      insert into bookings (id, customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, final_price_egp, created_at, ends_at)
        select ${uuid(4, 'i')}, ${uuid(1, 'i')}, ${uuid(2, 'i')}, '${CENTERS.pending}', '${SERVICES.pending}', current_date - 60, 'morning', (case when i % 10 = 0 then 'no_show' else 'completed' end)::booking_status, 1000, case when i % 10 > 0 then 500 end, now() - interval '62 days', now() - interval '60 days' from generate_series(0, 1249) i;
      insert into bookings (id, customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, created_at, ends_at)
        select ${uuid(5, 'i')}, ${uuid(1, '0')}, ${uuid(2, '0')}, '${CENTERS.a}', '${SERVICES.a}', current_date - 90, 'morning', 'cancelled', 1000, now() - interval '92 days', now() - interval '90 days' from generate_series(1, 1100) i;
      set session_replication_role = origin; analyze bookings`);
    expect((await row('select count(*)::int n from bookings where center_id = $1', [CENTERS.pending])).n).toBe(2500);
    const big = await as('pendingCenter'), one = newStore();
    await one.signIn('many-0@test.local', PASSWORD);
    const T = (await row(`select (now() at time zone 'Africa/Cairo')::date::text d`)).d, end = (await row(`select ((now() at time zone 'Africa/Cairo')::date + 6)::text d`)).d;
    const took: string[] = [], time = async <X>(what: string, p: () => Promise<X>) => { const at = performance.now(), x = await p(); took.push(`${what} ${Math.round(performance.now() - at)} ms`); return x; };
    // The limit is really on: a plain request loses rows and says nothing
    const { access_token } = await (await fetch(`${api.url}/auth/v1/token?grant_type=password`, { method: 'POST', body: JSON.stringify({ email: EMAIL.pendingCenter, password: PASSWORD }) })).json();
    expect(await (await fetch(`${api.url}/rest/v1/bookings?select=id`, { headers: { authorization: `Bearer ${access_token}` } })).json()).toHaveLength(1000);

    const open = await time('open visits', () => big.centerOpenBookings(CENTERS.pending));
    expect([open.length, new Set(open.map((b) => b.id)).size, open.filter((b) => b.status === 'requested').length, open.filter((b) => !b.customer?.full_name.startsWith('Many')).length]).toEqual([1250, 1250, 50, 0]);
    const week = await time('7 days', () => big.centerBookings(CENTERS.pending, T, end));
    expect([week.length, week.filter((b) => b.day === T).length, week.map((b) => b.day).join() === week.map((b) => b.day).sort().join()]).toEqual([1250, 179, true]);
    expect(await time('numbers', () => big.centerNumbers(CENTERS.pending))).toEqual({ work: 1_250_000, booked: 1250, completed: 1125, revenue: 562_500, customers: 1250, repeat_customers: 1250, no_shows: 125, extras: 0 });
    const customers = await time('customers', () => big.centerCustomers(CENTERS.pending));
    expect([customers.length, customers.reduce((s, c) => s + c.spent, 0), customers.filter((c) => c.visits === 1).length]).toEqual([1250, 562_500, 1125]);
    expect(await time('bookings of a customer', () => one.myBookings())).toHaveLength(1102);
    await row(`update centers set status = 'suspended' where id = $1`, [CENTERS.pending]);
    expect(await time('visits to call about', () => admin.blockedVisits(CENTERS.pending))).toHaveLength(1200);
    console.log(`RESULT 2,500 bookings: ${took.join(', ')}`);
  }, 120_000);

  it('a session the server refuses is signed out, and an account without a profile is not', async () => {
    const s = newStore();
    await s.signUp({ email: 'gone@test.local', password: PASSWORD, full_name: 'Gone', phone: '01000000060', role: 'customer' });
    await row(`delete from profiles where full_name = 'Gone'`);
    await expect(s.currentUser()).rejects.toThrow('Your profile did not load');
    await row(`delete from auth.users where email = 'gone@test.local'`);
    expect(await s.currentUser()).toBeNull();
  });

  it('a session in the wrong area gets nothing from the database: a center in the admin area, a car owner in the center area', async () => {
    const disk = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => disk.set(k, v), removeItem: (k: string) => disk.delete(k), key: (i: number) => [...disk.keys()][i], get length() { return disk.size; } });
    try {
      const everything = async () => (await row(`select md5(string_agg(t, '' order by t)) sum from (${['profiles', 'centers', 'center_billing', 'center_payments', 'bookings', 'booking_events', 'reviews', 'service_packages', 'package_prices', 'capacity_windows', 'capacity_blocks', 'extra_work', 'admin_actions', 'app_settings'].map((t) => `select '${t}' || x::text t from ${t} x`).join(' union all ')}) a`)).sum as string;
      const owner = newStore('center'); await owner.signIn(EMAIL.centerB, PASSWORD);
      const driver = newStore('customer'); await driver.signUp({ email: 'nosy@test.local', password: PASSWORD, full_name: 'Nosy', phone: '01000000070', role: 'customer' });
      // Moved by hand, as somebody with the browser's tools could
      disk.set(authKey('admin'), disk.get(authKey('center'))!); disk.set(authKey('center'), disk.get(authKey('customer'))!);
      const fakeAdmin = newStore('admin'), fakeCenter = newStore('center');
      expect([(await fakeAdmin.currentUser())!.role, (await fakeCenter.currentUser())!.role]).toEqual(['center', 'customer']); // so the page says it is the wrong one
      const before = await everything(), id = '00000000-0000-4000-8000-0000000009ff';
      const booking = (await row('select id from bookings where center_id = $1 limit 1', [CENTERS.a])).id as string, review = (await row('select id from reviews limit 1')).id as string;
      const tries = (list: [string, () => Promise<unknown>][]) => Promise.all(list.map(async ([what, call]) => `${what}: ${await call().then((x) => JSON.stringify(x), (e: Error) => `refused, ${e.message}`)}`));
      const got = [...await tries([
        ['allCenters', () => fakeAdmin.allCenters()], ['platformStats', () => fakeAdmin.platformStats()], ['findCustomer', () => fakeAdmin.findCustomer('01000000001')], ['blockedVisits', () => fakeAdmin.blockedVisits(CENTERS.a)], ['payments', () => fakeAdmin.payments(CENTERS.a)],
        ['setCenterStatus', () => fakeAdmin.setCenterStatus(CENTERS.b, 'approved')], ['clearNoShows', () => fakeAdmin.clearNoShows(USERS.customerA, 'x')], ['hideReview', () => fakeAdmin.hideReview(review, true, 'x')], ['setPlan', () => fakeAdmin.setPlan(CENTERS.b, 'free', 0, 'x')], ['setSupport', () => fakeAdmin.setSupport({ whatsapp: '01001234567', phone: '' })], ['closeCenter', () => fakeAdmin.closeCenter(CENTERS.pending, 'Center P', PASSWORD)],
        ['recordPayment', () => fakeAdmin.recordPayment({ id, center_id: CENTERS.b, amount_egp: 1, paid_on: day, covers_from: day, covers_to: day, method: 'cash', reference: null, note: null })], ['voidPayment', () => fakeAdmin.voidPayment('00000000-0000-4000-8000-000000000901', 'x')],
      ]), ...await tries([
        ['myCenter', () => fakeCenter.myCenter()], ['centerBookings', () => fakeCenter.centerBookings(CENTERS.a, '2020-01-01', '2020-01-31')], ['centerOpenBookings', () => fakeCenter.centerOpenBookings(CENTERS.a)], ['getBooking', () => fakeCenter.getBooking(booking)], ['centerNumbers', () => fakeCenter.centerNumbers(CENTERS.a)], ['centerCustomers', () => fakeCenter.centerCustomers(CENTERS.a)],
        ['payments of a center', () => fakeCenter.payments(CENTERS.a)], ['listBlocks', () => fakeCenter.listBlocks(CENTERS.a, '2020-01-01', '2040-01-01')], ['centerRespond', () => fakeCenter.centerRespond(booking, 'accept')], ['advanceBooking', () => fakeCenter.advanceBooking(booking, 'arrived')], ['requestExtra', () => fakeCenter.requestExtra(booking, 'x', 1)],
        ['savePackage', () => fakeCenter.savePackage({ id: SERVICES.a, center_id: CENTERS.a, name: 'x', kind: 'oil', duration_min: 1, active: true } as never)], ['savePrice', () => fakeCenter.savePrice({ package_id: SERVICES.a, car_model_id: MODELS.a, price_egp: 1 } as never)], ['deletePackage', () => fakeCenter.deletePackage(SERVICES.a)],
        ['saveWindow', () => fakeCenter.saveWindow({ center_id: CENTERS.a, weekday: 1, win: 'morning', slots: 9 } as never)], ['addBlock', () => fakeCenter.addBlock({ center_id: CENTERS.a, day, win: 'morning', slots: 1, reason: null } as never)],
      ])];
      const NOTHING = ['blockedVisits: []', 'payments: []', 'myCenter: null', 'centerBookings: []', 'centerOpenBookings: []', 'getBooking: null', 'centerCustomers: []', 'payments of a center: []', 'listBlocks: []'];
      expect(got.filter((g) => !NOTHING.includes(g) && !/: refused, (Not allowed|Not your center|Service not found|The plan did not load|Booking not found|Request not found|The numbers did not load|Payment not found)$/.test(g))).toEqual([]);
      expect(await everything()).toBe(before);
      console.log(`RESULT ${got.length} calls with a session in the wrong area: ${got.filter((g) => g.includes('refused')).length} refused, ${got.length - got.filter((g) => g.includes('refused')).length} empty, nothing changed`);
    } finally { vi.unstubAllGlobals(); }
  });

  it('sign-out ends one session on the server, and the token it had cannot be renewed', async () => {
    const [a, b] = [await as('customerB'), await as('customerB')], mine = () => [...api.sessions.values()].filter((s) => s.user === USERS.customerB).length, had = mine();
    expect(await (await a.signOut())!.told).toBe(true);
    expect([mine(), await a.currentUser(), (await b.currentUser())!.id]).toEqual([had - 1, null, USERS.customerB]);
    const site = newStore('center'); await site.signIn(EMAIL.admin, PASSWORD); // the other form of the website
    expect([await site.currentUser(), (await site.signedInElsewhere!())!.role]).toEqual([null, 'admin']);
  });

  it('the API does not show the private schema, or the hidden columns', async () => {
    const { access_token } = await (await fetch(`${api.url}/auth/v1/token?grant_type=password`, { method: 'POST', body: JSON.stringify({ email: EMAIL.admin, password: PASSWORD }) })).json();
    for (const authorization of [`Bearer ${PUBLIC_KEY}`, `Bearer ${access_token}`]) {
      const call = (url: string, headers = {}, input?: object) => fetch(`${api.url}/rest/v1/${url}`, { method: input ? 'POST' : 'GET', headers: { authorization, 'content-type': 'application/json', ...headers }, body: input && JSON.stringify(input) });
      for (const [f, input] of [['make_admin', { p_email: EMAIL.customerA }], ['expire_requests', {}], ['log_event', { p_booking: CARS.a, p_status: 'confirmed', p_note: 'x', p_actor: 'center' }]] as const) {
        expect((await call(`rpc/${f}`, {}, input)).status, f).toBe(404);
        expect((await call(`rpc/${f}`, { 'content-profile': 'private' }, input)).status, f).toBe(406);
      }
      // There are no such columns on the public table at all
      for (const url of ['centers?select=plan', 'centers?select=id&order=monthly_fee_egp', 'centers?select=id&plan=eq.trial', 'centers?select=trial_ends_at', 'bookings?select=id,centers(plan)', 'centers?select=status_reason', 'bookings?select=id,centers(reason)']) {
        const r = await call(url);
        expect([r.status, (await r.json()).code], url).toEqual([400, '42703']);
      }
      expect(Object.keys((await (await call('centers?select=*')).json())[0]).filter((k) => /plan|trial|fee|paid|reason|note/.test(k))).toEqual([]);
      for (const table of ['center_billing', 'center_payments', 'app_settings?select=updated_by']) {
        const r = await call(table);
        expect([401, 403], table).toContain(r.status); expect((await r.json()).code).toBe('42501');
      }
    }
    expect(await row('select role from profiles where id = $1', [USERS.customerA])).toEqual({ role: 'customer' });
  });

  // ---------- Accounts ----------
  const NEW = 'another-password', BROKEN = 'This link does not work any more';
  const linkTo = (email: string) => readLink(new URL(api.mailbox.filter((m) => m.to === email).at(-1)!.link).search, '').link as EmailLink;
  const count = (email: string) => api.mailbox.filter((m) => m.to === email).length;
  const sessionsOf = async (email: string) => { const { id } = await row('select id from auth.users where email = $1', [email]); return [...api.sessions.values()].filter((s) => s.user === id); };
  const person = (email: string, role: 'customer' | 'center' = 'customer') => ({ email, password: PASSWORD, full_name: 'Karim Adel', phone: '01000000060', role });
  /** What somebody has who copied a session: only the tokens, and the plain API. */
  const steal = async (email: string, password = PASSWORD) => (await (await fetch(`${api.url}/auth/v1/token?grant_type=password`, { method: 'POST', body: JSON.stringify({ email, password }) })).json()) as { access_token: string; refresh_token: string };
  const raw = async (token: string, url: string, input: object, method = 'POST') => { const r = await fetch(`${api.url}${url}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(input) }); return [r.status, await r.text()] as const; };

  it('B, H1: confirming an email: send again, used twice, expired, changed type, and one that somebody else made', async () => {
    api.confirm = true; const s = newStore(), email = 'confirm@api.local';
    await s.signUp(person(email)); expect(await s.currentUser()).toBeNull(); expect(s.signedInHere!()).toEqual([]);
    await expect(s.signIn(email, PASSWORD)).rejects.toThrow('Email not confirmed'); expect(errorKey('Email not confirmed')).toBe('err.emailConfirm');
    const first = linkTo(email); await s.resendConfirm!(email); expect(count(email)).toBe(2);
    await expect(s.openLink!(first)).rejects.toThrow(BROKEN); // the older email
    const link = linkTo(email);
    await expect(s.openLink!({ ...link, kind: 'reset' })).rejects.toThrow(BROKEN); // a link that confirms can't choose a password
    expect(await newStore().openLink!(link)).toEqual({ email, role: 'customer' });
    await expect(s.openLink!(link)).rejects.toThrow(BROKEN); expect(await s.currentUser()).toBeNull();
    await expect(s.openLink!({ kind: 'confirm', token: 'made-up' })).rejects.toThrow(BROKEN);
    // Signing up again with an email that has an account answers the same and sends nothing
    const n = count(email); await s.signUp({ ...person(email), full_name: 'Somebody else' }); expect([count(email), await s.currentUser()]).toEqual([n, null]);
    await s.resendConfirm!('nobody@api.local'); expect(count('nobody@api.local')).toBe(0);
    await s.signUp(person('late@api.local')); for (const m of api.mailbox) if (m.to === 'late@api.local') m.expires = 0;
    await expect(s.openLink!(linkTo('late@api.local'))).rejects.toThrow(BROKEN);
    // A real link of a stranger opens the stranger's account. It says whose, and the session that was here ends on the server too
    await s.signIn(email, PASSWORD); expect(s.signedInHere!()).toEqual([email]); const had = (await sessionsOf(email)).length;
    await s.signUp(person('stranger@api.local')).catch(() => {}); expect((await s.openLink!(linkTo('stranger@api.local'))).email).toBe('stranger@api.local');
    expect(s.signedInHere!()).toEqual(['stranger@api.local']); await expect.poll(async () => (await sessionsOf(email)).length).toBe(had - 1);
  });

  it('C, H1: a forgotten password: the same answer for everybody, one use, and every other session ends', async () => {
    const email = 'reset@api.local', s = newStore(); await s.signUp(person(email)); const old = await steal(email), other = newStore(); await other.signIn(email, PASSWORD);
    await s.signOut(); const a = await s.sendReset!(email), b = await s.sendReset!('nobody@api.local'); expect([a, b, count(email), count('nobody@api.local')]).toEqual([undefined, undefined, 1, 0]);
    const link = linkTo(email);
    expect(await s.openLink!(link)).toEqual({ email }); expect(await s.currentUser()).toBeNull(); // nobody is signed in before the new password
    await expect(s.setNewPassword!('short')).rejects.toThrow('Choose a longer password, at least 8 characters'); await expect(s.setNewPassword!(PASSWORD)).rejects.toThrow('Pick a password that you do not use now');
    expect(await s.setNewPassword!(NEW)).toEqual({ email, role: 'customer', others: true });
    expect([(await s.currentUser())!.email, (await sessionsOf(email)).length]).toEqual([email, 1]);
    expect((await fetch(`${api.url}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', body: JSON.stringify({ refresh_token: old.refresh_token }) })).status).toBe(400);
    await expect(other.changePassword!(PASSWORD, 'x'.repeat(9))).rejects.toThrow('The password is wrong'); await expect(newStore().openLink!(link)).rejects.toThrow(BROKEN);
    await expect(newStore().signIn(email, PASSWORD)).rejects.toThrow('Email or password is wrong');
    // Its type changed: the owner of the mailbox gets into the own account, and the password stays
    await s.sendReset!(email); expect(await newStore().openLink!({ ...linkTo(email), kind: 'confirm' })).toEqual({ email, role: 'customer' }); await newStore().signIn(email, NEW);
    // The page closed before the new password: the session of the link is over
    await s.sendReset!(email); const n = (await sessionsOf(email)).length, half = newStore(); await half.openLink!(linkTo(email)); half.closeReset!();
    await expect.poll(async () => (await sessionsOf(email)).length).toBe(n); await expect(half.setNewPassword!(NEW)).rejects.toThrow(BROKEN);
    // The others could not be told: the password is new, and it says so
    await s.sendReset!(email); await half.openLink!(linkTo(email)); api.fault = (u) => (u.includes('scope=others') ? 500 : undefined);
    expect(await half.setNewPassword!('third-password')).toMatchObject({ others: false });
    // A center and an admin arrive in their own area, whichever page the link opened
    api.fault = null; const site = newStore('center'); await site.sendReset!(EMAIL.admin); expect(await site.openLink!(linkTo(EMAIL.admin))).toEqual({ email: EMAIL.admin, needsCode: true });
    // An admin needs the 6 digits for this too. Without them, or with wrong ones, nothing changes and the link still works
    await expect(site.setNewPassword!(NEW)).rejects.toThrow('Type the code from your phone too'); await expect(site.setNewPassword!(NEW, wrongCode(SECRET))).rejects.toThrow('The code is wrong or too old');
    await expect(site.setNewPassword!('short', totp(SECRET))).rejects.toThrow('Choose a longer password'); expect(await site.setNewPassword!(NEW, totp(SECRET))).toMatchObject({ role: 'admin' });
    const arrived = newStore('admin'); await arrived.signIn(EMAIL.admin, NEW); expect(await arrived.secondStep!()).toBe('code');
    expect([await site.currentUser(), (await site.signedInElsewhere!())!.role]).toEqual([null, 'admin']);
    await site.sendReset!(EMAIL.admin); await site.openLink!(linkTo(EMAIL.admin)); await site.setNewPassword!(PASSWORD, totp(SECRET)); admin = await as('admin'); // as it was, for the tests below
  });

  it('C4, C5, H1: changing the password needs the current one, also for a copied session, and signing out everywhere', async () => {
    const email = 'change@api.local', s = newStore(); await s.signUp(person(email)); const stolen = await steal(email);
    await expect(s.changePassword!('not it', NEW)).rejects.toThrow('The password is wrong'); await expect(s.changePassword!(PASSWORD, PASSWORD)).rejects.toThrow('Pick a password that you do not use now');
    expect((await raw(stolen.access_token, '/auth/v1/user', { password: 'taken-over' }, 'PUT'))[0]).toBe(400);
    expect(await s.changePassword!(PASSWORD, NEW)).toEqual({ others: true }); expect([(await s.currentUser())!.email, (await sessionsOf(email)).length]).toEqual([email, 1]);
    const two = newStore(); await two.signIn(email, NEW);
    api.fault = (u) => (u.includes('/logout') ? 500 : undefined); await expect(s.signOutEverywhere!()).rejects.toThrow(); expect((await s.currentUser())!.email).toBe(email); // nothing happened, so nothing is claimed
    api.fault = null; await s.signOutEverywhere!(); expect([await s.currentUser(), (await sessionsOf(email)).length]).toEqual([null, 0]);
    expect((await fetch(`${api.url}/auth/v1/user`, { headers: { authorization: `Bearer ${stolen.access_token}` } })).status).toBe(403);
  });

  describe('Google', () => {
    const disk = new Map<string, string>();
    let went = '';
    beforeAll(() => {
      vi.stubGlobal('localStorage', { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => disk.set(k, v), removeItem: (k: string) => disk.delete(k), key: (i: number) => [...disk.keys()][i], get length() { return disk.size; } });
      vi.stubGlobal('location', { origin: api.url, hash: '', assign: (u: string) => { went = u; } });
    });
    afterAll(() => { vi.unstubAllGlobals(); });
    const FAILED = 'Continuing with Google did not work';
    /** What the person does on Google's page. The address that comes back, and what this browser wrote down. */
    const pick = async (email: string, extra = '') => {
      const flow = /name="flow" value="([^"]+)"/.exec(await (await fetch(went)).text())![1];
      const back = await fetch(`${api.url}/auth/v1/_google?flow=${flow}&email=${email}${extra}`, { redirect: 'manual' });
      const left = disk.get(LEFT)!; disk.delete(LEFT);
      return { search: new URL(back.headers.get('location')!).search, left };
    };
    const leave = async (s: Store, email: string, why: 'in' | 'delete' = 'in', extra = '') => { await s.startWith!('google', why); return pick(email, extra); };
    const come = (s: Store, x: { search: string; left: string }) => s.finishWith!(readBack(x.search, x.left));
    const out = async (s: Store) => { await s.signOut(); disk.clear(); };
    const users = async (email: string) => (await row(`select count(*)::int n from auth.users where email = $1`, [email])).n;

    it('A1, A3, A5, A6: the first time makes a customer without a number, the second time does not ask again', async () => {
      const s = newStore(); expect(await come(s, await leave(s, 'first@g.local', 'in', '&name=Hoda%20Samir'))).toEqual({ why: 'in', first: true });
      expect(new URL(went).searchParams.get('skip_http_redirect')).toBeNull();
      const me = (await s.currentUser())!; expect(me).toMatchObject({ full_name: 'Hoda Samir', phone: null, role: 'customer', no_password: true });
      expect(JSON.stringify(await row('select to_jsonb(p) p from profiles p where id = $1', [me.id]))).not.toContain('photo');
      await expect(s.createBooking({ car_id: CARS.a, center_id: CENTERS.a, package_id: SERVICES.a, day, win: 'morning', expected_price_egp: PRICE.a })).rejects.toThrow('Add your mobile number before you book');
      await s.signOut(); expect(await come(s, await leave(s, 'first@g.local'))).toEqual({ why: 'in', first: false });
      expect((await s.currentUser())!.id).toBe(me.id); await out(s);
    });
    it('attacks: somebody else’s link, an old code, a code used twice, and a sign-in started in another area', async () => {
      const thief = newStore(), theirs = await leave(thief, 'thief@g.local'), s = newStore();
      const nobody = async () => { expect(await s.currentUser()).toBeNull(); expect([...disk.keys()].filter((k) => k.startsWith('sala7ny-auth'))).toEqual([]); };
      // Nobody left from here: the code is nothing. Somebody left from here for another trip: the secret does not fit
      expect(await s.finishWith!(readBack(theirs.search, null))).toBeNull();
      const mine = await leave(s, 'mine@g.local'); expect(await come(s, { ...theirs, left: mine.left })).toMatchObject({ problem: { message: FAILED } }); await nobody();
      expect(await come(s, { search: '?code=made-up', left: mine.left })).toMatchObject({ problem: { message: FAILED } }); await nobody();
      // Old: by this browser, and by the server
      const old = await leave(s, 'mine@g.local'), was = JSON.stringify({ ...JSON.parse(old.left), at: Date.now() - 11 * 60_000 }); expect(await come(s, { ...old, left: was })).toMatchObject({ problem: { message: 'Continuing with Google took too long' } });
      await fetch(`${api.url}/auth/v1/_old`); expect(await come(s, old)).toMatchObject({ problem: { message: FAILED } }); await nobody();
      const once = await leave(s, 'mine@g.local'); expect(await come(s, once)).toMatchObject({ why: 'in' }); await out(s);
      expect(await come(s, once)).toMatchObject({ problem: { message: FAILED } }); await nobody();
      for (const area of ['center', 'admin'] as Area[]) { const site = newStore(area); expect([site.providers, site.startWith, site.finishWith, site.shownAgain], area).toEqual([undefined, undefined, undefined, undefined]); }
      expect(createLiveStore(api.url, PUBLIC_KEY, 'customer', () => 'customer').startWith).toBeUndefined(); // switched off
    });
    it('A3: a center or an admin who comes in this way is still a center or an admin', async () => {
      for (const [email, role] of [[EMAIL.centerB, 'center'], [EMAIL.admin, 'admin']]) { const s = newStore(); expect(await come(s, await leave(s, email))).toEqual({ why: 'in', first: false }); expect((await s.currentUser())!.role).toBe(role); await out(s); }
    });
    it('A4: a stranger’s password for an email that was never confirmed stops working, and nothing they typed stays', async () => {
      const email = 'owner@mail.test.local', stranger = newStore();
      await stranger.signUp({ email, password: 'strangers-own', full_name: 'Stranger', phone: '01000000088', role: 'center' }); expect(await stranger.currentUser()).toBeNull();
      const s = newStore(); expect(await come(s, await leave(s, email, 'in', '&name=Real%20Owner'))).toEqual({ why: 'in', first: true });
      expect(await s.currentUser()).toMatchObject({ full_name: 'Real Owner', phone: null, role: 'customer' }); expect(await users(email)).toBe(1); await out(s);
      await expect(stranger.signIn(email, 'strangers-own')).rejects.toThrow('Email or password is wrong');
      // Why "Confirm email" must stay on: without it the same story leaves the stranger inside
      await stranger.signUp({ email: 'open@g.local', password: 'strangers-own', full_name: 'Stranger', phone: '01000000088', role: 'customer' }); await out(stranger);
      expect(await come(s, await leave(s, 'open@g.local'))).toMatchObject({ why: 'in' }); await out(s);
      await stranger.signIn('open@g.local', 'strangers-own'); expect((await stranger.currentUser())!.full_name).toBe('Stranger'); await out(stranger);
    });
    it('A7: cancelled, failed, switched off, no connection, and a browser that saves nothing', async () => {
      const s = newStore(), problem = (message: string) => ({ why: 'in', first: false, problem: { message } });
      expect(await come(s, await leave(s, 'x@g.local', 'in', '&error=access_denied'))).toMatchObject(problem('You did not finish with Google'));
      expect(await come(s, await leave(s, 'x@g.local', 'in', '&error=server_error'))).toMatchObject(problem(FAILED));
      const x = await leave(s, 'x@g.local'); api.fault = (u) => (u.includes('grant_type=pkce') ? 'drop' : undefined); expect(errorKey((await come(s, x))!.problem!.message)).toBe('err.network'); api.fault = null;
      const y = await leave(s, 'x@g.local'); api.fault = (u) => (u.includes('/profiles') ? 500 : undefined); expect((await come(s, y))!.problem).toBeTruthy(); api.fault = null; expect(await s.currentUser()).toBeNull(); // nobody is half signed in
      went = ''; api.google = false; await expect(s.startWith!('google', 'in')).rejects.toThrow('Continuing with Google is switched off'); api.google = true;
      api.fault = (u) => (u.includes('/settings') ? 'drop' : undefined); await expect(s.startWith!('google', 'in')).rejects.toThrow('Failed to fetch'); api.fault = null;
      const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('blocked'); }); await expect(s.startWith!('google', 'in')).rejects.toThrow('This browser saves nothing, so Google cannot bring you back'); set.mockRestore();
      expect(went).toBe(''); expect(await users('nobody@g.local')).toBe(0);
    });
    it('A8: deleting without a password: Google again, the same account, within 5 minutes, and then a new start', async () => {
      const email = 'leaver@g.local', s = newStore(); await come(s, await leave(s, email)); const id = (await s.currentUser())!.id;
      await expect(s.deleteAccount(null)).rejects.toThrow('Continue with Google again'); await expect(s.deleteAccount('anything')).rejects.toThrow('The password is wrong');
      const hint = await leave(s, 'somebody@g.local', 'delete'); expect(new URL(went).searchParams.get('login_hint')).toBe(email);
      expect(await come(s, hint)).toMatchObject({ why: 'delete', problem: { message: 'This is another Google account' } }); expect(s.shownAgain!()).toBe(false); expect((await s.currentUser())!.id).toBe(id);
      await come(s, await leave(s, email, 'delete')); expect(s.shownAgain!()).toBe(true); s.closeShown!(); await expect(s.deleteAccount(null)).rejects.toThrow('Continue with Google again'); // the page was closed
      api.ago = 301; await come(s, await leave(s, email, 'delete')); await expect(s.deleteAccount(null)).rejects.toThrow('Continue with Google again'); expect([s.shownAgain!(), await users(email)]).toEqual([false, 1]); // the page stayed open too long
      api.ago = 0; await come(s, await leave(s, email, 'delete'));
      api.lose = (u) => u.includes('delete_my_account'); await s.deleteAccount(null); api.lose = null; // the answer got lost, but it happened
      expect(await users(email)).toBe(0); expect(await s.currentUser()).toBeNull(); expect(disk.size).toBe(0);
      expect(await come(s, await leave(s, email))).toEqual({ why: 'in', first: true }); expect((await s.currentUser())!.id).not.toBe(id); await out(s);
    });
  });

  it('C: an admin closes a center with the own password again, sees who to call, and the owner starts again', async () => {
    const email = 'closing@api.local', site = newStore('center'); await site.signUp({ email, password: PASSWORD, full_name: 'Mounir', phone: '01000000077', role: 'center' });
    const made = { name: 'Closing Garage', name_ar: null, address_ar: null, lat: null, lng: null, area: 'Nozha', address: '5 Gone St', phone: '16000', whatsapp: '01000000077', opens_at: '09:00', closes_at: '19:00', closed_days: [], response_hours: 2, brand_ids: [1, 2, 3] };
    await site.saveCenter(made as never); const id = (await site.myCenter())!.id; await admin.setCenterStatus(id, 'approved');
    await expect(admin.closeCenter(id, 'Closing Garage', PASSWORD, totp(SECRET))).rejects.toThrow('Suspend the center before you close it');
    await admin.setCenterStatus(id, 'suspended', 'Asked to leave');
    const visit = (await row(`insert into bookings (customer_id, car_id, center_id, package_id, day, win, status, quoted_price_egp, ends_at, confirmed_at, confirmed_by) select '${USERS.customerA}', '${CARS.a}', $1, '${SERVICES.a}', $2, 'dropoff', 'confirmed', 1, now() + interval '9 days', now(), 'center' returning id`, [id, day])).id as string;
    await expect(admin.closeCenter(id, 'Closing Garage', 'wrong')).rejects.toThrow('The password is wrong');
    await expect(admin.closeCenter(id, 'Closing Garage', PASSWORD)).rejects.toThrow('Not allowed'); await expect(admin.closeCenter(id, 'Closing Garage', PASSWORD, wrongCode(SECRET))).rejects.toThrow('The code is wrong or too old'); // the password alone is not enough
    await expect(admin.closeCenter(id, 'Closing', PASSWORD, totp(SECRET))).rejects.toThrow('Type the name of the center as it is written here');
    const before = api.sessions.size; api.lose = (u) => u.includes('admin_close_center'); await admin.closeCenter(id, 'Closing Garage', PASSWORD, totp(SECRET)); api.lose = null; // the answer got lost, but it happened
    await vi.waitFor(() => expect(api.sessions.size).toBeLessThanOrEqual(before)); // the check left no session behind
    expect((await admin.allCenters()).find((c) => c.id === id)).toMatchObject({ name: 'Closing Garage', status: 'suspended', phone: '16000', whatsapp: '01000000077', address: '5 Gone St', closed_at: expect.any(String) });
    expect(await admin.blockedVisits(id)).toMatchObject([{ id: visit, status: 'cancelled', customer: { full_name: expect.any(String), phone: '01000000001' } }]);
    expect(await customer.getCenter(id)).toMatchObject({ name: 'Closing Garage', phone: '', whatsapp: null, address: '' }); expect(await other.getCenter(id)).toBeNull();
    for (const status of ['approved', 'suspended'] as const) await expect(admin.setCenterStatus(id, status, 'x')).rejects.toThrow('This center is closed for good');
    expect(await site.currentUser()).toBeNull(); await expect(newStore('center').signIn(email, PASSWORD)).rejects.toThrow('Email or password is wrong');
    const again = newStore('center'); await again.signUp({ email, password: PASSWORD, full_name: 'Mounir', phone: '01000000077', role: 'center' }); expect(await again.myCenter()).toBeNull();
  });

  it('D, H1: deleting an account: an old sign-in, a lost answer, the token afterwards, and the same email again', async () => {
    const email = 'gone@api.local', s = newStore(); await s.signUp(person(email)); const car = await s.saveCar({ car_model_id: MODELS.a, year: 2020, plate: 'GONE 1' }), { id } = (await s.currentUser())!;
    // A copied session that is older than 5 minutes, also when it was renewed a moment ago
    const old = await steal(email); for (const x of await sessionsOf(email)) for (const m of x.amr) m.timestamp -= 301;
    const renewed = await (await fetch(`${api.url}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', body: JSON.stringify({ refresh_token: old.refresh_token }) })).json() as { access_token: string };
    expect(await raw(renewed.access_token, '/rest/v1/rpc/delete_my_account', {})).toMatchObject([400, expect.stringContaining('Type your password again to delete the account')]);
    await expect(s.deleteAccount('not it')).rejects.toThrow('The password is wrong');
    const own = await center.savePackage({ center_id: CENTERS.a, name: 'For the deletion', kind: 'other', duration_min: 30 } as never), service = own.id;
    await center.savePrice({ package_id: service, car_model_id: MODELS.a, price_egp: PRICE.a, includes: null, interval_km: null, interval_days: null } as never);
    const booking = await s.createBooking({ car_id: car.id, center_id: CENTERS.a, package_id: service, day, win: 'dropoff', expected_price_egp: PRICE.a });
    await expect(s.deleteAccount(PASSWORD)).rejects.toThrow('You still have an open booking. Cancel it, or wait until the visit is finished'); await s.cancelBooking(booking);
    api.fault = (u) => (u.includes('delete_my_account') ? 'drop' : undefined); await expect(s.deleteAccount(PASSWORD)).rejects.toThrow(); expect((await s.currentUser())!.id).toBe(id); // it never arrived
    api.fault = null;
    for (const [who, page] of [['centerA', 'center'], ['admin', 'admin']] as const) await expect((async () => { const x = newStore(page); await x.signIn(EMAIL[who], PASSWORD); await x.deleteAccount(PASSWORD); })()).rejects.toThrow(/cannot be deleted here/);
    const { access_token } = await steal(email); api.lose = (u) => u.includes('delete_my_account');
    await s.deleteAccount(PASSWORD); // done, but the answer got lost: the store asks and finds out
    api.lose = null; expect(await s.currentUser()).toBeNull(); expect(await row('select count(*)::int n from auth.users where id = $1', [id])).toEqual({ n: 0 });
    // The token is still valid for an hour, and gets nothing
    for (const [f, input] of [['create_booking', { p_car: car.id, p_center: CENTERS.a, p_package: service, p_day: day, p_win: 'morning', p_expected_price: PRICE.a }], ['delete_my_account', {}], ['archive_car', { p_car: car.id }]] as const) expect(await raw(access_token, `/rest/v1/rpc/${f}`, input), f).toEqual([400, expect.stringMatching(/"message":"(Sign in first|Not allowed)"/)]);
    for (const t of ['profiles', 'cars', 'bookings', 'centers', 'reviews', 'service_records']) expect(await (await fetch(`${api.url}/rest/v1/${t}?select=id`, { headers: { authorization: `Bearer ${access_token}` } })).json(), t).toEqual([]);
    expect((await raw(access_token, '/rest/v1/cars', { owner_id: id, car_model_id: MODELS.a, year: 2020 }))[0]).toBeGreaterThanOrEqual(400);
    await s.signUp(person(email)); expect([(await s.currentUser())!.id === id, (await s.myCars()).length, (await s.myBookings()).length]).toEqual([false, 0, 0]);
  });

  it('messages: from a booking to an email, through the real API, and closed to everybody else', async () => {
    await api.owner.exec(`${NET}; select private.set_sender('${ADDRESS}'); select private.expire_requests(); delete from private.messages`);
    await center.saveLanguage!('en'); expect((await center.currentUser())!.lang).toBe('en');
    const service = await center.savePackage({ center_id: CENTERS.a, name: '<i>Wash</i>', kind: 'other', duration_min: 30 } as never);
    await center.savePrice({ package_id: service.id, car_model_id: MODELS.b, price_egp: 500, includes: null, interval_km: null, interval_days: null } as never);
    const id = await other.createBooking({ car_id: CARS.b, center_id: CENTERS.a, package_id: service.id, day: (await row(`select ((now() at time zone 'Africa/Cairo')::date + 20)::text d`)).d, win: 'afternoon', expected_price_egp: 500 });
    expect(await admin.messages!()).toMatchObject({ waiting: 1, not_sent: 0, last_sent: null }); await expect(center.messages!()).rejects.toThrow('Not allowed');

    const p = new StandIn(), lines: object[] = [], ready = { url: api.url, key: SECRET_KEY, app: 'https://app.test', provider: p };
    const go = (ticket: string, key = SECRET_KEY) => handle(new Request(ADDRESS, { method: 'POST', headers: { 'x-sala7ny-ticket': ticket } }), { ...ready, key }, { log: (l) => lines.push(l) }).then((r) => r.status);
    expect((await row('select private.start_sending() s')).s).toBe('started'); const { t } = await row(`select headers ->> 'x-sala7ny-ticket' t from net.asked order by id desc limit 1`);
    expect([await go('a'.repeat(64)), await go(t, PUBLIC_KEY)]).toEqual([401, 401]); expect(p.box).toEqual([]); // the right ticket is worth nothing without the key, and the other way round
    expect(await go(t)).toBe(200); expect(await go(t)).toBe(401);
    expect(p.box).toHaveLength(1); expect(p.box[0]).toMatchObject({ to: EMAIL.centerA, subject: expect.stringMatching(/^New booking request: /) }); expect(p.box[0].html).toContain('&#60;i&#62;Wash'); expect(p.box[0].text).toContain(`/index.html#/center/bookings/${id}`);
    expect(await admin.messages!()).toMatchObject({ waiting: 0, oldest: null, last_sent: expect.any(String) }); expect(lines).toMatchObject([{ taken: 1, sent: 1 }]);

    // The same addresses, asked by a visitor and by everybody who is signed in
    const token = async (who: keyof typeof EMAIL) => (await (await fetch(`${api.url}/auth/v1/token?grant_type=password`, { method: 'POST', body: JSON.stringify({ email: EMAIL[who], password: PASSWORD }) })).json() as { access_token: string }).access_token;
    for (const auth of [PUBLIC_KEY, ...await Promise.all((['customerA', 'centerA', 'admin'] as const).map(token))]) {
      const ask = (path: string, body?: object) => fetch(`${api.url}/rest/v1/${path}`, { method: body ? 'POST' : 'GET', headers: { apikey: PUBLIC_KEY, authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then((r) => r.status);
      for (const [path, body] of [['messages', undefined], ['sender', undefined], ['rpc/take_messages', { p_ticket: t }], ['rpc/message_to_send', { p_id: 1, p_lease: id }], ['rpc/message_done', { p_id: 1, p_lease: id, p_result: 'sent' }], ['rpc/queue', { p_kind: 'accepted' }], ['rpc/start_sending', {}], ['rpc/set_sender', { p_url: ADDRESS }], ['rpc/queue_timed', {}]] as const) expect(await ask(path, body), path).toBeGreaterThanOrEqual(401);
    }
    await other.cancelBooking(id);
  });

  describe('two steps for admins', () => {
    const post = (what: string, input: object) => fetch(`${api.url}/auth/v1/${what}`, { method: 'POST', body: JSON.stringify(input) });
    /** Somebody new who became an admin just now, as in section I of the plan. */
    const made = async (email: string) => { await newStore().signUp(person(email)); await row('select private.make_admin($1)', [email]); const s = newStore('admin'); await s.signIn(email, PASSWORD); return s; };
    const phones = async (email: string) => (api.phones.get((await row('select id from auth.users where email = $1', [email])).id) ?? []).map((p) => p.status);

    it('the first time: nothing before the code, a setup that is started again, wrong and late codes, and then everything', async () => {
      const email = 'first@admin.local', s = await made(email);
      expect((await s.currentUser())!.role).toBe('admin'); expect(await s.secondStep!()).toBe('setup');
      for (const ask of [() => s.platformStats(), () => s.messages!(), () => s.findCustomer('01000000001'), () => s.setSupport({ whatsapp: '', phone: '' })]) await expect(ask()).rejects.toThrow('Not allowed');
      await expect(s.allCenters()).rejects.toThrow(); // the plans are missing, so the list doesn't come either
      const old = await s.startSecondStep!(), now = await s.startSecondStep!(); expect(await phones(email)).toEqual(['unverified']); // the older one is gone
      expect(decodeURIComponent(now.picture)).toContain('fill="#ffffff"'); expect(now.picture).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/); expect(now.picture).not.toContain('#');
      await expect(s.finishSecondStep!(totp(old.secret), old.id)).rejects.toThrow('This QR code does not work any more');
      await expect(s.finishSecondStep!(wrongCode(now.secret), now.id)).rejects.toThrow('The code is wrong or too old');
      api.slow = true; await expect(s.finishSecondStep!(totp(now.secret), now.id)).rejects.toThrow('The code is wrong or too old'); api.slow = false;
      api.fault = (u) => (u.includes('/verify') ? 429 : undefined); await expect(s.finishSecondStep!(totp(now.secret), now.id)).rejects.toThrow('Too many requests');
      api.fault = (u) => (u.includes('/factors') ? 'drop' : undefined); await expect(s.finishSecondStep!(totp(now.secret), now.id)).rejects.toThrow(/fetch/); api.fault = null;
      expect(await s.secondStep!()).toBe('setup'); // a refresh in the middle
      let heard = 0; const stop = (s as unknown as { subscribe(f: () => void): () => void }).subscribe(() => { heard++; });
      await s.finishSecondStep!(totp(now.secret), now.id); stop(); expect(heard).toBeGreaterThan(0); // so the page goes on
      expect([await s.secondStep!(), await phones(email)]).toEqual(['done', ['verified']]); expect((await s.platformStats()).centers).toBeGreaterThan(0);
      const again = newStore('admin'); await again.signIn(email, PASSWORD); expect(await again.secondStep!()).toBe('code'); await expect(again.platformStats()).rejects.toThrow('Not allowed');
      await expect(again.startSecondStep!()).rejects.toThrow('Type the code from your phone too'); // the first person to have it keeps it
      await again.finishSecondStep!(totp(now.secret)); expect(await again.secondStep!()).toBe('done');
    });

    it('a copied password: no second phone, no new password, and the finished setup ends sessions with a password only', async () => {
      const email = 'second@admin.local', s = await made(email), stolen = await steal(email), { id, secret } = await s.startSecondStep!(); await s.finishSecondStep!(totp(secret), id);
      expect((await raw(stolen.access_token, '/auth/v1/factors', { factor_type: 'totp', friendly_name: 'thief' }))[0]).toBe(403);
      const thief = await steal(email); expect((await raw(thief.access_token, '/auth/v1/factors', { factor_type: 'totp', friendly_name: 'thief' }))).toEqual([403, expect.stringContaining('insufficient_aal')]);
      expect((await raw(thief.access_token, `/auth/v1/factors/${id}`, {}, 'DELETE'))[0]).toBe(422); expect((await raw(thief.access_token, '/auth/v1/user', { password: 'thiefs-own', current_password: PASSWORD }, 'PUT'))[0]).toBe(401);
    });

    it('an admin with two steps changes the password and stays in, and the other devices do not', async () => {
      const email = 'third@admin.local', s = await made(email), { id, secret } = await s.startSecondStep!(); await s.finishSecondStep!(totp(secret), id);
      const other = newStore('admin'); await other.signIn(email, PASSWORD); await other.finishSecondStep!(totp(secret));
      await expect(s.changePassword!('not it', NEW)).rejects.toThrow('The password is wrong'); await expect(s.changePassword!(PASSWORD, PASSWORD)).rejects.toThrow('Pick a password that you do not use now');
      expect(await s.changePassword!(PASSWORD, NEW)).toEqual({ others: true }); expect(await s.secondStep!()).toBe('done'); expect((await s.platformStats()).centers).toBeGreaterThan(0);
      await expect.poll(async () => (await sessionsOf(email)).length).toBe(1); await newStore('admin').signIn(email, NEW);
    });

    it('a lost phone: after the owner of the project removed it, the old sessions are over and the setup starts again', async () => {
      const email = 'fourth@admin.local', s = await made(email), first = await s.startSecondStep!(); await s.finishSecondStep!(totp(first.secret), first.id);
      const waiting = newStore('admin'); await waiting.signIn(email, PASSWORD); expect(await waiting.secondStep!()).toBe('code');
      await post('_lost', { email }); await expect(waiting.finishSecondStep!(totp(first.secret))).rejects.toThrow('Sign in first'); expect(await waiting.currentUser()).toBeNull();
      const back = newStore('admin'); await back.signIn(email, PASSWORD); expect(await back.secondStep!()).toBe('setup');
      const next = await back.startSecondStep!(); await expect(back.finishSecondStep!(totp(first.secret), next.id)).rejects.toThrow('The code is wrong or too old'); await back.finishSecondStep!(totp(next.secret), next.id); expect(await back.secondStep!()).toBe('done');
    });

    it('customers and centers: a token with two steps opens nothing more', async () => {
      const email = 'curious@center.local', s = newStore('center'); await s.signUp(person(email, 'center'));
      const { id, secret } = await s.startSecondStep!(); await s.finishSecondStep!(totp(secret), id); // somebody can do this by hand, without our screens
      await expect(s.platformStats()).rejects.toThrow('Not allowed'); await expect(s.setCenterStatus(CENTERS.a, 'approved')).rejects.toThrow('Not allowed');
    });
  });

  it('every function of the live store was proven above', () => {
    const calls = new SupabaseStore(null as never, null as never, () => {});
    const isPrivate = ['constructor', 'emit', 'authUser', 'uidOrThrow', 'check', 'rpc', 'withPrivate', 'bookings', 'sb', 'session'];
    const all = [...new Set([...Object.getOwnPropertyNames(SupabaseStore.prototype), ...Object.keys(calls), ...Object.keys(newStore())])].filter((k) => !isPrivate.includes(k) && !DEMO_ONLY.includes(k));
    expect(all).toHaveLength(76);
    expect(all.filter((k) => !worked.has(k))).toEqual([]);
    console.log(`RESULT ${all.length} store functions gave a real answer through PostgREST`);
  });
});

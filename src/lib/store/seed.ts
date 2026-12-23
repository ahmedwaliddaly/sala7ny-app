// Demo data for the in-browser demo. All centers and people are fictional; prices are sample values.
import { MODELS, addDays, today, weekday } from '../logic';
import type {
  Booking, BookingEvent, CapacityWindow, Car, Center, ExtraWork, PackagePrice, Profile, Review, ServicePackage, ServiceRecord, CapacityBlock, Win,
} from '../types';

export interface DB {
  profiles: (Profile & { email: string; password: string })[];
  centers: Center[];
  packages: ServicePackage[];
  prices: PackagePrice[];
  windows: CapacityWindow[];
  blocks: CapacityBlock[];
  cars: Car[];
  bookings: Booking[];
  events: BookingEvent[];
  extras: ExtraWork[];
  records: ServiceRecord[];
  reviews: Review[];
}

const round50 = (n: number) => Math.round(n / 50) * 50;
const iso = (day: string, hour = 10) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).toISOString();

export function buildSeed(): DB {
  const T = today();
  const now = new Date().toISOString();
  /** T + n days, moved off Friday (every demo center is closed): later for future visits, earlier for past ones. */
  const visit = (n: number) => { let d = addDays(T, n); while (weekday(d) === 5) d = addDays(d, n > 0 ? 1 : -1); return d; };

  // Demo exception: these 02 0000 numbers are not mobiles on purpose, so Call and WhatsApp can never reach a real person.
  // The store checks a phone only when it is new or changed.
  const profiles: DB['profiles'] = [
    { id: 'u-ahmed', full_name: 'Ahmed Bahy', phone: '02 0000 1001', role: 'customer', no_show_count: 0, email: 'ahmed@demo.sala7ny', password: 'demo' },
    { id: 'u-sara', full_name: 'Sara Mostafa', phone: '02 0000 1002', role: 'customer', no_show_count: 1, email: 'sara@demo.sala7ny', password: 'demo' },
    { id: 'u-omar', full_name: 'Omar Khaled', phone: '02 0000 1003', role: 'customer', no_show_count: 0, email: 'omar@demo.sala7ny', password: 'demo' },
    { id: 'u-elite', full_name: 'Karim Adel', phone: '02 0000 2001', role: 'center', no_show_count: 0, email: 'elite@demo.sala7ny', password: 'demo' },
    { id: 'u-kraft', full_name: 'Hany Samir', phone: '02 0000 2002', role: 'center', no_show_count: 0, email: 'kraft@demo.sala7ny', password: 'demo' },
    { id: 'u-franco', full_name: 'Mina Fawzy', phone: '02 0000 2003', role: 'center', no_show_count: 0, email: 'franco@demo.sala7ny', password: 'demo' },
    { id: 'u-seven', full_name: 'Youssef Tarek', phone: '02 0000 2004', role: 'center', no_show_count: 0, email: 'seven@demo.sala7ny', password: 'demo' },
    { id: 'u-admin', full_name: 'Sala7ny team', phone: null, role: 'admin', no_show_count: 0, email: 'admin@demo.sala7ny', password: 'demo' },
  ];

  const base = (over: Partial<Center>): Center => ({
    id: '', owner_id: '', name: '', name_ar: null, area: 'Nasr City', address: '', lat: null, lng: null,
    phone: '', whatsapp: null, opens_at: '09:00', closes_at: '19:00', closed_days: [5], response_hours: 2,
    status: 'approved', plan: 'trial', trial_ends_at: addDays(T, 64), monthly_fee_egp: 800,
    rating_avg: 0, rating_count: 0, brand_ids: [], created_at: iso(addDays(T, -26)), ...over,
  });

  const centers: Center[] = [
    base({ id: 'c-elite', owner_id: 'u-elite', name: 'Elite VAG Service', name_ar: 'إيليت لصيانة فولكس فاجن', area: 'Nasr City',
      address: '12 Mostafa El Nahhas St, 8th District, Nasr City', lat: 30.0561, lng: 31.3459, phone: '02 0000 2001', whatsapp: '02 0000 2001',
      brand_ids: [1, 2, 3, 4, 5] }),
    base({ id: 'c-kraft', owner_id: 'u-kraft', name: 'Kraft German Service', name_ar: 'كرافت لصيانة السيارات الألمانية', area: 'New Cairo',
      address: 'Plot 140, Industrial Zone, New Cairo', lat: 30.0074, lng: 31.4913, phone: '02 0000 2002', whatsapp: '02 0000 2002',
      brand_ids: [1, 2, 3, 4, 5], opens_at: '10:00', closes_at: '20:00', trial_ends_at: addDays(T, 12) }),
    base({ id: 'c-franco', owner_id: 'u-franco', name: 'Franco Mecano', name_ar: 'فرانكو ميكانو', area: 'Nasr City',
      address: '7 Abbas El Akkad St, 1st District, Nasr City', lat: 30.0626, lng: 31.328, phone: '02 0000 2003', whatsapp: null,
      brand_ids: [6, 7, 8, 9], plan: 'pro', trial_ends_at: addDays(T, -20) }),
    base({ id: 'c-seven', owner_id: 'u-seven', name: 'Garage Seven', name_ar: 'جراج سڤن', area: 'New Cairo',
      address: 'South 90th St, Fifth Settlement, New Cairo', lat: 30.0216, lng: 31.4556, phone: '02 0000 2004',
      brand_ids: [1, 3], status: 'pending', created_at: iso(addDays(T, -1)) }),
  ];

  // ---- Packages: same menu, priced per model ----
  type P = { key: string; name: string; name_ar: string; kind: ServicePackage['kind']; dur: number; desc: string; base: number; km: number | null; days: number | null; includes: string };
  const vagMenu: P[] = [
    { key: 'sched', name: '10,000 km scheduled service', name_ar: 'صيانة الـ 10,000 كم', kind: 'scheduled', dur: 120, base: 4200, km: 10000, days: 365,
      desc: 'Engine oil to VW 504/507 spec, oil filter, 40-point inspection and service reminder reset.', includes: 'Oil 5W-30 (VW 504/507) + oil filter + inspection' },
    { key: 'oil', name: 'Oil and filter change', name_ar: 'تغيير زيت وفلتر', kind: 'oil', dur: 45, base: 2600, km: 10000, days: 365,
      desc: 'Fully synthetic oil and a genuine-spec filter.', includes: 'Oil 5W-30 + oil filter' },
    { key: 'brakes', name: 'Front brake pads', name_ar: 'تيل فرامل أمامي', kind: 'brakes', dur: 90, base: 3800, km: null, days: null,
      desc: 'Pads, cleaning and a road test. Discs are measured and reported before any extra work.', includes: 'Front pads (OEM spec) + labour' },
    { key: 'filters', name: 'Air and cabin filters', name_ar: 'فلتر هواء وتكييف', kind: 'filters', dur: 30, base: 1500, km: 20000, days: 365,
      desc: 'Engine air filter and cabin pollen filter.', includes: 'Air filter + cabin filter' },
    { key: 'diag', name: 'Computer diagnostics', name_ar: 'كشف كمبيوتر', kind: 'diagnostic', dur: 45, base: 600, km: null, days: null,
      desc: 'Full fault scan with a written report.', includes: 'ODIS/VCDS scan + report' },
  ];
  const frMenu: P[] = [
    { key: 'sched', name: '10,000 km scheduled service', name_ar: 'صيانة الـ 10,000 كم', kind: 'scheduled', dur: 100, base: 3400, km: 10000, days: 365,
      desc: 'Oil to manufacturer spec, oil filter, inspection and reset.', includes: 'Oil 5W-30 + oil filter + inspection' },
    { key: 'oil', name: 'Oil and filter change', name_ar: 'تغيير زيت وفلتر', kind: 'oil', dur: 40, base: 2100, km: 10000, days: 365,
      desc: 'Synthetic oil and filter.', includes: 'Oil + oil filter' },
    { key: 'brakes', name: 'Front brake pads', name_ar: 'تيل فرامل أمامي', kind: 'brakes', dur: 80, base: 3100, km: null, days: null,
      desc: 'Pads, cleaning and road test.', includes: 'Front pads + labour' },
    { key: 'diag', name: 'Computer diagnostics', name_ar: 'كشف كمبيوتر', kind: 'diagnostic', dur: 40, base: 500, km: null, days: null,
      desc: 'Fault scan with report.', includes: 'Diagbox scan + report' },
  ];
  // Brand tier: same service, different parts prices (Audi parts cost more than Cupra's).
  const tier: Record<number, number> = { 1: 1, 2: 1.38, 3: 0.95, 4: 0.92, 5: 1.12, 6: 1, 7: 0.97, 8: 1.32, 9: 0.84 };

  const packages: ServicePackage[] = [];
  const prices: PackagePrice[] = [];
  const addMenu = (centerId: string, menu: P[], factor: number, brandIds: number[], updatedDaysAgo: number) => {
    for (const p of menu) {
      const id = `${centerId}-${p.key}`;
      packages.push({ id, center_id: centerId, name: p.name, name_ar: p.name_ar, kind: p.kind, description: p.desc, duration_min: p.dur, active: true });
      for (const m of MODELS.filter((x) => brandIds.includes(x.brand))) {
        const big = /2\.0|1\.6 THP|35 TFSI/.test(m.engine) ? 1.12 : 1;
        prices.push({
          package_id: id, car_model_id: m.id, price_egp: round50(p.base * (tier[m.brand] ?? 1) * factor * big),
          includes: p.includes, interval_km: p.km, interval_days: p.days, updated_at: iso(addDays(T, -updatedDaysAgo)),
        });
      }
    }
  };
  addMenu('c-elite', vagMenu, 1, [1, 2, 3, 4, 5], 6);
  addMenu('c-kraft', vagMenu.filter((p) => p.key !== 'filters'), 1.08, [1, 2, 3, 4, 5], 19);
  addMenu('c-franco', frMenu, 1, [6, 7, 8, 9], 3);
  addMenu('c-seven', vagMenu.slice(0, 2), 0.96, [1, 3], 1);

  const windows: CapacityWindow[] = [];
  const slotPlan: Record<string, Record<Win, number>> = {
    'c-elite': { morning: 4, afternoon: 3, dropoff: 2 },
    'c-kraft': { morning: 5, afternoon: 4, dropoff: 3 },
    'c-franco': { morning: 3, afternoon: 3, dropoff: 2 },
    'c-seven': { morning: 3, afternoon: 2, dropoff: 1 },
  };
  for (const c of centers) for (let d = 0; d < 7; d++) for (const w of ['morning', 'afternoon', 'dropoff'] as Win[]) {
    windows.push({ center_id: c.id, weekday: d, win: w, slots: c.closed_days.includes(d) ? 0 : slotPlan[c.id][w] });
  }

  const cars: Car[] = [
    { id: 'car-a3', owner_id: 'u-ahmed', car_model_id: 201, year: 2019, plate: 'ر ص ب 4821', current_mileage: 68400, nickname: null },
    { id: 'car-octavia', owner_id: 'u-ahmed', car_model_id: 302, year: 2022, plate: 'س م ل 7310', current_mileage: 31200, nickname: 'Family car' },
    { id: 'car-tiguan', owner_id: 'u-sara', car_model_id: 106, year: 2020, plate: 'ن ه و 2290', current_mileage: 54000, nickname: null },
    { id: 'car-3008', owner_id: 'u-sara', car_model_id: 603, year: 2021, plate: 'ك ج د 8840', current_mileage: 41000, nickname: null },
    { id: 'car-golf', owner_id: 'u-omar', car_model_id: 101, year: 2017, plate: 'ع د ف 5512', current_mileage: 112300, nickname: null },
  ];

  const price = (pkg: string, model: number) => prices.find((p) => p.package_id === pkg && p.car_model_id === model)!.price_egp;
  const bookings: Booking[] = [];
  const events: BookingEvent[] = [];
  const records: ServiceRecord[] = [];
  let ev = 0;
  const book = (o: Partial<Booking> & Pick<Booking, 'id' | 'customer_id' | 'car_id' | 'center_id' | 'package_id' | 'day' | 'win' | 'status'>, trail: Booking['status'][]) => {
    const car = cars.find((c) => c.id === o.car_id)!;
    const b: Booking = {
      quoted_price_egp: price(o.package_id, car.car_model_id), final_price_egp: null, customer_notes: null, center_note: null,
      proposed_day: null, proposed_win: null, expires_at: null, customer_confirmed: false, mileage_at_service: null,
      created_at: iso(addDays(o.day, -3), 11), updated_at: now, ...o,
    };
    bookings.push(b);
    trail.forEach((s, i) => events.push({
      id: `ev-${++ev}`, booking_id: b.id, status: s, note: null,
      actor: s === 'requested' || s === 'cancelled' ? 'customer' : 'center',
      created_at: iso(i === 0 ? addDays(o.day, -3) : i === 1 ? addDays(o.day, -3) : o.day, 9 + i),
    }));
    return b;
  };
  const done = (b: Booking, finalPrice: number, mileage: number, nextKm: number | null, nextDays: number | null, title: string) => {
    b.final_price_egp = finalPrice; b.mileage_at_service = mileage;
    records.push({ id: `rec-${b.id}`, car_id: b.car_id, booking_id: b.id, center_id: b.center_id, title, service_date: b.day, mileage,
      price_egp: finalPrice, next_service_date: nextDays ? addDays(b.day, nextDays) : null, next_service_km: nextKm ? mileage + nextKm : null,
      verified: true, notes: null });
  };
  const fullTrail: Booking['status'][] = ['requested', 'confirmed', 'arrived', 'in_progress', 'completed'];

  const b1 = book({ id: 'b-1001', customer_id: 'u-ahmed', car_id: 'car-a3', center_id: 'c-elite', package_id: 'c-elite-sched', day: visit(-120), win: 'morning', status: 'completed' }, fullTrail);
  done(b1, b1.quoted_price_egp, 58200, 10000, 365, '10,000 km scheduled service');
  const b6 = book({ id: 'b-1006', customer_id: 'u-omar', car_id: 'car-golf', center_id: 'c-elite', package_id: 'c-elite-sched', day: visit(-200), win: 'dropoff', status: 'completed' }, fullTrail);
  done(b6, b6.quoted_price_egp, 98900, 10000, 365, '10,000 km scheduled service');
  const b9 = book({ id: 'b-1009', customer_id: 'u-omar', car_id: 'car-golf', center_id: 'c-elite', package_id: 'c-elite-diag', day: visit(-45), win: 'afternoon', status: 'completed' }, fullTrail);
  done(b9, b9.quoted_price_egp, 109700, null, null, 'Computer diagnostics');
  const b7 = book({ id: 'b-1007', customer_id: 'u-sara', car_id: 'car-tiguan', center_id: 'c-kraft', package_id: 'c-kraft-sched', day: visit(-60), win: 'morning', status: 'completed' }, fullTrail);
  done(b7, b7.quoted_price_egp, 49800, 10000, 365, '10,000 km scheduled service');
  book({ id: 'b-1008', customer_id: 'u-sara', car_id: 'car-tiguan', center_id: 'c-elite', package_id: 'c-elite-oil', day: visit(-30), win: 'morning', status: 'no_show' }, ['requested', 'confirmed', 'no_show']);

  book({ id: 'b-1002', customer_id: 'u-ahmed', car_id: 'car-octavia', center_id: 'c-elite', package_id: 'c-elite-oil', day: visit(1), win: 'morning', status: 'confirmed' }, ['requested', 'confirmed']);
  book({ id: 'b-1003', customer_id: 'u-sara', car_id: 'car-tiguan', center_id: 'c-elite', package_id: 'c-elite-sched', day: visit(2), win: 'afternoon', status: 'requested',
    customer_notes: 'Slight vibration when braking at high speed, please check.', expires_at: new Date(Date.now() + 95 * 60000).toISOString(), created_at: now }, ['requested']);
  book({ id: 'b-1004', customer_id: 'u-omar', car_id: 'car-golf', center_id: 'c-elite', package_id: 'c-elite-brakes', day: visit(0), win: 'morning', status: 'in_progress', customer_confirmed: true }, ['requested', 'confirmed', 'arrived', 'in_progress']);
  book({ id: 'b-1005', customer_id: 'u-sara', car_id: 'car-3008', center_id: 'c-franco', package_id: 'c-franco-oil', day: visit(3), win: 'morning', status: 'requested',
    expires_at: new Date(Date.now() + 70 * 60000).toISOString(), created_at: now }, ['requested']);

  records.push({ id: 'rec-manual-1', car_id: 'car-octavia', booking_id: null, center_id: null, title: 'Oil change at a local workshop',
    service_date: addDays(T, -345), mileage: 22100, price_egp: 1900, next_service_date: addDays(T, 20), next_service_km: 32100, verified: false,
    notes: 'Added by owner' });

  const extras: ExtraWork[] = [
    { id: 'x-1', booking_id: 'b-1004', description: 'Rear brake discs are below minimum thickness (19.2 mm, minimum 20 mm). Replace both rear discs.', price_egp: 2400, status: 'pending', created_at: now, decided_at: null },
  ];

  const reviews: Review[] = [
    { id: 'rv-1', booking_id: 'b-1001', center_id: 'c-elite', customer_id: 'u-ahmed', rating: 5, comment: 'The price in the app was exactly what I paid. They sent photos before replacing anything.', created_at: iso(addDays(T, -119)) },
    { id: 'rv-2', booking_id: 'b-1006', center_id: 'c-elite', customer_id: 'u-omar', rating: 4, comment: 'Finished on time. Waiting area is small.', created_at: iso(addDays(T, -199)) },
    { id: 'rv-3', booking_id: 'b-1007', center_id: 'c-kraft', customer_id: 'u-sara', rating: 5, comment: 'Drop-off in the morning, car ready by 4pm.', created_at: iso(addDays(T, -59)) },
  ];
  for (const c of centers) {
    const r = reviews.filter((x) => x.center_id === c.id);
    c.rating_count = r.length;
    c.rating_avg = r.length ? Math.round((r.reduce((s, x) => s + x.rating, 0) / r.length) * 10) / 10 : 0;
  }

  const blocks: CapacityBlock[] = [
    { id: 'blk-1', center_id: 'c-elite', day: visit(1), win: 'morning', slots: 1, reason: 'Phone booking: Mr. Hossam, Passat' },
  ];

  return { profiles, centers, packages, prices, windows, blocks, cars, bookings, events, extras, records, reviews };
}

import { describe, expect, it } from 'vitest';
import { fillText, fmtBy, fmtClock, fmtTime } from '../../src/lib/i18n';
import { carLabel, dayBlocked, placeLine } from '../../src/lib/logic';
import { buildSeed } from '../../src/lib/store/seed';
import * as admin from '../../src/locales/admin';
import * as center from '../../src/locales/center';
import * as common from '../../src/locales/common';
import * as customer from '../../src/locales/customer';

const ar = { ...common.ar, ...customer.ar } as Record<string, string>;
const en = { ...common.en, ...customer.en } as Record<string, string>;
const plain = (s: string) => s.replace(/\u00a0/g, ' ');

describe('deadlines', () => {
  const at = new Date('2026-12-23T22:00:00+02:00');
  it.each([
    ['2026-12-23T23:30', 'today, 11:30 PM', 'النهارده، 11:30 م'],
    ['2026-12-24T11:00', 'tomorrow, 11:00 AM', 'بكرة، 11:00 ص'],
    ['2026-12-24T00:00', 'today, midnight', 'النهارده، نص الليل'], // the end of the 23rd, not of the 24th
    ['2026-12-26T09:05', 'Sat 26 Dec, 9:05 AM', 'السبت، 26 ديسمبر، 9:05 ص'],
  ])('%s', (time, english, arabic) => {
    const iso = new Date(`${time}:00+02:00`).toISOString();
    expect(plain(fmtBy(iso, 'en', (k) => en[k], at)).replace('Sat,', 'Sat')).toBe(english);
    expect(plain(fmtBy(iso, 'ar', (k) => ar[k], at))).toBe(arabic);
  });
});

describe('counts', () => {
  const counts = (key: string, name = 'n') => [1, 2, 3, 10, 11, 100].map((n) => fillText(ar[key], { [name]: n, center: 'س' }));
  it('use the four Arabic forms', () => {
    expect(counts('due.days')).toEqual(['يوم', 'يومين', '3 أيام', '10 أيام', '11 يوم', '100 يوم']);
    expect(counts('pkg.months')).toEqual(['شهر', 'شهرين', '3 شهور', '10 شهور', '11 شهر', '100 شهر']);
    expect(counts('centers.reviews').slice(0, 3)).toEqual(['تقييم واحد موثّق', 'تقييمين موثّقين', '3 تقييمات موثّقة']);
    expect(counts('centers.count')[4]).toBe('11 خدمة لعربيتك');
  });
  it('read correctly in the car circle', () => {
    const ring = (texts: Record<string, string>, n: number) => [fillText(texts['ring.days'], { n }), fillText(texts['ring.daysLeft'], { n })];
    expect([1, 2, 5, 12].map((n) => ring(ar, n))).toEqual([['يوم', 'فاضل'], ['يومين', 'فاضلين'], ['5', 'أيام فاضلة'], ['12', 'يوم فاضل']]);
    expect([1, 2].map((n) => ring(en, n))).toEqual([['1', 'day left'], ['2', 'days left']]);
  });
  it('are right on the website too', () => {
    const say = (texts: Record<string, string>, key: string) => [0, 1, 2, 3, 10, 11].map((n) => fillText(texts[key], { n }));
    expect(say(center.ar, 'c.noshows').slice(1)).toEqual(['غاب مرة واحدة', 'غاب مرتين', 'غاب 3 مرات', 'غاب 10 مرات', 'غاب 11 مرة']);
    expect(say(center.en, 'c.noshows').slice(1, 3)).toEqual(['1 missed visit', '2 missed visits']);
    expect(say(center.ar, 'c.plan.left')).toEqual(['فاضل 0 يوم', 'فاضل يوم', 'فاضل يومين', 'فاضل 3 أيام', 'فاضل 10 أيام', 'فاضل 11 يوم']);
    expect(say(center.ar, 'c.insights.month')).toEqual(['0 حجز الشهر ده', 'حجز واحد الشهر ده', 'حجزين الشهر ده', '3 حجوزات الشهر ده', '10 حجوزات الشهر ده', '11 حجز الشهر ده']);
    expect(say(center.en, 'c.plan.repeat').slice(1, 3)).toEqual(['1 customer booked with you more than once.', '2 customers booked with you more than once.']);
  });
  it('show a word on the last day', () => {
    expect([en['ring.today'], ar['ring.today']]).toEqual(['Today', 'النهارده']);
  });
  it('keep two forms in English, also above 1,000', () => {
    expect([1, 2].map((n) => fillText(en['due.daysLate'], { n }))).toEqual(['1 day late', '2 days late']);
    expect(fillText(ar['due.days'], { n: '1,200' })).toBe('1,200 يوم');
  });
});

describe('a removed car', () => {
  it('has a name on its bookings', () => {
    expect([carLabel(null, 'en'), carLabel(null, 'ar')]).toEqual(['Removed car', 'عربية محذوفة']);
  });
});

describe('times', () => {
  it('use 12 hours and never split', () => {
    expect(['09:00', '12:00', '13:00', '19:30', '19:00:00', '00:30'].map((x) => plain(fmtClock(x, 'en')))).toEqual(['9:00 AM', '12:00 PM', '1:00 PM', '7:30 PM', '7:00 PM', '12:30 AM']);
    expect(plain(fmtClock(13 * 60, 'ar'))).toBe('1:00 م');
    expect(fmtClock('09:00', 'en')).toContain('\u00a0');
  });
  it('name midnight', () => {
    for (const x of ['00:00', '24:00', 0, 24 * 60]) expect([fmtClock(x, 'en'), fmtClock(x, 'ar')]).toEqual(['midnight', 'نص الليل']);
  });
  it('show a moment in Cairo time', () => {
    expect(plain(fmtTime('2026-12-23T12:15:00Z', 'en'))).toBe('23 Dec, 2:15 PM');
    expect(plain(fmtTime('2026-12-23T12:15:00Z', 'ar'))).toBe('23 ديسمبر، 2:15 م');
  });
});

describe('days', () => {
  const elite = buildSeed().centers.find((c) => c.id === 'c-elite')!; // 9:00 to 19:00, closed on Friday
  const spots = (free: number, total = 3) => ({ morning: { free, total }, afternoon: { free, total }, dropoff: { free, total } });
  const at = (time: string) => new Date(`2026-12-23T${time}:00+02:00`); // Wednesday
  it('say why they can’t be picked', () => {
    expect(dayBlocked(elite, '2026-12-25', spots(3), at('08:00'))).toBe('closed');
    expect(dayBlocked(elite, '2026-12-24', spots(0, 0), at('08:00'))).toBe('closed'); // the center closed this one day
    expect(dayBlocked(elite, '2026-12-23', spots(3), at('19:00'))).toBe('over');
    expect(dayBlocked(elite, '2026-12-24', spots(0), at('08:00'))).toBe('full');
    expect(dayBlocked(elite, '2026-12-24', spots(1), at('08:00'))).toBeNull();
    expect(dayBlocked(elite, '2026-12-24', undefined, at('08:00'))).toBeNull();
  });
  it('count only the times that are still open today', () => {
    expect(dayBlocked(elite, '2026-12-23', { ...spots(0), morning: { free: 3, total: 3 } }, at('14:00'))).toBe('full');
  });
});

describe('Arabic text', () => {
  it('uses the Arabic comma', () => {
    for (const [key, text] of Object.entries({ ...ar, ...center.ar, ...admin.ar })) expect(text, key).not.toMatch(/[\u0621-\u064A],|,\s?[\u0621-\u064A]/);
  });
  it('exists for everything the demo centers wrote', () => {
    const db = buildSeed();
    for (const c of db.centers) expect(c.address_ar, c.id).toBeTruthy();
    for (const p of db.packages) expect(p.description_ar, p.id).toBeTruthy();
    for (const p of db.prices) expect(p.includes_ar, p.package_id).toBeTruthy();
    for (const r of db.records) expect(r.title_ar, r.id).toBeTruthy();
  });
});

describe('results for a center', () => {
  const say = (lang: 'en' | 'ar', key: 'c.insights.repeat.n' | 'c.insights.noshow.n', vars: Record<string, number>) => fillText(center[lang][key], vars);
  it('count customers and missed visits', () => {
    expect([1, 3].map((total) => say('en', 'c.insights.repeat.n', { n: 1, total }))).toEqual(['1 of 1 customer', '1 of 3 customers']);
    expect([1, 2, 3, 11].map((total) => say('ar', 'c.insights.repeat.n', { n: 1, total }))).toEqual(['1 من عميل واحد', '1 من عميلين', '1 من 3 عملاء', '1 من 11 عميل']);
    expect([0, 1, 2].map((n) => say('en', 'c.insights.noshow.n', { n }))).toEqual(['0 missed visits', '1 missed visit', '2 missed visits']);
    expect([1, 2, 3, 11].map((n) => say('ar', 'c.insights.noshow.n', { n }))).toEqual(['زيارة واحدة العميل غاب عنها', 'زيارتين العميل غاب عنهم', '3 زيارات العميل غاب عنها', '11 زيارة العميل غاب عنها']);
  });
});

describe('places and cars', () => {
  it('do not repeat an area the address already says', () => {
    const c = { area: 'Nasr City', address: '12 Mostafa St, Nasr City', address_ar: '12 شارع مصطفى، مدينة نصر' };
    expect(placeLine(c, 'Nasr City', 'en')).toEqual({ area: null, address: c.address });
    expect(placeLine(c, 'مدينة نصر', 'ar')).toEqual({ area: null, address: c.address_ar });
    expect(placeLine({ ...c, address: '12 Mostafa St', address_ar: null }, 'مدينة نصر', 'ar')).toEqual({ area: 'مدينة نصر', address: '12 Mostafa St' });
  });
  it('keep the model and the year together', () => {
    const car = buildSeed().cars.find((c) => c.id === 'car-octavia')!;
    expect(carLabel(car, 'en')).toBe('Skoda Octavia\u00a0A8\u00a02022');
  });
});

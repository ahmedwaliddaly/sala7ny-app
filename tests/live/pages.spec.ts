// Every page in live mode, in both languages, with data that has to be there: a wrong zero or an empty list fails too.
import { CARS, CENTERS, PRICE, SERVICES } from '../db/bench';
import { CAR2, expect, language, loaded, open, signIn, test } from './people';

type Look = [name: string, path: string, en: (string | RegExp)[], ar: (string | RegExp)[]];
const main = '#root';
const egp = (n: number) => n.toLocaleString('en-US');

const CUSTOMER: Look[] = [
  ['garage', '/app', ['My garage', '61,500', 'Audi', 'Skoda'], ['عربياتي', '61,500']],
  ['center list', `/app/centers?car=${CARS.a}`, ['Center A', 'Center B', egp(PRICE.a)], ['مركز أ', egp(PRICE.a)]],
  ['center page', `/app/centers/${CENTERS.a}?car=${CARS.a}`, ['Center A', 'Oil change', 'Oil and filter', 'Oil filter', egp(PRICE.a), 'Clear price', 'Ahmed'], ['مركز أ', 'شارع التجربة', 'تغيير زيت', 'زيت وفلتر', 'فلتر زيت']],
  ['booking', `/app/book/${CENTERS.a}/${SERVICES.a}?car=${CARS.a}`, ['Book Oil change', 'Pick a day'], ['تغيير زيت']],
  ['bookings', '/app/bookings', ['Oil change', 'Brake check', 'Full service', 'Removed car', 'Center A', 'Center B'], ['كشف فرامل', 'صيانة كاملة', 'عربية محذوفة', 'مركز أ']],
  ['service book', `/app/history?car=${CARS.a}`, ['Oil change', 'Brake check', 'Center A', egp(PRICE.a + 500), '61,000'], ['تغيير زيت', 'كشف فرامل', 'مركز أ']],
  ['stamp of a renamed, suspended center', `/app/history?car=${CAR2}`, ['Full service', 'Stamp Garage', '40,000'], ['صيانة كاملة', 'جراج الختم']],
  ['account', '/app/account', ['customer-a@test.local'], ['customer-a@test.local']],
];
const CENTER: Look[] = [
  ['today', '/center', ['Requests to answer (1)', 'In the workshop', 'Golf', '1 of 2 used', '0 of 2 used'], ['تغيير زيت']],
  ['schedule', '/center/schedule', ['Oil change', 'Audi'], ['تغيير زيت']],
  ['prices', '/center/prices', ['Oil change', '3/'], ['تغيير زيت']],
  ['capacity', '/center/capacity', ['Capacity'], ['الطاقة']],
  ['customers', '/center/customers', ['Ahmed Fathy', 'Mona Adel', egp(PRICE.a + 1500)], ['Ahmed Fathy', egp(PRICE.a + 1500)]],
  ['results', '/center/insights', ['Completed visits', egp(PRICE.a + 1500), '1 missed visit', '4.0'], [egp(PRICE.a + 1500)]],
  ['plan', '/center/plan', ['800'], ['800']],
  ['profile', '/center/profile', ['Center profile'], ['بيانات المركز']],
];

for (const [who, site, email, size, looks] of [
  ['customer', '/app.html', 'customer-a@test.local', { width: 390, height: 844 }, CUSTOMER],
  ['center', '/index.html', 'center-a@test.local', { width: 1280, height: 900 }, CENTER],
] as const) {
  test.describe(who, () => {
    test.use({ viewport: size });
    for (const [name, path, en, ar] of looks) {
      test(name, async ({ page }) => {
        await signIn(page, who === 'customer' ? '/app.html' : '/index.html#/signin?for=center', email);
        await open(page, `${site}#${path}`);
        for (const [lang, texts] of [['en', en], ['ar', ar]] as const) {
          if (lang === 'ar') await language(page, 'ar');
          await expect(page.locator('h1').first()).toBeVisible();
          if (name === 'account') await expect(page.getByLabel(lang === 'en' ? 'Full name' : 'الاسم بالكامل')).toHaveValue('Ahmed Fathy');
          if (name === 'today') await expect(page.locator('.today-stats b')).toHaveText(['1', '0', '1', '5']); // to answer, booked today, in the workshop, free
          for (const text of texts) await expect.soft(page.locator(main), `${lang}: ${text}`).toContainText(text);
        }
      });
    }
  });
}

test.describe('customer details', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('every booking opens from the list, also with a removed car, a deleted service and a suspended center', async ({ page }) => {
    await signIn(page, '/app.html', 'customer-a@test.local');
    await open(page, '/app.html#/app/bookings');
    const links = await page.locator('a.booking-row').evaluateAll((all: HTMLAnchorElement[]) => all.map((a) => a.getAttribute('href')!));
    expect(links).toHaveLength(6);
    const titles: string[] = [];
    for (const link of links) {
      await open(page, `/app.html${link}`);
      titles.push(`${await page.locator('h1').first().innerText()} | ${(await page.locator('.band p.muted').first().innerText()).replace(/\u00a0/g, ' ')}`);
    }
    expect(titles.sort()).toEqual(['Brake check | Center A — Audi A3 2019', 'Full service | Other Name — Skoda Octavia A7 2020', ...Array(3).fill('Oil change | Center A — Audi A3 2019'), 'Oil change | Center B — Removed car']);
  });
  test('stamps say who did the work, never "Added by owner"', async ({ page }) => {
    await signIn(page, '/app.html', 'customer-a@test.local');
    await open(page, `/app.html#/app/history?car=${CAR2}`);
    await expect(page.getByRole('img', { name: /Stamp Garage/ })).toHaveCount(1);
    await expect(page.getByText('Added by owner')).toHaveCount(0);
    await expect(page.getByText('Other Name')).toHaveCount(0);
  });
});

test('center: the page of a finished visit and of a car in the workshop', async ({ page }) => {
  await signIn(page, '/index.html#/signin?for=center', 'center-a@test.local');
  await open(page, '/index.html#/center');
  await page.locator('a[href^="#/center/bookings/"]').first().click();
  await loaded(page);
  await expect(page.locator(main)).toContainText('Oil change');
});

test('admin: list, details and numbers', async ({ page }) => {
  await signIn(page, '/index.html#/admin', 'admin@test.local');
  for (const text of ['Center A', 'Center B', 'Other Name']) await expect(page.locator(main)).toContainText(text);
  await page.getByRole('button', { name: 'Details Center A' }).click(); await loaded(page);
  const details = page.locator(`[data-center="${CENTERS.a}"] + .detail-row`);
  await expect(details).toContainText('Oil change');
  await expect(details).not.toContainText('Brake check'); // deleted
  await language(page, 'ar');
  await expect(page.locator(main)).toContainText('مركز أ');
});

test('signed out: the landing page is open, and the center list and center page ask to sign in', async ({ page, seen }) => {
  await open(page, '/index.html');
  await expect(page.locator('h1').first()).toBeVisible();
  for (const path of ['/app/centers', `/app/centers/${CENTERS.a}`, `/app/book/${CENTERS.a}/${SERVICES.a}?car=${CARS.a}`, '/app/history']) {
    await page.goto('about:blank'); await open(page, `/app.html#${path}`);
    await expect(page.locator('input[type=password]')).toBeVisible();
  }
  for (const path of ['/center', '/admin']) {
    await page.goto('about:blank'); await open(page, `/index.html#${path}`);
    await expect(page.locator('input[type=password]')).toBeVisible();
  }
  expect(seen.requests.filter((r) => r.includes('free_spots'))).toEqual([]);
  expect(seen.requests.filter((r) => r.includes('/rest/v1'))).toEqual([]);
});

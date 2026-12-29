import { expect, test, type Page } from '@playwright/test';

// Batch 3 in the demo: removing a car or a service keeps its history, and data saved before this change still opens.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = any;
const KEY = 'sala7ny-demo-v3';
const change = (page: Page, fn: (d: Db) => void) => page.evaluate(([key, code]) => {
  const db = JSON.parse(localStorage.getItem(key)!); new Function('d', `(${code})(d)`)(db); localStorage.setItem(key, JSON.stringify(db));
}, [KEY, fn.toString()]);
const read = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), KEY) as Promise<Db>;
const speak = (page: Page, lang: string) => page.evaluate((l) => localStorage.setItem('sala7ny-lang', l), lang);
let errors: string[];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
});
test.afterEach(() => { expect(errors).toEqual([]); });
const signIn = async (page: Page, url: string, who: RegExp) => { await page.goto(url); await page.getByRole('button', { name: who }).click(); await expect(page.locator('input[type=password]')).toHaveCount(0); };

for (const [lang, size] of [['en', { width: 390, height: 844 }], ['ar', { width: 390, height: 844 }], ['en', { width: 1280, height: 900 }], ['ar', { width: 1280, height: 900 }]] as const) {
  test(`the questions say truthfully what happens (${lang}, ${size.width}px)`, async ({ page }) => {
    await page.setViewportSize(size);
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const dialog = page.getByRole('dialog');
    await signIn(page, '/app.html', /Ahmed/); await speak(page, lang); await page.reload();
    await page.locator('button[aria-haspopup=dialog]').first().click();
    await dialog.locator('.danger').click();
    await expect(dialog).toContainText(lang === 'en' ? 'Your past bookings stay in your list, and the centers keep their visits.' : 'حجوزاتك القديمة هتفضل في قايمتك، والزيارات هتفضل عند المراكز.');
    await fits();
    if (process.env.SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/remove-car-${lang}-${size.width}.png`, animations: 'disabled' }); }

    await speak(page, 'en'); await signIn(page, '/index.html#/signin', /Elite VAG/); await speak(page, lang);
    await page.goto('/index.html#/center/prices'); await page.reload();
    await page.getByRole('button', { name: lang === 'en' ? 'Delete' : 'حذف', exact: true }).click();
    await expect(dialog).toContainText(lang === 'en' ? 'Bookings that already have it stay as they are.' : 'الحجوزات اللي عليها هتفضل زي ما هي.');
    await fits();
    if (process.env.SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/delete-service-${lang}-${size.width}.png`, animations: 'disabled' }); }
    await page.goto('/app.html#/app/history?car=car-a3'); await page.reload();
    await expect(page.locator('.stamp')).toHaveCount(1);
    await fits();
    if (process.env.SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/service-book-${lang}-${size.width}.png`, animations: 'disabled' }); }
  });
}

test('data from before this change opens on every page, also where a car, service or center is really gone', async ({ page }) => {
  await signIn(page, '/app.html', /Ahmed/); await signIn(page, '/index.html#/signin', /Elite VAG/);
  await change(page, (d) => {
    for (const b of d.bookings) { delete b.service_name; delete b.service_name_ar; }
    for (const r of d.records) { delete r.center_name; delete r.center_name_ar; }
    for (const r of d.reviews) delete r.reviewer_name;
    d.packages = d.packages.filter((p: Db) => p.id !== 'c-elite-oil'); d.cars = d.cars.filter((c: Db) => c.id !== 'car-tiguan');
    d.records.push({ ...d.records.find((r: Db) => r.id === 'rec-b-1001'), id: 'rec-lost', booking_id: null, center_id: 'c-gone' });
  });
  const { seed_id } = await read(page);
  const app = async (path: string, ...texts: string[]) => { await page.goto(`/app.html#${path}`); await page.reload(); for (const t of texts) await expect(page.locator('#root')).toContainText(t); };
  await app('/app', 'My garage'); await app('/app/bookings', 'Removed service', 'Elite VAG Service');
  await app('/app/bookings/b-1001', 'Audi'); await app('/app/bookings/b-1002', 'Removed service'); await app('/app/centers/c-elite?car=car-a3', 'Ahmed', 'Omar');
  await app('/app/history?car=car-a3', 'Elite VAG Service', 'Stamped by center');
  await expect(page.locator('.stamp')).toHaveCount(1); await expect(page.getByText('Added by owner')).toHaveCount(0);
  for (const path of ['', '/schedule', '/prices', '/capacity', '/customers', '/insights', '/plan', '/profile', '/bookings/b-1003', '/bookings/b-1008', '/bookings/b-1001']) {
    await page.goto(`/index.html#/center${path}`); await page.reload();
    await expect(page.locator('h1').first()).not.toBeEmpty(); await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
  }
  expect((await read(page)).seed_id).toBe(seed_id); // no reset
});

test('after a rename and a suspension, the service book keeps the stamp and the names of the day', async ({ page }) => {
  await signIn(page, '/app.html', /Ahmed/);
  await change(page, (d) => {
    const c = d.centers.find((x: Db) => x.id === 'c-elite'); c.name = 'New Name'; c.name_ar = 'اسم جديد'; c.status = 'suspended';
    d.packages.find((x: Db) => x.id === 'c-elite-sched').name = 'New service';
  });
  await page.goto('/app.html#/app/history?car=car-a3'); await page.reload();
  await expect(page.getByRole('img', { name: /Elite VAG/ })).toHaveCount(1);
  await expect(page.locator('.book')).not.toContainText('New');
  await page.goto('/app.html#/app/bookings/b-1001'); await expect(page.locator('h1').first()).toBeVisible(); await expect(page.locator('h1').first()).not.toHaveText('New service');
});

test('a removed car keeps its bookings, and a deleted service its agreed visit', async ({ page }) => {
  await signIn(page, '/app.html', /Ahmed/);
  await page.getByRole('button', { name: /More options for Audi/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove car' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove car' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /More options for Audi/ })).toHaveCount(0);
  await page.goto('/app.html#/app/bookings/b-1001');
  await expect(page.locator('.band')).toContainText('Removed car'); await expect(page.locator('h1').first()).not.toBeEmpty();
  await expect(page.locator('a[href*="history?car="]')).toHaveCount(0);

  await signIn(page, '/index.html#/signin', /Elite VAG/);
  await page.goto('/index.html#/center/prices');
  const { package_id: deleted, service_name: name } = (await read(page)).bookings.find((b: Db) => b.id === 'b-1004');
  await page.evaluate(async (id) => { const { store } = await import('/src/lib/store/index.ts' as string); await store.deletePackage(id); }, deleted);
  await page.goto('/index.html#/center/bookings/b-1004'); await page.reload();
  await expect(page.locator('#root')).toContainText(name);
  const db = await read(page);
  expect(db.packages.find((p: Db) => p.id === deleted).archived_at).toBeTruthy(); expect(db.bookings).toHaveLength(9);
});

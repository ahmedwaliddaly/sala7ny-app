import { devices, expect, test, type Browser, type Page } from '@playwright/test';

// npm run dev:shared. Each browser context is another device: nothing is shared between them except the laptop's data.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = any;
const BASE = `http://localhost:${(Number(process.env.E2E_PORT) || 5199) + 100}`;
const API = `${BASE}/__shared-demo`;
const { defaultBrowserType: _b, ...iphone } = devices['iPhone 14'];
const phone = async (browser: Browser) => (await browser.newContext({ ...iphone, baseURL: BASE })).newPage();
const laptop = async (browser: Browser) => (await browser.newContext({ baseURL: BASE })).newPage();
const readDb = async (page: Page) => (await (await page.request.get(API)).json()).db as Db;
const SOON = { timeout: 2500 }; // "within about 2 seconds"

/** Fresh demo data for everyone, the way the app itself makes it. */
test.beforeEach(async ({ browser }) => {
  const page = await laptop(browser);
  await page.goto('/#/signin');
  await expect(page.getByRole('button', { name: /Elite VAG/ })).toBeVisible();
  const seed = async () => (await readDb(page))?.seed_id;
  await expect.poll(seed).toBeTruthy();
  const before = await seed();
  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('button', { name: 'Reset every device' }).click();
  await expect.poll(seed).not.toBe(before);
  await page.context().close();
});
test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

const center = async (page: Page) => {
  await page.goto('/#/signin');
  await page.getByRole('button', { name: /Elite VAG/ }).click();
  await expect(page.getByRole('heading', { name: /^Today/ })).toBeVisible();
};

test('data saved on the laptop before payments and saved ends opens without a reset', async ({ browser }) => {
  const site = await laptop(browser);
  const { rev, version, db } = await (await site.request.get(API)).json();
  for (const b of db.bookings) for (const k of ['ends_at', 'proposed_ends_at', 'confirmed_at', 'confirmed_by']) delete b[k];
  for (const c of db.centers) { c.trial_ends_at = '2027-02-01'; delete c.trial_ends_on; }
  delete db.payments; delete db.settings;
  expect((await (await site.request.put(API, { data: { id: 'before-payments', rev, version, db } })).json()).ok).toBe(true);
  await center(site);
  await site.goto('/#/center/bookings/b-1003'); await expect(site.locator('#root')).toContainText('Ends ');
  await site.goto('/#/center/plan'); await expect(site.locator('#root')).toContainText('Free trial until 1 February 2027'); await expect(site.locator('#root')).toContainText('No payments yet');
  expect((await readDb(site)).seed_id).toBe(db.seed_id);
});

test('data saved on the laptop before support calls and closed centers opens without a reset', async ({ browser }) => {
  const site = await laptop(browser);
  const { rev, version, db } = await (await site.request.get(API)).json();
  for (const c of db.centers) delete c.closed_at;
  delete db.closed; delete db.settings.support_phone;
  expect((await (await site.request.put(API, { data: { id: 'before-closing', rev, version, db } })).json()).ok).toBe(true);
  await center(site); await site.goto('/#/center/plan'); await site.getByRole('button', { name: 'Contact us' }).click(); await expect(site.locator('main a[href^="tel:"]')).toHaveCount(1);
  const ours = await laptop(browser); await ours.goto('/#/admin'); await ours.getByRole('button', { name: /Sala7ny team/ }).click(); await expect(ours.locator('tr[data-center=c-elite]')).toContainText('Live');
  expect((await readDb(site)).seed_id).toBe(db.seed_id);
});

test('data saved on the laptop before migration 08 opens without a reset, and requests at a suspended center are closed', async ({ browser }) => {
  const site = await laptop(browser), app = await phone(browser);
  const { rev, version, db } = await (await site.request.get(API)).json();
  delete db.actions; for (const r of db.reviews) delete r.hidden_at;
  db.centers.find((c: Db) => c.id === 'c-elite').status = 'suspended';
  expect((await (await site.request.put(API, { data: { id: 'old', rev, version, db } })).json()).ok).toBe(true);
  await site.goto('/#/signin'); await site.getByRole('button', { name: /Elite VAG/ }).click();
  await expect(site.locator('#root')).toContainText('Your center is suspended and hidden from customers.');
  await app.goto('/app.html'); await app.getByRole('button', { name: /Sara/ }).click(); await app.goto('/app.html#/app/bookings/b-1003');
  await expect(app.locator('#root')).toContainText('This center is no longer available. Book another center.');
  expect((await readDb(site)).seed_id).toBe(db.seed_id);
});

test('a customer signs up and books on a phone, the center accepts on the laptop, and the phone shows it', async ({ browser }) => {
  const site = await laptop(browser), app = await phone(browser);
  const problems: string[] = [];
  for (const p of [site, app]) { p.on('pageerror', (e) => problems.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); }); }
  await center(site);

  await app.goto('/app.html');
  await app.getByRole('tab', { name: 'Create account' }).click();
  await app.getByLabel('Full name').fill('Mona Test');
  await app.getByLabel('Mobile').fill('01012345678');
  await app.getByLabel('Email').fill('mona@test.sala7ny');
  await app.getByLabel('Password').fill('password1');
  await app.locator('form .btn-primary').click();
  await app.getByRole('button', { name: /Add (your first |a )?car/i }).first().click();
  const form = app.getByRole('dialog');
  await form.getByLabel('Brand').selectOption({ label: 'Audi' });
  await form.getByLabel('Model').selectOption('201');
  await form.getByLabel('Year').selectOption('2019');
  await form.getByLabel(/mileage/i).fill('50000');
  await form.locator('.btn-primary').click();
  await expect(form).toHaveCount(0);

  const car = (await readDb(app)).cars.at(-1);
  await app.goto(`/app.html#/app/book/c-elite/c-elite-sched?car=${car.id}`);
  await app.locator('.day:not(:first-child):not(:disabled)').first().click();
  await app.locator('.choice:not(:disabled)').first().click();
  await app.getByRole('button', { name: 'Review booking' }).click();
  await app.getByRole('button', { name: 'Send request' }).click();
  await expect(app.getByRole('heading', { name: 'Request sent' })).toBeVisible();

  // No reload anywhere from here.
  const card = site.locator('.request-card', { hasText: 'Mona Test' });
  await expect(card).toBeVisible(SOON);
  await app.locator('.success').getByRole('link', { name: 'View booking' }).click();
  await expect(app.locator('.band .status')).toHaveText('Waiting for reply');
  await card.getByRole('button', { name: 'Accept' }).click();
  await expect(app.locator('.band .status')).toHaveText('Confirmed', SOON);

  // Each device keeps its own user, also after a reload.
  await Promise.all([site.reload(), app.reload()]);
  await expect(site.getByRole('heading', { name: /^Today/ })).toBeVisible();
  await expect(app.locator('.band .status')).toHaveText('Confirmed');
  expect(problems).toEqual([]);
});

test('two devices saving at once keep both changes', async ({ browser }) => {
  const a = await laptop(browser), b = await laptop(browser);
  await center(a);
  await b.goto('/#/signin');
  await b.getByRole('button', { name: /Franco/ }).click();
  await expect(b.getByRole('heading', { name: /^Today/ })).toBeVisible();
  for (const p of [a, b]) await p.goto('/#/center/profile');

  // A's first save is held until B has saved on top of the same revision.
  let release = () => {}, held = false; const answers: boolean[] = [];
  const wait = new Promise<void>((r) => { release = r; });
  await a.route('**/__shared-demo', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    if (!held) { held = true; await wait; }
    const res = await route.fetch(); answers.push((await res.json()).ok);
    await route.fulfill({ response: res });
  });
  await a.getByLabel('Address').fill('Address from A');
  await a.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => held).toBe(true);
  await b.getByLabel('Address').fill('Address from B');
  await b.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(b.getByText('Saved', { exact: true })).toBeVisible();
  await expect(a.getByText('Saved', { exact: true })).toHaveCount(0);
  release();
  await expect(a.getByText('Saved', { exact: true })).toBeVisible();
  expect(answers.slice(0, 2)).toEqual([false, true]); // refused, then saved on top of B's
  const centers = (await readDb(a)).centers;
  expect(centers.find((c: Db) => c.id === 'c-elite').address).toBe('Address from A');
  expect(centers.find((c: Db) => c.id === 'c-franco').address).toBe('Address from B');
});

test('when the laptop is unreachable nothing looks saved, and it works again after', async ({ browser }) => {
  const page = await laptop(browser);
  await center(page);
  await page.goto('/#/center/profile');
  await page.route('**/__shared-demo**', (route) => route.abort());
  await expect(page.getByText('Changes won’t be saved until it’s back.')).toBeVisible({ timeout: 4000 });
  await page.getByLabel('Address').fill('Never saved');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('form').getByRole('alert')).toContainText('nothing was saved');
  await expect(page.getByText('Saved', { exact: true })).toHaveCount(0);
  expect(JSON.stringify(await readDb(page))).not.toContain('Never saved');
  await page.unroute('**/__shared-demo**');
  await expect(page.getByText('Changes won’t be saved until it’s back.')).toHaveCount(0, { timeout: 4000 });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  expect(JSON.stringify(await readDb(page))).toContain('Never saved');
});

test('a reset asks first and reaches every device, and each keeps its language and user', async ({ browser }) => {
  const site = await laptop(browser), app = await phone(browser);
  await center(site);
  await app.goto('/app.html');
  await app.evaluate(() => localStorage.setItem('sala7ny-lang', 'ar'));
  await app.reload();
  await app.getByRole('button', { name: /أحمد/ }).click();
  await expect(app.locator('.bottomnav')).toBeVisible();
  await expect(site.locator('html')).toHaveAttribute('lang', 'en');

  await site.goto('/#/center/profile');
  await site.getByLabel('Address').fill('Before the reset');
  await site.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(site.getByText('Saved', { exact: true })).toBeVisible();
  await app.goto('/app.html#/app/centers/c-elite');
  await expect(app.getByText('Before the reset')).toBeVisible(SOON);

  const before = (await readDb(app)).seed_id;
  await app.locator('.demo-bar button').click();
  await expect(app.getByRole('dialog')).toContainText('ترجّع البيانات من الأول على كل الأجهزة؟');
  await app.getByRole('dialog').getByRole('button', { name: 'إلغاء' }).click();
  await expect(app.getByRole('dialog')).toHaveCount(0);
  expect((await readDb(app)).seed_id).toBe(before);
  await site.getByRole('button', { name: 'Reset demo data' }).click();
  await site.getByRole('button', { name: 'Reset every device' }).click();
  await expect(app.getByText('Before the reset')).toHaveCount(0, SOON);
  expect((await readDb(app)).seed_id).not.toBe(before);
  await expect(site.getByRole('heading', { name: 'Center profile' })).toBeVisible();
  await expect(app.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(app.locator('.bottomnav')).toBeVisible();
});

test('shared data from before Batch 3 still opens on another device, without a reset', async ({ browser }) => {
  const site = await laptop(browser);
  const problems: string[] = [];
  site.on('pageerror', (e) => problems.push(e.message)); site.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  const now = await (await site.request.get(API)).json();
  for (const b of now.db.bookings) { delete b.service_name; delete b.service_name_ar; }
  for (const r of now.db.records) { delete r.center_name; delete r.center_name_ar; }
  for (const r of now.db.reviews) delete r.reviewer_name;
  expect((await (await site.request.put(API, { data: { rev: now.rev, version: now.version, db: now.db, id: 'old-data' } })).json()).ok).toBe(true);
  await site.goto('/app.html');
  await site.getByRole('button', { name: /Ahmed/ }).click();
  await expect(site.getByRole('heading', { name: 'My garage', level: 1 })).toBeVisible(); // signing in opens the garage
  await site.goto('/app.html#/app/history?car=car-a3');
  await expect(site.getByRole('img', { name: /Elite VAG/ })).toHaveCount(1);
  await site.goto('/app.html#/app/bookings');
  await expect(site.locator('.booking-row').first()).toBeVisible();
  expect((await readDb(site)).seed_id).toBe(now.db.seed_id);
  expect(problems).toEqual([]);
});

import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = any;
/** Signs in with the data changed first. */
async function start(page: Page, { lang = 'en', user = 'u-ahmed', change }: { lang?: 'en' | 'ar'; user?: string; change?: (db: Db) => void } = {}) {
  await page.goto('/app.html');
  await expect(page.locator('h1').first()).toBeVisible();
  const db = await page.evaluate(() => JSON.parse(localStorage.getItem('sala7ny-demo-v3')!)) as Db;
  change?.(db);
  await page.evaluate(([json, l, u]) => {
    localStorage.setItem('sala7ny-demo-v3', json); localStorage.setItem('sala7ny-lang', l); localStorage.setItem('sala7ny-demo-session-customer', u);
  }, [JSON.stringify(db), lang, user]);
  await page.reload();
  await expect(page.locator('.bottomnav')).toBeVisible();
}
/** Makes one store method fail like a lost connection, in the copy of the module the app itself loaded. */
const breakStore = (page: Page, method: string, broken: boolean) => page.evaluate(async ([m, on]) => {
  const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/lib/store/index.ts'))!;
  const { store } = await import(/* @vite-ignore */ url);
  if (on) store[m as string] = async () => { throw new Error('Failed to fetch'); }; else delete store[m as string];
}, [method, broken] as const);
const due = (page: Page) => page.locator('.car-due').first();
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d); };
const a3 = (db: Db) => db.records.find((r: Db) => r.id === 'rec-b-1001');

let problems: string[];
test.beforeEach(({ page }) => {
  problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
});
test.afterEach(() => { expect(problems).toEqual([]); });

test('an overdue car shows only what is late', async ({ page }) => {
  await start(page);
  await expect(due(page)).toHaveText('Service overdue — 200 km over (due at 68,200 km)');
  await start(page, { change: (db) => { a3(db).next_service_date = day(-12); } });
  await expect(due(page)).toHaveText('Service overdue — 200 km over (due at 68,200 km) and 12 days late');
  await start(page, { change: (db) => { a3(db).next_service_km = null; } });
  await expect(due(page)).toHaveText('Service overdue — 12 days late');
  await start(page, { change: (db) => { a3(db).next_service_date = day(0); } });
  await expect(due(page)).toContainText('(today)');
});

test('the same in Arabic, with the right plurals', async ({ page }) => {
  await start(page, { lang: 'ar' });
  await expect(due(page)).toHaveText('الصيانة متأخرة — عدّيت الميعاد بـ 200 كم (كان عند 68,200 كم)');
  await start(page, { lang: 'ar', change: (db) => { a3(db).next_service_date = day(-2); } });
  await expect(due(page)).toContainText('كم) وفاتت من يومين');
  await start(page, { lang: 'ar', change: (db) => { a3(db).next_service_km = null; a3(db).next_service_date = day(2); } });
  await expect(page.locator('.ring-label').first()).toHaveText('يومينفاضلين');
});

test('times that fail to load say so in place, and one answer is enough for every day', async ({ page }) => {
  await start(page);
  await breakStore(page, 'freeSpots', true);
  await page.goto('/app.html#/app/book/c-elite/c-elite-sched?car=car-a3');
  const days = page.locator('.day:not(:first-child):not(:disabled)');
  const failed = page.locator('.times-failed');
  for (const n of [0, 1]) {
    await days.nth(n).click();
    await expect(failed).toContainText('No connection. Check your internet and try again.');
    await expect(page.locator('.time')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(failed).toBeInViewport();
  }
  await breakStore(page, 'freeSpots', false);
  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.time').first()).toContainText(/left|Full/);
  await expect(failed).toHaveCount(0);
  await breakStore(page, 'freeSpots', true); // every day was already loaded
  await days.nth(0).click();
  await expect(page.locator('.time').first()).toContainText(/left|Full/);
});

test('the garage asks for what is next: rate, find another center, answer', async ({ page }) => {
  const visit = (id: string, change: Db) => (db: Db) => { db.reviews = []; Object.assign(db.bookings.find((b: Db) => b.id === id), change); };
  const finished = (days: number) => (db: Db) => {
    visit('b-1001', { status: 'completed', completed_at: undefined })(db); // as saved before the demo had completed_at
    db.events = db.events.filter((e: Db) => !(e.booking_id === 'b-1001' && e.status === 'completed'));
    db.events.push({ id: 'done', booking_id: 'b-1001', status: 'completed', actor: 'center', note: null, created_at: new Date(Date.now() - days * 864e5).toISOString() });
  };
  const alert = (text: string) => page.locator('.alert-card', { hasText: text });
  await start(page, { change: finished(6) });
  await expect(alert('Your service is done. Rate your visit.')).toHaveCount(1);
  await alert('Rate your visit').click();
  await expect(page.locator('.stars button').first()).toBeVisible();
  await start(page, { change: finished(7) });
  await expect(page.locator('.car-card').first()).toBeVisible();
  await expect(alert('Rate your visit')).toHaveCount(0);

  await start(page, { change: visit('b-1002', { status: 'rejected' }) });
  await expect(alert('Elite VAG Service couldn’t take this booking. Find another center.')).toHaveCount(1);
  await start(page, { change: visit('b-1002', { status: 'expired' }) });
  await expect(alert('Elite VAG Service didn’t answer in time. Find another center.')).toHaveCount(1);
  await start(page, { change: visit('b-1002', { status: 'rejected', day: day(-1) }) });
  await expect(page.locator('.car-card').first()).toBeVisible();
  await expect(alert('Find another center')).toHaveCount(0);
  await start(page, { change: visit('b-1002', { status: 'requested', proposed_day: day(3), proposed_win: 'morning' }) });
  await expect(alert('Accept it or cancel.')).toHaveCount(1);
});

test('mileage is never cleared or guessed', async ({ page }) => {
  await start(page);
  const card = page.locator('.car-card', { hasText: 'Audi A3' });
  const input = card.getByLabel('Current mileage (km)');
  const save = card.getByRole('button', { name: 'Save' });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('sala7ny-demo-v3')!).cars.find((c: { id: string }) => c.id === 'car-a3').current_mileage);
  await card.getByRole('button', { name: 'Update mileage' }).click();
  await expect(input).toHaveValue('68400');
  await input.fill('');
  await expect(save).toBeDisabled();
  await input.fill('0');
  await save.click();
  await expect(card.getByRole('alert')).toHaveText('Enter the mileage.');
  await input.fill('68k');
  await save.click();
  await expect(card.getByRole('alert')).toHaveText('Enter a whole number, like 68400.');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(await saved()).toBe(68400);
  await card.getByRole('button', { name: 'Cancel' }).click();
  await card.getByRole('button', { name: 'Update mileage' }).click();
  await expect(input).toHaveValue('68400');
  await input.fill('٦٩٬٥٠٠');
  await expect(input).toHaveValue('69500');
  await save.click();
  await expect(card).toContainText('69,500 km');
  expect(await saved()).toBe(69500);
});

test('signing up works with an Arabic keyboard', async ({ page }) => {
  await page.goto('/app.html');
  await page.evaluate(() => localStorage.setItem('sala7ny-lang', 'ar'));
  await page.reload();
  await page.getByRole('tab', { name: 'إنشاء حساب' }).click();
  await page.getByLabel('الاسم بالكامل').fill('منى');
  const phone = page.getByLabel('رقم الموبايل');
  await phone.fill('٠١٠ ١٢٣٤ ٥٦٧٨');
  await expect(phone).toHaveValue('010 1234 5678');
  await page.locator('input[type=email]').fill('mona@example.com');
  await page.locator('input[type=password]').fill('longenough1');
  await page.locator('form button.btn-primary').click();
  await expect(page.locator('.bottomnav')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sala7ny-demo-v3')!).profiles.find((p: { full_name: string }) => p.full_name === 'منى').phone)).toBe('01012345678');
});

test('"Add a car" on other pages opens the form, once', async ({ page }) => {
  await start(page, { change: (db) => { db.cars = db.cars.filter((c: Db) => c.owner_id !== 'u-ahmed'); } });
  await page.goto('/app.html#/app/history');
  await page.getByRole('link', { name: 'Add a car' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(/#\/app$/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add a car' })).toHaveCount(1);
});

test('each page names the tab and takes the focus', async ({ page }) => {
  await start(page);
  await page.locator('.bottomnav').getByRole('link', { name: 'Bookings' }).click();
  await expect(page).toHaveTitle('Bookings | Sala7ny');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('a failed load shows the reason and Try again, never an empty page', async ({ page }) => {
  await start(page);
  for (const [path, method, empty, back] of [
    ['', 'myCars', 'Add your car to see', 'Audi A3 2019'], ['centers', 'listCenters', 'No center services', 'Elite VAG Service'], ['bookings', 'myBookings', 'No bookings yet', 'Oil and filter change'],
    ['history', 'carRecords', 'No services recorded', 'scheduled service'], ['centers/c-elite?car=car-a3', 'getCenter', 'removed', 'Elite VAG Service'],
    ['bookings/b-1002', 'getBooking', 'removed', 'Oil and filter change'], ['book/c-elite/c-elite-sched?car=car-a3', 'listPackages', 'Booking details are missing', 'Pick a day'],
  ] as const) {
    await page.goto('/app.html#/app/account');
    await breakStore(page, method, true);
    await page.evaluate((p) => { location.hash = `/app/${p}`; }, path);
    const failed = page.getByRole('alert').first();
    await expect(failed).toContainText('No connection. Check your internet and try again.');
    await expect(page.getByText(empty)).toHaveCount(0);
    await breakStore(page, method, false);
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('main').getByText(back).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  }
});

test('the "..." menu edits and removes a car with the keyboard, and keeps errors in the sheet', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'More options for Skoda Octavia A8 2022' }).press('Enter');
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: 'Edit' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(sheet.getByRole('heading')).toHaveText('Remove Skoda Octavia A8 2022?');
  await expect(sheet.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await sheet.getByRole('button', { name: 'Remove car' }).click();
  await expect(sheet.getByRole('alert')).toHaveText('This car has an open booking. Cancel it first.');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await page.getByRole('button', { name: 'More options for Audi A3 2019' }).click();
  await sheet.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit car' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More options for Audi A3 2019' }).click();
  await sheet.getByRole('button', { name: 'Remove car' }).click();
  await sheet.getByRole('button', { name: 'Remove car' }).click();
  await expect(page.locator('.car-card')).toHaveCount(1);
});

test('full and closed days say so, the bar sits on the tabs, and the tab stays lit', async ({ page }) => {
  await start(page, { change: (db) => {
    const weekday = new Date(`${day(3)}T12:00:00`).getDay();
    const open = weekday === 5 ? 6 : weekday;
    db.windows.filter((w: Db) => w.center_id === 'c-elite' && w.weekday === open).forEach((w: Db) => { w.slots = 1; });
    for (let i = 1; i < 14; i++) for (const win of ['morning', 'afternoon', 'dropoff']) db.blocks.push({ id: `t-${i}-${win}`, center_id: 'c-elite', day: day(i), win, slots: new Date(`${day(i)}T12:00:00`).getDay() === open ? 1 : 0, reason: null });
  } });
  await page.goto('/app.html#/app/book/c-elite/c-elite-sched?car=car-a3');
  await expect(page.locator('.day:disabled', { hasText: 'Full' }).first()).toBeVisible();
  await expect(page.locator('.day:disabled', { hasText: 'Closed' }).first()).toBeAttached();
  await expect(page.locator('.bottomnav a.active')).toHaveText('Find a center');
  const joined = async () => {
    const [bar, tabs] = [(await page.locator('.checkout').boundingBox())!, (await page.locator('.bottomnav').boundingBox())!];
    expect(Math.abs(bar.y + bar.height - tabs.y)).toBeLessThanOrEqual(1);
    expect([bar.x, bar.width]).toEqual([tabs.x, tabs.width]);
  };
  await expect(joined).toPass();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(joined).toPass();
  await page.setViewportSize({ width: 390, height: 1200 });
  await expect(joined).toPass();
});

test('a long note folds in the summary', async ({ page }) => {
  await start(page);
  await page.goto('/app.html#/app/book/c-elite/c-elite-sched?car=car-a3');
  await page.locator('.day:not(:first-child):not(:disabled)').first().click();
  await page.locator('.time:not(:disabled)').first().click();
  await page.getByRole('textbox').fill('There is a noise from the front left wheel when I brake. '.repeat(8));
  await page.getByRole('button', { name: 'Review booking' }).click();
  const note = page.locator('.summary dd').last().locator('div');
  await expect(page.getByRole('button', { name: 'Show all' })).toBeVisible();
  const short = (await note.boundingBox())!.height;
  await page.getByRole('button', { name: 'Show all' }).click();
  expect((await note.boundingBox())!.height).toBeGreaterThan(short);
  await expect(page.getByRole('button', { name: 'Show less' })).toBeVisible();
});

test('the timeline and the service book are in Arabic, and the date shows once', async ({ page }) => {
  await start(page, { lang: 'ar', change: (db) => {
    db.events.push({ id: 'x', booking_id: 'b-1002', status: 'confirmed', note: 'Customer accepted the new time', actor: 'customer', created_at: new Date().toISOString() },
      { id: 'y', booking_id: 'b-1002', status: 'confirmed', note: 'Typed by hand', actor: 'center', created_at: new Date().toISOString() });
  } });
  await page.goto('/app.html#/app/bookings/b-1002');
  await expect(page.locator('.timeline')).toContainText('وافقت على الميعاد الجديد');
  await expect(page.locator('.timeline')).toContainText('Typed by hand');
  await expect(page.locator('.band')).not.toContainText('الصبح');
  await expect(page.locator('.now h2')).toContainText('الصبح');
  await page.goto('/app.html#/app/history?car=car-octavia');
  await expect(page.locator('.book')).toContainText('تغيير زيت في ورشة قريبة');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'انسخ دفتر الصيانة' }).click();
  await expect(page.getByText('اتنسخ.')).toBeVisible();
  const copied = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\u00a0/g, ' ').replace(/\r/g, '');
  expect(copied).toMatch(/^سكودا Octavia A8 2022 — دفتر الصيانة \(صلّحني\)\n.+، 22,100 كم \| تغيير زيت في ورشة قريبة \| متسجل من المالك$/);
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); });
  await page.getByRole('button', { name: 'انسخ دفتر الصيانة' }).click();
  await expect(page.getByRole('alert')).toHaveText('معرفناش ننسخه. جرّب تاني.');
});

import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = any;
const KEY = 'sala7ny-demo-v3';
const readDb = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), KEY) as Promise<Db>;
/** Opens a website page as one user, with the language and the data set first. */
async function start(page: Page, path: string, { user = 'u-elite', lang = 'en', change }: { user?: string; lang?: 'en' | 'ar'; change?: (db: Db) => void } = {}) {
  await page.goto('/#/signin');
  await expect(page.getByRole('button', { name: /Elite VAG/ })).toBeVisible();
  const db = await readDb(page); change?.(db);
  await page.evaluate(([k, json, l, u]) => {
    localStorage.setItem(k, json); localStorage.setItem('sala7ny-lang', l); localStorage.setItem(`sala7ny-demo-session-${u === 'u-admin' ? 'admin' : 'center'}`, u);
  }, [KEY, JSON.stringify(db), lang, user]);
  await page.reload(); // reads the stored user before the page is opened
  if (user !== 'u-admin') await expect(page.locator('main h1').first()).not.toHaveText('Welcome back');
  await page.goto(`/#${path}`);
}
/** Makes one store method fail like a lost connection, in the copy of the module the page itself loaded. */
const breakStore = (page: Page, method: string, broken: boolean) => page.evaluate(async ([m, on]) => {
  const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/lib/store/index.ts'))!;
  const { store } = await import(/* @vite-ignore */ url);
  if (on) store[m as string] = async () => { throw new Error('Failed to fetch'); }; else delete store[m as string];
}, [method, broken] as const);
const OFFLINE = 'No connection. Check your internet and try again.';
const statusOf = async (page: Page, id: string) => (await readDb(page)).centers.find((c: Db) => c.id === id).status;

let problems: string[];
test.beforeEach(({ page }) => {
  problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
});
test.afterEach(() => { expect(problems).toEqual([]); });

test('editing a service keeps its prices and the unsaved price edits', async ({ page }) => {
  await start(page, '/center/prices');
  const price = page.locator('[data-model="201"] input').first();
  await price.fill('6123');
  await expect(page.locator('.price-dirty')).not.toHaveCount(0);
  const before = (await readDb(page)).prices.filter((p: Db) => p.package_id === 'c-elite-sched');
  expect(before.length).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Edit service' }).click();
  const form = page.getByRole('dialog');
  await expect(form.getByLabel('Name in English')).toHaveValue('10,000 km scheduled service');
  await expect(form.getByLabel('Duration (minutes)')).toHaveValue('120');
  await form.getByLabel('Name in English').fill('Yearly service');
  await form.getByLabel('Name in Arabic').fill('الصيانة السنوية');
  await form.getByLabel('Type').selectOption('other');
  await form.getByLabel('What it includes').fill('Oil and filters');

  for (const wrong of ['0', '']) {
    await form.getByLabel('Duration (minutes)').fill(wrong);
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form.getByText('Enter how many minutes the service takes, above 0.')).toBeVisible();
  }
  await form.getByLabel('Duration (minutes)').fill('90');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);

  await expect(page.locator('.service-choices .choice[aria-pressed=true]')).toContainText('Yearly service');
  await expect(page.locator('.service-info')).toContainText('Oil and filters');
  await expect(price).toHaveValue('6123');
  const db = await readDb(page);
  expect(db.packages.find((p: Db) => p.id === 'c-elite-sched')).toMatchObject({ name: 'Yearly service', name_ar: 'الصيانة السنوية', kind: 'other', duration_min: 90, description: 'Oil and filters', active: true });
  expect(db.prices.filter((p: Db) => p.package_id === 'c-elite-sched')).toEqual(before);
  await page.getByRole('button', { name: 'Save changes' }).click(); // the price edit can still be saved
  await expect(page.locator('.price-dirty')).toHaveCount(0);
});

test('reject and suspend ask first, and an error stays in the question', async ({ page }) => {
  await start(page, '/admin', { user: 'u-admin' });
  for (const [id, name, button, saved, text] of [
    ['c-seven', 'Garage Seven', 'Reject', 'rejected', 'You can approve it later'],
    ['c-kraft', 'Kraft German Service', 'Suspend', 'suspended', 'Customers can’t find this center'],
  ] as const) {
    const first = await statusOf(page, id);
    const ask = () => page.locator(`[data-center=${id}]`).getByRole('button', { name: button }).click();
    const dialog = page.getByRole('dialog', { name: `${button} ${name}?` });
    await ask();
    await expect(dialog).toContainText(text);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await statusOf(page, id)).toBe(first);

    await ask();
    await dialog.getByRole('button', { name: button }).click();
    await expect(dialog.getByText('Write a reason.')).toBeVisible();
    expect(await statusOf(page, id)).toBe(first);
    await dialog.getByLabel('Reason').fill('Two complaints');
    await breakStore(page, 'setCenterStatus', true);
    await dialog.getByRole('button', { name: button }).click();
    await expect(dialog.getByText(OFFLINE)).toBeVisible();
    await expect(page.getByText(OFFLINE)).toHaveCount(1);
    expect(await statusOf(page, id)).toBe(first);
    await breakStore(page, 'setCenterStatus', false);
    await dialog.getByRole('button', { name: button }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => statusOf(page, id)).toBe(saved);
  }
  await expect(page.getByRole('heading', { name: /^Waiting for approval/ })).toContainText('(0)');
});

test('admin search and status filter, and one button clears both', async ({ page }) => {
  await start(page, '/admin', { user: 'u-admin' });
  const search = page.getByRole('searchbox'), status = page.getByRole('combobox', { name: 'Status' });
  const shown = () => page.locator('[data-center]').evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.center));
  await expect.poll(shown).toEqual(['c-seven', 'c-elite', 'c-kraft', 'c-franco']); // waiting ones first
  for (const [text, ids] of [
    ['kraft', ['c-kraft']], ['كرافت', ['c-kraft']], ['مدينة نصر', ['c-elite', 'c-franco']], ['Peugeot', ['c-franco']], ['0200002004', ['c-seven']], ['02 0000 2004', ['c-seven']],
  ] as const) {
    await search.fill(text);
    await expect.poll(shown, text).toEqual(ids);
  }
  await search.fill('kraft');
  await status.selectOption('pending');
  await expect(page.getByText('No centers match.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toHaveValue('');
  await expect(status).toHaveValue('all');
  await expect.poll(shown).toHaveLength(4);
});

test('admin loads prices for waiting centers, and for others only when opened', async ({ page }) => {
  await start(page, '/admin', { user: 'u-admin' });
  const waiting = page.locator('[data-center=c-seven]');
  await expect(waiting).toContainText('12 of 12');
  await expect(waiting).toContainText('EGP 2,350 – EGP 4,050');
  await waiting.getByText('Model prices').click();
  await expect(waiting.locator('.model-prices li').first()).toContainText('EGP 4,050');
  await expect(page.locator('.detail-row')).toHaveCount(0);
  await breakStore(page, 'listPackages', true);
  await page.getByRole('button', { name: 'Details Kraft German Service' }).click();
  await expect(page.locator('.detail-row')).toContainText(OFFLINE);
  await breakStore(page, 'listPackages', false);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.detail-row')).toContainText('Price range');
});

test('a booking whose car was removed has no mileage, and WhatsApp names the service', async ({ page }) => {
  await start(page, '/center/bookings/b-1004', { change: (db) => {
    db.bookings.find((b: Db) => b.id === 'b-1004').car_id = null;
    db.profiles.find((p: Db) => p.id === 'u-omar').phone = '01012345678';
  } });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Removed car');
  await expect(page.locator('main header')).not.toContainText(/km|—/);
  const link = decodeURIComponent((await page.getByRole('link', { name: 'WhatsApp' }).getAttribute('href'))!);
  expect(link).toContain('Front brake pads');
  expect(link).not.toContain('Removed car');
});

test('failed loads on the dashboard say why and offer Try again', async ({ page }) => {
  await start(page, '/center/profile');
  await expect(page.getByRole('heading', { name: 'Center profile' })).toBeVisible();
  for (const [path, method, back] of [['prices', 'listPackages', 'Edit service'], ['insights', 'centerNumbers', 'How to read these numbers'], ['plan', 'payments', 'No payments yet'], ['bookings/b-1004', 'getBooking', 'Front brake pads']] as const) {
    await breakStore(page, method, true);
    await page.evaluate((p) => { location.hash = `/center/${p}`; }, path);
    await expect(page.locator('main').getByText(OFFLINE)).toBeVisible();
    await breakStore(page, method, false);
    await page.locator('main').getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('main').getByText(back).first()).toBeVisible();
  }
});

test('Arabic rows and page widths on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page, '/center', { lang: 'ar', change: (db) => { db.profiles.find((p: Db) => p.id === 'u-sara').no_show_count = 2; } });
  await expect(page.locator('.request-card')).toContainText('غاب مرتين');
  await expect(page.locator('main')).toContainText('3,800 ج.م');
  await expect(page.locator('main')).toContainText('مفيش حجوزات النهارده');
  for (const path of ['/', '/center', '/center/prices', '/center/customers', '/center/insights', '/center/bookings/b-1004']) {
    await page.goto(`/#${path}`);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test('admin lists every center with fresh demo data, and Elite stays after an edit or a suspension', async ({ page }) => {
  await page.goto('/#/signin');
  await expect(page.getByRole('button', { name: /Elite VAG/ })).toBeVisible();
  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await start(page, '/admin', { user: 'u-admin' });
  const names = ['Elite VAG Service', 'Franco Mecano', 'Garage Seven', 'Kraft German Service'];
  expect((await readDb(page)).centers.map((c: Db) => c.name).sort()).toEqual(names);
  const elite = page.locator('[data-center=c-elite]');
  for (const name of names) await expect(page.locator('[data-center]', { hasText: name })).toBeVisible();
  await elite.getByRole('button', { name: 'Suspend' }).click();
  await page.getByRole('dialog').getByLabel('Reason').fill('Two complaints');
  await page.getByRole('dialog').getByRole('button', { name: 'Suspend' }).click();
  await expect(elite).toContainText('Suspended');
  await expect(page.locator('[data-center]')).toHaveCount(4);
});

test('results explain the small numbers, and no tile is alone on a row', async ({ page }) => {
  await start(page, '/center/insights');
  await expect(page.locator('.results')).toContainText('3 of 3 customers');
  await expect(page.locator('.results')).toContainText('1 missed visit');
  await page.evaluate(() => localStorage.setItem('sala7ny-lang', 'ar'));
  await page.reload();
  await expect(page.locator('.results')).toContainText('3 من 3 عملاء');
  await expect(page.locator('.results')).toContainText('زيارة واحدة العميل غاب عنها');
  for (const width of [390, 768, 1024, 1280, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    const rows = await page.locator('.results > div').evaluateAll((all) => {
      const count: Record<number, number> = {};
      for (const e of all as HTMLElement[]) count[e.offsetTop] = (count[e.offsetTop] ?? 0) + (e.classList.contains('figure-wide') ? 2 : 1);
      return Object.values(count);
    });
    expect(Math.min(...rows), String(width)).toBeGreaterThan(1);
  }
});

test('the booking page speaks to the center, not to the customer', async ({ page }) => {
  await start(page, '/center/bookings/b-1004', { change: (db) => { db.bookings.find((b: Db) => b.id === 'b-1004').customer_notes = 'Squeaks'; } });
  await expect(page.getByText('Customer’s note')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Extra work', exact: true })).toBeVisible();
  await expect(page.getByText(/Your note|The center found/)).toHaveCount(0);
});

test('removing a price asks first', async ({ page }) => {
  await start(page, '/center/prices');
  const price = async () => (await readDb(page)).prices.some((p: Db) => p.package_id === 'c-elite-sched' && p.car_model_id === 201);
  const remove = page.locator('[data-model="201"]').getByRole('button', { name: /^Remove price/ });
  const dialog = page.getByRole('dialog');
  await remove.click();
  await expect(dialog).toContainText('Customers with this car won’t see 10,000 km scheduled service at your center.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await price()).toBe(true);
  await remove.click();
  await breakStore(page, 'deletePrice', true);
  await dialog.getByRole('button', { name: 'Remove price' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(OFFLINE);
  await breakStore(page, 'deletePrice', false);
  await dialog.getByRole('button', { name: 'Remove price' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(price).toBe(false);
});

test('number fields work in Arabic on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page, '/center/schedule', { lang: 'ar', change: (db) => { Object.assign(db.bookings.find((b: Db) => b.id === 'b-1002'), { status: 'in_progress' }); } });
  const dialog = page.getByRole('dialog');
  const alert = page.getByRole('alert');
  const NUMBER = 'اكتب رقم صحيح، زي 68400.';

  // Walk-in spots
  const blocks = async () => (await readDb(page)).blocks.filter((b: Db) => b.center_id === 'c-elite').map((b: Db) => b.slots);
  const before = await blocks();
  await page.getByRole('button', { name: 'اقفل مكان' }).first().click();
  const spots = dialog.getByLabel('عدد الأماكن');
  await spots.fill('اتنين');
  await dialog.getByRole('button', { name: 'حفظ' }).click();
  await expect(alert).toHaveText(NUMBER);
  expect(await blocks()).toEqual(before);
  await spots.fill('٢');
  await expect(spots).toHaveValue('2');
  await dialog.getByRole('button', { name: 'حفظ' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await blocks()).toEqual([...before, 2]);

  // One price for all models
  await page.goto('/#/center/prices');
  const sched = async () => [...new Set((await readDb(page)).prices.filter((p: Db) => p.package_id === 'c-elite-sched').map((p: Db) => `${p.price_egp}/${p.interval_km}`))];
  const old = await sched();
  await page.getByText('سعر واحد لكل الموديلات').click();
  const all = page.locator('.fill-all');
  await all.getByLabel('السعر (جنيه)').fill('5k');
  await all.getByRole('button', { name: /^طبّق على/ }).click();
  await expect(alert).toHaveText(NUMBER);
  expect(await sched()).toEqual(old);
  await all.getByLabel('السعر (جنيه)').fill('٥٬٥٠٠');
  await all.getByLabel('الجاية (كم)').fill('١٢ ٠٠٠');
  await all.getByRole('button', { name: /^طبّق على/ }).click();
  await dialog.getByRole('button', { name: /^طبّق على/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(sched).toEqual(['5500/12000']);

  // Service duration
  await page.getByRole('button', { name: 'عدّل الخدمة' }).click();
  const minutes = dialog.getByLabel('المدة (بالدقايق)');
  const duration = async () => (await readDb(page)).packages.find((p: Db) => p.id === 'c-elite-sched').duration_min;
  await minutes.fill('ساعة');
  await dialog.getByRole('button', { name: 'حفظ' }).click();
  await expect(alert).toBeVisible();
  expect(await duration()).toBe(120);
  await minutes.fill('٩٠');
  await dialog.getByRole('button', { name: 'حفظ' }).click();
  await expect.poll(duration).toBe(90);

  // Final price, mileage and next service
  await page.goto('/#/center/bookings/b-1002');
  await page.getByRole('button', { name: 'إنهاء', exact: true }).click();
  const booking = async () => (await readDb(page)).bookings.find((b: Db) => b.id === 'b-1002');
  const next = dialog.getByLabel('الصيانة الجاية عند (كم)');
  const finish = dialog.getByRole('button', { name: 'إنهاء وختم دفتر الصيانة' });
  await dialog.getByLabel('العداد النهارده (كم)').fill('٣٢٬٠٠٠');
  await expect(next).toHaveValue('42000');
  for (const field of [dialog.getByLabel('السعر النهائي (جنيه)'), next]) {
    const good = await field.inputValue();
    await field.fill('2k');
    await finish.click();
    await expect(alert).toHaveText(NUMBER);
    expect((await booking()).status).toBe('in_progress');
    await field.fill(good);
  }
  await dialog.getByLabel('السعر النهائي (جنيه)').fill('٢٬٤٠٠');
  await next.fill('٤١ ٥٠٠');
  await finish.click();
  await expect(dialog).toHaveCount(0);
  const done = await booking();
  expect([done.final_price_egp, done.mileage_at_service]).toEqual([2400, 32000]);
  expect((await readDb(page)).records.find((r: Db) => r.booking_id === 'b-1002').next_service_km).toBe(41500);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('main buttons stay readable in every state, on both products', async ({ page }) => {
  for (const url of ['/', '/app.html']) {
    await page.goto(url);
    const button = page.locator('.btn-primary').first();
    await expect(button).toBeVisible();
    const contrast = () => button.evaluate((e) => {
      const light = (c: string) => { const [r, g, b] = c.match(/[\d.]+/g)!.slice(0, 3).map((x) => { const v = +x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const s = getComputedStyle(e), [a, b] = [light(s.color), light(s.backgroundColor)].sort((x, y) => y - x);
      return s.opacity === '1' ? (a + 0.05) / (b + 0.05) : 0;
    });
    await page.addStyleTag({ content: '.btn { transition: none !important; }' });
    expect(await contrast(), url).toBeGreaterThan(4.5);
    await button.hover();
    expect(await contrast(), `${url} hover`).toBeGreaterThan(4.5);
    await page.mouse.down();
    expect(await contrast(), `${url} pressed`).toBeGreaterThan(4.5);
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await button.evaluate((e) => { const b = document.createElement('button'); b.className = e.className; b.disabled = true; b.textContent = 'x'; e.before(b); });
    expect(await contrast(), `${url} disabled`).toBeGreaterThan(4.5);
  }
});

test('opening a blocked spot asks first', async ({ page }) => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
  // A day in the coming week when Elite is open.
  await start(page, '/center/schedule', { change: (db) => {
    const closed = db.centers.find((c: Db) => c.id === 'c-elite').closed_days;
    const date = [1, 2, 3].map((n) => new Date(Date.now() + n * 864e5)).find((d) => !closed.includes(new Date(`${day.format(d)}T12:00Z`).getUTCDay()))!;
    db.blocks = [{ id: 'bl-test', center_id: 'c-elite', day: day.format(date), win: 'morning', slots: 1, reason: null }];
  } });
  const blocked = async () => (await readDb(page)).blocks.length;
  const block = JSON.stringify((await readDb(page)).blocks);
  const dialog = page.getByRole('dialog');
  const row = page.locator('.item', { hasText: 'Blocked: 1 spot' });
  await expect(row.getByRole('button')).toHaveText('Open spot');
  await row.getByRole('button').click();
  await expect(dialog).toContainText('Open this spot again?');
  await expect(dialog).toContainText('Customers will be able to book it.');
  await expect(dialog.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await blocked()).toBe(1);

  await row.getByRole('button').click();
  await breakStore(page, 'removeBlock', true);
  await dialog.getByRole('button', { name: 'Open spot' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(OFFLINE);
  expect(await blocked()).toBe(1);
  await breakStore(page, 'removeBlock', false);
  await dialog.getByRole('button', { name: 'Open spot' }).click();
  await expect(row).toHaveCount(0);
  await expect.poll(blocked).toBe(0);

  await page.evaluate(([k, block]) => {
    const db = JSON.parse(localStorage.getItem(k)!); db.blocks = JSON.parse(block);
    localStorage.setItem(k, JSON.stringify(db)); localStorage.setItem('sala7ny-lang', 'ar');
  }, [KEY, block]);
  await page.reload();
  await page.locator('.item', { hasText: 'مقفول: مكان واحد' }).getByRole('button').click();
  await expect(dialog).toContainText('تفتح المكان ده تاني؟');
  await expect(dialog).toContainText('العملاء هيقدروا يحجزوه.');
  await expect(dialog.getByRole('button', { name: 'افتح المكان' })).toBeVisible();
});

test('a profile error is under its field, and the focus goes there', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page, '/center/profile');
  const saved = JSON.stringify((await readDb(page)).centers);
  const save = page.getByRole('button', { name: 'Save', exact: true });
  for (const [label, wrong, message] of [
    ['Center name', '   ', 'Enter a name'],
    ['Phone', 'call us', 'digits'],
    ['WhatsApp', '01012', 'Egyptian mobile'],
    ['Answer requests within (opening hours)', '30', '1 to 24'],
    ['Latitude', 'north', '30.0561'],
    ['Longitude', 'east', '30.0561'],
  ]) {
    const field = page.getByLabel(label, { exact: label !== 'Latitude' });
    const before = await field.inputValue();
    await field.fill(wrong);
    await save.click();
    await expect(field, label).toBeFocused();
    await expect(field, label).toHaveAttribute('aria-invalid', 'true');
    await expect(field, label).toHaveAccessibleDescription(new RegExp(message));
    await expect(page.locator('[aria-invalid]')).toHaveCount(1);
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(page.getByRole('alert'), label).toBeInViewport();
    await field.fill(before);
  }
  const brands = page.getByRole('group', { name: 'Brands you service' });
  while (await brands.locator('[aria-pressed="true"]').count()) await brands.locator('[aria-pressed="true"]').first().click();
  await save.click();
  await expect(brands).toBeFocused();
  await expect(brands).toHaveAccessibleDescription(/at least one brand/);
  await expect(page.getByRole('alert')).toBeInViewport();
  expect(JSON.stringify((await readDb(page)).centers)).toBe(saved);
  await brands.getByRole('button').first().click();
  await save.click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.locator('[aria-invalid]')).toHaveCount(0);
});

test('a new request can be answered without scrolling on a phone, and declining says what happens next', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page, '/center/bookings/b-1003', { change: (db) => {
    const b = db.bookings.find((x: Db) => x.id === 'b-1003');
    b.customer_notes = 'Squeaks when braking'; b.expires_at = new Date(Date.now() + 1410 * 60000).toISOString();
  } });
  await expect(page.getByText(/^Answer by (today|tomorrow), .+$/)).toBeVisible();
  for (const name of ['Accept', 'Suggest another time', 'Decline']) await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  for (const name of ['Call', 'WhatsApp']) await expect(page.getByRole('link', { name })).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Squeaks when braking')).toHaveCount(1);

  await page.getByRole('button', { name: 'Decline' }).click();
  const dialog = page.getByRole('dialog');
  const b = (await readDb(page)).bookings.find((x: Db) => x.id === 'b-1003');
  const customer = (await readDb(page)).profiles.find((p: Db) => p.id === b.customer_id).full_name;
  await expect(dialog).toContainText(customer);
  await expect(dialog).toContainText('The customer will see this in the app and can book another center.');
  await dialog.getByLabel('Reason (the customer sees it)').fill('Part not available');
  await dialog.getByRole('button', { name: 'Decline' }).click();
  await expect.poll(async () => (await readDb(page)).bookings.find((x: Db) => x.id === 'b-1003').center_note).toBe('Part not available');
});

test('the timeline names a suggested time once', async ({ page }) => {
  await start(page, '/center/bookings/b-1003');
  await page.getByRole('button', { name: 'Suggest another time' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Suggest another time' }).click();
  await expect(page.locator('.timeline').getByText('The center suggested another time')).toHaveCount(1);
  await expect(page.locator('.timeline').getByText('Requested', { exact: true })).toHaveCount(1);
});

test('each page names the browser tab and takes the focus', async ({ page }) => {
  await start(page, '/center');
  await page.getByRole('link', { name: 'Schedule' }).first().click();
  // One request waits in the demo data, and the title counts it.
  await expect(page).toHaveTitle('(1) Schedule | Sala7ny');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.evaluate(() => localStorage.setItem('sala7ny-lang', 'ar'));
  await page.reload();
  await expect(page).toHaveTitle(/^\(1\) [\u0600-\u06ff].* \| Sala7ny$/);
  // The count is not for the next person on this browser.
  await page.getByRole('button', { name: 'تسجيل الخروج' }).first().click();
  await expect(page).toHaveTitle(/^[^(].*Sala7ny$/);
});

test('a dialog never takes the focus from a field that somebody already chose', async ({ page }) => {
  await start(page, '/center/schedule');
  const open = page.getByRole('button', { name: 'Block a spot' });
  // Inside the page, because the dialog moves the focus only 60 ms after it opens.
  const stayed = await open.evaluate(async (button: HTMLElement) => {
    button.click();
    let fields: HTMLElement[] = [];
    while (fields.length < 2) { await new Promise((r) => setTimeout(r, 1)); fields = [...document.querySelectorAll<HTMLElement>('.sheet input, .sheet select, .sheet button')]; }
    const last = fields[fields.length - 1];
    last.focus();
    await new Promise((r) => setTimeout(r, 200));
    return document.activeElement === last;
  });
  expect(stayed).toBe(true);
  // Opened as usual, it still starts at its first field.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await open.click();
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.modal-body'))).toBe(true);
});

test('center and admin stay open together, and signing out of one leaves the other', async ({ page, context }) => {
  await page.goto('/#/signin');
  await page.getByRole('button', { name: /Elite VAG/ }).click();
  await expect(page.getByRole('heading', { name: /^Today/ })).toBeVisible();
  const admin = await context.newPage();
  admin.on('pageerror', (e) => problems.push(e.message));
  await admin.goto('/#/signin?for=admin');
  await admin.getByRole('button', { name: /Sala7ny team/ }).click();
  await expect(admin.locator('main.admin h1')).toBeVisible();

  await Promise.all([page.reload(), admin.reload()]);
  await expect(page.getByRole('heading', { name: /^Today/ })).toBeVisible();
  await expect(admin.locator('main.admin h1')).toBeVisible();

  // The center can still save as itself while the admin is signed in.
  await page.goto('/#/center/profile');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  await admin.getByRole('button', { name: 'Sign out' }).click();
  await expect(admin.locator('main.admin')).toHaveCount(0);
  await page.goto('/#/center/schedule');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();

  await admin.goto('/#/signin?for=admin');
  await admin.getByRole('button', { name: /Sala7ny team/ }).click();
  await expect(admin.locator('main.admin h1')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await expect(page).toHaveURL(/#\/$/);
  await admin.reload();
  await expect(admin.locator('main.admin h1')).toBeVisible();
});

test('a page for another account says so, and never redirects', async ({ page }) => {
  await start(page, '/admin'); // signed in as Elite only
  const main = page.locator('main');
  await expect(main.getByRole('heading')).toHaveText('This page is for the Sala7ny team.');
  await expect(main).toContainText('You’re signed in as Karim Adel.');
  await expect(page).toHaveURL(/#\/admin$/);
  await main.getByRole('link', { name: 'Go to my dashboard' }).click();
  await expect(page.getByRole('heading', { name: /^Today/ })).toBeVisible();

  // Signing in on the admin form with a center account ends on the same screen, not on a silent form.
  await page.goto('/#/admin');
  await main.getByRole('button', { name: 'Switch account' }).click();
  await expect(page).toHaveURL(/signin\?for=admin$/);
  await page.getByLabel('Email').fill('kraft@demo.sala7ny');
  await page.getByLabel('Password').fill('demo');
  await main.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await expect(main).toContainText('You’re signed in as Hany Samir.');
  await expect(page).toHaveURL(/#\/admin$/);

  // Switching to the admin leaves the center signed in.
  await main.getByRole('button', { name: 'Switch account' }).click();
  await page.getByRole('button', { name: /Sala7ny team/ }).click();
  await expect(page.locator('main.admin h1')).toBeVisible();
  await page.goto('/#/center');
  await expect(page.getByRole('heading', { name: /^Today/ })).toBeVisible();

  // Only the admin signed in, on a center page, in Arabic. Then a customer's account.
  await page.evaluate(() => { localStorage.removeItem('sala7ny-demo-session-center'); localStorage.setItem('sala7ny-lang', 'ar'); });
  await page.reload();
  await expect(main.getByRole('heading')).toHaveText('الصفحة دي لمراكز الصيانة.');
  await expect(main).toContainText('انت داخل بحساب');
  await expect(main.getByRole('link', { name: 'روح للوحة بتاعتي' })).toHaveAttribute('href', '#/admin');
  await main.getByRole('button', { name: 'ادخل بحساب تاني' }).click();
  await expect(page).toHaveURL(/#\/signin$/);
  await page.locator('input[type=email]').fill('ahmed@demo.sala7ny');
  await page.locator('input[type=password]').fill('demo');
  await page.locator('form .btn-primary').click();
  await expect(main).toContainText('انت داخل بحساب Ahmed Bahy.');
  await expect(main.getByRole('link', { name: 'افتح تطبيق العملاء' })).toBeVisible();
  await main.getByRole('button', { name: 'ادخل بحساب تاني' }).click();
  await expect(page.locator('input[type=email]')).toBeVisible();
});

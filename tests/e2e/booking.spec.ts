import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = any;
const readDb = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /^sala7ny-demo-v\d+$/.test(k))!)!)) as Promise<Db>;
/** Changes the demo data behind the page's back, the way another phone would in live mode. */
async function editDb(page: Page, change: (db: Db) => void) {
  const db = await readDb(page); change(db);
  await page.evaluate((json) => localStorage.setItem(Object.keys(localStorage).find((k) => /^sala7ny-demo-v\d+$/.test(k))!, json), JSON.stringify(db));
}

let problems: string[];
test.beforeEach(({ page }) => {
  problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
});
test.afterEach(() => { expect(problems).toEqual([]); });

async function signIn(page: Page, who: RegExp) {
  await page.goto('/app.html');
  await page.getByRole('button', { name: who }).click();
  await expect(page.getByRole('heading', { name: 'My garage' }).first()).toBeVisible();
}
/** Fills the booking page and opens the summary. */
async function toSummary(page: Page) {
  await signIn(page, /Ahmed/);
  await page.goto('/app.html#/app/book/c-elite/c-elite-sched?car=car-a3');
  await expect(page.getByText('Pick a day')).toBeVisible();
  await page.locator('.day:not(:first-child):not(:disabled)').first().click();
  await expect(page.getByText('Pick a time')).toBeVisible();
  await page.locator('.time', { hasText: 'Afternoon' }).click();
  await page.getByRole('textbox').fill('Noise when braking');
  await page.getByRole('button', { name: 'Review booking' }).click();
  await expect(page.getByRole('dialog', { name: 'Check your booking' })).toBeVisible();
}
const elitePrice = (db: Db) => db.prices.find((p: Db) => p.package_id === 'c-elite-sched' && p.car_model_id === 201);
const mine = (db: Db) => db.bookings.filter((b: Db) => b.car_id === 'car-a3' && b.status === 'requested');

test('the summary shows everything, Change keeps the choices, and a double tap books once', async ({ page }) => {
  await toSummary(page);
  const dialog = page.getByRole('dialog');
  for (const text of ['Audi A3 2019', 'Elite VAG Service', '10,000 km scheduled service', '1:00 PM – 6:00 PM', 'EGP 5,800', 'Noise when braking']) await expect(dialog).toContainText(text);
  await dialog.getByRole('button', { name: 'Change' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.day[aria-pressed="true"]')).toHaveCount(1);
  await expect(page.locator('.time[aria-pressed="true"]')).toContainText('Afternoon');
  await expect(page.getByRole('textbox')).toHaveValue('Noise when braking');
  await page.getByRole('button', { name: 'Review booking' }).click();
  await page.getByRole('button', { name: 'Send request' }).evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  await expect(page.getByRole('heading', { name: 'Request sent' })).toBeVisible();
  await expect(page.getByText('exact time')).toHaveCount(0);
  expect(mine(await readDb(page))).toHaveLength(1);
});

test('a changed price is shown and asked again, never sent on its own', async ({ page }) => {
  await toSummary(page);
  await editDb(page, (db) => { elitePrice(db).price_egp = 6100; });
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByRole('alert')).toHaveText('The price changed while this page was open. It was EGP 5,800, now it’s EGP 6,100.');
  await page.getByRole('button', { name: 'Send at EGP 6,100' }).click(); // too fast to have read it
  await page.waitForTimeout(200);
  expect(mine(await readDb(page))).toHaveLength(0);
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Send at EGP 6,100' }).click();
  await expect(page.getByRole('heading', { name: 'Request sent' })).toBeVisible();
  expect(mine(await readDb(page)).map((b: Db) => b.quoted_price_egp)).toEqual([6100]);
});

test('a time that fills up refreshes the times and keeps the day and note', async ({ page }) => {
  await toSummary(page);
  await editDb(page, (db) => { db.windows.filter((w: Db) => w.center_id === 'c-elite' && w.win === 'afternoon').forEach((w: Db) => { w.slots = 0; }); });
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('.time', { hasText: 'Afternoon' })).toBeDisabled();
  await expect(page.locator('.time', { hasText: 'Afternoon' })).toContainText('Full');
  await expect(page.locator('.day[aria-pressed="true"]')).toHaveCount(1);
  await expect(page.getByRole('textbox')).toHaveValue('Noise when braking');
  await page.locator('.time', { hasText: 'Morning' }).click();
  await page.getByRole('button', { name: 'Review booking' }).click();
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByRole('heading', { name: 'Request sent' })).toBeVisible();
});

test('a confirmed booking says when to arrive, and cancelling asks first', async ({ page }) => {
  await signIn(page, /Ahmed/);
  await page.goto('/app.html#/app/bookings/b-1002');
  await expect(page.getByText('Arrive between 9:00 AM and 1:00 PM.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText(/^Cancel your booking at Elite VAG Service on .+, Morning\?$/);
  await expect(dialog).toContainText('This frees your spot and can’t be undone.');
  await dialog.getByRole('button', { name: 'Keep booking' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.band .status')).toHaveText('Confirmed');

  await editDb(page, (db) => { const b = db.bookings.find((x: Db) => x.id === 'b-1002'); b.win = 'dropoff'; delete b.ends_at; });
  await page.reload();
  await expect(page.getByText(`Leave your car between 9:00 AM and 7:00 PM.`)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await dialog.getByRole('button', { name: 'Cancel booking' }).click();
  await expect(page.locator('.band .status')).toHaveText('Cancelled');
});

test('cancelling a request does not promise to free a spot', async ({ page }) => {
  await signIn(page, /Sara/);
  await page.goto('/app.html#/app/bookings/b-1003');
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await expect(page.getByRole('dialog')).toContainText('This can’t be undone.');
  await expect(page.getByRole('dialog')).not.toContainText('spot');
});

for (const status of ['rejected', 'expired']) {
  test(`a ${status} booking leads to centers for the same car`, async ({ page }) => {
    await signIn(page, /Ahmed/);
    await editDb(page, (db) => { db.bookings.find((b: Db) => b.id === 'b-1002').status = status; });
    await page.goto('/app.html#/app/bookings/b-1002');
    await page.locator('.now').getByRole('link', { name: 'Find a center' }).click();
    await expect(page.getByRole('heading', { name: /Skoda Octavia/ })).toBeVisible();
    await expect(page.locator('.chip[aria-pressed="true"]')).toContainText('Skoda Octavia');
  });
}

test('extra work shows the new total before approving', async ({ page }) => {
  await signIn(page, /Omar/);
  const quote = (await readDb(page)).bookings.find((b: Db) => b.id === 'b-1004').quoted_price_egp;
  const total = `EGP ${(quote + 2400).toLocaleString('en-US')}`;
  await page.goto('/app.html#/app/bookings/b-1004');
  await expect(page.locator('.sum-total')).toContainText(total);
  await page.getByRole('button', { name: 'Approve EGP 2,400' }).click();
  await expect(page.locator('.now')).toContainText('The center is working on your car');
  await expect(page.locator('.ruled')).toContainText(total);
});

test('a suggested time stays good when the center takes the spots away, but not next to another booking of the same car', async ({ page }) => {
  await signIn(page, /Sara/);
  const slots = (n: number) => editDb(page, (db) => {
    const b = db.bookings.find((x: Db) => x.id === 'b-1003');
    b.proposed_day = b.day; b.proposed_win = b.win; delete b.ends_at; // the booking holds the only spot itself
    db.windows.filter((w: Db) => w.center_id === 'c-elite' && w.win === b.win).forEach((w: Db) => { w.slots = n; });
  });
  await slots(1);
  await page.goto('/app.html#/app/bookings/b-1003');
  await expect(page.getByRole('button', { name: 'Accept new time' })).toBeEnabled();
  await expect(page.locator('.band .status')).toHaveText('New time suggested');
  await expect(page.getByText('Waiting for reply')).toHaveCount(0);
  for (const list of ['/app/bookings', '/app']) {
    await page.goto(`/app.html#${list}`);
    await expect(page.locator('.item', { has: page.locator('.status', { hasText: 'New time suggested' }) })).toHaveCount(1);
    expect((await page.locator('.booking-row .grow').first().boundingBox())!.width).toBeGreaterThan(200); // the label doesn't squeeze the text
  }
  await page.goto('/app.html#/app/bookings/b-1003');
  await slots(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Accept new time' })).toBeEnabled(); // the center offered it, so its spots no longer matter
  const twin = (on: boolean) => editDb(page, (db) => {
    const b = db.bookings.find((x: Db) => x.id === 'b-1003');
    db.bookings = db.bookings.filter((x: Db) => x.id !== 'b-twin');
    if (on) db.bookings.push({ ...b, id: 'b-twin', status: 'confirmed', proposed_day: null, proposed_win: null, proposed_ends_at: null, expires_at: null });
  });
  await twin(true);
  await page.reload();
  await expect(page.getByText('This car has another booking at that time.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept new time' })).toHaveCount(0);
  await expect(page.locator('.now').getByRole('link', { name: 'Call' })).toBeVisible(); // the way forward is in the card
  await expect(page.getByRole('link', { name: 'Call' })).toHaveCount(1);
  await twin(false);
  await page.reload();
  await page.getByRole('button', { name: 'Accept new time' }).click();
  await expect(page.locator('.band .status')).toHaveText('Confirmed');
});

test('a reviewed visit shows the thank-you, not the stars', async ({ page }) => {
  await signIn(page, /Ahmed/);
  await page.goto('/app.html#/app/bookings/b-1001');
  await expect(page.locator('.now')).toContainText('Thanks. Your review is on the center’s page.');
  await expect(page.locator('.stars')).toHaveCount(0);
});

// ---------- Deadlines, and visits that nobody marked ----------
const day = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(Date.now() + n * 864e5));
/** Without the saved end, the app works it out again for the new day, as it does for old data. */
const octavia = (change: Db) => (db: Db) => { const b = db.bookings.find((x: Db) => x.id === 'b-1002'); Object.assign(b, change); delete b.ends_at; };
const openVisit = async (page: Page) => { await page.goto('/app.html#/app/bookings/b-1002'); await page.reload(); await expect(page.locator('.now')).toBeVisible(); };

test('a request sent at night says when the center really has to answer', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-28T22:30:00+02:00')); // Monday. Elite opens at 9:00 and has 2 hours
  await toSummary(page);
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Elite VAG Service has until tomorrow, 11:00 AM to answer.')).toBeVisible();
  await page.getByRole('link', { name: 'View booking' }).click();
  await expect(page.getByText('It has until tomorrow, 11:00 AM to answer.')).toBeVisible();
});

test('a suggested time shows its deadline, and when it runs out the text does not blame the center', async ({ page }) => {
  await signIn(page, /Ahmed/);
  const suggested = { status: 'requested', proposed_day: day(9), proposed_win: 'dropoff' };
  await editDb(page, octavia({ ...suggested, expires_at: new Date(Date.now() + 3600000).toISOString() }));
  await openVisit(page);
  await expect(page.getByText(/^Answer by (today|tomorrow), .+, or the request closes\.$/)).toBeVisible();
  await editDb(page, octavia({ ...suggested, expires_at: new Date(Date.now() - 60000).toISOString() }));
  await openVisit(page);
  await expect(page.locator('.now')).toContainText('The new time ran out before you answered, so this request is closed.');
  await expect(page.locator('.timeline')).toContainText('You didn’t answer before the deadline');
  await expect(page.locator('#root')).not.toContainText('Elite VAG Service didn’t answer');
  await page.goto('/app.html#/app');
  await expect(page.locator('.alert-card', { hasText: 'The new time ran out before you answered, so the request closed.' })).toHaveCount(1);
});

test('a visit that ended cannot be cancelled, and one that nobody marked can be closed', async ({ page }) => {
  await signIn(page, /Ahmed/);
  await editDb(page, octavia({ day: day(-1) }));
  await openVisit(page);
  await expect(page.locator('.now')).toContainText('If they don’t mark the visit, you can close this booking from');
  await expect(page.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Close booking' })).toHaveCount(0);
  await editDb(page, octavia({ day: day(-4) }));
  await openVisit(page);
  await expect(page.locator('.now')).toContainText('it won’t count as a missed visit');
  await page.getByRole('button', { name: 'Close booking' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close booking' }).click();
  await expect(page.locator('.timeline')).toContainText('You closed it because the center didn’t mark the visit');
  const db = await readDb(page);
  expect(db.profiles.find((p: Db) => p.id === 'u-ahmed').no_show_count).toBe(0);
  await page.goto('/app.html#/app');
  await page.getByRole('button', { name: /More options for Skoda/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove car' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove car' }).click();
  await expect(page.locator('.car-card')).toHaveCount(1);
});

import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = any;
const KEY = () => Object.keys(localStorage).find((k) => /^sala7ny-demo-v\d+$/.test(k))!;
const readDb = (page: Page) => page.evaluate(`JSON.parse(localStorage.getItem((${KEY})()))`) as Promise<Db>;
async function editDb(page: Page, change: (db: Db) => void) {
  const db = await readDb(page); change(db);
  await page.evaluate(`localStorage.setItem((${KEY})(), ${JSON.stringify(JSON.stringify(db))})`);
}
async function signIn(page: Page) {
  await page.goto('/#/signin');
  await page.getByRole('button', { name: /Elite VAG/ }).click();
  await expect(page.getByRole('heading', { name: /^Today/ })).toBeVisible();
}

test('suggesting a time does not count the booking being moved', async ({ page }) => {
  await signIn(page);
  const b = (await readDb(page)).bookings.find((x: Db) => x.id === 'b-1003');
  const open = async (slots: number) => {
    await editDb(page, (db) => { db.windows.filter((w: Db) => w.center_id === 'c-elite' && w.win === b.win).forEach((w: Db) => { w.slots = slots; }); });
    await page.goto('/#/center/bookings/b-1003');
    await page.reload();
    await page.getByRole('button', { name: 'Suggest another time' }).click();
    await page.locator('.day').filter({ has: page.getByText(String(Number(b.day.slice(8))), { exact: true }) }).click();
  };
  const afternoon = page.getByRole('dialog').locator('.choice', { hasText: 'Afternoon' });
  await open(1); // the request itself holds the only spot
  await expect(afternoon).toBeEnabled();
  await open(0);
  await expect(afternoon).toBeDisabled();
  await expect(afternoon).toContainText('Full');
});

test('number fields read Arabic digits and never save what they cannot read', async ({ page }) => {
  await signIn(page);
  const center = async () => (await readDb(page)).centers.find((c: Db) => c.id === 'c-elite');

  // Prices
  await page.goto('/#/center/prices');
  const row = page.locator('[data-model="201"]');
  const price = row.locator('input').first();
  const saved = async () => (await readDb(page)).prices.find((p: Db) => p.package_id === 'c-elite-sched' && p.car_model_id === 201)?.price_egp;
  await page.getByRole('button', { name: /10,000 km scheduled service/ }).first().click();
  const before = await saved();
  await expect(price).toHaveValue(String(before));
  await price.fill('5k');
  await row.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert').first()).toHaveText('Enter a whole number, like 68400.');
  expect(await saved()).toBe(before);
  await expect(page.getByText('NaN')).toHaveCount(0);
  await price.fill('٦٬٢٠٠');
  await expect(price).toHaveValue('6200');
  await row.getByRole('button', { name: 'Save' }).click();
  await expect.poll(saved).toBe(6200);

  // Spots
  await page.goto('/#/center/capacity');
  const spots = page.getByLabel('Sun Morning');
  const slots = async () => (await readDb(page)).windows.find((w: Db) => w.center_id === 'c-elite' && w.weekday === 0 && w.win === 'morning')?.slots;
  const had = await slots();
  for (const bad of ['', 'x', '31']) {
    await spots.fill(bad);
    await spots.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('Enter a whole number from 0 to 30.');
    expect(await slots()).toBe(had);
  }
  await spots.fill('٧');
  await spots.press('Enter');
  await expect.poll(slots).toBe(7);

  // Profile
  await page.goto('/#/center/profile');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const hours = page.getByLabel('Answer requests within (opening hours)');
  await hours.fill('soon');
  await save.click();
  await expect(page.getByRole('alert')).toHaveText('Enter a whole number from 1 to 24.');
  await hours.fill('۴');
  await page.getByLabel('WhatsApp').fill('٠١٠ ١٢٣٤ ٥٦٧٨');
  await page.getByLabel('Latitude').fill('٣٠٫٠٥');
  await save.click();
  await expect.poll(async () => { const c = await center(); return [c.response_hours, c.whatsapp, c.lat]; }).toEqual([4, '01012345678', 30.05]);

  // Extra work, final price and mileage
  await editDb(page, (db) => { db.bookings.find((b: Db) => b.id === 'b-1002').status = 'in_progress'; });
  await page.goto('/#/center/bookings/b-1002');
  await page.reload();
  await page.getByRole('button', { name: 'Ask approval for extra work' }).click();
  await expect(page.getByLabel('What did you find?')).toBeFocused(); // the dialog puts the cursor there a moment after it opens
  await page.getByLabel('What did you find?').fill('Brake pads');
  const extra = page.getByLabel('Extra price (EGP)');
  await extra.fill('1.5k');
  await page.getByRole('button', { name: 'Send to customer' }).click();
  await expect(page.getByRole('alert').first()).toHaveText('Enter a whole number, like 68400.');
  const extras = async () => (await readDb(page)).extras.filter((x: Db) => x.booking_id === 'b-1002').map((x: Db) => x.price_egp);
  expect(await extras()).toEqual([]);
  await extra.fill('١٬٥٠٠');
  await page.getByRole('button', { name: 'Send to customer' }).click();
  await expect.poll(extras).toEqual([1500]);
  await editDb(page, (db) => { db.extras.find((x: Db) => x.booking_id === 'b-1002').status = 'declined'; });
  await page.reload();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  const mileage = page.getByLabel('Mileage today (km)');
  const stamp = page.getByRole('button', { name: 'Complete and stamp service book' });
  await expect(page.getByRole('dialog').locator('input').first()).toBeFocused();
  await mileage.fill('90k');
  if (await stamp.isEnabled()) { await stamp.click(); await expect(page.getByRole('dialog').getByRole('alert').first()).toBeVisible(); }
  const booking = async () => (await readDb(page)).bookings.find((b: Db) => b.id === 'b-1002');
  expect((await booking()).status).toBe('in_progress');
  await mileage.fill('٩٠٬٠٠٠');
  await stamp.click();
  await expect.poll(async () => (await booking()).mileage_at_service).toBe(90000);
});

test('a demo reset in either product clears price drafts, ordinary updates keep them', async ({ context }) => {
  const center = await context.newPage();
  const customer = await context.newPage();
  center.on('dialog', (d) => void d.accept()); // leaving with unsaved prices asks first
  await signIn(center);
  await customer.goto('/app.html');
  await customer.getByRole('button', { name: /Ahmed/ }).click();
  await expect(customer.getByRole('heading', { name: 'My garage' }).first()).toBeVisible();

  await center.goto('/#/center/prices');
  const price = center.locator('[data-model="201"] input').first();
  const draft = center.locator('.price-dirty');
  const saved = await price.inputValue();
  const type = async () => { await price.fill('9999'); await expect(draft).not.toHaveCount(0); };
  const cleared = async () => { await expect(draft).toHaveCount(0); await expect(price).toHaveValue(saved); };
  const reset = (page: Page) => page.getByRole('button', { name: 'Reset demo data' }).click();

  await type();
  await customer.goto('/app.html#/app/bookings/b-1002');
  await customer.getByRole('button', { name: 'Cancel booking' }).click();
  await customer.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click();
  await expect(customer.locator('.band .status')).toHaveText('Cancelled');
  await center.waitForTimeout(300); // give the other tab's update time to arrive
  await expect(draft).not.toHaveCount(0);
  await center.reload();
  await expect(price).toHaveValue('9999');

  await reset(customer);
  await cleared();
  await type();
  await reset(center);
  await cleared();

  // The dashboard isn't open when the reset happens.
  await type();
  await center.goto('/app.html');
  await reset(customer);
  await center.goto('/#/center/prices');
  await cleared();
});

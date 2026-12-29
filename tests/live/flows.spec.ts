// Whole stories in live mode, clicked through as a person would. They use their own accounts, so the other tests can run at the same time.
import type { Page } from '@playwright/test';
import { CENTERS, MODELS, PASSWORD } from '../db/bench';
import { BILL_CENTER, FLOW_CENTER, NADA_CAR, PAUSE_CENTER, PAUSE_SERVICE, RULES_CENTER, RULES_SERVICE, SALMA_CAR, TAREK_CAR, ZIAD_CAR, expect, loaded, open, signIn, test, watch } from './people';

const dialog = (page: Page) => page.getByRole('dialog');
const click = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).click();

test('a visit from sign-up to the stamp, while the service is deleted, the center renamed and the car removed', async ({ page, browser, seen }) => {
  // ---------- The driver signs up, adds a car and books ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app.html');
  await page.getByRole('tab', { name: 'Create account' }).click();
  await page.getByLabel('Full name').fill('Laila Samir Nour'); await page.getByLabel('Mobile number').fill('01012345678');
  await page.locator('input[type=email]').fill('laila@test.local'); await page.locator('input[type=password]').fill(PASSWORD);
  await page.locator('form .btn-primary').click();
  await expect(page.getByRole('button', { name: 'Add a car' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Add a car' }).first().click();
  await dialog(page).getByLabel('Brand').selectOption('Audi');
  await dialog(page).getByLabel('Model').selectOption(String(MODELS.a));
  await dialog(page).getByLabel('Year').selectOption('2019');
  await dialog(page).getByLabel('Current mileage').fill('30000');
  await click(page, 'Save car');
  await expect(page.locator('#root')).toContainText('30,000'); await loaded(page);

  await page.getByRole('link', { name: 'Book service' }).first().click(); await loaded(page);
  await page.getByRole('link', { name: /Flow Garage/ }).first().click(); await loaded(page);
  await page.locator('a[href*="/app/book/"]').first().click(); await loaded(page);
  await page.locator('.day:enabled').nth(1).click(); await loaded(page);
  await page.locator('.time:enabled').first().click();
  await click(page, 'Review booking'); await click(page, 'Send request');
  await expect(page.getByRole('heading', { name: 'Request sent' })).toBeVisible();
  await page.getByRole('link', { name: 'View booking' }).click(); await loaded(page);
  await expect(page.locator('h1').first()).toHaveText('Yearly check');
  const booking = page.url().split('/').pop()!;

  // An open booking holds the car, and the message says why
  await open(page, '/app.html#/app');
  const removeCar = async () => { await page.getByRole('button', { name: /More options for Audi/ }).click(); await dialog(page).getByRole('button', { name: 'Remove car' }).click(); };
  await removeCar();
  await expect(dialog(page)).toContainText('Your past bookings stay in your list');
  expect(seen.problems).toEqual([]);
  await dialog(page).getByRole('button', { name: 'Remove car' }).click();
  await expect(dialog(page).getByText('This car has an open booking. Cancel it first.')).toBeVisible();
  // The refusal itself, and the browser's note about it. Nothing else may go wrong.
  expect(seen.problems.splice(0)).toEqual([expect.stringMatching(/^refused: 400 POST .*archive_car$/), expect.stringMatching(/status of 400/)]);
  await click(page, 'Cancel');

  // ---------- The center accepts, then deletes the service and changes its name ----------
  const desk = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, baseURL: process.env.LIVE_URL })).newPage();
  const watched = watch(desk);
  await signIn(desk, '/index.html#/signin?for=center', 'flow@test.local');
  await click(desk, 'Accept');
  await expect(desk.getByText('No requests waiting.')).toBeVisible();
  await open(desk, '/index.html#/center/prices');
  await desk.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog(desk)).toContainText('Bookings that already have it stay as they are.');
  await dialog(desk).getByRole('button', { name: 'Delete' }).click();
  await expect(desk.getByText('Add your first service')).toBeVisible();
  await open(desk, `/index.html#/center/bookings/${booking}`);
  await expect(desk.locator('#root')).toContainText('Yearly check');
  await click(desk, 'Mark arrived'); await click(desk, 'Start service');
  await desk.getByRole('button', { name: 'Complete', exact: true }).click();
  await dialog(desk).getByLabel(/Mileage/i).first().fill('31000');
  await click(desk, 'Complete and stamp service book');
  await expect(dialog(desk)).toHaveCount(0); await loaded(desk);
  await open(desk, '/index.html#/center/profile');
  await desk.locator('input[value="Flow Garage"]').fill('New Garage');
  await desk.locator('.btn-primary').last().click(); await loaded(desk);
  await open(desk, '/index.html#/center');
  await expect(desk.locator('#root')).toContainText('New Garage');

  // ---------- The driver sees the stamp as it was, reviews, and removes the car ----------
  await open(page, '/app.html#/app/history');
  await expect(page.getByRole('img', { name: /Flow Garage/ })).toBeVisible();
  await expect(page.locator('.book')).toContainText('Yearly check'); await expect(page.locator('.book')).not.toContainText('New Garage');
  await open(page, `/app.html#/app/bookings/${booking}`);
  await click(page, '5 / 5'); await click(page, 'Send review');
  await expect(page.getByText('Thanks. Your review is on the center’s page.')).toBeVisible();
  await open(page, `/app.html#/app/centers/${FLOW_CENTER}`);
  await expect(page.locator('#root')).toContainText('Laila'); await expect(page.locator('#root')).not.toContainText('Samir');
  await expect(page.locator('a[href*="/app/book/"]')).toHaveCount(0); // the service is gone for new bookings
  await open(page, '/app.html#/app'); await removeCar(); await dialog(page).getByRole('button', { name: 'Remove car' }).click();
  await expect(page.locator('#root')).not.toContainText('30,000'); await expect(dialog(page)).toHaveCount(0); await loaded(page);
  await expect(page.locator('#root')).not.toContainText('31,000');
  await open(page, `/app.html#/app/bookings/${booking}`);
  await expect(page.locator('h1').first()).toHaveText('Yearly check'); await expect(page.locator('#root')).toContainText('Removed car');
  await open(desk, `/index.html#/center/bookings/${booking}`);
  await expect(desk.locator('h1')).toHaveText('Removed car'); await expect(desk.locator('#root')).toContainText('Yearly check');
  expect(watched.problems).toEqual([]);
});

test('two drivers and one spot: a full window, a changed price, a suggested time accepted, and a customer who cancels', async ({ page: tarek, browser, seen }) => {
  const own = async (size: { width: number; height: number }) => (await browser.newContext({ viewport: size, baseURL: process.env.LIVE_URL })).newPage();
  const phone = { width: 390, height: 844 };
  await tarek.setViewportSize(phone);
  const [nada, desk] = [await own(phone), await own({ width: 1280, height: 900 })]; const others = [watch(nada), watch(desk)];
  await signIn(tarek, '/app.html', 'tarek@test.local'); await signIn(nada, '/app.html', 'nada@test.local'); await signIn(desk, '/index.html#/signin?for=center', 'rules@test.local');
  const form = (page: Page, car: string) => open(page, `/app.html#/app/book/${RULES_CENTER}/${RULES_SERVICE}?car=${car}`);
  const day = (page: Page, n: number) => page.locator('.day').nth(n); const time = (page: Page, name: string) => page.locator('.time', { hasText: name });
  const pick = async (page: Page, win: string) => { await day(page, 2).click(); await time(page, win).click(); await click(page, 'Review booking'); };
  const sent = async (page: Page) => { await expect(page.getByRole('heading', { name: 'Request sent' })).toBeVisible(); await expect(page.getByText(/^Rules Garage has until .+\s(AM|PM) to answer\./)).toBeVisible(); await page.getByRole('link', { name: 'View booking' }).click(); await loaded(page); };

  // ---------- Full: both saw one free spot, and Nada is faster ----------
  await form(tarek, TAREK_CAR);
  const asked = () => seen.requests.filter((r) => r.includes('/rpc/free_spots')).length; const first = asked();
  await day(tarek, 3).click(); await day(tarek, 4).click(); await expect(time(tarek, 'Morning')).toContainText('1 left');
  await pick(tarek, 'Morning');
  expect(asked()).toBe(first); // one question for all 14 days
  await form(nada, NADA_CAR); await pick(nada, 'Morning'); await click(nada, 'Send request'); await sent(nada);
  await click(tarek, 'Send request');
  await expect(tarek.getByText('That time is full. Pick another time.')).toBeVisible();
  await expect(time(tarek, 'Morning')).toContainText('Full'); await expect(time(tarek, 'Morning')).toBeDisabled();
  expect(seen.problems.splice(0)).toEqual([expect.stringMatching(/^refused: 400 POST .*create_booking$/), expect.stringMatching(/status of 400/)]);

  // ---------- The price changes while he looks at it ----------
  await time(tarek, 'Afternoon').click(); await click(tarek, 'Review booking');
  await open(desk, '/index.html#/center/prices');
  await desk.locator(`[data-model="${MODELS.a}"] input`).first().fill('1200'); await click(desk, 'Save changes');
  await expect(desk.locator('.price-dirty')).toHaveCount(0);
  await click(tarek, 'Send request');
  await expect(dialog(tarek).getByRole('alert')).toContainText('It was EGP 1,000, now it’s EGP 1,200.');
  await tarek.waitForTimeout(1100); // a double tap must not accept a new price
  await click(tarek, 'Send at EGP 1,200'); await sent(tarek);
  await expect(tarek.locator('#root')).toContainText('EGP 1,200');
  const booking = tarek.url();

  // ---------- The center suggests another time, and Tarek accepts ----------
  await open(desk, `/index.html#/center/bookings/${booking.split('/').pop()}`);
  await expect(desk.getByText(/^Answer by .+\s(AM|PM)$/)).toBeVisible();
  await click(desk, 'Suggest another time');
  await dialog(desk).locator('.day').nth(5).click(); await dialog(desk).locator('.choice', { hasText: 'Morning' }).click();
  await dialog(desk).getByRole('button', { name: 'Suggest another time' }).click(); await expect(dialog(desk)).toHaveCount(0);
  await expect(desk.getByText(/^They have until tomorrow, .+ to answer\.$/)).toBeVisible();
  await tarek.reload(); await loaded(tarek);
  await expect(tarek.getByText(/^Answer by tomorrow, .+, or the request closes\.$/)).toBeVisible();
  await click(tarek, 'Accept new time'); await expect(tarek.getByRole('button', { name: 'Accept new time' })).toHaveCount(0); await loaded(tarek);
  await expect(tarek.locator('.timeline')).toContainText('You accepted the new time');

  // ---------- Nada cancels, and her spot is free again ----------
  await click(nada, 'Cancel booking'); await dialog(nada).getByRole('button', { name: 'Cancel booking' }).click();
  await expect(nada.getByText('This booking was cancelled.')).toBeVisible();
  await form(nada, NADA_CAR); await day(nada, 2).click();
  await expect(time(nada, 'Morning')).toContainText('1 left'); await expect(time(nada, 'Afternoon')).toContainText('1 left'); // Tarek's first time is free too
  for (const o of others) expect(o.problems).toEqual([]);
});

test('a suspension, seen by the admin, the center and two drivers', async ({ page: admin, browser }) => {
  const own = async (size: { width: number; height: number }) => (await browser.newContext({ viewport: size, baseURL: process.env.LIVE_URL })).newPage();
  const phone = { width: 390, height: 844 }, wide = { width: 1280, height: 900 };
  await admin.setViewportSize(wide);
  const [salma, ziad, desk] = [await own(phone), await own(phone), await own(wide)]; const others = [salma, ziad, desk].map(watch);
  await signIn(admin, '/index.html#/admin', 'admin@test.local'); await signIn(desk, '/index.html#/signin?for=center', 'pause@test.local');
  await signIn(salma, '/app.html', 'salma@test.local'); await signIn(ziad, '/app.html', 'ziad@test.local');
  const card = admin.locator(`[data-center="${PAUSE_CENTER}"]`);
  const again = async (page: Page) => { await page.reload(); await loaded(page); };

  // ---------- Approved: three bookings, one still waiting, one accepted, one in the workshop ----------
  await card.getByRole('button', { name: 'Approve' }).click(); await expect(card).toContainText('Live'); await loaded(admin);
  const book = async (page: Page, car: string, day: number) => {
    await open(page, `/app.html#/app/book/${PAUSE_CENTER}/${PAUSE_SERVICE}?car=${car}`);
    await page.locator('.day').nth(day).click(); await page.locator('.time', { hasText: 'Morning' }).click();
    await click(page, 'Review booking'); await click(page, 'Send request');
    await page.getByRole('link', { name: 'View booking' }).click(); await loaded(page);
    return page.url().split('/').pop()!;
  };
  const waiting = await book(salma, SALMA_CAR, 3), visit = await book(salma, SALMA_CAR, 4), shop = await book(ziad, ZIAD_CAR, 5);
  const atDesk = (id: string) => open(desk, `/index.html#/center/bookings/${id}`);
  for (const id of [visit, shop]) { await atDesk(id); await click(desk, 'Accept'); await expect(desk.getByRole('button', { name: 'Mark arrived' })).toBeVisible(); await loaded(desk); }
  await click(desk, 'Mark arrived'); await expect(desk.getByRole('button', { name: 'Start service' })).toBeVisible(); await loaded(desk);

  // ---------- Suspended ----------
  await card.getByRole('button', { name: 'Suspend' }).click();
  await dialog(admin).getByLabel('Reason').fill('Two complaints about prices'); await dialog(admin).getByRole('button', { name: 'Suspend' }).click();
  await expect(card).toContainText('Suspended'); await loaded(admin);
  const details = admin.locator(`[data-center="${PAUSE_CENTER}"] + .detail-row`);
  await expect(details).toContainText('Two complaints about prices');
  await expect(details).toContainText('Salma Hosny'); await expect(details).toContainText('01000000013');
  await expect(details).not.toContainText('Ziad'); // that car can be finished, so nobody has to call

  await open(salma, `/app.html#/app/bookings/${waiting}`);
  await expect(salma.locator('#root')).toContainText('This center is no longer available. Book another center.');
  await open(salma, `/app.html#/app/bookings/${visit}`);
  await expect(salma.locator('#root')).toContainText('your visit can’t go ahead'); await expect(salma.locator('#root')).toContainText('It won’t count as a missed visit.');
  await expect(salma.getByRole('button', { name: 'Cancel booking' })).toBeVisible();
  await expect(salma.locator('#root')).not.toContainText('Two complaints');
  await open(ziad, `/app.html#/app/bookings/${shop}`); await expect(ziad.locator('#root')).not.toContainText('can’t go ahead');

  await open(desk, '/index.html#/center'); await again(desk); // a page that was already open knows it after a reload
  await expect(desk.locator('#root')).toContainText('Your center is suspended and hidden from customers.'); await expect(desk.locator('#root')).toContainText('Two complaints about prices');
  await atDesk(waiting);
  await expect(desk.locator('h1')).toHaveText('Car details hidden'); await expect(desk.locator('#root')).toContainText('Customer details hidden');
  await expect(desk.locator('#root')).not.toContainText('Salma'); await expect(desk.getByRole('link', { name: 'WhatsApp' })).toHaveCount(0);
  await atDesk(visit);
  await expect(desk.locator('#root')).toContainText('You can’t mark this visit while your center is suspended.'); await expect(desk.getByRole('button', { name: 'Mark arrived' })).toHaveCount(0);

  // ---------- The car in the workshop is finished ----------
  await atDesk(shop); await click(desk, 'Start service');
  await desk.getByRole('button', { name: 'Complete', exact: true }).click();
  await dialog(desk).getByLabel(/Mileage/i).first().fill('31000'); await click(desk, 'Complete and stamp service book');
  await expect(dialog(desk)).toHaveCount(0); await loaded(desk);
  await open(ziad, `/app.html#/app/history?car=${ZIAD_CAR}`); await expect(ziad.getByRole('img', { name: /Pause Garage/ })).toBeVisible();

  // ---------- Approved again: the visit is still ahead, so it goes on ----------
  await card.getByRole('button', { name: 'Approve' }).click(); await expect(card).toContainText('Live'); await loaded(admin);
  await again(salma); await expect(salma.locator('#root')).not.toContainText('can’t go ahead');
  await atDesk(visit); await again(desk); await expect(desk.getByRole('button', { name: 'Mark arrived' })).toBeVisible();
  await open(desk, '/index.html#/center'); await expect(desk.locator('#root')).not.toContainText('Two complaints');
  await open(salma, `/app.html#/app/bookings/${waiting}`); await expect(salma.locator('#root')).toContainText('no longer available'); // what was closed stays closed
  for (const o of others) expect(o.problems).toEqual([]);
});

test('the admin approves a center, records and voids a payment and sets the support number, and the center sees it', async ({ page: admin, browser, seen }) => {
  await admin.setViewportSize({ width: 1280, height: 900 });
  const desk = await (await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: process.env.LIVE_URL })).newPage(); const watched = watch(desk);
  await signIn(admin, '/index.html#/admin', 'admin@test.local'); await signIn(desk, '/index.html#/signin?for=center', 'bill@test.local');
  const plan = async () => { await open(desk, '/index.html#/center/plan'); await desk.reload(); await loaded(desk); };
  const card = admin.locator(`[data-center="${BILL_CENTER}"]`), billing = admin.locator(`[data-billing="${BILL_CENTER}"]`);

  // ---------- Waiting: no trial yet, and no number to contact ----------
  await plan();
  await expect(desk.getByRole('heading', { name: 'Your free trial starts when we approve your center' })).toBeVisible();
  await expect(desk.getByRole('link', { name: 'Contact us' })).toHaveCount(0);
  await expect(card).toContainText('The 90-day free trial starts when you approve this center.');
  await card.getByRole('button', { name: 'Approve' }).click(); await expect(card).toContainText('Free trial'); await loaded(admin);
  await plan();
  await expect(desk.locator('#root')).toContainText('90 days left'); await expect(desk.locator('#root')).toContainText('No payments yet');

  // ---------- A payment, and the same days once more ----------
  await card.getByRole('button', { name: /^Details/ }).click(); await loaded(admin);
  const pay = async (reference: string) => { await billing.getByRole('button', { name: 'Record a payment' }).click(); await dialog(admin).getByLabel('Reference (optional)').fill(reference); };
  await pay('REF 77'); await dialog(admin).getByLabel('Note (optional)').fill('Only for us');
  const from = await dialog(admin).getByLabel('First day it covers').inputValue();
  await dialog(admin).getByRole('button', { name: 'Save payment' }).dblclick(); await expect(dialog(admin)).toHaveCount(0); await loaded(admin);
  await expect(billing.locator('[data-payment]')).toHaveCount(1); await expect(billing).toContainText('REF 77'); await expect(billing).toContainText('Only for us');
  await expect(card).toContainText('Paid');
  await pay('REF 78'); await dialog(admin).getByLabel('First day it covers').fill(from);
  await dialog(admin).getByRole('button', { name: 'Save payment' }).click();
  await expect(dialog(admin).getByText('Some of these days are already paid for', { exact: false })).toBeVisible();
  expect(seen.problems.splice(0)).toEqual([expect.stringMatching(/^refused: 400 POST .*admin_record_payment$/), expect.stringMatching(/status of 400/)]);
  await click(admin, 'Cancel');
  await plan();
  await expect(desk.getByRole('heading', { name: /^Paid until/ })).toBeVisible(); await expect(desk.locator('#root')).toContainText('REF 77'); await expect(desk.locator('#root')).not.toContainText('Only for us');

  // ---------- Voided: the row stays, the days are open again ----------
  await billing.getByRole('button', { name: 'Void payment' }).click();
  await dialog(admin).getByLabel('Reason').fill('Wrong center'); await dialog(admin).getByRole('button', { name: 'Void payment' }).click(); await expect(dialog(admin)).toHaveCount(0); await loaded(admin);
  await expect(billing).toContainText('Voided'); await expect(billing).toContainText('Wrong center'); await expect(card).toContainText('Free trial');
  await plan();
  await expect(desk.getByRole('heading', { name: /^Free trial until/ })).toBeVisible(); await expect(desk.locator('#root')).toContainText('Voided'); await expect(desk.locator('#root')).not.toContainText('Wrong center');

  // ---------- Another fee ----------
  await billing.getByRole('button', { name: 'Change plan or fee' }).click();
  await dialog(admin).getByLabel('Monthly fee (EGP)').fill('650'); await dialog(admin).getByLabel('Reason').fill('Agreed by phone');
  await dialog(admin).getByRole('button', { name: 'Save change' }).click(); await expect(dialog(admin)).toHaveCount(0); await loaded(admin);
  await expect(billing).toContainText('EGP 650'); await expect(billing.locator('[data-payment]')).toContainText('EGP 800'); // what was recorded stays

  // ---------- The support numbers ----------
  const number = async (n: string, calls = '') => { await admin.getByRole('textbox', { name: /^WhatsApp/ }).fill(n); await admin.getByRole('textbox', { name: /^Calls/ }).fill(calls); await click(admin, 'Save numbers'); await expect(admin.getByText('Saved.')).toBeVisible(); await loaded(admin); };
  await number('01001234567'); await plan();
  await expect(desk.locator('#root')).toContainText('Then EGP 650 a month.');
  await expect(desk.getByRole('link', { name: 'Contact us' })).toHaveAttribute('href', /^https:\/\/wa\.me\/201001234567\?/);
  await number('', '19555'); await plan(); await expect(desk.getByRole('link', { name: /Call .*19555/ })).toHaveAttribute('href', 'tel:19555'); await expect(desk.getByRole('button', { name: 'Contact us' })).toHaveCount(0);
  await number('01001234567', '02 2345 6789'); await plan(); await desk.getByRole('button', { name: 'Contact us' }).click();
  await expect(desk.getByRole('link', { name: /Call .*0223456789/ })).toHaveAttribute('href', 'tel:0223456789'); await expect(desk.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\/201001234567\?/);
  await number(''); await plan(); await expect(desk.getByText('Contact us', { exact: true })).toHaveCount(0);
  expect(watched.problems).toEqual([]);
});

test('the admin approves a waiting center and suspends it again', async ({ page }) => {
  await signIn(page, '/index.html#/admin', 'admin@test.local');
  const card = page.locator(`[data-center="${CENTERS.pending}"]`);
  await expect(card).toContainText('Center P');
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(card).toContainText('Live'); await loaded(page);
  await card.getByRole('button', { name: 'Suspend' }).click();
  await dialog(page).getByLabel('Reason').fill('Two complaints'); await dialog(page).getByRole('button', { name: 'Suspend' }).click();
  await expect(card).toContainText('Suspended'); await loaded(page);
  await page.reload(); await loaded(page);
  await expect(card).toContainText('Suspended');
});

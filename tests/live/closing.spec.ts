// Batch 7B in a real browser: an admin closes a center for good, and what everybody sees afterwards.
import type { Page } from '@playwright/test';
import { PASSWORD } from '../db/bench';
import { totp, wrongCode } from '../db/totp';
import { PHONE, CLOSE_CENTER, expect, fresh, loaded, open, refused, shot, signIn, test } from './people';

const root = (page: Page) => page.locator('#root'), dialog = (page: Page) => page.getByRole('dialog');

test('C: an admin closes a center, calls its customer, and the owner can sign up again', async ({ page, browser, seen }) => {
  test.setTimeout(90_000);
  await signIn(page, '/index.html#/admin', 'admin@test.local');
  const card = page.locator(`[data-center="${CLOSE_CENTER}"]`), row = page.locator('.detail-row').filter({ has: page.locator(`[data-billing="${CLOSE_CENTER}"]`) });
  const details = async () => { const b = card.getByRole('button', { name: /^Details/ }); if ((await b.getAttribute('aria-expanded')) === 'false') await b.click(); await loaded(page); };
  await details(); await expect(row.getByRole('button', { name: 'Close for good' })).toHaveCount(0); // not while it is live
  await card.getByRole('button', { name: 'Suspend' }).click(); await dialog(page).getByLabel('Reason').fill('Asked to leave'); await dialog(page).getByRole('button', { name: 'Suspend' }).click(); await expect(card).toContainText('Suspended'); await loaded(page);
  await details(); await row.getByRole('button', { name: 'Close for good' }).click(); await shot(page, 'close-dialog');
  const digits = dialog(page).getByLabel('6-digit code'); await digits.fill(totp(PHONE));
  const go = () => dialog(page).getByRole('button', { name: 'Close for good' }).click();
  await dialog(page).getByLabel(/type the name/).fill('Wrong Garage'); await dialog(page).getByLabel('Your own password').fill(PASSWORD); await go();
  await expect(dialog(page).getByRole('alert')).toHaveText('Type the name of the center exactly as it’s written here.'); await refused(seen, 400);
  await dialog(page).getByLabel(/type the name/).fill('Closing Garage'); await dialog(page).getByLabel('Your own password').fill('not it'); await go();
  await expect(dialog(page).getByRole('alert')).toHaveText('The password is wrong.'); await refused(seen, 400);
  await dialog(page).getByLabel('Your own password').fill(PASSWORD); await digits.fill(wrongCode(PHONE)); await go();
  await expect(dialog(page).getByRole('alert')).toHaveText('This code is wrong or too old. Type the newest one from the app.'); await refused(seen, 422);
  await digits.fill(totp(PHONE)); await go(); await expect(dialog(page)).toHaveCount(0); await loaded(page);

  await expect(card).toContainText('Closed for good'); await expect(row).toContainText('Laila Omar'); await expect(row.locator('a[href="tel:01000000019"]')).toBeVisible();
  await expect(card.locator('a[href="tel:0223456780"]')).toBeVisible(); await expect(card).toContainText('10 Hidden St'); // the admin can still reach them
  for (const name of ['Approve', 'Suspend', 'Close for good', 'Record a payment']) await expect(card.or(row).getByRole('button', { name })).toHaveCount(0);
  await page.getByLabel('Status').selectOption('closed'); await expect(card).toBeVisible(); await shot(page, 'close-admin');

  const phone = await fresh(browser); await signIn(phone.page, '/app.html#/signin', 'laila-omar@test.local');
  await expect(root(phone.page)).toContainText('This center is no longer available. Book another center.'); await shot(phone.page, 'close-garage');
  await open(phone.page, '/app.html#/app/bookings'); await phone.page.locator('a[href*="/app/bookings/"]').first().click(); await loaded(phone.page);
  await expect(root(phone.page)).toContainText('This center closed for good, so your visit can’t go ahead. It doesn’t count as a missed visit.'); await expect(phone.page.locator('a[href^="tel:"], a[href*="wa.me"], a[href*="maps"]')).toHaveCount(0); await shot(phone.page, 'close-booking');
  await open(phone.page, `/app.html#/app/centers/${CLOSE_CENTER}`); await expect(root(phone.page)).toContainText('This center closed for good.'); await expect(root(phone.page)).not.toContainText('Hidden St'); await expect(phone.page.getByRole('link', { name: 'Book', exact: true })).toHaveCount(0); await shot(phone.page, 'close-center');
  expect(phone.seen.problems).toEqual([]); await phone.context.close();

  const desk = await fresh(browser); await desk.page.goto('/index.html#/signin?for=center'); await desk.page.locator('input[type=email]').fill('closing@test.local'); await desk.page.locator('input[type=password]').fill(PASSWORD); await desk.page.locator('form .btn-primary').click();
  await expect(desk.page.getByRole('alert')).toHaveText('Email or password is wrong.'); await desk.context.close();
});

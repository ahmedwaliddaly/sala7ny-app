// Batch 7B in a real browser: continuing with Google, in the customer app only. Google is a stand-in: a page that asks for an email.
import type { Page } from '@playwright/test';
import { CENTERS, MODELS } from '../db/bench';
import { expect, fresh, here, language, loaded, open, refused, shot, signIn, test } from './people';

const root = (page: Page) => page.locator('#root'), google = (page: Page) => page.getByRole('button', { name: 'Continue with Google' });
const LEFT = 'sala7ny-auth-customer-google';
/** What a person does on Google's page. */
async function pick(page: Page, email: string, name = 'Hoda Samir') {
  await expect(page.getByRole('heading', { name: 'Pick an account' })).toBeVisible();
  await page.getByLabel('Email').fill(email); await page.getByLabel('Name').fill(name); await page.getByRole('button', { name: 'Continue' }).click();
}
const dialog = (page: Page) => page.getByRole('dialog');

test('E3: the first time, the second time, the mobile number, a booking, deleting the account, and signing up again', async ({ page }) => {
  test.setTimeout(150_000);
  const email = 'hoda@g.test.local';
  await page.goto('/app.html#/signin'); await expect(google(page)).toBeVisible(); await shot(page, 'google-signin');
  await page.getByRole('tab', { name: 'Create account' }).click(); await expect(google(page)).toBeVisible(); await shot(page, 'google-signup');
  // Cancelled: back on the form, with the reason
  await google(page).click(); await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('alert')).toHaveText('You didn’t finish with Google. Try again.'); expect(page.url()).toBe(`${process.env.LIVE_URL}/app.html#/signin`); await shot(page, 'google-cancelled');

  // The first time: a customer, asked once for the number
  const seen: string[] = []; page.on('framenavigated', (f) => seen.push(f.url()));
  await google(page).click(); await pick(page, email);
  await expect(page.getByRole('heading', { name: 'Your mobile number' })).toBeVisible(); expect(page.url()).toBe(`${process.env.LIVE_URL}/app.html#/mobile`); await shot(page, 'google-mobile');
  const code = /[?&]code=([\w-]+)/.exec(seen.find((u) => u.includes('code='))!)![1];
  expect(await page.evaluate(() => JSON.stringify(Object.entries(localStorage)))).not.toContain(code); expect(await page.evaluate((k) => localStorage.getItem(k), LEFT)).toBeNull();
  await page.getByRole('link', { name: 'Later' }).click(); await loaded(page); expect(page.url()).toContain('#/app'); expect(await here(page, 'customer')).toBe(email);
  await page.goBack(); expect(page.url()).not.toContain('code='); // not in the history either

  // The second time: not asked again
  await open(page, '/app.html#/app/account'); await expect(root(page)).toContainText('You sign in with Google.'); await expect(page.getByRole('button', { name: 'Change password' })).toHaveCount(0); await expect(page.getByLabel('Full name')).toHaveValue('Hoda Samir'); await shot(page, 'google-account');
  await page.getByRole('button', { name: 'Sign out', exact: true }).last().click(); await dialog(page).getByRole('button', { name: 'Sign out' }).click();
  await google(page).click(); await pick(page, email); await expect(page.getByRole('button', { name: 'Add a car' }).first()).toBeVisible(); expect(page.url()).toContain('#/app');

  // Booking asks for the number
  await page.getByRole('button', { name: 'Add a car' }).first().click();
  await dialog(page).getByLabel('Brand').selectOption('Audi'); await dialog(page).getByLabel('Model').selectOption(String(MODELS.a)); await dialog(page).getByLabel('Year').selectOption('2019'); await dialog(page).getByLabel('Current mileage').fill('41000');
  await page.getByRole('button', { name: 'Save car' }).click(); await expect(root(page)).toContainText('41,000');
  await open(page, `/app.html#/app/centers/${CENTERS.b}`); await page.getByRole('link', { name: 'Book' }).first().click(); await loaded(page);
  for (const lang of ['ar', 'en'] as const) {
    await language(page, lang); await loaded(page);
    await page.locator('.day:not([disabled])').nth(3).click(); await page.locator('.time:not([disabled])').first().click(); await page.locator('.checkout .btn-primary').click();
    await expect(dialog(page)).toContainText(lang === 'en' ? 'Your mobile number' : 'رقم موبايلك'); await shot(page, 'google-book-mobile', lang);
  }
  await dialog(page).getByLabel('Mobile number').fill('123'); await page.getByRole('button', { name: 'Save and continue' }).click(); await expect(dialog(page).getByRole('alert')).toHaveText('Enter an Egyptian mobile number, like 010 1234 5678.');
  await dialog(page).getByLabel('Mobile number').fill('010 1234 0055'); await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Send request' }).click(); await expect(page.getByRole('heading', { name: 'Request sent' })).toBeVisible();
  await page.getByRole('link', { name: 'View booking' }).click(); await loaded(page);
  await page.getByRole('button', { name: 'Cancel booking' }).click(); await page.getByRole('button', { name: 'Cancel booking' }).last().click(); await expect(root(page)).toContainText('Cancelled');

  // Deleting: Google again, and it has to be the same account
  await open(page, '/app.html#/app/account/delete'); await expect(root(page)).toContainText('Continue with Google again, to show that it’s you.'); await expect(page.locator('input[type=password]')).toHaveCount(0); await shot(page, 'google-delete');
  await google(page).click(); await expect(page.getByLabel('Email')).toHaveValue(email); await pick(page, 'somebody-else@g.test.local');
  await expect(page.getByRole('alert')).toHaveText('That isn’t the Google account you’re signed in with. Pick the right one.'); expect(await here(page, 'customer')).toBe(email); await expect(page.getByRole('button', { name: 'Delete my account for good' })).toHaveCount(0);
  await google(page).click(); await pick(page, email);
  await expect(root(page)).toContainText('Thank you, it’s you.'); await shot(page, 'google-delete-shown', 'en');
  // Leaving the page forgets it
  await page.getByRole('link', { name: 'Back' }).click(); await page.getByRole('link', { name: 'Delete account' }).click(); await expect(google(page)).toBeVisible();
  if (process.env.SHOTS) { await language(page, 'ar'); await page.getByRole('button', { name: /Google/ }).click(); await pick(page, email); await expect(root(page)).toContainText('شكرًا'); await shot(page, 'google-delete-shown', 'ar'); await language(page, 'en'); }
  await google(page).click(); await pick(page, email); await page.getByRole('button', { name: 'Delete my account for good' }).click();
  await expect(page.getByRole('heading', { name: 'Your account is deleted' })).toBeVisible(); expect(await here(page, 'customer')).toBeNull();
  await page.getByRole('link', { name: 'Go to sign in' }).click(); await google(page).click(); await pick(page, email, 'Hoda Again');
  await expect(page.getByRole('heading', { name: 'Your mobile number' })).toBeVisible(); await page.getByLabel('Mobile number').fill('01012340056'); await page.getByRole('button', { name: 'Save number' }).click();
  await loaded(page); await expect(root(page)).not.toContainText('41,000'); await expect(page.getByRole('button', { name: 'Add a car' }).first()).toBeVisible();
});

test('A2: a code that this browser did not ask for is removed and never used, on both products', async ({ page, browser, seen }) => {
  // Somebody makes a code for their own account and sends the link
  const thief = await fresh(browser); await thief.page.goto('/app.html#/signin'); let link = '';
  await thief.page.route('**/auth/v1/token?grant_type=pkce', (r) => r.abort()); thief.page.on('request', (r) => { if (r.url().includes('app.html?code=')) link = r.url(); }); // the code stays unused
  await google(thief.page).click(); await pick(thief.page, 'thief@g.test.local'); await expect.poll(() => link).toContain('code=');
  const posts: string[] = []; page.on('request', (r) => { if (/\/auth\/v1\/token/.test(r.url())) posts.push(r.url()); });
  await page.goto(link); await loaded(page); await expect(google(page)).toBeVisible(); expect(page.url()).toBe(`${process.env.LIVE_URL}/app.html#/signin`); expect(posts).toEqual([]); expect(await here(page, 'customer')).toBeNull();
  // The same while a trip of this browser is on its way: the secret does not fit, and the trip is over
  await google(page).click(); await expect(page.getByRole('heading', { name: 'Pick an account' })).toBeVisible();
  await page.goto(link); await expect(page.getByRole('alert')).toHaveText('Continuing with Google didn’t work. Try again.'); expect(await here(page, 'customer')).toBeNull(); await refused(seen, 400);
  // A trip that began in the customer app means nothing on the website, whatever the address says
  await google(page).click(); await expect(page.getByRole('heading', { name: 'Pick an account' })).toBeVisible(); posts.length = 0;
  for (const place of ['', '#/signin?for=center', '#/admin']) {
    await page.goto(link.replace('app.html', 'index.html') + place); await loaded(page); expect(page.url()).not.toContain('code'); expect(posts).toEqual([]);
    for (const area of ['customer', 'center', 'admin']) expect(await here(page, area), area).toBeNull();
    await expect(google(page)).toHaveCount(0); // no button there either
  }
  expect(await page.evaluate((k) => !!localStorage.getItem(k), LEFT)).toBe(true); // and the website did not touch it
  // Somebody who is signed in stays who they are
  await signIn(page, '/app.html#/signin', 'tarek@test.local'); await page.goto(link); await loaded(page); expect(await here(page, 'customer')).toBe('tarek@test.local'); await refused(seen, 400);
  await thief.context.close();
});

test('A3, A7: a center that comes in with Google sees the usual page, and without a connection the form stays', async ({ page, context, seen }) => {
  await page.goto('/app.html#/signin'); await loaded(page); await context.setOffline(true); await google(page).click();
  await expect(page.getByRole('alert')).toContainText(/connection|internet/i); await expect(google(page)).toBeEnabled(); await context.setOffline(false); expect(seen.problems.splice(0).filter((p) => !/ERR_INTERNET_DISCONNECTED/.test(p))).toEqual([]);
  await google(page).click(); await pick(page, 'center-b@test.local'); await expect(page.getByRole('heading', { name: 'This is the wrong place for this account' }).or(page.locator('main a[href*="index.html"]')).first()).toBeVisible();
});

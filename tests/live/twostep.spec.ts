// The second step of an admin in a real browser: the first setup, every sign-in after it, and what goes wrong on the way.
import type { Page } from '@playwright/test';
import { PASSWORD } from '../db/bench';
import { totp, wrongCode } from '../db/totp';
import { expect, fresh, language, loaded, refused, shot, stand, test } from './people';

const EMAIL = 'admin3@test.local', ADMIN = '/index.html#/admin';
const digits = (page: Page) => page.getByLabel('6-digit code'), confirm = (page: Page) => page.getByRole('button', { name: 'Confirm', exact: true });
const enter = async (page: Page, email = EMAIL) => { await page.goto(ADMIN); await page.locator('input[type=email]').fill(email); await page.locator('input[type=password]').fill(PASSWORD); await page.locator('form .btn-primary').click(); await expect(page.locator('input[type=password]')).toHaveCount(0); await loaded(page); };
const key = async (page: Page) => (await page.locator('code').innerText()).replace(/\s/g, '');

test('an admin sets up the second step once, and types a code at each new sign-in', async ({ page, seen, browser }) => {
  test.setTimeout(120_000);
  await enter(page); await expect(page.getByRole('heading', { level: 1 })).toHaveText('Protect the admin page'); await shot(page, 'two-start');
  // Nothing of the admin page was asked for
  expect(seen.requests.filter((r) => /platform_stats|admin_|billing|center_plans|\/centers/.test(r))).toEqual([]);
  const show = page.getByRole('button', { name: 'Show the QR code' }); await show.click(); await expect(page.getByAltText('QR code for your authenticator app')).toBeVisible();
  expect(await page.getByAltText('QR code for your authenticator app').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0); await shot(page, 'two-setup');
  // Leaving in the middle: the page starts again, with a new key, and the older one is over
  const first = await key(page); await page.reload(); await loaded(page); await show.click(); await expect(page.locator('code')).toBeVisible(); const second = await key(page); expect(second).not.toBe(first);
  await page.getByRole('button', { name: 'Start again with a new QR code' }).click(); await expect.poll(() => key(page)).not.toBe(second); const secret = await key(page);
  // Typed with Arabic digits and a space, only the numbers stay
  await digits(page).fill('١٢ ٣'); await expect(digits(page)).toHaveValue('123'); await confirm(page).click(); await expect(digits(page)).toBeVisible(); expect(await digits(page).evaluate((e: HTMLInputElement) => e.validity.valid)).toBe(false);
  await digits(page).fill(wrongCode(secret)); await confirm(page).click(); await expect(page.getByRole('alert')).toHaveText('This code is wrong or too old. Type the newest one from the app.'); await expect(digits(page)).toHaveAttribute('aria-invalid', 'true'); await refused(seen, 422); await shot(page, 'two-wrong');
  await digits(page).fill(totp(secret)); await expect(page.getByRole('alert')).toHaveCount(0); await confirm(page).click(); await expect(page.locator('.admin-tools')).toBeVisible(); await loaded(page);
  await page.reload(); await loaded(page); await expect(page.locator('.admin-tools')).toBeVisible(); // not at each visit

  // Another device: the code, too many tries, and no connection
  const other = await fresh(browser); await enter(other.page); await expect(other.page.getByRole('heading', { level: 1 })).toHaveText('Enter your code'); await expect(digits(other.page)).toHaveAttribute('autocomplete', 'one-time-code'); await shot(other.page, 'two-code');
  await other.page.reload(); await loaded(other.page); await expect(digits(other.page)).toBeVisible();
  await other.page.route('**/auth/v1/factors/**', (r) => r.fulfill({ status: 429, json: { code: 429, error_code: 'over_request_rate_limit', msg: 'x' } })); await digits(other.page).fill(totp(secret)); await confirm(other.page).click(); await expect(other.page.getByRole('alert')).toHaveText('Too many tries. Wait a minute and try again.'); await refused(other.seen, 429);
  await other.page.unroute('**/auth/v1/factors/**'); await other.context.setOffline(true); await confirm(other.page).click(); await expect(other.page.getByRole('alert')).toHaveText('No connection. Check your internet and try again.'); await expect(digits(other.page)).not.toHaveValue(''); await other.context.setOffline(false); other.seen.problems.length = 0;
  await digits(other.page).fill(totp(secret)); await other.page.keyboard.press('Enter'); await expect(other.page.locator('.admin-tools')).toBeVisible();

  // The phone is lost, and the owner of the project removed it: both devices are out, and the setup starts again
  await stand('_lost', { email: EMAIL }); await other.context.close();
  const back = await fresh(browser); await enter(back.page); await language(back.page, 'ar'); await expect(back.page.getByRole('heading', { level: 1 })).toHaveText('احمي صفحة الإدارة'); await back.page.getByRole('button', { name: 'تسجيل الخروج' }).click(); await expect(back.page.locator('.admin-tools, code')).toHaveCount(0); await loaded(back.page); expect(back.page.url()).toMatch(/#\/$/);
  expect(back.seen.problems).toEqual([]); await back.context.close();
});

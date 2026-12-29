// The automatic refresh, as two people see it, each in a window of their own. The clock of the browser is moved, so nobody has to wait 30 seconds.
import type { Page } from '@playwright/test';
import { HANA_CAR, WAIT_CENTER, WAIT_SERVICE, expect, fresh, loaded, open, shot, signIn, test } from './people';
import { PASSWORD } from '../db/bench';

test.describe.configure({ mode: 'default' }); // one after the other: they share a center
test.use({ actionTimeout: 8000 });
const later = (page: Page, seconds: number) => page.clock.runFor(seconds * 1000);
/** With real time, so that every animation runs as it does for a person: the window gets the attention again, more than 2 seconds after the last refresh. */
const comeBack = async (page: Page) => { await page.waitForTimeout(2100); await page.evaluate(() => dispatchEvent(new Event('focus'))); };
/** Books as a person does. */
const book = async (page: Page, day: number, time = 0) => {
  await open(page, `/app.html#/app/book/${WAIT_CENTER}/${WAIT_SERVICE}?car=${HANA_CAR}`); await page.locator('.day:enabled').nth(day).click(); await loaded(page);
  await page.locator('.time:enabled').nth(time).click(); await page.getByRole('button', { name: 'Review booking' }).click(); await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByRole('heading', { name: 'Request sent' })).toBeVisible(); await page.getByRole('link', { name: 'View booking' }).click(); await loaded(page);
  return page.url().split('/').pop()!;
};
/** Any loading state that appears, even for a moment, is written down. */
const watchLoading = (page: Page) => page.evaluate(() => { const w = window as unknown as { loads: number }; w.loads = 0; new MutationObserver(() => { if (document.querySelector('[aria-busy="true"], .skel')) w.loads++; }).observe(document.body, { childList: true, subtree: true, attributes: true }); });
const loads = (page: Page) => page.evaluate(() => (window as unknown as { loads: number }).loads);

test('F5: a customer books, and the center sees it without reloading, while somebody is typing', async ({ page, browser }) => {
  const app = await fresh(browser); await app.page.setViewportSize({ width: 390, height: 844 }); await signIn(app.page, '/app.html#/signin', 'hana@test.local');
  await signIn(page, '/index.html#/signin', 'waiting@test.local'); await expect(page).toHaveTitle('Today | Sala7ny');
  await watchLoading(page);

  await page.getByRole('button', { name: 'Block a spot' }).click(); const dialog = page.getByRole('dialog'), reason = dialog.getByLabel('Who / why');
  await expect(dialog.locator('input').first()).toBeFocused(); // the dialog does this a moment after it opens
  await reason.fill('Mr Sami, brakes'); await reason.press('Home'); await reason.press('ArrowRight');
  const first = await book(app.page, 2);
  await comeBack(page);
  await expect(page).toHaveTitle('(1) Today | Sala7ny'); await expect(page.locator('.request-card')).toHaveCount(1);
  await expect(dialog).toBeVisible(); await expect(reason).toHaveValue('Mr Sami, brakes'); await expect(reason).toBeFocused(); expect(await reason.evaluate((e: HTMLInputElement) => e.selectionStart)).toBe(1);

  // Cancelled while the dialog is open: it stays in the list until the dialog is closed
  await app.page.getByRole('button', { name: 'Cancel booking' }).click(); await app.page.getByRole('button', { name: /Cancel booking|Yes/ }).last().click(); await expect(app.page.locator('.status, .st-cancelled').first()).toContainText(/Cancelled/);
  await comeBack(page); await page.waitForTimeout(500); await expect(page.locator('.request-card')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.request-card')).toHaveCount(0); await expect(page).toHaveTitle('Today | Sala7ny');
  expect(await loads(page)).toBe(0); expect(first).toBeTruthy();
  expect(app.seen.problems).toEqual([]); await app.context.close();
});

test('F1: the customer sees the answer at once when they come back, and a hidden page asks nothing', async ({ page, browser, seen }) => {
  const desk = await fresh(browser); await signIn(desk.page, '/index.html#/signin', 'waiting@test.local');
  await page.clock.install(); await page.setViewportSize({ width: 390, height: 844 }); await signIn(page, '/app.html#/signin', 'hana@test.local'); const id = await book(page, 3);
  await page.evaluate(() => scrollTo(0, 200)); const y = await page.evaluate(() => scrollY); await watchLoading(page);
  const show = (state: string) => page.evaluate((s) => { Object.defineProperty(document, 'visibilityState', { value: s, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, state);
  await show('hidden'); const before = seen.requests.length; await later(page, 600); expect(seen.requests.filter((u) => u.includes('/rest/')).length).toBe(seen.requests.slice(0, before).filter((u) => u.includes('/rest/')).length);

  await open(desk.page, `/index.html#/center/bookings/${id}`); await desk.page.getByRole('button', { name: 'Accept' }).click(); await expect(desk.page.locator('.status').first()).toContainText('Confirmed');
  await expect(page.locator('#root')).not.toContainText('Confirmed by'); await show('visible');
  await expect(page.locator('.status').first()).toContainText('Confirmed'); expect(await loads(page)).toBe(0); expect(Math.abs(await page.evaluate(() => scrollY) - y)).toBeLessThan(400);
  await open(page, '/app.html#/app/bookings'); await expect(page.locator('#root')).toContainText('Confirmed');
  expect(desk.seen.problems).toEqual([]); await desk.context.close();
});

test('F3: a short connection problem shows nothing, a longer one says so, and it goes away by itself', async ({ page, seen }) => {
  await page.clock.install(); await signIn(page, '/index.html#/signin', 'waiting@test.local'); await open(page, '/index.html#/center/schedule'); await watchLoading(page);
  const notice = page.getByText('This page may be out of date'), day = page.locator('.schedule-day').first();
  await page.route('**/rest/v1/**', (r) => r.abort()); await later(page, 45); await later(page, 75);
  await expect(notice).toHaveCount(0); await expect(page.locator('.error:visible')).toHaveCount(0); await expect(day).toBeVisible();
  await later(page, 180); await expect(notice).toHaveCount(1); await expect(day).toBeVisible(); expect(await loads(page)).toBe(0); // the old data stays
  await shot(page, 'stale');
  await page.unroute('**/rest/v1/**'); await page.getByRole('button', { name: 'Try again' }).click(); await later(page, 1); await expect(notice).toHaveCount(0);
  expect(seen.problems.filter((p) => !/ERR_FAILED/.test(p))).toEqual([]); seen.problems.length = 0;
});

test('E2: the button of an email opens the right page after a normal sign-in, and never for the next person', async ({ page, browser }) => {
  const app = await fresh(browser); await signIn(app.page, '/app.html#/signin', 'hana@test.local'); const id = await book(app.page, 4); await app.context.close();
  const enter = async (p: Page, url: string, email: string) => { await p.goto(url); await expect(p.locator('input[type=password]')).toBeVisible(); await p.locator('input[type=email]').fill(email); await p.locator('input[type=password]').fill(PASSWORD); await p.locator('form .btn-primary').click(); await expect(p.locator('input[type=password]')).toHaveCount(0); await loaded(p); };
  await enter(page, `/app.html#/app/bookings/${id}`, 'hana@test.local'); expect(page.url()).toContain(`#/app/bookings/${id}`); await expect(page.locator('h1').first()).toHaveText('Tire check');
  // Signed out on that page, somebody else signs in: they start at the beginning
  await open(page, '/app.html#/app/account'); await page.getByRole('button', { name: /^Sign out$/ }).first().click(); await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click(); await page.locator('input[type=email]').fill('nada@test.local'); await page.locator('input[type=password]').fill(PASSWORD); await page.locator('form .btn-primary').click(); await expect(page.locator('input[type=password]')).toHaveCount(0); await expect(page).toHaveURL(/#\/app$/);
  const desk = await fresh(browser); await enter(desk.page, `/index.html#/center/bookings/${id}`, 'waiting@test.local'); expect(desk.page.url()).toContain(`#/center/bookings/${id}`); await expect(desk.page.locator('h1').first()).toContainText('Audi A3'); expect(desk.seen.problems).toEqual([]); await desk.context.close();
  const plan = await fresh(browser); await enter(plan.page, '/index.html#/center/plan', 'waiting@test.local'); expect(plan.page.url()).toContain('#/center/plan'); await plan.context.close();
});

test('E1: the language of the app is saved for our emails, once, and the admin sees the numbers of the emails', async ({ page, browser }) => {
  const saved: string[] = []; page.on('request', (r) => { if (r.method() === 'PATCH' && r.url().includes('/profiles')) saved.push(r.postData()!); });
  await signIn(page, '/app.html#/signin', 'hana@test.local'); await page.waitForTimeout(300); saved.length = 0;
  const say = async (lang: 'en' | 'ar') => { await page.evaluate((l) => localStorage.setItem('sala7ny-lang', l), lang); await page.reload(); await loaded(page); };
  await say('ar'); await expect.poll(() => saved).toEqual(['{"lang":"ar"}']); await page.reload(); await loaded(page); expect(saved).toHaveLength(1); await say('en'); await expect.poll(() => saved.length).toBe(2);
  const team = await fresh(browser); await signIn(team.page, '/index.html#/admin', 'admin@test.local'); await expect(team.page.getByRole('heading', { name: 'Emails' })).toBeVisible(); await expect(team.page.getByText('Waiting to be sent')).toBeVisible();
  await shot(team.page, 'admin-emails'); expect(team.seen.problems).toEqual([]); await team.context.close();
});

// Batch 7 in the demo: it sends no emails and has no real passwords, and says so. Deleting an account works with the same rules.
import { expect, test, type Page } from '@playwright/test';

const root = (page: Page) => page.locator('#root');
function problems(page: Page) {
  const list: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') list.push(m.text()); }); page.on('pageerror', (e) => list.push(e.message));
  return list;
}
const edit = (page: Page, code: string) => page.evaluate((c) => {
  const key = Object.keys(localStorage).find((k) => /^sala7ny-demo-v\d+$/.test(k))!, db = JSON.parse(localStorage.getItem(key)!);
  new Function('db', c)(db); localStorage.setItem(key, JSON.stringify(db));
}, code);
/** With SHOTS=folder, a picture in both languages and widths. Always: nothing is wider than the page. */
async function look(page: Page, name: string) {
  for (const lang of ['en', 'ar']) {
    await page.evaluate((l) => localStorage.setItem('sala7ny-lang', l), lang); await page.reload(); await expect(page.locator('h1').first()).toBeVisible(); await expect(page.locator('.skel')).toHaveCount(0);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(process.env.SHOTS ? 700 : 50);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} ${lang} ${width}`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/demo-${name}-${lang}-${width}.png`, fullPage: true });
    }
  }
  await page.evaluate(() => localStorage.setItem('sala7ny-lang', 'en')); await page.reload(); await expect(page.locator('h1').first()).toBeVisible();
}

test('deleting a customer: open bookings first, then the password, and the center sees a former customer', async ({ page }) => {
  test.setTimeout(60_000); const errors = problems(page);
  await page.goto('/app.html'); await page.getByRole('button', { name: /Ahmed/ }).click(); await expect(page.getByRole('heading', { name: 'My garage' }).first()).toBeVisible();
  const { name, phone } = await page.evaluate(() => { const db = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /^sala7ny-demo-v\d+$/.test(k))!)!); const me = db.profiles.find((p: { id: string }) => p.id === 'u-ahmed'); return { name: me.full_name as string, phone: me.phone as string }; });
  await edit(page, `const b = db.bookings.find((x) => x.customer_id === 'u-ahmed' && x.status === 'completed' && x.center_id === 'c-elite'); b.status = 'arrived';`);
  await page.goto('/app.html#/app/account'); await expect(root(page)).toContainText('This is a demo. It has no real passwords'); await look(page, 'account');
  await page.getByRole('link', { name: 'Delete account' }).click();
  await expect(root(page)).toContainText('You still have an open booking.'); await expect(page.locator('.list a[href*="/app/bookings/"]').first()).toBeVisible(); await expect(page.locator('input[type=password]')).toHaveCount(0); await look(page, 'delete-open');
  await edit(page, `for (const b of db.bookings) if (b.customer_id === 'u-ahmed') { if (b.status === 'arrived') b.status = 'completed'; if (['requested', 'confirmed', 'in_service'].includes(b.status)) b.status = 'cancelled'; }`);
  await page.reload(); await expect(root(page)).toContainText('This can’t be undone.'); await look(page, 'delete');
  await page.getByLabel('Password', { exact: true }).fill('wrong'); await page.getByRole('button', { name: 'Delete my account for good' }).click(); await expect(page.getByRole('alert')).toHaveText('The password is wrong.');
  await page.getByLabel('Password', { exact: true }).fill('demo'); await page.getByRole('button', { name: 'Delete my account for good' }).click();
  await expect(page.getByRole('heading', { name: 'Your account is deleted' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to sign in' }).click(); await expect(page.getByRole('button', { name: /Ahmed/ })).toHaveCount(0);

  await page.goto('/index.html#/signin'); await page.getByRole('button', { name: /Elite/ }).first().click(); await expect(page.locator('main h1').first()).toBeVisible();
  await page.goto('/index.html#/center/customers'); const line = page.locator('tr', { hasText: 'Former customer' }); await expect(line).toHaveCount(1); await expect(line.locator('a')).toHaveCount(0); await look(page, 'customers');
  await expect(root(page)).not.toContainText(name); await expect(root(page)).not.toContainText(phone);
  const id = await page.evaluate(() => { const db = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /^sala7ny-demo-v\d+$/.test(k))!)!); const f = db.profiles.find((p: { deleted_at?: string }) => p.deleted_at).id; return db.bookings.find((b: { customer_id: string; center_id: string; status: string }) => b.customer_id === f && b.center_id === 'c-elite' && b.status === 'completed').id as string; });
  await page.goto(`/index.html#/center/bookings/${id}`); await expect(root(page)).toContainText('Former customer'); await expect(page.locator('main a[href^="tel:"], main a[href*="wa.me"], main .plate')).toHaveCount(0); await look(page, 'visit');
  expect(errors).toEqual([]);
});

test('the demo says that it sends no emails, on every form, and a link opens nothing', async ({ page }) => {
  const errors = problems(page);
  for (const form of ['/app.html#/signin', '/index.html#/signin', '/index.html#/signin?for=admin']) {
    await page.goto('about:blank'); await page.goto(form); await page.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(root(page)).toContainText('This is a demo, so it sends no emails.'); await page.getByRole('button', { name: 'Back to sign in' }).click(); await expect(page.locator('input[type=password]')).toBeVisible();
  }
  for (const file of ['app.html', 'index.html']) {
    await page.goto(`/${file}?token_hash=abc&type=email`); await expect(root(page)).toContainText('so it has no links to open'); expect(page.url()).toMatch(new RegExp(`/${file}#/link$`));
  }
  await look(page, 'link'); expect(errors).toEqual([]);
});

test('the center and the admin pages have the demo note, and no way to delete the account', async ({ page }) => {
  const errors = problems(page);
  await page.goto('/index.html#/signin'); await page.getByRole('button', { name: /Elite/ }).first().click(); await page.goto('/index.html#/center/profile');
  await expect(root(page)).toContainText('It has no real passwords'); await expect(root(page)).toContainText('it can’t be deleted here. Contact us'); await look(page, 'profile');
  await page.goto('/index.html#/signin?for=admin'); await page.locator('section button.item').first().click(); await expect(root(page)).toContainText('An admin account can’t be deleted here.');
  expect(errors).toEqual([]);
});

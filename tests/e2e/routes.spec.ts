// Every address of both products: opened directly, reloaded, by the Back button, after signing in, and addresses that do not exist or try to lead away.
import { expect, test, type Page } from '@playwright/test';

const APP = ['/app', '/app/centers', '/app/centers/c-elite', '/app/book/c-elite/c-elite-sched?car=car-a3', '/app/bookings', '/app/bookings/:id', '/app/history', '/app/account', '/app/account/delete'];
const CENTER = ['/center', '/center/schedule', '/center/prices', '/center/capacity', '/center/customers', '/center/insights', '/center/plan', '/center/profile', '/center/bookings/:id'];
const problems: string[] = [];
test.beforeEach(({ page }) => { problems.length = 0; page.on('pageerror', (e) => problems.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); }); });
test.afterEach(() => { expect(problems).toEqual([]); });

const hash = (page: Page) => page.evaluate(() => location.hash.slice(1));
const file = (page: Page) => new URL(page.url()).pathname;
const h1 = (page: Page) => page.locator('h1').first();
const settled = async (page: Page) => { await expect(h1(page)).toBeVisible(); await expect(h1(page)).not.toHaveText(''); };
async function enter(page: Page, area: 'customer' | 'center' | 'admin') {
  await page.goto(area === 'customer' ? '/app.html' : area === 'center' ? '/#/signin' : '/#/admin');
  await page.getByRole('button', { name: area === 'customer' ? /Ahmed/ : area === 'center' ? /Elite VAG/ : /Sala7ny team/ }).click();
  await expect.poll(() => hash(page)).toBe(area === 'customer' ? '/app' : `/${area}`); await settled(page);
}
/** The first booking that this side can open. */
const booking = (page: Page, side: 'customer_id' | 'center_id', id: string) => page.evaluate(([k, v]) => (JSON.parse(localStorage.getItem('sala7ny-demo-v3')!) as { bookings: Record<string, string>[] }).bookings.find((b) => b[k] === v)!.id, [side, id]);

for (const [html, area, list, side, id] of [['/app.html', 'customer', APP, 'customer_id', 'u-ahmed'], ['/index.html', 'center', CENTER, 'center_id', 'c-elite']] as const) {
  test(`every page of ${html} opens from its address, stays after a reload, and the Back button goes through them in order`, async ({ page }) => {
    await enter(page, area);
    const b = await booking(page, side, id), pages = list.map((p) => p.replace(':id', b)), titles: string[] = [];
    for (const p of pages) {
      await page.evaluate((h) => { location.hash = h; }, p); await expect.poll(() => hash(page)).toBe(p); await settled(page);
      await page.reload(); await settled(page); expect(await hash(page)).toBe(p); titles.push(await h1(page).innerText());
    }
    for (const [i, p] of [...pages.entries()].reverse().slice(1)) { await page.goBack(); await expect.poll(() => hash(page)).toBe(p); await expect(h1(page)).toHaveText(titles[i]); }
    await page.goForward(); await expect.poll(() => hash(page)).toBe(pages[1]);
  });
  test(`every page of ${html} asks a visitor to sign in, and then opens that page, not a step to go back to`, async ({ page, browser }) => {
    test.setTimeout(90_000); await enter(page, area); const b = await booking(page, side, id);
    for (const p of list.map((x) => x.replace(':id', b))) {
      const context = await browser.newContext(), visitor = await context.newPage(); await visitor.goto(`${html}#${p}`);
      await expect.poll(() => hash(visitor), p).toBe('/signin'); await expect(visitor.locator('input[type=password]')).toBeVisible();
      if (!p.includes(b)) { // a new visitor has their own demo data, without this booking
        await visitor.getByRole('button', { name: area === 'customer' ? /Ahmed/ : /Elite VAG/ }).click(); await expect.poll(() => hash(visitor), p).toBe(p); await settled(visitor);
        await visitor.goBack().catch(() => null); if (visitor.url() !== 'about:blank') { expect(await hash(visitor), p).not.toBe('/signin'); }
      }
      await context.close();
    }
  });
}
test('an address of the other product goes there with its path and its question mark', async ({ page }) => {
  await page.goto('/app.html#/center/plan?a=1&b=%D8%B9'); await expect.poll(() => file(page)).toBe('/index.html'); await expect.poll(() => hash(page)).toBe('/signin'); // nobody is signed in there
  await page.goto('/index.html#/app/centers?area=Maadi'); await expect.poll(() => file(page)).toBe('/app.html'); await page.getByRole('button', { name: /Ahmed/ }).click();
  await expect.poll(() => hash(page)).toBe('/app/centers?area=Maadi');
});
test('the admin page: from its address, the way back to the landing page, and signing out', async ({ page }) => {
  await page.goto('/index.html#/'); await settled(page); await page.goto('/index.html#/admin'); await expect.poll(() => hash(page)).toBe('/signin?for=admin');
  await page.getByRole('button', { name: /Sala7ny team/ }).click(); await expect.poll(() => hash(page)).toBe('/admin'); await expect(page.locator('main.admin h1')).toBeVisible();
  await page.goBack(); await expect.poll(() => hash(page)).toBe('/'); await page.goForward(); await expect(page.locator('main.admin h1')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).first().click(); await expect.poll(() => hash(page)).toBe('/');
});
test('an address that does not exist ends at a page of ours, never at another site', async ({ page }) => {
  const away: string[] = []; page.on('request', (r) => { if (!/^(http:\/\/localhost:|data:|blob:)/.test(r.url())) away.push(r.url()); });
  await enter(page, 'customer'); await enter(page, 'center');
  for (const [html, home, bad] of [['/app.html', '/app', ['/nope', '/app/nope/x', '/admin', '//evil.test', '//evil.test/app', '/\\evil.test', '/\t/evil.test', '///evil.test', '/%5Cevil.test', '/app/centers//evil.test', '/%', '/https://evil.test']],
    ['/index.html', '/', ['/nope', '/adminx', '//evil.test', '/\\evil.test', '/\t/evil.test', '///evil.test', '/%2F%2Fevil.test', '/%', '/https://evil.test']]] as const) for (const b of bad) {
    await page.goto('about:blank'); await page.goto(`${html}#${b}`); await settled(page); await expect.poll(() => hash(page), b).toBe(home); expect(file(page), b).toBe(html);
  }
  for (const b of ['/center/nope', '/center/bookings/nope', '/app/nope']) { await page.goto('about:blank'); await page.goto(`/index.html#${b}`); await expect(page.locator('h1, .error, .empty').first()).toBeVisible(); expect(new URL(page.url()).hostname).toBe('localhost'); }
  expect(away).toEqual([]); problems.splice(0, problems.length, ...problems.filter((p) => !/not found/i.test(p)));
});
test('links of our emails: the confirm and the reset page open once, also when the page is already open, and leave no token behind', async ({ page }) => {
  for (const html of ['/app.html', '/index.html']) for (const type of ['email', 'recovery']) for (const open of [false, true]) {
    await page.goto(open ? `${html}#/signin` : 'about:blank'); await page.goto(`${html}?token_hash=abcdef0123456789&type=${type}`);
    await expect.poll(() => hash(page)).toBe('/link'); await settled(page); expect(page.url()).not.toContain('abcdef'); expect(file(page)).toBe(html);
  }
});

test('the demo has no security check and no second step, and asks nothing of Cloudflare', async ({ page }) => {
  const asked: string[] = []; page.on('request', (r) => asked.push(r.url()));
  for (const where of ['/app.html#/signin', '/index.html#/signin', '/index.html#/signin?for=admin']) { await page.goto('about:blank'); await page.goto(where); await expect(page.locator('input[type=password]')).toBeVisible(); await expect(page.getByRole('group', { name: 'Security check' })).toHaveCount(0); }
  await page.locator('input[type=email]').fill('admin@demo.sala7ny'); await page.locator('input[type=password]').fill('demo'); await page.locator('form .btn-primary').click();
  await expect(page.locator('.admin-tools')).toBeVisible(); await expect(page.locator('input[autocomplete=one-time-code]')).toHaveCount(0);
  expect(asked.filter((u) => /cloudflare|supabase\.co/.test(u))).toEqual([]);
});

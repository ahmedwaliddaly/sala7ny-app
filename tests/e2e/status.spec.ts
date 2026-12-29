import { expect, test, type Page } from '@playwright/test';
import * as admin from '../../src/locales/admin';
import * as center from '../../src/locales/center';
import * as common from '../../src/locales/common';
import * as customer from '../../src/locales/customer';

// Batch 5A in the demo: suspending a center as the admin, the center and the customers see it, missed visits and hidden reviews.
// With SHOTS=<folder> it also keeps a picture of every screen.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = any;
const KEY = 'sala7ny-demo-v3';
const read = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), KEY) as Promise<Db>;
const change = (page: Page, fn: (d: Db) => void) => page.evaluate(([key, code]) => {
  const db = JSON.parse(localStorage.getItem(key)!); new Function('d', `(${code})(d)`)(db); localStorage.setItem(key, JSON.stringify(db));
}, [KEY, fn.toString()]);
let errors: string[];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
});
test.afterEach(() => { expect(errors).toEqual([]); });
/** Ahmed in the app, Elite on the dashboard and the admin, all in this browser. */
async function everyone(page: Page, lang: string) {
  await page.goto('/app.html'); await page.getByRole('button', { name: /Ahmed/ }).click(); await expect(page.locator('input[type=password]')).toHaveCount(0);
  await page.evaluate((l) => { localStorage.setItem('sala7ny-lang', l); localStorage.setItem('sala7ny-demo-session-center', 'u-elite'); localStorage.setItem('sala7ny-demo-session-admin', 'u-admin'); }, lang);
}

for (const [lang, size] of [['en', { width: 390, height: 844 }], ['ar', { width: 390, height: 844 }], ['en', { width: 1280, height: 900 }], ['ar', { width: 1280, height: 900 }]] as const) {
  test(`a suspension on all three sides (${lang}, ${size.width}px)`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(size);
    const T = { ...common[lang], ...customer[lang], ...center[lang], ...admin[lang] } as Record<string, string>;
    const root = page.locator('#root'), dialog = page.getByRole('dialog');
    const button = (key: string, exact = true) => page.getByRole('button', { name: T[key], exact });
    const go = async (url: string) => { await page.goto(url); await page.reload(); await expect(page.locator('.skel, [aria-busy="true"]')).toHaveCount(0); };
    const shot = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
      if (!process.env.SHOTS) return;
      await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS}/${name}-${lang}-${size.width}.png`, animations: 'disabled', fullPage: !(await dialog.count()) });
    };
    await everyone(page, lang);

    // ---------- The admin suspends, with a reason ----------
    await go('/index.html#/admin');
    const row = page.locator('[data-center=c-elite]'), details = page.locator('[data-center=c-elite] + .detail-row');
    await row.getByRole('button', { name: T['a.suspend'], exact: true }).click();
    await dialog.getByRole('button', { name: T['a.suspend'], exact: true }).click();
    await expect(dialog).toContainText(T['err.reason']);
    await dialog.getByLabel(T['a.reason']).fill(lang === 'en' ? 'Two complaints about prices' : 'شكوتين من الأسعار');
    await shot('1-suspend');
    await dialog.getByRole('button', { name: T['a.suspend'], exact: true }).click(); await expect(dialog).toHaveCount(0);
    await expect(details).toContainText(T['a.blocked']); await expect(details).toContainText('Ahmed Bahy'); await expect(details).toContainText('02 0000 1001');
    await expect(details).not.toContainText('Omar Khaled'); // in the workshop, so nobody has to call

    // ---------- A review is hidden, and a customer's missed visits are cleared ----------
    await details.getByRole('button', { name: T['a.hide'], exact: true }).first().click();
    await dialog.getByLabel(T['a.reason']).fill('x'); await dialog.getByRole('button', { name: T['a.hide'], exact: true }).click(); await expect(dialog).toHaveCount(0);
    await expect(details).toContainText(T['a.hidden']);
    const mobile = page.getByLabel(T['a.missed.mobile'], { exact: true });
    await mobile.fill('0101234567'); await button('a.missed.find').click(); await expect(root).toContainText(T['err.phone']);
    await mobile.fill('02 0000 1002'); await button('a.missed.find').click(); await expect(root).toContainText('Sara Mostafa');
    await shot('2-admin');
    await button('a.missed.clear').click(); await expect(dialog).toContainText('Sara Mostafa'); await shot('3-clear');
    await dialog.getByLabel(T['a.reason']).fill('x'); await dialog.getByRole('button', { name: T['a.missed.clear'], exact: true }).click(); await expect(dialog).toHaveCount(0);
    await expect(root).toContainText(T['a.missed.zero']);

    // ---------- The center ----------
    await go('/index.html#/center'); await expect(root).toContainText(T['c.suspended']); await shot('4-center');
    await go('/index.html#/center/bookings/b-1002'); await expect(root).toContainText(T['c.visit.blocked']); await expect(button('c.arrived')).toHaveCount(0); await shot('5-center-blocked');
    await go('/index.html#/center/bookings/b-1003'); await expect(root).toContainText(T['c.hidden']); await expect(root).not.toContainText('Sara'); await expect(page.locator('main a[href^="tel:"], main a[href*="wa.me"]:not([href*="/20200009000"])')).toHaveCount(0); /* only our own number */ await shot('6-center-hidden');
    await go('/index.html#/center/bookings/b-1004'); await expect(root).toContainText('Omar Khaled');
    await expect(root).not.toContainText(T['c.visit.blocked']);
    for (const p of ['customers', 'insights', 'schedule']) { await go(`/index.html#/center/${p}`); await shot(`7-center-${p}`); }
    await expect(root).not.toContainText('undefined');

    // ---------- The customers ----------
    await go('/app.html#/app'); await expect(root).toContainText(T['alert.blocked']); await shot('8-garage');
    await go('/app.html#/app/bookings/b-1001'); await expect(root).toContainText(T['b.review.hidden']); await shot('9-review');
    await go('/app.html#/app/bookings/b-1002'); await expect(root).toContainText(T['b.blocked.d']); await expect(root).not.toContainText(lang === 'en' ? 'Two complaints' : 'شكوتين'); await shot('10-blocked');
    await page.evaluate(() => localStorage.setItem('sala7ny-demo-session-customer', 'u-sara'));
    await go('/app.html#/app/bookings/b-1003'); await expect(root).toContainText(T['b.closed.d']); await shot('11-closed');
    await go('/app.html#/app/bookings'); await expect(root).toContainText(T['st.unavailable']); await shot('12-list');

    // ---------- Approved again after the visit has passed: closed, and not a missed visit ----------
    await change(page, (d) => { const b = d.bookings.find((x: Db) => x.id === 'b-1002'); b.day = b.created_at.slice(0, 10) < '2000' ? b.day : new Date(Date.parse(b.day) - 4 * 86400000).toISOString().slice(0, 10); delete b.ends_at; });
    await go('/index.html#/admin'); await row.getByRole('button', { name: T['a.approve'], exact: true }).click(); await expect(row).toContainText(T['a.st.approved']);
    await page.evaluate(() => localStorage.setItem('sala7ny-demo-session-customer', 'u-ahmed'));
    await go('/app.html#/app/bookings/b-1002'); await expect(root).toContainText(T['b.autoClosed.d']); await shot('13-auto-closed');
    const db = await read(page);
    expect(db.profiles.find((p: Db) => p.id === 'u-ahmed').no_show_count).toBe(0);
    expect(db.actions.map((a: Db) => a.action)).toEqual(['center_suspended', 'review_hidden', 'no_shows_cleared', 'center_approved']);
  });
}

test('data saved before this change opens on every side without a reset', async ({ page }) => {
  await everyone(page, 'en');
  await change(page, (d) => { delete d.actions; for (const r of d.reviews) delete r.hidden_at; d.centers.find((c: Db) => c.id === 'c-elite').status = 'suspended'; });
  const { seed_id } = await read(page);
  const see = async (url: string, text: string) => { await page.goto(url); await page.reload(); await expect(page.locator('#root')).toContainText(text); };
  await see('/index.html#/center', center.en['c.suspended']); await expect(page.locator('#root')).not.toContainText('Reason:');
  await see('/index.html#/center/bookings/b-1003', center.en['c.hidden']);
  await see('/index.html#/center/customers', 'Omar Khaled'); await see('/index.html#/admin', 'Ahmed Bahy');
  await see('/app.html#/app/bookings/b-1002', customer.en['b.blocked.d']); await see('/app.html#/app/centers/c-kraft', 'Kraft');
  expect((await read(page)).seed_id).toBe(seed_id);
});

import { expect, test, type Page } from '@playwright/test';
import * as admin from '../../src/locales/admin';
import * as common from '../../src/locales/common';
import * as customer from '../../src/locales/customer';

// Batch 7B in the demo: no Google button, the two ways to contact us, and closing a center.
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
const go = async (page: Page, url: string) => { await page.goto(url); await page.reload(); await expect(page.locator('.skel, [aria-busy="true"]')).toHaveCount(0); };

for (const [lang, size] of [['en', { width: 390, height: 844 }], ['ar', { width: 390, height: 844 }], ['en', { width: 1280, height: 900 }], ['ar', { width: 1280, height: 900 }]] as const) {
  test(`contacting us, and a center that closes for good (${lang}, ${size.width}px)`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(size);
    const T = { ...common[lang], ...customer[lang], ...admin[lang] } as Record<string, string>;
    const root = page.locator('#root'), dialog = page.getByRole('dialog'), before = (key: string) => T[key].split('{')[0].trim();
    const shot = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
      if (!process.env.SHOTS) return;
      await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOTS}/${name}-${lang}-${size.width}.png`, animations: 'disabled', fullPage: !(await dialog.count()) });
    };

    // ---------- The demo has no Google sign-in, so it does not offer one ----------
    await page.goto('/app.html#/signin'); await expect(page.locator('input[type=password]')).toBeVisible(); await expect(page.getByRole('button', { name: /Google/ })).toHaveCount(0);
    await everyone(page, lang);

    // ---------- Both numbers, one number, none ----------
    const contact = page.getByRole('button', { name: T['support.contact'], exact: true }), chat = page.locator('main a[href^="https://wa.me/20"]'), call = page.locator('main a[href^="tel:"]');
    await go(page, '/index.html#/center/plan'); await expect(call.or(chat)).toHaveCount(0);
    await contact.click(); await expect(call).toHaveCount(1); await expect(chat).toHaveCount(1); await shot('contact-both');
    await contact.click(); await expect(call.or(chat)).toHaveCount(0);
    const support = page.locator('section').filter({ has: page.getByRole('heading', { name: T['a.support'], exact: true }) }), box = (k: string) => support.getByRole('textbox', { name: new RegExp(`^${T[k]}`) });
    const save = async (whatsapp: string, phone: string) => { await go(page, '/index.html#/admin'); await box('a.support.whatsapp').fill(whatsapp); await box('a.support.phone').fill(phone); await support.getByRole('button', { name: T['a.support.save'] }).click(); };
    await save('02 2345 6789', '19123'); await expect(support).toContainText(T['err.phone']); // WhatsApp needs a mobile
    await save('', '1912'); await expect(support).toContainText(T['err.call']); await support.scrollIntoViewIfNeeded(); await shot('support-form');
    await save('', '19123'); await expect(support).toContainText(T['a.support.saved']);
    await go(page, '/index.html#/center/plan'); await expect(contact).toHaveCount(0); await expect(chat).toHaveCount(0); await expect(call).toHaveAttribute('href', 'tel:19123'); await shot('contact-call');
    await save('01012345678', ''); await expect(support).toContainText(T['a.support.saved']);
    await go(page, '/index.html#/center/plan'); await expect(call).toHaveCount(0); await expect(chat).toHaveAttribute('href', /^https:\/\/wa\.me\/201012345678/);
    await save('', ''); await expect(support).toContainText(T['a.support.saved']);
    await go(page, '/index.html#/center/plan'); await expect(contact).toHaveCount(0); await expect(call.or(chat)).toHaveCount(0);

    // ---------- Closing: refused with a car in the workshop, then for good ----------
    await go(page, '/index.html#/admin');
    const row = page.locator('[data-center=c-elite]'), details = page.locator('[data-center=c-elite] + .detail-row');
    await row.getByRole('button', { name: T['a.suspend'], exact: true }).click(); await dialog.getByLabel(T['a.reason']).fill('x'); await dialog.getByRole('button', { name: T['a.suspend'], exact: true }).click(); await expect(dialog).toHaveCount(0);
    const fill = async () => { await details.getByRole('button', { name: T['a.close'], exact: true }).click(); await expect(dialog.getByLabel(new RegExp(`^${before('a.close.name')}`))).toBeFocused(); await dialog.getByLabel(new RegExp(`^${before('a.close.name')}`)).fill('Elite VAG Service'); await dialog.getByLabel(T['a.close.password'], { exact: true }).fill('demo'); };
    const confirm = () => dialog.getByRole('button', { name: T['a.close'], exact: true }).click();
    await fill(); await confirm(); await expect(dialog).toContainText(T['err.closeCar']); await shot('close-refused');
    await change(page, (d) => { d.bookings.find((b: Db) => b.id === 'b-1004').status = 'completed'; });
    await go(page, '/index.html#/admin'); const open = row.getByRole('button', { name: new RegExp(`^${T['a.details']}`) }); if ((await open.getAttribute('aria-expanded')) === 'false') await open.click();
    await fill(); await confirm(); await expect(dialog).toHaveCount(0);
    await expect(row).toContainText(T['a.st.closed']); await expect(details).toContainText(T['a.closed.calls']); await expect(details).toContainText('Ahmed Bahy'); await expect(details).toContainText('02 0000 1001');
    await expect(row.getByRole('button', { name: T['a.approve'], exact: true })).toHaveCount(0); await shot('closed-admin');

    // ---------- The customer, and the owner ----------
    await go(page, '/app.html#/app/bookings/b-1002'); await expect(root).toContainText(T['b.centerClosed.d']); await expect(call.or(chat)).toHaveCount(0); await shot('closed-booking');
    await go(page, '/app.html#/app/centers/c-elite'); await expect(root).toContainText(T['centers.closedForGood']); await expect(call.or(chat)).toHaveCount(0); await shot('closed-center');
    await go(page, '/index.html#/center'); await expect(root).toContainText('Sala7ny team'); // the owner's sign-in is gone, so only the admin's is left in this browser
    const db = await read(page);
    expect(JSON.stringify(db.profiles)).not.toContain('Karim'); expect(db.centers.find((c: Db) => c.id === 'c-elite')).toMatchObject({ name: 'Elite VAG Service', phone: '', whatsapp: null, address: '' });
    expect(db.profiles.find((p: Db) => p.id === 'u-ahmed').no_show_count).toBe(0);
    expect(db.actions.filter((a: Db) => a.action === 'center_closed')).toHaveLength(1);
  });
}

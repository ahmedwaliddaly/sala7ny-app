import { expect, test, type Page } from '@playwright/test';
import * as admin from '../../src/locales/admin';
import * as center from '../../src/locales/center';
import * as common from '../../src/locales/common';
import * as customer from '../../src/locales/customer';

// Batch 5B in the demo: the saved end of a visit, payments, the support number, and data from before these existed.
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
/** One customer in the app, one center on the dashboard, and the admin, all in this browser. */
async function everyone(page: Page, lang: string, who = /Ahmed/, owner = 'u-elite') {
  await page.goto('/app.html'); await page.getByRole('button', { name: who }).click(); await expect(page.locator('input[type=password]')).toHaveCount(0);
  await page.evaluate(([l, o]) => { localStorage.setItem('sala7ny-lang', l); localStorage.setItem('sala7ny-demo-session-center', o); localStorage.setItem('sala7ny-demo-session-admin', 'u-admin'); }, [lang, owner]);
}
const go = async (page: Page, url: string) => { await page.goto(url); await page.reload(); await expect(page.locator('.skel, [aria-busy="true"]')).toHaveCount(0); };
const shoot = (page: Page, lang: string, width: number) => async (name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS}/${name}-${lang}-${width}.png`, animations: 'disabled', fullPage: !(await page.getByRole('dialog').count()) });
};
/** Today in Cairo, which is 2 hours ahead in winter and 3 in summer. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const at = (time: string) => { const d = new Date(`${today()}T${time}:00Z`); return new Date(d.getTime() - (Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hourCycle: 'h23' }).format(d)) - d.getUTCHours()) * 3_600_000); };

for (const [lang, size] of [['en', { width: 390, height: 844 }], ['ar', { width: 390, height: 844 }], ['en', { width: 1280, height: 900 }], ['ar', { width: 1280, height: 900 }]] as const) {
  const T = { ...common[lang], ...customer[lang], ...center[lang], ...admin[lang] } as Record<string, string>;
  const before = (key: string) => T[key].split('{')[0].trim();

  test(`new opening hours do not end a visit that was agreed (${lang}, ${size.width}px)`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(size); await page.clock.setFixedTime(at('10:00'));
    const root = page.locator('#root'), dialog = page.getByRole('dialog'), shot = shoot(page, lang, size.width);
    const button = (key: string) => page.getByRole('button', { name: T[key], exact: true });
    await everyone(page, lang);
    await page.evaluate(([key, day]) => {
      const d = JSON.parse(localStorage.getItem(key)!);
      for (const id of ['b-1002', 'b-1003']) { const b = d.bookings.find((x: Db) => x.id === id); b.day = day; b.win = 'dropoff'; delete b.ends_at; }
      localStorage.setItem(key, JSON.stringify(d));
    }, [KEY, today()]);

    await go(page, '/index.html#/center/profile');
    await page.getByLabel(T['c.f.opens'], { exact: true }).fill('08:00'); await page.getByLabel(T['c.f.closes'], { exact: true }).fill('08:30');
    await button('save').click(); await expect(root).toContainText(T['c.f.saved']);
    expect((await read(page)).centers.find((c: Db) => c.id === 'c-elite').closes_at).toBe('08:30');

    await go(page, '/index.html#/center/bookings/b-1002');
    await expect(button('c.noshow')).toBeDisabled(); await expect(root).toContainText(before('c.noshow.wait')); await shot('1-center-visit');
    await go(page, '/app.html#/app/bookings/b-1002');
    await expect(page.getByRole('button', { name: T['b.cancel'], exact: true })).toBeVisible(); await expect(root).toContainText(lang === 'en' ? 'Leave your car between 8:00 AM and 7:00 PM.' : '7:00'); await shot('2-customer-visit');

    // Accepted less than 2 hours before the end
    await page.clock.setFixedTime(at('17:30'));
    await page.evaluate(([key, until]) => { const d = JSON.parse(localStorage.getItem(key)!); d.bookings.find((x: Db) => x.id === 'b-1003').expires_at = until; localStorage.setItem(key, JSON.stringify(d)); }, [KEY, at('18:30').toISOString()]);
    await go(page, '/index.html#/center/bookings/b-1003');
    await expect(root).toContainText(before('c.accept.tooClose')); await shot('3-accept-late');
    await button('c.accept').click();
    await expect(root).toContainText(T['c.noshow.tooClose']); await expect(button('c.noshow')).toBeDisabled(); await expect(button('c.arrived')).toBeEnabled(); await shot('4-accepted-late');
    await expect(dialog).toHaveCount(0);
  });

  test(`payments and the support number (${lang}, ${size.width}px)`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(size);
    const root = page.locator('#root'), dialog = page.getByRole('dialog'), shot = shoot(page, lang, size.width);
    const contact = page.getByRole('button', { name: T['support.contact'], exact: true });
    await everyone(page, lang, /Ahmed/, 'u-seven');
    const row = page.locator('tr[data-center=c-seven]'), billing = page.locator('[data-billing=c-seven]');
    const act = (key: string) => billing.getByRole('button', { name: T[key], exact: true }), say = (key: string) => dialog.getByRole('button', { name: T[key], exact: true });

    await go(page, '/index.html#/center/plan'); await expect(root).toContainText(T['c.plan.new']); await contact.click(); await expect(page.getByRole('link', { name: T['support.whatsapp'], exact: true })).toHaveAttribute('href', /wa\.me\/20200009000/); await shot('5-plan-waiting');
    await go(page, '/index.html#/admin'); await expect(page.locator('[data-center=c-seven]')).toContainText(T['a.pay.pending']);
    await page.locator('[data-center=c-seven]').getByRole('button', { name: T['a.approve'], exact: true }).click(); await expect(row).toContainText(T['bill.trial']);
    await row.getByRole('button', { name: new RegExp(`^${T['a.details']}`) }).click();

    await act('a.pay.add').click(); await dialog.getByLabel(T['a.pay.amount']).fill('0'); await say('a.pay.save').click();
    await expect(dialog).toContainText(T['err.payAmount']);
    await dialog.getByLabel(T['a.pay.amount']).fill('800'); await dialog.getByLabel(T['a.pay.ref']).fill('REF 77'); await dialog.getByLabel(T['a.pay.note']).fill(lang === 'en' ? 'Only for us' : 'لينا بس'); await shot('6-payment-form');
    await say('a.pay.save').dblclick(); await expect(dialog).toHaveCount(0);
    await expect(billing.locator('[data-payment]')).toHaveCount(1); await expect(row).toContainText(T['bill.paid']);
    await act('a.plan.change').click(); await dialog.getByLabel(T['a.plan.fee']).fill('650'); await dialog.getByLabel(T['a.reason']).fill('x'); await shot('7-plan-form');
    await say('a.plan.save').click(); await expect(dialog).toHaveCount(0); await expect(billing).toContainText('650'); await expect(billing.locator('[data-payment]')).toContainText('800');
    await go(page, '/index.html#/center/plan'); await expect(root).toContainText(before('c.plan.paid')); await expect(root).toContainText('REF 77'); await expect(root).not.toContainText(lang === 'en' ? 'Only for us' : 'لينا بس'); await shot('8-plan-paid');

    await go(page, '/index.html#/admin'); await row.getByRole('button', { name: new RegExp(`^${T['a.details']}`) }).click();
    await act('a.pay.void').click(); await dialog.getByLabel(T['a.reason']).fill(lang === 'en' ? 'Wrong center' : 'مركز غلط'); await shot('9-void');
    await say('a.pay.void').click(); await expect(dialog).toHaveCount(0); await expect(billing).toContainText(T['pay.voided']); await shot('10-admin');
    // Overdue: it is said, and nothing else happens
    await change(page, (d) => { const c = d.centers.find((x: Db) => x.id === 'c-seven'); c.trial_ends_on = '2020-01-31'; });
    await go(page, '/index.html#/admin'); await expect(row).toContainText(T['bill.overdue']); await expect(row).toContainText(T['a.st.approved']);
    await go(page, '/index.html#/center/plan'); await expect(root).toContainText(before('c.plan.overdue')); await shot('11-plan-overdue');

    await go(page, '/index.html#/admin');
    for (const k of ['a.support.whatsapp', 'a.support.phone']) await page.getByRole('textbox', { name: new RegExp(`^${T[k]}`) }).fill('');
    await page.getByRole('button', { name: T['a.support.save'], exact: true }).click(); await expect(page.getByText(T['a.support.saved'], { exact: true })).toBeVisible();
    await go(page, '/index.html#/center/plan'); await expect(contact).toHaveCount(0); await expect(page.locator('main a[href^="tel:"], main a[href*="wa.me"]')).toHaveCount(0);
  });
}

test('data from before payments and saved ends opens on every page without a reset', async ({ page }) => {
  await everyone(page, 'en');
  await change(page, (d) => {
    for (const b of d.bookings) { delete b.ends_at; delete b.proposed_ends_at; delete b.confirmed_at; delete b.confirmed_by; }
    for (const c of d.centers) { c.trial_ends_at = '2027-02-01'; delete c.trial_ends_on; delete c.paid_until; }
    delete d.payments; delete d.settings;
  });
  const { seed_id } = await read(page);
  for (const [url, text] of [['/app.html#/app', 'My garage'], ['/app.html#/app/bookings/b-1002', 'Arrive between 9:00 AM and 1:00 PM.'], ['/index.html#/center', 'Today'], ['/index.html#/center/plan', 'Free trial until 1 February 2027'],
    ['/index.html#/center/insights', 'How to read these numbers'], ['/index.html#/center/bookings/b-1003', 'Ends '], ['/index.html#/admin', 'Trial not started']] as const) {
    await go(page, url);
    if (text !== 'Trial not started') await expect(page.locator('#root'), url).toContainText(text);
    else { await expect(page.locator('[data-center=c-seven]')).toContainText('The 90-day free trial starts'); await expect(page.locator('tr[data-center=c-elite]')).toContainText('Free trial'); }
  }
  expect((await read(page)).seed_id).toBe(seed_id);
});

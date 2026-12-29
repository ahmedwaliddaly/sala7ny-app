// The three sign-ins in a real browser: a car owner, a center and an admin next to each other, in three tabs of one browser.
import type { BrowserContext, Page } from '@playwright/test';
import { MODELS, PASSWORD } from '../db/bench';
import { typeCode, expect, language, loaded, open, signIn, test, watch } from './people';

const APP = '/app.html', CENTER = '/index.html#/signin?for=center', ADMIN = '/index.html#/admin';
const names = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => /auth|token|^sb-/.test(k)).sort());
const key = (area: string) => `sala7ny-auth-${area}`;
const signInForm = (page: Page) => page.locator('input[type=password]');
const root = (page: Page) => page.locator('#root');
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

/** Collects every token the server gives, and everything a person could read by mistake: addresses, the console and the pages. */
function listen(page: Page, tokens: Set<string>, read: string[]) {
  page.on('response', async (r) => {
    if (!/\/auth\/v1\/(token|signup)/.test(r.url()) || !r.ok()) return;
    const s = await r.json().catch(() => null) as { access_token?: string; refresh_token?: string } | null;
    for (const t of [s?.access_token, s?.refresh_token]) if (t) tokens.add(t);
  });
  page.on('request', (r) => read.push(r.url())); page.on('framenavigated', (f) => read.push(f.url())); page.on('console', (m) => read.push(m.text()));
}
const newTab = async (context: BrowserContext, tokens = new Set<string>(), read: string[] = []) => { const page = await context.newPage(); listen(page, tokens, read); return { page, seen: watch(page) }; };
const signOut = (page: Page) => page.getByRole('button', { name: 'Sign out' }).first().click();

test('three areas at once: sign in to each, act in each, sign out of one, reload all, and no token is left behind', async ({ context, page: app, seen }) => {
  test.setTimeout(90_000); context.setDefaultTimeout(10_000);
  const tokens = new Set<string>(), read: string[] = []; listen(app, tokens, read);
  const { page: center, seen: seenCenter } = await newTab(context, tokens, read), { page: admin, seen: seenAdmin } = await newTab(context, tokens, read);
  const signUp = async (page: Page, name: string, email: string, mobile: string) => {
    await page.getByRole('tab', { name: 'Create account' }).click();
    await page.getByLabel('Full name').fill(name); await page.getByLabel('Mobile number').fill(mobile);
    await page.locator('input[type=email]').fill(email); await signInForm(page).fill(PASSWORD); await page.locator('form .btn-primary').click();
    await expect(signInForm(page)).toHaveCount(0); await loaded(page);
  };
  await app.goto(APP); await signUp(app, 'Three Tabs', 'three-app@test.local', '01012340001');
  await center.goto(CENTER); await signUp(center, 'Three Owner', 'three-center@test.local', '01012340002');
  await open(admin, ADMIN); await admin.getByRole('button', { name: 'Switch account' }).click(); // as in the demo, it first says who is on the other side
  expect(await names(admin)).toEqual([key('center'), key('customer')]);
  await signIn(admin, '/index.html#/signin?for=admin', 'admin@test.local');
  expect(await names(app)).toEqual([key('admin'), key('center'), key('customer')]);

  // Each one does something of its own
  await app.getByRole('button', { name: 'Add a car' }).first().click();
  const form = app.getByRole('dialog');
  await form.getByLabel('Brand').selectOption('Audi'); await form.getByLabel('Model').selectOption(String(MODELS.a)); await form.getByLabel('Year').selectOption('2019'); await form.getByLabel('Current mileage').fill('41000');
  await app.getByRole('button', { name: 'Save car' }).click(); await expect(root(app)).toContainText('41,000');
  await center.locator('#profile-name').fill('Three Garage'); await center.getByLabel('Address').fill('9 Test St'); await center.getByRole('button', { name: 'Audi', exact: true }).click();
  await center.getByRole('button', { name: 'Save', exact: true }).click(); await expect(center.locator('.center-signout, nav').first()).toBeAttached(); await loaded(center);
  await admin.reload(); await loaded(admin);
  const waiting = admin.locator('article[data-center]').filter({ hasText: 'Three Garage' });
  await waiting.getByRole('button', { name: 'Reject' }).click(); await admin.getByRole('dialog').getByLabel('Reason').fill('Only a test'); await admin.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  await expect(waiting).toHaveCount(0);
  await center.reload(); await loaded(center); await expect(root(center)).toContainText('Only a test');

  // One leaves. The others notice nothing, also after a reload
  await signOut(admin); await expect(admin.locator('h1').first()).toBeVisible();
  expect(await names(admin)).toEqual([key('center'), key('customer')]);
  await Promise.all([app, center, admin].map(async (p) => { await p.reload(); await loaded(p); }));
  await expect(root(app)).toContainText('41,000'); await expect(root(center)).toContainText('Three Garage');
  await open(admin, ADMIN); await expect(root(admin)).toContainText('This page is for the Sala7ny team.'); // the center is still signed in on the other side
  await expect(root(admin)).toContainText('Three Owner');

  await signOut(center); await expect.poll(() => names(center)).toEqual([key('customer')]);
  await open(app, '/app.html#/app/account'); await signOut(app); await app.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(signInForm(app)).toBeVisible();
  expect(await names(app)).toEqual([]);
  await expect(app.getByRole('dialog')).toHaveCount(0); // the server was told, so there is nothing to say
  for (const p of [app, center, admin]) {
    expect(await p.evaluate(() => JSON.stringify([Object.values(localStorage), Object.values(sessionStorage), document.cookie, document.body.innerHTML]))).not.toMatch(/eyJ|refresh_token/);
    read.push(p.url());
  }
  expect(tokens.size).toBeGreaterThan(5);
  for (const t of tokens) expect(read.filter((x) => x.includes(t))).toEqual([]);
  expect([...seenCenter.problems, ...seenAdmin.problems, ...seen.problems]).toEqual([]);
});

test('two tabs of one area stay in step, and nothing of the previous center is shown to the next one', async ({ context, page }) => {
  await signIn(page, CENTER, 'center-a@test.local');
  const { page: other, seen } = await newTab(context); await open(other, '/index.html#/center/customers');
  await expect(root(other)).toContainText('Mona Adel'); // never visited Center B
  await signOut(page); await expect(signInForm(other)).toBeVisible(); // by itself
  await expect(root(other)).not.toContainText('Mona Adel');

  await signIn(page, CENTER, 'center-a@test.local'); await open(other, '/index.html#/center/customers'); await expect(root(other)).toContainText('Mona Adel');
  // From here on every answer to the other tab is slow, and everything it shows is written down
  await other.route('**/rest/v1/**', async (route) => { await new Promise((r) => setTimeout(r, 700)); await route.continue().catch(() => {}); });
  await signOut(page); await expect.poll(() => names(page)).toEqual([]);
  await other.evaluate(() => { const w = window as unknown as { texts: string[] }; w.texts = []; const look = () => w.texts.push(document.getElementById('root')!.innerText); look(); new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true }); });
  await signIn(page, CENTER, 'center-b@test.local');
  await other.evaluate(() => { location.hash = '#/center/customers'; }); await expect(root(other)).toContainText('Center B', { timeout: 15_000 });
  await loaded(other);
  const texts = await other.evaluate(() => (window as unknown as { texts: string[] }).texts);
  expect(texts.length).toBeGreaterThan(2); expect(texts.filter((t) => /Center A|Mona Adel/.test(t))).toEqual([]);
  expect(seen.problems).toEqual([]);
});

for (const lang of ['en', 'ar'] as const) for (const width of [390, 1280]) {
  test(`no connection: signing out always works on this device, and it says what the server does not know (${lang}, ${width})`, async ({ context, page, seen }) => {
    await page.setViewportSize({ width, height: 844 });
    await signIn(page, ADMIN, 'admin@test.local'); await language(page, lang);
    await context.setOffline(true);
    await page.getByRole('button', { name: lang === 'en' ? 'Sign out' : 'تسجيل الخروج' }).first().click();
    await expect.poll(() => names(page)).toEqual([]);
    const note = page.getByRole('dialog');
    await expect(note).toContainText(lang === 'en' ? 'You’re signed out on this device' : 'خرجت من حسابك على الجهاز ده');
    await page.waitForTimeout(500); await shot(page, `signed-out-${lang}-${width}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await note.locator('.modal-foot button, button').last().click(); await expect(note).toHaveCount(0);
    await context.setOffline(false);
    await page.goto('about:blank'); await open(page, ADMIN); await expect(signInForm(page)).toBeVisible();
    expect(seen.problems.splice(0).filter((p) => !/ERR_INTERNET_DISCONNECTED/.test(p))).toEqual([]);
  });
  test(`the wrong form says so, as in the demo (${lang}, ${width})`, async ({ context, page, seen }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/index.html'); await language(page, lang);
    await signIn(page, CENTER, 'admin@test.local');
    await expect(page.locator('h1')).toHaveText(lang === 'en' ? 'This page is for service centers.' : 'الصفحة دي لمراكز الصيانة.'); await page.waitForTimeout(400); await shot(page, `wrong-form-${lang}-${width}`);
    expect(await names(page)).toEqual([key('admin')]);
    await page.getByRole('link', { name: lang === 'en' ? 'Go to my dashboard' : 'روح للوحة بتاعتي' }).click(); await loaded(page); await typeCode(page); await loaded(page);
    await expect(root(page)).toContainText('Center A'.slice(0, lang === 'en' ? 8 : 0)); await expect(page.locator('.admin-tools')).toBeVisible();
    const { page: app, seen: seenApp } = await newTab(context); await app.setViewportSize({ width, height: 844 });
    await signIn(app, APP, 'center-a@test.local');
    await expect(app.locator('h1')).toHaveText(lang === 'en' ? 'This account belongs somewhere else' : 'الحساب ده مكانه مش هنا'); await app.waitForTimeout(400); await shot(app, `wrong-app-${lang}-${width}`);
    await open(page, CENTER); await signIn(page, CENTER, 'customer-a@test.local');
    await expect(page.getByRole('link', { name: lang === 'en' ? 'Open the customer app' : 'افتح تطبيق العملاء' })).toBeVisible();
    expect(await names(page)).toEqual([key('admin'), key('center'), key('customer')]);
    expect([...seenApp.problems, ...seen.problems]).toEqual([]);
  });
}

test('somebody who became an admin while signed in as a center gets the sign-in form of the admin page', async ({ page }) => {
  await signIn(page, ADMIN, 'admin@test.local');
  await page.evaluate(([from, to]) => { localStorage.setItem(to, localStorage.getItem(from)!); localStorage.removeItem(from); }, [key('admin'), key('center')]);
  await page.goto('about:blank'); await open(page, ADMIN); await expect(signInForm(page)).toBeVisible();
  await signIn(page, ADMIN, 'admin@test.local'); await expect(page.locator('.admin-tools')).toBeVisible();
});

test('a wrong email, a wrong password, too many tries and no connection', async ({ context, page, seen }) => {
  await page.goto(CENTER);
  const tryIt = async (email: string, password: string) => { await page.locator('input[type=email]').fill(email); await signInForm(page).fill('typing'); await expect(page.locator('.error')).toHaveCount(0); await signInForm(page).fill(password); await page.locator('form .btn-primary').click(); return page.locator('.error').innerText(); };
  expect(await tryIt('nobody@test.local', PASSWORD)).toBe('Email or password is wrong.'); expect(await tryIt('center-a@test.local', 'wrong')).toBe('Email or password is wrong.');
  await page.route('**/auth/v1/token*', (r) => r.fulfill({ status: 429, json: { code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' } }));
  expect(await tryIt('center-a@test.local', PASSWORD)).toBe('Too many tries. Wait a minute and try again.'); await page.unroute('**/auth/v1/token*');
  await context.setOffline(true); expect(await tryIt('center-a@test.local', PASSWORD)).toBe('No connection. Check your internet and try again.'); await context.setOffline(false);
  expect(await names(page)).toEqual([]);
  expect(seen.problems.splice(0).filter((p) => !/ERR_INTERNET_DISCONNECTED|refused: 4(00|29) POST .*\/token|status of 4(00|29)/.test(p))).toEqual([]);
});

test('the server ends a session: the sign-in page, on an open page and after a reload. A short connection problem: still signed in', async ({ context, page, seen }) => {
  await signIn(page, CENTER, 'center-a@test.local');
  await context.setOffline(true); await page.evaluate(() => { location.hash = '#/center/customers'; });
  await expect(page.getByRole('button', { name: 'Try again' }).first()).toBeVisible({ timeout: 30_000 });
  expect(await names(page)).toEqual([key('center')]);
  await context.setOffline(false); await page.getByRole('button', { name: 'Try again' }).first().click(); await expect(root(page)).toContainText('Ahmed Fathy'); await loaded(page);

  const end = () => page.route('**/auth/v1/user*', (r) => r.fulfill({ status: 403, json: { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' } }));
  await end(); await page.reload();
  await expect(signInForm(page)).toBeVisible(); expect(await names(page)).toEqual([]);
  await page.unroute('**/auth/v1/user*'); await signIn(page, CENTER, 'center-a@test.local');
  await end(); await page.route('**/auth/v1/token?grant_type=refresh_token*', (r) => r.fulfill({ status: 400, json: { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' } }));
  await page.route('**/rest/v1/**', (r) => r.fulfill({ status: 401, json: { code: 'PGRST303', message: 'JWT expired' } }));
  await page.evaluate(() => { location.hash = '#/center/prices'; });
  await expect(signInForm(page)).toBeVisible(); expect(await names(page)).toEqual([]); await expect(page.locator('.error')).toHaveCount(0);
  expect(seen.problems.splice(0).filter((p) => !/ERR_INTERNET_DISCONNECTED|refused: 40[013]|status of 40[013]/.test(p))).toEqual([]);
});

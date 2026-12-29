// Batch 7 in a real browser: confirming an email, a forgotten password, signing out everywhere and deleting an account.
// No email is sent. The stand-in keeps what would have been sent, made from our own files in supabase/templates.
import type { Page } from '@playwright/test';
import { MODELS, PASSWORD } from '../db/bench';
import { PHONE, expect, fresh, here, language, loaded, open, refused, shot, signIn, stand, test } from './people';
import { totp, wrongCode } from '../db/totp';

const NEW = 'a-new-password', root = (page: Page) => page.locator('#root');
const mail = async (to: string) => (await stand(`_mail?to=${to}`)) as { link: string; type: string }[];
const newest = async (to: string) => (await mail(to)).at(-1)!.link;
const sessions = async (email: string) => ((await stand('_sessions', { email })) as { n: number }).n;
const go = (page: Page) => page.locator('main .btn-primary');
async function signUp(page: Page, url: string, email: string, name: string) {
  await page.goto(url); await page.getByRole('tab', { name: 'Create account' }).click();
  await page.getByLabel('Full name').fill(name); await page.getByLabel('Mobile number').fill('01012340077');
  await page.locator('input[type=email]').fill(email); await page.locator('input[type=password]').fill(PASSWORD); await page.locator('form .btn-primary').click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
}

test('B, D: sign up, confirm, delete, and sign up again with the same email', async ({ page, seen, browser }) => {
  test.setTimeout(120_000);
  const email = 'karim@mail.test.local', read: string[] = [];
  page.on('request', (r) => read.push(`${r.url()} ${r.headers().referer ?? ''}`)); page.on('console', (m) => read.push(m.text())); page.on('framenavigated', (f) => read.push(f.url()));
  await signUp(page, '/app.html#/signin', email, 'Karim Adel');
  await expect(root(page)).toContainText(email); await expect(page.getByRole('button', { name: /Send it again in \d+ seconds/ })).toBeDisabled();
  await shot(page, 'check-email');
  // Before confirming: a clear message with the same button, which still waits
  await page.getByRole('button', { name: 'Back to sign in' }).click(); await page.locator('input[type=password]').fill(PASSWORD); await page.locator('form .btn-primary').click();
  await expect(page.getByRole('alert')).toHaveText('Confirm your email first. We sent you a link.'); await expect(page.getByRole('button', { name: /Send it again in/ })).toBeDisabled(); await refused(seen, 400);
  await shot(page, 'not-confirmed');
  await page.clock.install(); await page.clock.fastForward(61_000); await page.locator('input[type=password]').fill(PASSWORD); await page.locator('form .btn-primary').click(); await refused(seen, 400);
  await page.getByRole('button', { name: 'Send it again', exact: true }).click(); await expect(root(page)).toContainText('Sent again.'); expect(await mail(email)).toHaveLength(2);

  const [older, link] = (await mail(email)).map((m) => m.link), token = new URL(link).searchParams.get('token_hash')!;
  expect(link).toBe(`${process.env.LIVE_URL}/app.html?token_hash=${token}&type=email`);
  const p2 = await fresh(browser); const inbox = p2.page; // the email is opened on another device
  await inbox.goto(older); await go(inbox).click(); await expect(inbox.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible(); await refused(p2.seen, 403); await shot(inbox, 'link-broken');
  const posts: string[] = []; inbox.on('request', (r) => { if (r.method() !== 'GET') posts.push(r.url()); read.push(r.url()); }); inbox.on('console', (m) => read.push(m.text()));
  await inbox.goto(link); await loaded(inbox); await expect(inbox.getByRole('heading', { name: 'Confirm your email' })).toBeVisible();
  expect(inbox.url()).toBe(`${process.env.LIVE_URL}/app.html#/link`); expect(posts).toEqual([]); expect(await here(inbox, 'customer')).toBeNull(); // nothing yet
  await shot(inbox, 'link-confirm');
  await go(inbox).click(); await expect(root(inbox)).toContainText(`You’re now signed in as ${email}.`); await shot(inbox, 'link-done');
  await go(inbox).click(); await loaded(inbox); expect(inbox.url()).toContain('#/app');
  await inbox.goBack(); await inbox.goBack(); expect(await inbox.evaluate(() => location.href)).not.toContain(token); // not in the history either
  expect(await inbox.evaluate((t) => JSON.stringify([Object.values(localStorage), Object.values(sessionStorage), document.body.innerHTML]).includes(t), token)).toBe(false);
  await inbox.goto(link); await go(inbox).click(); await expect(root(inbox)).toContainText('It was used already'); await refused(p2.seen, 403); // twice
  await p2.context.close();
  expect(read.filter((r) => r.includes(token) && !r.startsWith(`${process.env.LIVE_URL}/app.html?token_hash=`))).toEqual([]);

  // The account page, and deleting it
  await signIn(page, '/app.html#/signin', email); await page.getByRole('button', { name: 'Add a car' }).first().click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Brand').selectOption('Audi'); await form.getByLabel('Model').selectOption(String(MODELS.a)); await form.getByLabel('Year').selectOption('2019'); await form.getByLabel('Current mileage').fill('41000');
  await page.getByRole('button', { name: 'Save car' }).click(); await expect(root(page)).toContainText('41,000');
  await open(page, '/app.html#/app/account'); await shot(page, 'account');
  await page.getByRole('link', { name: 'Delete account' }).click(); await loaded(page); await expect(root(page)).toContainText('This can’t be undone.'); await shot(page, 'delete');
  await page.locator('input[type=password]').fill('not it'); await page.getByRole('button', { name: 'Delete my account for good' }).click();
  await expect(page.getByRole('alert')).toHaveText('The password is wrong.'); await refused(seen, 400);
  await page.locator('input[type=password]').fill(PASSWORD); await page.getByRole('button', { name: 'Delete my account for good' }).click();
  await expect(page.getByRole('heading', { name: 'Your account is deleted' })).toBeVisible(); expect(await here(page, 'customer')).toBeNull(); expect(await sessions(email)).toBe(0); await shot(page, 'deleted');
  await page.getByRole('link', { name: 'Go to sign in' }).click(); await page.locator('input[type=email]').fill(email); await page.locator('input[type=password]').fill(PASSWORD); await page.locator('form .btn-primary').click();
  await expect(page.getByRole('alert')).toHaveText('Email or password is wrong.'); await refused(seen, 400);

  await signUp(page, '/app.html#/signin', email, 'Karim Again'); await page.goto(await newest(email)); await go(page).click(); await expect(root(page)).toContainText(email); await go(page).click(); await loaded(page);
  await expect(page.getByRole('button', { name: 'Add a car' }).first()).toBeVisible(); await expect(root(page)).not.toContainText('41,000');
});

test('A3, B: a stranger’s link says who is signed in here before anything changes, and whose account it was after', async ({ page, browser }) => {
  const stranger = 'stranger@mail.test.local'; await signIn(page, '/app.html#/signin', 'tarek@test.local');
  const other = await fresh(browser); await signUp(other.page, '/app.html#/signin', stranger, 'Stranger'); await other.context.close();
  await page.goto(await newest(stranger)); await expect(root(page)).toContainText('On this device you’re signed in as tarek@test.local.'); expect(await here(page, 'customer')).toBe('tarek@test.local'); await shot(page, 'link-somebody-here');
  await page.reload(); await loaded(page); expect(page.url()).toContain('#/app'); expect(await here(page, 'customer')).toBe('tarek@test.local'); // a reload forgets the link
  await page.goto('about:blank'); await page.goto(await newest(stranger)); await go(page).click(); await expect(root(page)).toContainText(`You’re now signed in as ${stranger}.`);
  await page.getByRole('button', { name: 'This isn’t my account. Sign out' }).click(); await expect(page.locator('input[type=password]')).toBeVisible(); expect(await here(page, 'customer')).toBeNull();
});

const AREAS = [
  { area: 'customer', email: 'nour@mail.test.local', form: '/app.html#/signin', account: '/app.html#/app/account', page: '/app.html', make: true },
  { area: 'center', email: 'keys@test.local', form: '/index.html#/signin', account: '/index.html#/center/profile', page: '/index.html', make: false },
  { area: 'admin', email: 'admin2@test.local', form: '/index.html#/signin?for=admin', account: '/index.html#/admin', page: '/index.html', make: false },
];
for (const a of AREAS) test(`C: forgot and reset, change the password, and sign out on all devices: ${a.area}`, async ({ page, seen, browser }) => {
  test.setTimeout(120_000);
  if (a.make) { await signUp(page, a.form, a.email, 'Nour Samir'); await page.goto(await newest(a.email)); await go(page).click(); await expect(root(page)).toContainText(a.email); await page.getByRole('button', { name: 'This isn’t my account. Sign out' }).click(); }
  const old = await fresh(browser); await signIn(old.page, a.form, a.email); // another device
  // The same words for an email without an account
  const answers: string[] = [];
  for (const email of ['nobody@test.local', a.email]) {
    await page.goto('about:blank'); await page.goto(a.form); await page.getByRole('button', { name: 'Forgot password?' }).click(); if (email === a.email) await shot(page, `forgot-${a.area}`);
    await page.locator('input[type=email]').fill(email); await page.getByRole('button', { name: 'Send the link' }).click(); await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    answers.push((await page.locator('main').innerText()).replace(email, 'X').replace(/\d+/, 'N'));
  }
  expect(answers[0]).toBe(answers[1]); await shot(page, `forgot-sent-${a.area}`);
  const link = await newest(a.email); expect(link).toContain(`${a.page}?token_hash=`);
  await page.goto(link); await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible(); expect(page.url()).not.toContain('token_hash');
  await go(page).click(); const field = page.getByLabel('New password'); await expect(field).toHaveAttribute('autocomplete', 'new-password'); expect(await here(page, a.area)).toBeNull(); // not signed in yet
  await expect(page.locator('form input[autocomplete=username]')).toHaveValue(a.email);
  await field.fill('short'); await page.getByRole('button', { name: 'Save new password' }).click(); expect(await field.evaluate((e: HTMLInputElement) => e.validity.tooShort)).toBe(true);
  await field.fill(NEW); await page.getByRole('button', { name: 'Show password' }).click(); await expect(field).toHaveAttribute('type', 'text'); await shot(page, `new-password-${a.area}`); await page.getByRole('button', { name: 'Hide password' }).click();
  const digits = page.getByLabel('6-digit code'); await expect(digits).toHaveCount(a.area === 'admin' ? 1 : 0);
  if (a.area === 'admin') {
    await digits.fill(wrongCode(PHONE)); await page.getByRole('button', { name: 'Save new password' }).click(); await expect(page.getByRole('alert')).toHaveText('This code is wrong or too old. Type the newest one from the app.'); await refused(seen, 422);
    await expect(field).toHaveValue(NEW); await digits.fill(totp(PHONE));
  }
  await page.getByRole('button', { name: 'Save new password' }).click(); await expect(root(page)).toContainText(`You’re now signed in as ${a.email}.`); await expect(root(page)).toContainText('may take up to an hour');
  expect([await here(page, a.area), await sessions(a.email)]).toEqual([a.email, 1]);
  await go(page).click(); await loaded(page); await open(page, a.account); await expect(root(page)).toContainText('Sign out on all devices');
  await old.context.close();

  // Changing it needs the current one
  await page.getByRole('button', { name: 'Change password' }).click(); const box = page.getByRole('dialog');
  await box.getByLabel('Current password').fill('not it'); await box.getByLabel('New password').fill('one-more-password'); await box.getByRole('button', { name: 'Save new password' }).click();
  await expect(box.getByRole('alert')).toHaveText('The password is wrong.'); await refused(seen, 400);
  await box.getByLabel('Current password').fill(NEW); await box.getByRole('button', { name: 'Save new password' }).click(); await expect(root(page)).toContainText('Your password was changed.'); await shot(page, `security-${a.area}`);

  const two = await fresh(browser); await page.waitForTimeout(100);
  await two.page.goto(a.form); await two.page.locator('input[type=email]').fill(a.email); await two.page.locator('input[type=password]').fill('one-more-password'); await two.page.locator('form .btn-primary').click(); await expect(two.page.locator('form input[type=password]')).toHaveCount(0); await loaded(two.page);
  expect(await sessions(a.email)).toBe(2);
  await page.getByRole('button', { name: 'Sign out on all devices' }).click(); await expect(page.getByRole('dialog')).toContainText('may take up to an hour');
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click(); await expect.poll(() => here(page, a.area)).toBeNull(); expect(await sessions(a.email)).toBe(0); await expect(page.locator('input[type=password]')).toBeVisible();
  await two.context.close();
});

test('E: a center reads how to ask us, and an admin that the account stays', async ({ page }) => {
  await signIn(page, '/index.html#/signin', 'center-b@test.local'); await open(page, '/index.html#/center/profile');
  await expect(root(page)).toContainText('Contact us and we’ll go through it with you.'); await expect(page.getByRole('button', { name: /Delete/ })).toHaveCount(0);
  await language(page, 'ar'); await expect(root(page)).toContainText('مسح الحساب ده');
});

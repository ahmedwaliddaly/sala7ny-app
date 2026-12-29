// The security check (Cloudflare Turnstile) in a real browser. A made-up script stands in for Cloudflare's, and the stand-in sign-in service refuses a call without a new token, as Supabase does.
import type { Page } from '@playwright/test';
import { PASSWORD } from '../db/bench';
import { totp } from '../db/totp';
import { PHONE, STAMP_CENTER, expect, loaded, refused, shot, stand, test, typeCode } from './people';

const SITE = () => process.env.LIVE_CHECK_URL!;
type Mode = 'pass' | 'ask' | 'fail' | 'never' | 'bad';
/** Cloudflare's script, as far as our page can tell. Every token works once. */
const SCRIPT = `(() => {
  let n = 0; const widgets = {}, seen = window.__seen = { renders: [], resets: 0 };
  const solve = (id) => { const w = widgets[id], mode = window.__mode, good = () => widgets[id] && w.o.callback('tok-' + crypto.randomUUID());
    if (mode === 'pass') setTimeout(good, 60); if (mode === 'bad') setTimeout(() => w.o.callback('not a token'), 60); if (mode === 'fail') setTimeout(() => widgets[id] && w.o['error-callback']('300010'), 60);
    if (mode === 'ask') setTimeout(() => { if (!widgets[id]) return; w.o['before-interactive-callback'](); const b = document.createElement('button'); b.type = 'button'; b.textContent = 'I am a person'; b.onclick = () => { b.remove(); w.o['after-interactive-callback'](); good(); }; w.box.append(b); }, 60); };
  window.turnstile = { render(box, o) { const id = 'w' + ++n; widgets[id] = { box, o }; box.style.background = '#eee'; seen.renders.push([o.sitekey, o.language, o.size]); solve(id); return id; }, reset(id) { seen.resets++; solve(id); }, remove(id) { widgets[id]?.box.replaceChildren(); delete widgets[id]; } };
  window.sala7nyCheckLoaded();
})()`;
const cloudflare = async (page: Page, mode: Mode = 'pass') => { await page.addInitScript((m) => { (window as unknown as { __mode: string }).__mode ??= m; }, mode); await page.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: SCRIPT })); };
const turn = (page: Page, mode: Mode) => page.evaluate((m) => { (window as unknown as { __mode: string }).__mode = m; }, mode);
const tokens = async (): Promise<string[]> => stand('_tokens');
const email = (page: Page) => page.locator('input[type=email]'), password = (page: Page) => page.locator('input[type=password]'), send = (page: Page) => page.locator('form .btn-primary');
const alert = (page: Page) => page.getByRole('alert');
const form = async (page: Page, where = '/app.html#/signin') => { await page.goto(SITE() + where); await expect(email(page)).toBeVisible(); };

test('customer: every form sends a new token: sign up, the email again, sign in, forgot, a new password, deleting the account', async ({ page, seen }) => {
  test.setTimeout(120_000); const me = 'checked@mail.test.local'; await cloudflare(page); await page.clock.install(); await form(page);
  await page.getByRole('tab', { name: 'Create account' }).click(); await page.getByLabel('Full name').fill('Checked Person'); await page.getByLabel('Mobile number').fill('01000000077'); await email(page).fill(me); await password(page).fill(PASSWORD); await send(page).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible(); await expect(page.getByText('Security check done.')).toBeVisible(); await page.clock.fastForward(61_000);
  await page.getByRole('button', { name: 'Send it again' }).click(); await expect(page.getByText('Sent again.')).toBeVisible();
  // Not confirmed yet: the form has one check, and "Send it again" inside it uses that one
  await page.getByRole('button', { name: 'Back to sign in' }).click(); await password(page).fill(PASSWORD); await send(page).click(); await expect(alert(page)).toHaveText('Confirm your email first. We sent you a link.'); await refused(seen, 400);
  await expect(page.getByRole('group', { name: 'Security check' })).toHaveCount(1); await page.clock.fastForward(61_000); await page.getByRole('button', { name: 'Send it again' }).click(); await expect(page.getByText('Sent again.')).toBeVisible();
  const link = (await stand(`_mail?to=${me}`) as { link: string }[]).at(-1)!.link; await page.goto('about:blank'); await page.goto(SITE() + new URL(link).pathname.replace('index', 'app') + new URL(link).search);
  await page.locator('#root .btn-primary').first().click(); await expect(page.locator('#root')).toContainText(`now signed in as ${me}`);
  await page.goto('about:blank'); await page.goto(`${SITE()}/app.html#/app/account`); await loaded(page); await page.getByRole('button', { name: 'Change password' }).click(); const box = page.getByRole('dialog');
  await box.getByLabel('Current password').fill('not it'); await box.getByLabel('New password').fill('another-password'); await box.getByRole('button', { name: 'Save new password' }).click(); await expect(box.getByRole('alert')).toHaveText('The password is wrong.'); await refused(seen, 400);
  await expect(box.getByLabel('New password')).toHaveValue('another-password'); await shot(page, 'check-change');
  await box.getByLabel('Current password').fill(PASSWORD); await box.getByLabel('New password').fill('another-password'); await box.getByRole('button', { name: 'Save new password' }).click(); await expect(page.locator('#root')).toContainText('Your password was changed.');
  await page.goto('about:blank'); await page.goto(`${SITE()}/app.html#/app/account/delete`); await loaded(page); await shot(page, 'check-delete'); await password(page).fill('another-password'); await page.locator('form .btn-danger').click(); await expect(page).toHaveURL(/#\/deleted$/);
  await form(page); await page.getByRole('button', { name: 'Forgot password?' }).click(); await email(page).fill('nobody@test.local'); await page.getByRole('button', { name: 'Send the link' }).click(); await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
});

test('website: a center and an admin: sign in, and closing a center, which asks for the password again', async ({ page, seen }) => {
  await cloudflare(page); await form(page, '/index.html#/signin'); await email(page).fill('center-b@test.local'); await password(page).fill('not it'); await send(page).click(); await expect(alert(page)).toHaveText('Email or password is wrong.'); await refused(seen, 400);
  const first = (await tokens()).at(-1); await expect(email(page)).toHaveValue('center-b@test.local'); await password(page).fill(PASSWORD); await password(page).press('Enter'); await expect(password(page)).toHaveCount(0); await loaded(page); expect(page.url()).toContain('#/center');
  expect((await tokens())).toContain(first);
  await form(page, '/index.html#/signin?for=admin'); await email(page).fill('admin@test.local'); await password(page).fill(PASSWORD); await send(page).click(); await typeCode(page); await loaded(page); // the 6 digits need no token
  const card = page.locator(`[data-center="${STAMP_CENTER}"]`); const more = card.getByRole('button', { name: /^Details/ }); if ((await more.getAttribute('aria-expanded')) === 'false') await more.click(); await loaded(page); await page.locator('.detail-row').getByRole('button', { name: 'Close for good' }).first().click(); const box = page.getByRole('dialog');
  await box.getByLabel(/type the name/).fill('Not its name'); await box.getByLabel('Your own password').fill(PASSWORD); await box.getByLabel('6-digit code').fill(totp(PHONE)); await box.getByRole('button', { name: 'Close for good' }).click();
  await expect(box.getByRole('alert')).toHaveText('Type the name of the center exactly as it’s written here.'); await refused(seen, 400); await shot(page, 'check-close'); // the sign-in service said yes, and only the name was wrong
});

test('what can go wrong: a clear text, a way to try again, and what was typed stays', async ({ page, seen, context }) => {
  test.setTimeout(120_000); await cloudflare(page, 'fail'); await form(page); const again = page.getByRole('button', { name: 'Load it again' });
  const fill = async () => { await email(page).fill('tarek@test.local'); await password(page).fill(PASSWORD); }, kept = async () => { expect([await email(page).inputValue(), await password(page).inputValue()]).toEqual(['tarek@test.local', PASSWORD]); };
  await fill(); await expect(alert(page)).toContainText('The security check didn’t work.'); await expect(alert(page)).toContainText('(300010)'); await shot(page, 'check-failed'); await kept();
  await send(page).click(); await expect(alert(page).last()).toHaveText('We can’t send this without the security check. Load it again, then retry.'); await kept(); // pressing the button tried once more
  // It asks for something: the text says so, the keyboard reaches it, and sending waits for it
  await turn(page, 'ask'); await again.click(); await expect(page.getByRole('status').filter({ hasText: 'Tick the box above to go on.' })).toBeVisible(); await send(page).click(); await expect(alert(page).last()).toHaveText('Finish the security check first, then try again.');
  await password(page).focus(); await page.keyboard.press('Tab'); await expect(page.getByRole('button', { name: 'I am a person' })).toBeFocused(); await page.keyboard.press('Enter'); await expect(page.getByText('Security check done.')).toBeVisible(); await kept();
  // Supabase says no to the token
  await turn(page, 'bad'); await page.evaluate(() => { const w = window as unknown as { turnstile: { reset(id: string): void }; __seen: { renders: unknown[] } }; w.turnstile.reset(`w${w.__seen.renders.length}`); }); await page.waitForTimeout(200);
  await turn(page, 'pass'); await send(page).click(); await expect(alert(page).last()).toHaveText('The security check didn’t go through. Try again.'); await refused(seen, 400); await kept(); await send(page).click(); await expect(password(page)).toHaveCount(0); await loaded(page);
  // The script is blocked, or there is no connection. Then it comes back
  const other = await context.newPage(); await other.addInitScript(() => { (window as unknown as { __mode: string }).__mode = 'pass'; }); let blocked = true;
  await other.route('https://challenges.cloudflare.com/**', (r) => (blocked ? r.abort() : r.fulfill({ contentType: 'text/javascript', body: SCRIPT }))); await other.goto(`${SITE()}/index.html#/signin`); await other.locator('input[type=email]').fill('center-a@test.local'); await other.locator('input[type=password]').fill(PASSWORD);
  await expect(other.getByRole('alert')).toContainText('The security check didn’t work.'); blocked = false; await other.locator('form .btn-primary').click(); await expect(other.locator('input[type=password]')).toHaveCount(0); // the button itself loads it again
});

test('a slow check: the button waits for it, and nothing has to be pressed twice', async ({ page }) => {
  await page.addInitScript(() => { (window as unknown as { __mode: string }).__mode = 'pass'; }); await page.route('https://challenges.cloudflare.com/**', async (r) => { await new Promise((f) => setTimeout(f, 3000)); await r.fulfill({ contentType: 'text/javascript', body: SCRIPT }); });
  await form(page); await expect(page.getByText('Checking that you’re a person…')).toBeVisible(); await email(page).fill('nada@test.local'); await password(page).fill(PASSWORD); await send(page).click(); await expect(send(page)).toBeDisabled(); await expect(password(page)).toHaveCount(0);
});

for (const [lang, width, size] of [['en', 1280, 'flexible'], ['ar', 1280, 'flexible'], ['en', 390, 'flexible'], ['ar', 390, 'flexible'], ['ar', 320, 'compact']] as const) test(`language and size (${lang}, ${width})`, async ({ page }) => {
  await cloudflare(page); await page.addInitScript((l) => { if (!location.href.startsWith('http') || localStorage.getItem('sala7ny-lang')) return; localStorage.setItem('sala7ny-lang', l); }, lang); await page.setViewportSize({ width, height: 844 });
  for (const where of ['/app.html#/signin', '/index.html#/signin']) {
    await page.goto('about:blank'); await form(page, where); await expect(page.getByText(lang === 'en' ? 'Security check done.' : 'فحص الأمان تم.')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __seen: { renders: string[][] } }).__seen.renders.at(-1))).toEqual(['made-up-site-key', lang === 'ar' ? 'ar-eg' : 'en', size]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  await email(page).fill('typed@test.local'); await password(page).fill('typed'); await page.getByRole('button', { name: lang === 'ar' ? 'English' : 'العربية', exact: true }).click(); // the other language: a new check, and nothing is lost
  await expect.poll(() => page.evaluate(() => (window as unknown as { __seen: { renders: string[][] } }).__seen.renders.at(-1)![1])).toBe(lang === 'ar' ? 'en' : 'ar-eg'); expect([await email(page).inputValue(), await password(page).inputValue()]).toEqual(['typed@test.local', 'typed']);
});

test('without the setting nothing of it is there', async ({ page, seen }) => {
  for (const where of ['/app.html#/signin', '/index.html#/signin', '/index.html#/signin?for=admin']) { await page.goto('about:blank'); await page.goto(process.env.LIVE_URL! + where); await expect(email(page)).toBeVisible(); await expect(page.getByRole('group', { name: 'Security check' })).toHaveCount(0); }
  expect(seen.requests.filter((r) => r.includes('cloudflare'))).toEqual([]); expect(await page.evaluate(() => 'turnstile' in window)).toBe(false);
});

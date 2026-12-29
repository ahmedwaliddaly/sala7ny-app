// What the setup and the tests both need to know.
import { expect, test as base, type Browser, type Page } from '@playwright/test';
import { PASSWORD } from '../db/bench';
import { totp } from '../db/totp';

export const CAR2 = '00000000-0000-4000-8000-000000000303', CAR3 = '00000000-0000-4000-8000-000000000304';
export const STAMP_CENTER = '00000000-0000-4000-8000-000000000104', STAMP_OWNER = '00000000-0000-4000-8000-000000000007';
/** Only flows.spec.ts uses this one, because it renames it. */
export const FLOW_CENTER = '00000000-0000-4000-8000-000000000105', FLOW_OWNER = '00000000-0000-4000-8000-000000000008';

/** What the authenticator app of the admins knows. */
export const PHONE = 'MADEUPSECRETOFTHETESTSABCDEFGH234';
export const typeCode = async (page: Page, secret = PHONE) => { await page.getByLabel('6-digit code').or(page.getByLabel('الكود (6 أرقام)')).fill(totp(secret)); await page.getByRole('button', { name: /^(Confirm|تأكيد)$/ }).click(); await expect(page.locator('input[autocomplete=one-time-code]')).toHaveCount(0); };

/** Only the story about the booking rules uses these. The center has one spot in each window. */
export const RULES_CENTER = '00000000-0000-4000-8000-000000000106', RULES_OWNER = '00000000-0000-4000-8000-000000000009', RULES_SERVICE = '00000000-0000-4000-8000-000000000214';
export const NADA = '00000000-0000-4000-8000-00000000000a', TAREK = '00000000-0000-4000-8000-00000000000b';
export const NADA_CAR = '00000000-0000-4000-8000-000000000305', TAREK_CAR = '00000000-0000-4000-8000-000000000306';

/** Only the story about a suspension uses these. The center is still waiting for approval. */
export const PAUSE_CENTER = '00000000-0000-4000-8000-000000000107', PAUSE_OWNER = '00000000-0000-4000-8000-00000000000c', PAUSE_SERVICE = '00000000-0000-4000-8000-000000000215';
export const SALMA = '00000000-0000-4000-8000-00000000000d', ZIAD = '00000000-0000-4000-8000-00000000000e';
export const SALMA_CAR = '00000000-0000-4000-8000-000000000307', ZIAD_CAR = '00000000-0000-4000-8000-000000000308';

/** Only the story about payments uses this one. The center is still waiting for approval. */
export const BILL_CENTER = '00000000-0000-4000-8000-000000000108', BILL_OWNER = '00000000-0000-4000-8000-00000000000f';

/** Only accounts.spec.ts uses these: their passwords change. */
export const KEYS_CENTER = '00000000-0000-4000-8000-000000000109', KEYS_OWNER = '00000000-0000-4000-8000-000000000010', KEYS_ADMIN = '00000000-0000-4000-8000-000000000011';

/** Only closing.spec.ts uses these. The center has a confirmed visit of Laila. */
export const CLOSE_CENTER = '00000000-0000-4000-8000-00000000010a', CLOSE_OWNER = '00000000-0000-4000-8000-000000000012', LAILA = '00000000-0000-4000-8000-000000000013', LAILA_CAR = '00000000-0000-4000-8000-000000000309';

/** Only refresh.spec.ts uses these. */
export const WAIT_CENTER = '00000000-0000-4000-8000-00000000010b', WAIT_OWNER = '00000000-0000-4000-8000-000000000014', HANA = '00000000-0000-4000-8000-000000000015', HANA_CAR = '00000000-0000-4000-8000-00000000030a', WAIT_SERVICE = '00000000-0000-4000-8000-000000000217';

/** Every request and every problem of one page. A test fails if it has any problem at the end. */
export function watch(page: Page) {
  const problems: string[] = []; const requests: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`error: ${e.message}`));
  page.on('request', (r) => requests.push(r.url()));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`refused: ${r.status()} ${r.request().method()} ${r.url()}`); });
  // Leaving a page stops what it was still loading. That is not a failure.
  page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') problems.push(`failed: ${r.failure()?.errorText} ${r.url()}`); });
  return { problems, requests };
}
type Watched = ReturnType<typeof watch>;
export const test = base.extend<{ seen: Watched }>({
  baseURL: async ({}, use) => { await use(process.env.LIVE_URL!); },
  seen: [async ({ page }, use) => { const seen = watch(page); await use(seen); expect(seen.problems).toEqual([]); }, { auto: true }],
});
export { expect };

/** Nothing is loading any more, and no page shows an error. */
export async function loaded(page: Page) {
  await expect(page.locator('[aria-busy="true"], .skel')).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[aria-busy="true"], .skel')).toHaveCount(0);
  await expect(page.locator('.error:visible')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Try again|حاول تاني|جرّب تاني/ })).toHaveCount(0);
}
export async function open(page: Page, url: string) { await page.goto(url); await loaded(page); }
export async function signIn(page: Page, url: string, email: string) {
  await page.goto(url);
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(PASSWORD);
  await page.locator('form .btn-primary').click();
  await expect(page.locator('input[type=password]')).toHaveCount(0);
  await loaded(page);
  if (await page.locator('input[autocomplete=one-time-code]').count()) { await typeCode(page); await loaded(page); } // an admin
}
export async function language(page: Page, lang: 'en' | 'ar') { await page.evaluate((l) => localStorage.setItem('sala7ny-lang', l), lang); await page.reload(); await loaded(page); }

export const stand = async (what: string, input?: object) => (await fetch(`${process.env.LIVE_URL}/auth/v1/${what}`, input ? { method: 'POST', body: JSON.stringify(input) } : undefined)).json();
export const here = (page: Page, area: string) => page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? 'null') as { user: { email: string } } | null)?.user.email ?? null, `sala7ny-auth-${area}`);
export const fresh = async (browser: Browser) => { const context = await browser.newContext({ baseURL: process.env.LIVE_URL }), page = await context.newPage(); return { page, context, seen: watch(page) }; };
/** A refusal that belongs to the test. Anything else still fails it. */
export const refused = async (seen: { problems: string[] }, status: number) => { await expect.poll(() => seen.problems.length).toBeGreaterThan(0); expect(seen.problems.filter((p) => !p.includes(String(status)))).toEqual([]); seen.problems.length = 0; };
/** SHOTS=folder saves the page in both languages and both widths. */
export async function shot(page: Page, name: string, only?: 'en' | 'ar') {
  if (!process.env.SHOTS) return;
  const speak = async (lang: 'en' | 'ar') => {
    if ((await page.evaluate(() => document.documentElement.lang)) === lang) return;
    const button = page.getByRole('button', { name: lang === 'ar' ? 'العربية' : 'English', exact: true }); // the button of the header names the other language
    if (await button.count()) await button.last().dispatchEvent('click'); /* a dialog can be in front */ else await language(page, lang);
  };
  for (const lang of only ? [only] : ['en', 'ar'] as const) for (const width of [390, 1280]) {
    if (!only) await speak(lang);
    await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(700);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} ${lang} ${width}`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${lang}-${width}.png`, animations: 'disabled', fullPage: !(await page.getByRole('dialog').count()) });
  }
  if (!only) await speak('en');
  await page.setViewportSize({ width: 1280, height: 720 });
}

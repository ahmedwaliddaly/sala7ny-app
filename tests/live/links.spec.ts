// Links that somebody else made. A sign-in in the address must never sign anybody in.
import type { Page } from '@playwright/test';
import { PASSWORD } from '../db/bench';
import { PUBLIC_KEY } from '../db/api';
import { expect, loaded, open, signIn, test } from './people';

const key = (area: string) => `sala7ny-auth-${area}`;
const signedIn = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('sala7ny-auth-')).sort());
/** What an attacker does at home: signs in to an account of their own and copies the session into a link. */
async function session(email: string) {
  const r = await fetch(`${process.env.LIVE_URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUBLIC_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) });
  return await r.json() as { access_token: string; refresh_token: string };
}
const words = (s: { access_token: string; refresh_token: string }) => `access_token=${s.access_token}&expires_in=3600&refresh_token=${s.refresh_token}&token_type=bearer&type=signup`;
/** The library reads all three. The plain one was only safe because the router happened to clear the address first. */
const SHAPES: [string, (page: string, w: string) => string][] = [
  ['after the #', (p, w) => `${p}#${w}`], ['after a real page of ours', (p, w) => `${p}#/signin?a=1&${w}`], ['after the ?', (p, w) => `${p}?${w}#/signin`],
];
const owner = (page: Page, area: string) => page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? 'null') as { user: { email: string } } | null)?.user.email ?? null, key(area));

for (const [page_, area, email, mine] of [['/app.html', 'customer', 'tarek@test.local', 'nada@test.local'], ['/index.html', 'center', 'center-b@test.local', 'center-a@test.local']] as const) for (const [shape, link] of SHAPES) {
  test(`A1: a link with somebody else's session ${shape} signs nobody in (${page_})`, async ({ page }) => {
    const theirs = await session(email);
    await page.goto(link(page_, words(theirs))); await loaded(page); await page.waitForTimeout(500);
    expect(await signedIn(page)).toEqual([]);
    expect(page.url()).not.toContain('access_token'); expect(page.url()).not.toContain(theirs.refresh_token);
  });
  test(`A1: and it does not replace who is signed in: ${shape} (${page_})`, async ({ page }) => {
    await signIn(page, `${page_}#/signin`, mine);
    const theirs = await session(email);
    await page.goto('about:blank'); await page.goto(link(page_, words(theirs))); await loaded(page); await page.waitForTimeout(500);
    expect(await owner(page, area)).toBe(mine); expect(page.url()).not.toContain('access_token');
    await page.evaluate((h) => { location.hash = h; }, new URL(link('http://x/', words(theirs))).hash); await page.waitForTimeout(500); // the page is open already
    expect(page.url()).not.toContain('access_token');
    await open(page, page_); expect(await owner(page, area)).toBe(mine);
  });
}
